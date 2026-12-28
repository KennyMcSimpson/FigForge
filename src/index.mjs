import fs from 'node:fs';
import path from 'node:path';
import { compileScene } from './core/layout.mjs';
import { validateSpec } from './core/spec.mjs';
import { THEMES, STYLES } from './core/themes.mjs';
import { assertSafeImageSrc, assertSafePath, readJsonFile, sanitizeBaseName, writeFileAtomic } from './core/util.mjs';
import { listPrimitives } from './primitives/index.mjs';
import { exportSvg } from './exporters/svg.mjs';
import { exportPdf, renderSvgToPng } from './exporters/pdf.mjs';
import { exportPptxBuffer } from './exporters/pptx.mjs';
import { exportVsdxBuffer } from './exporters/vsdx.mjs';
import { auditSpec, auditExternalFile } from './audit/redpen.mjs';
import { runSquintTest } from './audit/squint.mjs';
import { detectEnvironment, PLUGIN_ROOT, runPyBatch } from './bridge/runtime.mjs';
import { installPlugin } from './install/installer.mjs';

export const TEMPLATES_DIR = path.join(PLUGIN_ROOT, 'src', 'templates');
export const SUPPORTED_FORMATS = new Set(['svg', 'pdf', 'pptx', 'vsdx', 'png']);

export function listTemplates() {
  if (!fs.existsSync(TEMPLATES_DIR)) return [];
  return fs
    .readdirSync(TEMPLATES_DIR)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => {
      const full = path.join(TEMPLATES_DIR, f);
      const spec = readJsonFile(full);
      return {
        id: path.basename(f, '.json'),
        file: f,
        path: full,
        title: spec.title,
        thesis: spec.thesis,
        theme: spec.theme,
        style: spec.style,
        nodeCount: Array.isArray(spec.nodes) ? spec.nodes.length : 0,
      };
    });
}

function resolveFormats(rawFormats) {
  if (rawFormats === undefined) return new Set(['svg', 'pdf', 'pptx', 'vsdx', 'png']);
  if (!Array.isArray(rawFormats) || rawFormats.length === 0) {
    throw new Error(`Invalid formats list: must specify at least one of ${[...SUPPORTED_FORMATS].join(', ')}`);
  }
  const set = new Set();
  for (const f of rawFormats) {
    const norm = String(f || '').trim().toLowerCase();
    if (!SUPPORTED_FORMATS.has(norm)) {
      throw new Error(`Unsupported output format "${f}". Supported formats: ${[...SUPPORTED_FORMATS].join(', ')}`);
    }
    set.add(norm);
  }
  return set;
}

/**
 * End-to-end deterministic build pipeline:
 *   diagram.spec.json -> Scene IR -> SVG + PDF + PPTX + VSDX + PNG + Red-Pen & 3-Second Squint Audit.
 */
export function buildDiagram(rawSpec, options = {}) {
  const outDir = assertSafePath(options.outDir || path.resolve('out'), 'outDir');
  fs.mkdirSync(outDir, { recursive: true });

  const specCopy = { ...rawSpec };
  if (options.style) specCopy.style = options.style;
  if (options.theme) specCopy.theme = options.theme;

  const scene = compileScene(specCopy);
  const baseName = sanitizeBaseName(options.name !== undefined ? options.name : (scene.spec.id || 'figure'));
  const formats = resolveFormats(options.formats);

  const wantMath = !options.disablePythonMath && scene.mathItems.length > 0;
  const wantProcedural = !options.disablePythonProcedural && scene.proceduralItems.length > 0;
  const batchOps = [];
  if (wantMath) {
    batchOps.push({
      id: 'mathtext',
      cmd: 'mathtext',
      payload: {
        includePng: formats.has('pptx'),
        items: scene.mathItems.map((m) => ({
          id: m.id,
          tex: m.tex,
          fontSize: m.fontSize || 11,
          color: m.color || scene.theme.ink,
        })),
      },
    });
  }
  if (wantProcedural) {
    batchOps.push({
      id: 'procedural',
      cmd: 'procedural',
      payload: {
        items: scene.proceduralItems.map((item) => ({
          id: item.id,
          kind: item.kind,
          widthPx: item.widthPx,
          heightPx: item.heightPx,
          sizePx: item.sizePx,
          colormap: item.colormap,
          focus: item.focus,
          seed: item.seed,
        })),
      },
    });
  }
  if (batchOps.length > 0) {
    const batchRes = runPyBatch(batchOps);
    const results = batchRes && batchRes.ok && batchRes.results ? batchRes.results : {};
    if (wantMath) {
      const mRes = results.mathtext;
      scene.mathAssets = mRes && mRes.ok && mRes.results ? mRes.results : {};
      scene.mathAssetsHydrated = true;
    }
    if (wantProcedural) {
      const pRes = results.procedural;
      const safeProc = {};
      if (pRes && pRes.ok && pRes.results) {
        for (const [id, entry] of Object.entries(pRes.results)) {
          if (entry && entry.ok && typeof entry.dataUri === 'string') {
            try {
              safeProc[id] = { ok: true, dataUri: assertSafeImageSrc(entry.dataUri, `procedural[${id}]`) };
            } catch {
              // Ignore malformed data URI and use pure vector fallback
            }
          }
        }
      }
      scene.proceduralAssets = safeProc;
      scene.proceduralAssetsHydrated = true;
    }
  }
  if (!wantMath) {
    scene.mathAssets = {};
    scene.mathAssetsHydrated = true;
  }
  if (!wantProcedural) {
    scene.proceduralAssets = {};
    scene.proceduralAssetsHydrated = true;
  }

  const outputs = {};
  const svgContent = exportSvg(scene, {
    disablePythonMath: Boolean(options.disablePythonMath),
    disablePythonProcedural: Boolean(options.disablePythonProcedural),
  });

  if (formats.has('svg')) {
    const svgPath = path.join(outDir, `${baseName}.svg`);
    writeFileAtomic(svgPath, svgContent);
    outputs.svg = { ok: true, path: svgPath, bytes: Buffer.byteLength(svgContent, 'utf8') };
  }

  if (formats.has('pdf')) {
    const pdfPath = path.join(outDir, `${baseName}.pdf`);
    const pdfRes = exportPdf(scene, svgContent, pdfPath, {
      preferMatplotlib: Boolean(options.preferMatplotlibPdf),
      disablePythonMath: Boolean(options.disablePythonMath),
      disablePythonProcedural: Boolean(options.disablePythonProcedural),
    });
    outputs.pdf = pdfRes.ok
      ? { ok: true, path: pdfRes.outputPath, bytes: pdfRes.bytes, engine: pdfRes.engine }
      : { ok: false, skipped: Boolean(pdfRes.skipped), error: pdfRes.error };
  }

  if (formats.has('pptx')) {
    const pptxPath = path.join(outDir, `${baseName}.pptx`);
    const pptxBuf = exportPptxBuffer(scene, {
      disablePythonMath: Boolean(options.disablePythonMath),
      disablePythonProcedural: Boolean(options.disablePythonProcedural),
    });
    writeFileAtomic(pptxPath, pptxBuf);
    outputs.pptx = { ok: true, path: pptxPath, bytes: pptxBuf.length };
  }

  if (formats.has('vsdx')) {
    const vsdxPath = path.join(outDir, `${baseName}.vsdx`);
    const vsdxBuf = exportVsdxBuffer(scene);
    writeFileAtomic(vsdxPath, vsdxBuf);
    const hasEmbeddedImages = scene.nodes.some((n) => n.commands.some((c) => c.type === 'image'));
    outputs.vsdx = {
      ok: true,
      path: vsdxPath,
      bytes: vsdxBuf.length,
      ...(hasEmbeddedImages ? { warnings: ['VSDX rendered labeled vector placeholders for raster image-slot assets (SVG/PDF/PPTX embed full raster images).'] } : {}),
    };
  }

  if (formats.has('png')) {
    const pngPath = path.join(outDir, `${baseName}.png`);
    const pngRes = renderSvgToPng(svgContent, scene.canvas.width, scene.canvas.height, pngPath, 1.5);
    outputs.png = pngRes.ok
      ? { ok: true, path: pngRes.outputPath, bytes: pngRes.bytes, engine: pngRes.engine }
      : { ok: false, skipped: Boolean(pngRes.skipped), error: pngRes.reason || pngRes.error };
  }

  let audit = null;
  if (options.audit !== false) {
    const squintCompPath = options.saveSquintComparison !== false
      ? path.join(outDir, `${baseName}.squint-compare.png`)
      : null;
    audit = auditSpec(specCopy, {
      scene,
      svgContent,
      pngPath: outputs.png?.ok ? outputs.png.path : undefined,
      skipRasterSquint: Boolean(options.skipRasterSquint),
      disablePythonMath: Boolean(options.disablePythonMath),
      squintComparisonPath: squintCompPath,
    });
    const reportPath = path.join(outDir, `${baseName}.audit.json`);
    writeFileAtomic(reportPath, JSON.stringify(audit, null, 2) + '\n');
    outputs.audit = { ok: true, path: reportPath, score: audit.score, verdict: audit.verdict };
    if (squintCompPath && fs.existsSync(squintCompPath)) {
      outputs.squintCompare = { ok: true, path: squintCompPath, bytes: fs.statSync(squintCompPath).size };
    }
  }

  return {
    ok: true,
    id: scene.spec.id,
    title: scene.spec.title,
    style: scene.spec.style,
    theme: scene.spec.theme,
    stats: scene.stats,
    outputs,
    audit,
  };
}

export {
  validateSpec,
  compileScene,
  exportSvg,
  exportPdf,
  exportPptxBuffer,
  exportVsdxBuffer,
  auditSpec,
  auditExternalFile,
  runSquintTest,
  listPrimitives,
  detectEnvironment,
  installPlugin,
  THEMES,
  STYLES,
};

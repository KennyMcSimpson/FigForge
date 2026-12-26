import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { resolveHeadlessBrowser, runPyHelper } from '../bridge/runtime.mjs';
import { runsToPlainUnicode } from '../primitives/formula.mjs';
import { exportSvg, hydrateProceduralAssets } from './svg.mjs';
import { arrowHeadPolygon, round2, sanitizeSvgForRender, writeFileAtomic } from '../core/util.mjs';

const RENDER_SLOT_COUNT = 8;
let renderSlotCursor = process.pid % RENDER_SLOT_COUNT;

/**
 * Bounded fixed-slot temp HTML path (zero deletion APIs + zero unbounded temp growth).
 */
function nextBoundedTempHtmlPath(prefix = 'figforge-render') {
  const baseTmp = process.env.TEMP || process.env.TMP || os.tmpdir();
  fs.mkdirSync(baseTmp, { recursive: true });
  const slot = (renderSlotCursor++) % RENDER_SLOT_COUNT;
  return path.join(baseTmp, `${prefix}-slot-${slot}.html`);
}

function wrapSvgInHtml(svgContent, widthPt, heightPt) {
  const safeSvg = sanitizeSvgForRender(svgContent);
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8"/>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src 'none'; script-src 'none';"/>
<style>
  @page { size: ${round2(widthPt)}pt ${round2(heightPt)}pt; margin: 0; }
  html, body {
    margin: 0; padding: 0;
    width: ${round2(widthPt)}pt; height: ${round2(heightPt)}pt;
    overflow: hidden; background: #ffffff;
  }
  svg {
    display: block;
    width: ${round2(widthPt)}pt;
    height: ${round2(heightPt)}pt;
  }
</style>
</head>
<body>${safeSvg}</body>
</html>`;
}

/**
 * Render an SVG string to a crisp PNG via headless Chrome/Edge with strict CSP & script stripping.
 */
export function renderSvgToPng(svgContent, widthPt, heightPt, outputPngPath, scale = 1.5) {
  const browser = resolveHeadlessBrowser();
  if (!browser) {
    return { ok: false, skipped: true, reason: 'No headless Chrome/Edge browser found for PNG rasterization' };
  }
  const absOut = path.resolve(outputPngPath);
  fs.mkdirSync(path.dirname(absOut), { recursive: true });
  const html = wrapSvgInHtml(svgContent, widthPt, heightPt);
  const htmlPath = nextBoundedTempHtmlPath('figforge-png');
  writeFileAtomic(htmlPath, html);

  const cssW = Math.ceil((widthPt * 96) / 72);
  const cssH = Math.ceil((heightPt * 96) / 72);
  const fileUrl = pathToFileURL(htmlPath).href;

  const args = [
    '--headless=new',
    '--disable-gpu',
    '--disable-javascript',
    '--hide-scrollbars',
    '--run-all-compositor-stages-before-draw',
    `--force-device-scale-factor=${scale}`,
    `--window-size=${cssW},${cssH}`,
    `--screenshot=${absOut}`,
    fileUrl,
  ];
  const res = spawnSync(browser, args, {
    shell: false,
    windowsHide: true,
    encoding: 'utf8',
    timeout: 30000,
  });

  if (res.status !== 0 || !fs.existsSync(absOut)) {
    return { ok: false, error: (res.stderr || res.stdout || `Browser exit ${res.status}`).trim() };
  }
  return { ok: true, engine: path.basename(browser), outputPath: absOut, bytes: fs.statSync(absOut).size };
}

function buildEdgeArrowMeta(edge) {
  const copy = { ...edge };
  if (Array.isArray(edge.pathCmds) && edge.pathCmds.length >= 2) {
    const first = edge.pathCmds[0];
    const second = edge.pathCmds[1];
    const last = edge.pathCmds[edge.pathCmds.length - 1];
    const prev = edge.pathCmds[edge.pathCmds.length - 2];
    if (edge.arrowEnd && !copy.arrowHead) {
      const refX = last.op === 'C' ? last.x2 : last.op === 'Q' ? last.cx : prev.x;
      const refY = last.op === 'C' ? last.y2 : last.op === 'Q' ? last.cy : prev.y;
      copy.arrowHead = arrowHeadPolygon(last.x, last.y, refX, refY, 7.2, 2.75);
    }
    if (edge.arrowStart && !copy.arrowStartHead) {
      const refX = second.op === 'C' ? second.x1 : second.op === 'Q' ? second.cx : second.x;
      const refY = second.op === 'C' ? second.y1 : second.op === 'Q' ? second.cy : second.y;
      copy.arrowStartHead = arrowHeadPolygon(first.x, first.y, refX, refY, 7.2, 2.75);
    }
    return copy;
  }
  const pts = edge.points || [];
  if (pts.length < 2) return edge;
  if (edge.arrowEnd && !copy.arrowHead) {
    const pPrev = pts[pts.length - 2];
    const pTip = pts[pts.length - 1];
    copy.arrowHead = arrowHeadPolygon(pTip[0], pTip[1], pPrev[0], pPrev[1], 7.2, 2.75);
  }
  if (edge.arrowStart && !copy.arrowStartHead) {
    const pStart = pts[0];
    const pNext = pts[1];
    copy.arrowStartHead = arrowHeadPolygon(pStart[0], pStart[1], pNext[0], pNext[1], 7.2, 2.75);
  }
  return copy;
}

function flattenSerializableCommands(commands, proceduralAssets) {
  const out = [];
  for (const c of commands || []) {
    if (c.type === 'math') {
      out.push({ ...c, fallbackText: runsToPlainUnicode(c.runs || []) });
    } else if (c.type === 'procedural-image') {
      const asset = proceduralAssets?.[c.id];
      if (asset && asset.ok && asset.dataUri) {
        out.push({ type: 'image', x: c.x, y: c.y, w: c.w, h: c.h, src: asset.dataUri });
      } else {
        out.push(...flattenSerializableCommands(c.fallbackCommands || [], proceduralAssets));
      }
    } else {
      out.push(c);
    }
  }
  return out;
}

/**
 * Export print-ready vector PDF (preserving 100% vector text, smooth Bezier paths, and STIX math).
 * Uses filter-free SVG (`forPdf: true`) for headless Chromium to prevent filter rasterization bugs.
 */
export function exportPdf(scene, svgContent, outputPdfPath, options = {}) {
  const absOut = path.resolve(outputPdfPath);
  fs.mkdirSync(path.dirname(absOut), { recursive: true });
  const { width, height } = scene.canvas;

  if (!options.preferMatplotlib) {
    const browser = resolveHeadlessBrowser();
    if (browser) {
      // Regenerate filter-free vector SVG when SVG contains <filter> tags (prevents Chromium bug 360404666)
      const pdfSafeSvg = (!options.useProvidedSvg && (/<filter\b/i.test(String(svgContent || '')) || !svgContent))
        ? exportSvg(scene, { ...options, forPdf: true })
        : svgContent;

      const html = wrapSvgInHtml(pdfSafeSvg, width, height);
      const htmlPath = nextBoundedTempHtmlPath('figforge-pdf');
      writeFileAtomic(htmlPath, html);
      const fileUrl = pathToFileURL(htmlPath).href;
      const args = [
        '--headless=new',
        '--disable-gpu',
        '--disable-javascript',
        '--no-pdf-header-footer',
        '--print-to-pdf-no-header',
        `--print-to-pdf=${absOut}`,
        fileUrl,
      ];
      const res = spawnSync(browser, args, {
        shell: false,
        windowsHide: true,
        encoding: 'utf8',
        timeout: 30000,
      });
      if (res.status === 0 && fs.existsSync(absOut) && fs.statSync(absOut).size > 500) {
        return {
          ok: true,
          engine: `${path.basename(browser)}-vector-pdf`,
          outputPath: absOut,
          bytes: fs.statSync(absOut).size,
        };
      }
    }
  }

  const proceduralAssets = hydrateProceduralAssets(scene, options);
  const serializableScene = {
    canvas: scene.canvas,
    theme: {
      canvas: scene.theme.canvas,
      mutedInk: scene.theme.mutedInk,
      style: { preferSans: Boolean(scene.theme.style?.preferSans) },
    },
    panels: scene.panels.map((p) => ({ commands: flattenSerializableCommands(p.commands, proceduralAssets) })),
    nodes: scene.nodes.map((n) => ({
      commands: flattenSerializableCommands(n.commands, proceduralAssets),
    })),
    edges: scene.edges.map(buildEdgeArrowMeta),
    footerCommands: flattenSerializableCommands(scene.footerCommands, proceduralAssets),
    legendCommands: flattenSerializableCommands(scene.legendCommands, proceduralAssets),
    annotationCommands: flattenSerializableCommands(scene.annotationCommands, proceduralAssets),
  };

  const pyRes = runPyHelper('pdf', { scene: serializableScene, outputPath: absOut });
  if (pyRes && pyRes.ok && fs.existsSync(absOut)) {
    return {
      ok: true,
      engine: 'matplotlib-vector-pdf',
      outputPath: absOut,
      bytes: fs.statSync(absOut).size,
    };
  }

  return {
    ok: false,
    skipped: true,
    error: pyRes?.error || 'Neither headless browser nor Python matplotlib is available for PDF export',
  };
}

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { resolveHeadlessBrowser, runPyHelper } from '../bridge/runtime.mjs';
import { runsToPlainUnicode } from '../primitives/formula.mjs';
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
  const pts = edge.points || [];
  if (pts.length < 2) return edge;
  const copy = { ...edge };
  if (edge.arrowEnd && !copy.arrowHead) {
    const pPrev = pts[pts.length - 2];
    const pTip = pts[pts.length - 1];
    copy.arrowHead = arrowHeadPolygon(pTip[0], pTip[1], pPrev[0], pPrev[1], 7.4, 3.1);
  }
  if (edge.arrowStart && !copy.arrowStartHead) {
    const pStart = pts[0];
    const pNext = pts[1];
    copy.arrowStartHead = arrowHeadPolygon(pStart[0], pStart[1], pNext[0], pNext[1], 7.4, 3.1);
  }
  return copy;
}

/**
 * Export print-ready vector PDF (preserving vector paths, dashed lines, arrows, and STIX math).
 */
export function exportPdf(scene, svgContent, outputPdfPath, options = {}) {
  const absOut = path.resolve(outputPdfPath);
  fs.mkdirSync(path.dirname(absOut), { recursive: true });
  const { width, height } = scene.canvas;

  if (!options.preferMatplotlib) {
    const browser = resolveHeadlessBrowser();
    if (browser) {
      const html = wrapSvgInHtml(svgContent, width, height);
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

  const serializableScene = {
    canvas: scene.canvas,
    theme: { canvas: scene.theme.canvas, mutedInk: scene.theme.mutedInk },
    panels: scene.panels.map((p) => ({ commands: p.commands })),
    nodes: scene.nodes.map((n) => ({
      commands: n.commands.map((c) =>
        c.type === 'math' ? { ...c, fallbackText: runsToPlainUnicode(c.runs || []) } : c,
      ),
    })),
    edges: scene.edges.map(buildEdgeArrowMeta),
    footerCommands: scene.footerCommands.map((c) =>
      c.type === 'math' ? { ...c, fallbackText: runsToPlainUnicode(c.runs || []) } : c,
    ),
    legendCommands: scene.legendCommands,
    annotationCommands: scene.annotationCommands,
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

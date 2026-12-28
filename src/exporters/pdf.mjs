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

const ARROW_HEAD_LEN = 5.8;
const ARROW_HEAD_HALF_W = 2.25;
const ARROW_TRIM_LEN = 4.2;

function trimEdgePathCmds(pathCmds, shrinkStart, shrinkEnd) {
  const cmds = pathCmds.map((c) => ({ ...c }));
  if (cmds.length < 2) return cmds;
  if (shrinkEnd > 0) {
    const last = cmds[cmds.length - 1];
    const prev = cmds[cmds.length - 2];
    const refX = last.op === 'C' ? last.x2 : last.op === 'Q' ? last.cx : prev.x;
    const refY = last.op === 'C' ? last.y2 : last.op === 'Q' ? last.cy : prev.y;
    const dx = last.x - refX;
    const dy = last.y - refY;
    const len = Math.hypot(dx, dy) || 1;
    const s = Math.min(shrinkEnd, len * 0.45);
    last.x = round2(last.x - (dx / len) * s);
    last.y = round2(last.y - (dy / len) * s);
  }
  if (shrinkStart > 0) {
    const first = cmds[0];
    const second = cmds[1];
    const refX = second.op === 'C' ? second.x1 : second.op === 'Q' ? second.cx : second.x;
    const refY = second.op === 'C' ? second.y1 : second.op === 'Q' ? second.cy : second.y;
    const dx = refX - first.x;
    const dy = refY - first.y;
    const len = Math.hypot(dx, dy) || 1;
    const s = Math.min(shrinkStart, len * 0.45);
    first.x = round2(first.x + (dx / len) * s);
    first.y = round2(first.y + (dy / len) * s);
  }
  return cmds;
}

function trimEdgePoints(points, shrinkStart, shrinkEnd) {
  const pts = points.map((p) => [p[0], p[1]]);
  if (pts.length < 2) return pts;
  if (shrinkEnd > 0) {
    const pPrev = pts[pts.length - 2];
    const pTip = pts[pts.length - 1];
    const len = Math.hypot(pTip[0] - pPrev[0], pTip[1] - pPrev[1]) || 1;
    const s = Math.min(shrinkEnd, len * 0.35);
    pts[pts.length - 1] = [
      round2(pTip[0] - ((pTip[0] - pPrev[0]) / len) * s),
      round2(pTip[1] - ((pTip[1] - pPrev[1]) / len) * s),
    ];
  }
  if (shrinkStart > 0) {
    const pStart = pts[0];
    const pNext = pts[1];
    const len = Math.hypot(pNext[0] - pStart[0], pNext[1] - pStart[1]) || 1;
    const s = Math.min(shrinkStart, len * 0.35);
    pts[0] = [
      round2(pStart[0] + ((pNext[0] - pStart[0]) / len) * s),
      round2(pStart[1] + ((pNext[1] - pStart[1]) / len) * s),
    ];
  }
  return pts;
}

function buildEdgeArrowMeta(edge, fallbackHaloColor) {
  const copy = {
    ...edge,
    haloGap: Boolean(edge.haloGap),
    haloColor: edge.haloColor || fallbackHaloColor,
  };
  if (Array.isArray(edge.pathCmds) && edge.pathCmds.length >= 2) {
    const first = edge.pathCmds[0];
    const second = edge.pathCmds[1];
    const last = edge.pathCmds[edge.pathCmds.length - 1];
    const prev = edge.pathCmds[edge.pathCmds.length - 2];
    if (edge.arrowEnd && !copy.arrowHead) {
      const refX = last.op === 'C' ? last.x2 : last.op === 'Q' ? last.cx : prev.x;
      const refY = last.op === 'C' ? last.y2 : last.op === 'Q' ? last.cy : prev.y;
      copy.arrowHead = arrowHeadPolygon(last.x, last.y, refX, refY, ARROW_HEAD_LEN, ARROW_HEAD_HALF_W);
    }
    if (edge.arrowStart && !copy.arrowStartHead) {
      const refX = second.op === 'C' ? second.x1 : second.op === 'Q' ? second.cx : second.x;
      const refY = second.op === 'C' ? second.y1 : second.op === 'Q' ? second.cy : second.y;
      copy.arrowStartHead = arrowHeadPolygon(first.x, first.y, refX, refY, ARROW_HEAD_LEN, ARROW_HEAD_HALF_W);
    }
    if (copy.arrowStartHead || copy.arrowHead) {
      copy.pathCmds = trimEdgePathCmds(
        edge.pathCmds,
        copy.arrowStartHead ? ARROW_TRIM_LEN : 0,
        copy.arrowHead ? ARROW_TRIM_LEN : 0,
      );
      copy.trimmed = true;
    }
    return copy;
  }
  const pts = edge.points || [];
  if (pts.length < 2) return copy;
  if (edge.arrowEnd && !copy.arrowHead) {
    const pPrev = pts[pts.length - 2];
    const pTip = pts[pts.length - 1];
    copy.arrowHead = arrowHeadPolygon(pTip[0], pTip[1], pPrev[0], pPrev[1], ARROW_HEAD_LEN, ARROW_HEAD_HALF_W);
  }
  if (edge.arrowStart && !copy.arrowStartHead) {
    const pStart = pts[0];
    const pNext = pts[1];
    copy.arrowStartHead = arrowHeadPolygon(pStart[0], pStart[1], pNext[0], pNext[1], ARROW_HEAD_LEN, ARROW_HEAD_HALF_W);
  }
  if (copy.arrowStartHead || copy.arrowHead) {
    copy.points = trimEdgePoints(
      pts,
      copy.arrowStartHead ? ARROW_TRIM_LEN : 0,
      copy.arrowHead ? ARROW_TRIM_LEN : 0,
    );
    copy.trimmed = true;
  }
  return copy;
}

function stripSvgFiltersForPdf(svgText) {
  let s = String(svgText || '');
  let prev;
  let guard = 0;
  do {
    prev = s;
    s = s.replace(/<filter\b[\s\S]*?<\/filter\s*>/gi, '');
    s = s.replace(/<filter\b[^>]*\/?\s*>/gi, '');
    s = s.replace(/<\/filter\s*>/gi, '');
    s = s.replace(/\sfilter\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
    guard += 1;
  } while (s !== prev && guard < 6);
  return s;
}

function flattenSerializableCommands(commands, proceduralAssets) {
  const out = [];
  for (const c of commands || []) {
    if (c.type === 'math') {
      out.push({ ...c, fallbackText: runsToPlainUnicode(c.runs || []) });
    } else if (c.type === 'procedural-image') {
      const asset = proceduralAssets?.[c.id];
      if (asset && asset.ok && asset.dataUri) {
        out.push({
          type: 'image',
          x: c.x,
          y: c.y,
          w: c.w,
          h: c.h,
          rx: c.rx,
          opacity: c.opacity,
          preserveAspectRatio: c.preserveAspectRatio || 'none',
          src: asset.dataUri,
        });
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
      // Never allow <filter> tags into vector PDF (prevents Chromium bug 360404666 text rasterization)
      const rawSvg = String(svgContent || '');
      const hasFilter = /<filter\b/i.test(rawSvg);
      let pdfSafeSvg = rawSvg;
      if (!rawSvg) {
        pdfSafeSvg = exportSvg(scene, { ...options, forPdf: true });
      } else if (hasFilter) {
        if (options.useProvidedSvg) {
          const stripped = stripSvgFiltersForPdf(rawSvg);
          pdfSafeSvg = /<filter\b/i.test(stripped)
            ? exportSvg(scene, { ...options, forPdf: true })
            : stripped;
        } else {
          pdfSafeSvg = exportSvg(scene, { ...options, forPdf: true });
        }
      }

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
    edges: scene.edges.map((e) => buildEdgeArrowMeta(e, scene.theme.canvas)),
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

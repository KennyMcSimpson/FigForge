import {
  arrowHeadPolygon,
  assertSafeImageSrc,
  clamp,
  escXml,
  hashString,
  pathCmdsToSvgD,
  pointsToSvgPath,
  round2,
  sanitizeSvgForRender,
  wobbleLinePoints,
} from '../core/util.mjs';
import { runPyHelper } from '../bridge/runtime.mjs';
import { runsToPlainUnicode } from '../primitives/formula.mjs';

/**
 * Enrich Scene IR math items with vector SVG paths + PNG fallbacks via matplotlib (if available).
 */
export function hydrateMathAssets(scene, options = {}) {
  if (scene.mathAssetsHydrated) return scene.mathAssets || {};
  const assets = {};
  if (!scene.mathItems || scene.mathItems.length === 0 || options.disablePythonMath) {
    scene.mathAssets = assets;
    scene.mathAssetsHydrated = true;
    return assets;
  }

  const payload = {
    includePng: options.includePng !== false,
    items: scene.mathItems.map((m) => ({
      id: m.id,
      tex: m.tex,
      fontSize: m.fontSize || 11,
      color: m.color || scene.theme.ink,
    })),
  };

  const res = runPyHelper('mathtext', payload);
  if (res && res.ok && res.results) {
    Object.assign(assets, res.results);
  }
  scene.mathAssets = assets;
  scene.mathAssetsHydrated = true;
  return assets;
}

/**
 * Enrich Scene IR procedural scientific rasters (smooth Morlet spectrograms, MNE scalp topomaps)
 * via a single batched Python call, falling back cleanly to pure vector primitives if unavailable.
 */
export function hydrateProceduralAssets(scene, options = {}) {
  if (scene.proceduralAssetsHydrated) return scene.proceduralAssets || {};
  const assets = {};
  if (!scene.proceduralItems || scene.proceduralItems.length === 0 || options.disablePythonProcedural) {
    scene.proceduralAssets = assets;
    scene.proceduralAssetsHydrated = true;
    return assets;
  }

  const payload = {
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
  };

  const res = runPyHelper('procedural', payload);
  if (res && res.ok && res.results) {
    for (const [id, entry] of Object.entries(res.results)) {
      if (entry && entry.ok && typeof entry.dataUri === 'string') {
        try {
          assets[id] = { ok: true, dataUri: assertSafeImageSrc(entry.dataUri, `procedural[${id}]`) };
        } catch {
          // Ignore malformed data URI and use pure vector fallback
        }
      }
    }
  }
  scene.proceduralAssets = assets;
  scene.proceduralAssetsHydrated = true;
  return assets;
}

const ARROW_HEAD_LEN = 5.8;
const ARROW_HEAD_HALF_W = 2.25;

function arrowShortenBase(strokeWidth) {
  const sw = Number.isFinite(Number(strokeWidth)) && Number(strokeWidth) > 0 ? Number(strokeWidth) : 1;
  return Math.max(ARROW_HEAD_LEN * 0.72, ARROW_HEAD_LEN * 0.5 + sw * 0.5);
}

function createDefsCollector(forPdf = false, idPrefix = 'ff-') {
  const gradMap = new Map();
  const clipMap = new Map();
  const shadowSmId = `${idPrefix}shadow-sm`;
  const shadowMdId = `${idPrefix}shadow-md`;
  let usedSmShadow = false;
  let usedMdShadow = false;

  return {
    forPdf,
    registerGradient(gradFill) {
      if (!gradFill || !gradFill.from || !gradFill.to) return null;
      const dir = gradFill.dir || 'v';
      const key = `${gradFill.from}|${gradFill.to}|${dir}`;
      if (!gradMap.has(key)) {
        const id = `${idPrefix}grad-${hashString(key).toString(36)}`;
        let coords = 'x1="0%" y1="0%" x2="0%" y2="100%"';
        if (dir === 'h') coords = 'x1="0%" y1="0%" x2="100%" y2="0%"';
        else if (dir === 'diag') coords = 'x1="0%" y1="0%" x2="100%" y2="100%"';
        gradMap.set(
          key,
          {
            id,
            xml: `    <linearGradient id="${id}" ${coords}><stop offset="0%" stop-color="${escXml(gradFill.from)}"/><stop offset="100%" stop-color="${escXml(gradFill.to)}"/></linearGradient>`,
          },
        );
      }
      return `url(#${gradMap.get(key).id})`;
    },
    registerClipRect(x, y, w, h, rx) {
      const key = `${round2(x)}|${round2(y)}|${round2(w)}|${round2(h)}|${round2(rx)}`;
      if (!clipMap.has(key)) {
        const id = `${idPrefix}clip-${hashString(key).toString(36)}`;
        clipMap.set(key, {
          id,
          xml: `    <clipPath id="${id}"><rect x="${round2(x)}" y="${round2(y)}" width="${round2(w)}" height="${round2(h)}" rx="${round2(rx)}" ry="${round2(rx)}"/></clipPath>`,
        });
      }
      return `url(#${clipMap.get(key).id})`;
    },
    markShadow(level) {
      if (forPdf) return null;
      if (level === 'md') {
        usedMdShadow = true;
        return `url(#${shadowMdId})`;
      }
      if (level === 'sm' || level === true) {
        usedSmShadow = true;
        return `url(#${shadowSmId})`;
      }
      return null;
    },
    buildDefsXml() {
      const items = [];
      if (!forPdf && usedSmShadow) {
        items.push(
          `    <filter id="${shadowSmId}" x="-12%" y="-12%" width="128%" height="136%"><feDropShadow dx="0" dy="1.4" stdDeviation="2.2" flood-color="#0F172A" flood-opacity="0.065"/></filter>`,
        );
      }
      if (!forPdf && usedMdShadow) {
        items.push(
          `    <filter id="${shadowMdId}" x="-14%" y="-14%" width="132%" height="142%"><feDropShadow dx="0" dy="2.8" stdDeviation="4.4" flood-color="#0F172A" flood-opacity="0.085"/></filter>`,
        );
      }
      for (const g of gradMap.values()) items.push(g.xml);
      for (const c of clipMap.values()) items.push(c.xml);
      if (items.length === 0) return '';
      return `  <defs>\n${items.join('\n')}\n  </defs>\n`;
    },
  };
}

function renderRunsTspan(runs, baseFontSize) {
  const fs = Number.isFinite(Number(baseFontSize)) && Number(baseFontSize) > 0 ? Number(baseFontSize) : 10;
  let currentDy = 0;
  const parts = [];
  for (const r of (runs || [])) {
    if (!r || typeof r !== 'object') continue;
    const textVal = String(r.text ?? '');
    if (!textVal) continue;
    const attrs = [];
    if (r.italic) attrs.push('font-style="italic"');
    if (r.bold) attrs.push('font-weight="bold"');

    // Use unitless SVG user-space dy offsets so shifts stay exact across browsers,
    // Illustrator, Figma, and Typst without 0.72em vs 1em base-size drift.
    let targetDy = 0;
    if (r.sub) {
      attrs.push('font-size="0.72em"');
      targetDy = round2(fs * 0.22);
    } else if (r.sup) {
      attrs.push('font-size="0.72em"');
      targetDy = round2(-fs * 0.35);
    }
    const deltaDy = round2(targetDy - currentDy);
    if (deltaDy !== 0) {
      attrs.push(`dy="${deltaDy}"`);
      currentDy = targetDy;
    }
    parts.push(`<tspan${attrs.length ? ' ' + attrs.join(' ') : ''}>${escXml(String(r.text ?? ''))}</tspan>`);
  }
  if (currentDy !== 0) {
    parts.push(`<tspan dy="${round2(-currentDy)}"></tspan>`);
  }
  return parts.join('');
}

function resolveFill(cmd, defs) {
  if (cmd.gradFill && cmd.gradFill.from && cmd.gradFill.to) {
    const url = defs.registerGradient(cmd.gradFill);
    if (url) return url;
  }
  return cmd.fill || 'none';
}

function renderCommandSvg(cmd, theme, mathAssets, proceduralAssets, defs, seedSalt) {
  const roughness = theme.style.roughness || 0;
  const safeOpacity = cmd.opacity !== undefined ? clamp(cmd.opacity, 0, 1, 1) : 1;
  const opacityAttr = safeOpacity < 1 ? ` opacity="${round2(safeOpacity)}"` : '';
  const dashAttr = cmd.dash ? ` stroke-dasharray="${escXml(cmd.dash)}"` : '';
  const useShadow = Boolean(cmd.shadow) && theme.style.useElevation !== false;

  switch (cmd.type) {
    case 'rect': {
      const fill = resolveFill(cmd, defs);
      const stroke = cmd.stroke || 'none';
      const sw = cmd.strokeWidth ?? theme.style.strokeWidth;
      const rx = Number(cmd.rx || 0);
      const rxAttr = rx > 0 ? ` rx="${round2(rx)}" ry="${round2(rx)}"` : '';

      if (roughness > 0 && stroke !== 'none' && rx <= 2) {
        const { x, y, w, h } = cmd;
        const p1 = wobbleLinePoints(x, y, x + w, y, hashString(`${seedSalt}-t`), roughness);
        const p2 = wobbleLinePoints(x + w, y, x + w, y + h, hashString(`${seedSalt}-r`), roughness);
        const p3 = wobbleLinePoints(x + w, y + h, x, y + h, hashString(`${seedSalt}-b`), roughness);
        const p4 = wobbleLinePoints(x, y + h, x, y, hashString(`${seedSalt}-l`), roughness);
        const d = pointsToSvgPath([...p1, ...p2.slice(1), ...p3.slice(1), ...p4.slice(1)], true);
        return `<path d="${d}" fill="${escXml(fill)}" stroke="${escXml(stroke)}" stroke-width="${round2(sw)}"${dashAttr}${opacityAttr} stroke-linejoin="round"/>`;
      }

      const pieces = [];
      if (useShadow) {
        if (defs.forPdf) {
          // Pure vector subtle elevation shadow — zero SVG <filter>, avoids Chromium 360404666 text rasterization
          const dy = cmd.shadow === 'md' ? 2.6 : 1.5;
          const op = cmd.shadow === 'md' ? 0.055 : 0.04;
          pieces.push(
            `<rect x="${round2(cmd.x + 0.4)}" y="${round2(cmd.y + dy)}" width="${round2(cmd.w)}" height="${round2(cmd.h)}"${rxAttr} fill="#0F172A" opacity="${op}"/>`,
          );
        } else {
          // Emit shadow strictly on this background rect (never wrapping <text>)
          const filterUrl = defs.markShadow(cmd.shadow);
          pieces.push(
            `<rect x="${round2(cmd.x)}" y="${round2(cmd.y)}" width="${round2(cmd.w)}" height="${round2(cmd.h)}"${rxAttr} fill="${escXml(fill)}" stroke="${escXml(stroke)}" stroke-width="${round2(sw)}"${dashAttr}${opacityAttr} filter="${filterUrl}"/>`,
          );
          return pieces.join('\n');
        }
      }
      pieces.push(
        `<rect x="${round2(cmd.x)}" y="${round2(cmd.y)}" width="${round2(cmd.w)}" height="${round2(cmd.h)}"${rxAttr} fill="${escXml(fill)}" stroke="${escXml(stroke)}" stroke-width="${round2(sw)}"${dashAttr}${opacityAttr}/>`,
      );
      return pieces.join('\n');
    }

    case 'polygon': {
      const fill = resolveFill(cmd, defs);
      const stroke = cmd.stroke || 'none';
      const sw = cmd.strokeWidth ?? theme.style.strokeWidth;
      const pts = cmd.points || [];
      if (roughness > 0 && stroke !== 'none' && pts.length >= 3) {
        const all = [];
        for (let i = 0; i < pts.length; i += 1) {
          const a = pts[i];
          const b = pts[(i + 1) % pts.length];
          const seg = wobbleLinePoints(a[0], a[1], b[0], b[1], hashString(`${seedSalt}-p${i}`), roughness * 0.75);
          all.push(...(i === 0 ? seg : seg.slice(1)));
        }
        return `<path d="${pointsToSvgPath(all, true)}" fill="${escXml(fill)}" stroke="${escXml(stroke)}" stroke-width="${round2(sw)}"${dashAttr}${opacityAttr} stroke-linejoin="round"/>`;
      }
      const ptStr = pts.map(([px, py]) => `${round2(px)},${round2(py)}`).join(' ');
      const filterAttr = useShadow && !defs.forPdf ? ` filter="${defs.markShadow(cmd.shadow)}"` : '';
      return `<polygon points="${ptStr}" fill="${escXml(fill)}" stroke="${escXml(stroke)}" stroke-width="${round2(sw)}"${dashAttr}${opacityAttr}${filterAttr} stroke-linejoin="round"/>`;
    }

    case 'ellipse': {
      const fill = resolveFill(cmd, defs);
      const stroke = cmd.stroke || 'none';
      const sw = cmd.strokeWidth ?? theme.style.strokeWidth;
      const filterAttr = useShadow && !defs.forPdf ? ` filter="${defs.markShadow(cmd.shadow)}"` : '';
      return `<ellipse cx="${round2(cmd.cx)}" cy="${round2(cmd.cy)}" rx="${round2(cmd.rx)}" ry="${round2(cmd.ry)}" fill="${escXml(fill)}" stroke="${escXml(stroke)}" stroke-width="${round2(sw)}"${dashAttr}${opacityAttr}${filterAttr}/>`;
    }

    case 'polyline': {
      const fill = resolveFill(cmd, defs);
      const stroke = cmd.stroke || theme.ink;
      const sw = cmd.strokeWidth ?? theme.style.strokeWidth;
      const pts = cmd.points || [];
      const ptStr = pts.map(([px, py]) => `${round2(px)},${round2(py)}`).join(' ');
      return `<polyline points="${ptStr}" fill="${escXml(fill)}" stroke="${escXml(stroke)}" stroke-width="${round2(sw)}"${dashAttr}${opacityAttr} stroke-linecap="round" stroke-linejoin="round"/>`;
    }

    case 'path': {
      const d = pathCmdsToSvgD(cmd.cmds);
      if (!d) return '';
      const fill = resolveFill(cmd, defs);
      const stroke = cmd.stroke || 'none';
      const sw = cmd.strokeWidth ?? theme.style.strokeWidth;
      const cap = cmd.lineCap || 'round';
      const join = cmd.lineJoin || 'round';
      const filterAttr = useShadow && !defs.forPdf ? ` filter="${defs.markShadow(cmd.shadow)}"` : '';
      return `<path d="${d}" fill="${escXml(fill)}" stroke="${escXml(stroke)}" stroke-width="${round2(sw)}"${dashAttr}${opacityAttr}${filterAttr} stroke-linecap="${escXml(cap)}" stroke-linejoin="${escXml(join)}"/>`;
    }

    case 'line': {
      const stroke = cmd.stroke || theme.ink;
      const sw = cmd.strokeWidth ?? theme.style.strokeWidth;
      const pieces = [];
      let endX = cmd.x2;
      let endY = cmd.y2;
      let startX = cmd.x1;
      let startY = cmd.y1;

      if (cmd.arrowEnd) {
        const len = Math.hypot(cmd.x2 - cmd.x1, cmd.y2 - cmd.y1) || 1;
        const shorten = Math.min(arrowShortenBase(sw), len * 0.35);
        endX = cmd.x2 - ((cmd.x2 - cmd.x1) / len) * shorten;
        endY = cmd.y2 - ((cmd.y2 - cmd.y1) / len) * shorten;
      }
      if (cmd.arrowStart) {
        const len = Math.hypot(cmd.x2 - cmd.x1, cmd.y2 - cmd.y1) || 1;
        const shorten = Math.min(arrowShortenBase(sw), len * 0.35);
        startX = cmd.x1 + ((cmd.x2 - cmd.x1) / len) * shorten;
        startY = cmd.y1 + ((cmd.y2 - cmd.y1) / len) * shorten;
      }

      if (roughness > 0) {
        const pts = wobbleLinePoints(startX, startY, endX, endY, hashString(`${seedSalt}-ln`), roughness);
        pieces.push(`<path d="${pointsToSvgPath(pts)}" fill="none" stroke="${escXml(stroke)}" stroke-width="${round2(sw)}"${dashAttr}${opacityAttr} stroke-linecap="round"/>`);
      } else {
        pieces.push(`<line x1="${round2(startX)}" y1="${round2(startY)}" x2="${round2(endX)}" y2="${round2(endY)}" stroke="${escXml(stroke)}" stroke-width="${round2(sw)}"${dashAttr}${opacityAttr} stroke-linecap="round"/>`);
      }

      if (cmd.arrowEnd) {
        const poly = arrowHeadPolygon(cmd.x2, cmd.y2, cmd.x1, cmd.y1, ARROW_HEAD_LEN, ARROW_HEAD_HALF_W);
        const ptStr = poly.map(([px, py]) => `${px},${py}`).join(' ');
        pieces.push(`<polygon points="${ptStr}" fill="${escXml(stroke)}" stroke="none"${opacityAttr}/>`);
      }
      if (cmd.arrowStart) {
        const poly = arrowHeadPolygon(cmd.x1, cmd.y1, cmd.x2, cmd.y2, ARROW_HEAD_LEN, ARROW_HEAD_HALF_W);
        const ptStr = poly.map(([px, py]) => `${px},${py}`).join(' ');
        pieces.push(`<polygon points="${ptStr}" fill="${escXml(stroke)}" stroke="none"${opacityAttr}/>`);
      }
      return pieces.join('\n');
    }

    case 'text': {
      const anchorMap = { start: 'start', left: 'start', center: 'middle', middle: 'middle', end: 'end', right: 'end' };
      const alignKey = cmd.align || 'start';
      const anchor = Object.hasOwn(anchorMap, alignKey) ? anchorMap[alignKey] : 'start';
      const family = cmd.fontFamily || theme.style.fontFamily;
      const fs = round2(cmd.fontSize ?? 9.5);
      const fw = cmd.fontWeight ? ` font-weight="${escXml(cmd.fontWeight)}"` : '';
      const fst = cmd.fontStyle ? ` font-style="${escXml(cmd.fontStyle)}"` : '';
      const ls = cmd.letterSpacing ? ` letter-spacing="${round2(cmd.letterSpacing)}"` : '';
      const fill = cmd.fill || theme.ink;
      const inner = Array.isArray(cmd.runs) && cmd.runs.length > 0
        ? renderRunsTspan(cmd.runs, fs)
        : escXml(cmd.text);
      return `<text x="${round2(cmd.x)}" y="${round2(cmd.y)}" font-family="${escXml(family)}" font-size="${fs}" text-anchor="${anchor}" fill="${escXml(fill)}"${fw}${fst}${ls}${opacityAttr}>${inner}</text>`;
    }

    case 'math': {
      const asset = mathAssets?.[cmd.id];
      if (asset && asset.ok && asset.innerSvg) {
        const rawVb = Array.isArray(asset.viewBox) && asset.viewBox.length === 4 ? asset.viewBox.map(Number) : [0, 0, Number(asset.widthPt) || 100, Number(asset.heightPt) || 16];
        const vb = rawVb.every((v) => Number.isFinite(v)) && rawVb[2] > 0 && rawVb[3] > 0 ? rawVb : [0, 0, 100, 16];
        const rawW = vb[2];
        const rawH = vb[3];
        const scale = Math.min(1.25, cmd.w / Math.max(rawW, 1), cmd.h / Math.max(rawH, 1));
        const dispW = round2(rawW * scale);
        const dispH = round2(rawH * scale);
        let dx = cmd.x;
        if (cmd.align === 'center') dx = cmd.x + (cmd.w - dispW) / 2;
        else if (cmd.align === 'right' || cmd.align === 'end') dx = cmd.x + cmd.w - dispW;
        const dy = cmd.y + (cmd.h - dispH) / 2;
        const vbStr = vb.map((v) => round2(v)).join(' ');
        return `<g id="math-${escXml(cmd.id)}" data-tex="${escXml(cmd.tex)}"><svg x="${round2(dx)}" y="${round2(dy)}" width="${dispW}" height="${dispH}" viewBox="${vbStr}">${sanitizeSvgForRender(asset.innerSvg)}</svg></g>`;
      }
      const anchorMap = { start: 'start', left: 'start', center: 'middle', right: 'end', end: 'end' };
      const alignKey = cmd.align || 'left';
      const anchor = Object.hasOwn(anchorMap, alignKey) ? anchorMap[alignKey] : 'start';
      const tx = cmd.align === 'center' ? cmd.x + cmd.w / 2 : (cmd.align === 'right' || cmd.align === 'end') ? cmd.x + cmd.w : cmd.x;
      const ty = cmd.y + cmd.h / 2 + (cmd.fontSize || 10.5) * 0.32;
      const content = Array.isArray(cmd.runs) && cmd.runs.length > 0
        ? renderRunsTspan(cmd.runs, cmd.fontSize || 10.5)
        : escXml(runsToPlainUnicode(cmd.runs || []));
      return `<text id="math-${escXml(cmd.id)}" x="${round2(tx)}" y="${round2(ty)}" font-family="${escXml(theme.style.serifFont)}" font-size="${round2(cmd.fontSize || 10.5)}" text-anchor="${anchor}" fill="${escXml(cmd.color || theme.ink)}">${content}</text>`;
    }

    case 'image': {
      const safeSrc = assertSafeImageSrc(cmd.src, 'image.src');
      const clipAttr = cmd.rx ? ` clip-path="${defs.registerClipRect(cmd.x, cmd.y, cmd.w, cmd.h, cmd.rx)}"` : '';
      const preserve = cmd.preserveAspectRatio || 'xMidYMid meet';
      return `<image x="${round2(cmd.x)}" y="${round2(cmd.y)}" width="${round2(cmd.w)}" height="${round2(cmd.h)}" href="${escXml(safeSrc)}" preserveAspectRatio="${escXml(preserve)}"${clipAttr}${opacityAttr}/>`;
    }

    case 'procedural-image': {
      const asset = proceduralAssets?.[cmd.id];
      if (asset && asset.ok && asset.dataUri) {
        const clipAttr = cmd.rx ? ` clip-path="${defs.registerClipRect(cmd.x, cmd.y, cmd.w, cmd.h, cmd.rx)}"` : '';
        return `<image x="${round2(cmd.x)}" y="${round2(cmd.y)}" width="${round2(cmd.w)}" height="${round2(cmd.h)}" href="${escXml(asset.dataUri)}" preserveAspectRatio="none"${clipAttr}${opacityAttr}/>`;
      }
      // Graceful pure-vector fallback when Python/PIL is absent
      return (cmd.fallbackCommands || [])
        .map((fc, idx) => renderCommandSvg(fc, theme, mathAssets, proceduralAssets, defs, `${seedSalt}-fb${idx}`))
        .filter(Boolean)
        .join('\n');
    }

    default:
      return '';
  }
}

function trimPathCmdsEndpoints(pathCmds, shrinkStart, shrinkEnd) {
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

function renderEdgeSvg(edge, theme) {
  const pts = edge.points || [];
  if (pts.length < 2) return '';
  const roughness = theme.style.roughness || 0;
  const dashAttr = edge.dash ? ` stroke-dasharray="${escXml(edge.dash)}"` : '';
  const haloColor = edge.haloColor || theme.canvas;
  const shortenBase = arrowShortenBase(edge.strokeWidth);
  const lines = [];

  // Determine exact arrow tangent endpoints before shortening
  let endArrowPoly = null;
  let startArrowPoly = null;

  if (edge.pathCmds && edge.pathCmds.length >= 2 && roughness === 0) {
    const last = edge.pathCmds[edge.pathCmds.length - 1];
    const prev = edge.pathCmds[edge.pathCmds.length - 2];
    const first = edge.pathCmds[0];
    const second = edge.pathCmds[1];

    if (edge.arrowEnd) {
      const refX = last.op === 'C' ? last.x2 : last.op === 'Q' ? last.cx : prev.x;
      const refY = last.op === 'C' ? last.y2 : last.op === 'Q' ? last.cy : prev.y;
      endArrowPoly = arrowHeadPolygon(last.x, last.y, refX, refY, ARROW_HEAD_LEN, ARROW_HEAD_HALF_W);
    }
    if (edge.arrowStart) {
      const refX = second.op === 'C' ? second.x1 : second.op === 'Q' ? second.cx : second.x;
      const refY = second.op === 'C' ? second.y1 : second.op === 'Q' ? second.cy : second.y;
      startArrowPoly = arrowHeadPolygon(first.x, first.y, refX, refY, ARROW_HEAD_LEN, ARROW_HEAD_HALF_W);
    }

    const trimmed = trimPathCmdsEndpoints(edge.pathCmds, edge.arrowStart ? shortenBase : 0, edge.arrowEnd ? shortenBase : 0);
    const d = pathCmdsToSvgD(trimmed);
    if (edge.haloGap) {
      lines.push(`<path d="${d}" fill="none" stroke="${escXml(haloColor)}" stroke-width="${round2(edge.strokeWidth + 3.2)}" stroke-linecap="round" stroke-linejoin="round"/>`);
    }
    lines.push(`<path d="${d}" fill="none" stroke="${escXml(edge.stroke)}" stroke-width="${round2(edge.strokeWidth)}"${dashAttr} stroke-linecap="round" stroke-linejoin="round"/>`);
  } else {
    const adjusted = pts.map((p) => [p[0], p[1]]);
    const lastIdx = adjusted.length - 1;

    if (edge.arrowEnd) {
      const pPrev = adjusted[lastIdx - 1];
      const pTip = adjusted[lastIdx];
      endArrowPoly = arrowHeadPolygon(pTip[0], pTip[1], pPrev[0], pPrev[1], ARROW_HEAD_LEN, ARROW_HEAD_HALF_W);
      const len = Math.hypot(pTip[0] - pPrev[0], pTip[1] - pPrev[1]) || 1;
      const shrink = Math.min(shortenBase, len * 0.35);
      adjusted[lastIdx] = [
        round2(pTip[0] - ((pTip[0] - pPrev[0]) / len) * shrink),
        round2(pTip[1] - ((pTip[1] - pPrev[1]) / len) * shrink),
      ];
    }
    if (edge.arrowStart) {
      const pStart = adjusted[0];
      const pNext = adjusted[1];
      startArrowPoly = arrowHeadPolygon(pStart[0], pStart[1], pNext[0], pNext[1], ARROW_HEAD_LEN, ARROW_HEAD_HALF_W);
      const len = Math.hypot(pNext[0] - pStart[0], pNext[1] - pStart[1]) || 1;
      const shrink = Math.min(shortenBase, len * 0.35);
      adjusted[0] = [
        round2(pStart[0] + ((pNext[0] - pStart[0]) / len) * shrink),
        round2(pStart[1] + ((pNext[1] - pStart[1]) / len) * shrink),
      ];
    }

    if (roughness > 0) {
      const wobbled = [];
      for (let i = 0; i < adjusted.length - 1; i += 1) {
        const seg = wobbleLinePoints(
          adjusted[i][0],
          adjusted[i][1],
          adjusted[i + 1][0],
          adjusted[i + 1][1],
          hashString(`${edge.id}-${i}`),
          roughness * 0.85,
        );
        wobbled.push(...(i === 0 ? seg : seg.slice(1)));
      }
      const d = pointsToSvgPath(wobbled);
      if (edge.haloGap) {
        lines.push(`<path d="${d}" fill="none" stroke="${escXml(haloColor)}" stroke-width="${round2(edge.strokeWidth + 3.2)}" stroke-linecap="round" stroke-linejoin="round"/>`);
      }
      lines.push(`<path d="${d}" fill="none" stroke="${escXml(edge.stroke)}" stroke-width="${round2(edge.strokeWidth)}"${dashAttr} stroke-linecap="round" stroke-linejoin="round"/>`);
    } else {
      const ptStr = adjusted.map(([px, py]) => `${round2(px)},${round2(py)}`).join(' ');
      if (edge.haloGap) {
        lines.push(`<polyline points="${ptStr}" fill="none" stroke="${escXml(haloColor)}" stroke-width="${round2(edge.strokeWidth + 3.2)}" stroke-linecap="round" stroke-linejoin="round"/>`);
      }
      lines.push(`<polyline points="${ptStr}" fill="none" stroke="${escXml(edge.stroke)}" stroke-width="${round2(edge.strokeWidth)}"${dashAttr} stroke-linecap="round" stroke-linejoin="round"/>`);
    }
  }

  if (endArrowPoly) {
    const ptStr = endArrowPoly.map(([px, py]) => `${px},${py}`).join(' ');
    lines.push(`<polygon points="${ptStr}" fill="${escXml(edge.stroke)}" stroke="none"/>`);
  }
  if (startArrowPoly) {
    const ptStr = startArrowPoly.map(([px, py]) => `${px},${py}`).join(' ');
    lines.push(`<polygon points="${ptStr}" fill="${escXml(edge.stroke)}" stroke="none"/>`);
  }
  if (edge.label && edge.labelPos) {
    const pill = edge.labelPill;
    if (pill) {
      lines.push(
        `<rect x="${round2(pill.x)}" y="${round2(pill.y)}" width="${round2(pill.w)}" height="${round2(pill.h)}" rx="${round2(pill.rx)}" ry="${round2(pill.rx)}" fill="${escXml(pill.fill)}" stroke="${escXml(pill.stroke)}" stroke-width="${round2(pill.strokeWidth)}" opacity="${round2(clamp(pill.opacity, 0, 1, 1))}"/>`,
      );
      lines.push(
        `<text x="${round2(edge.labelPos.x)}" y="${round2(edge.labelPos.y)}" font-family="${escXml(theme.style.fontFamily)}" font-size="${round2(pill.fontSize)}" font-style="italic" text-anchor="middle" fill="${escXml(pill.textColor)}">${escXml(edge.label)}</text>`,
      );
    } else {
      lines.push(`<text x="${round2(edge.labelPos.x)}" y="${round2(edge.labelPos.y)}" font-family="${escXml(theme.style.fontFamily)}" font-size="8.8" font-style="italic" text-anchor="middle" fill="${escXml(theme.mutedInk)}">${escXml(edge.label)}</text>`);
    }
  }

  return `<g id="edge-${escXml(edge.id)}" data-from="${escXml(edge.from || '')}" data-to="${escXml(edge.to || '')}">\n    ${lines.join('\n    ')}\n  </g>`;
}

/**
 * Export Scene IR to clean, editable, publication-ready SVG string (v2).
 * Pass { forPdf: true } to emit zero SVG <filter> elements (pure vector elevation shadows),
 * guaranteeing Chromium --print-to-pdf preserves 100% vector text & paths.
 */
export function exportSvg(scene, options = {}) {
  const mathAssets = hydrateMathAssets(scene, options);
  const proceduralAssets = hydrateProceduralAssets(scene, options);
  const { width, height } = scene.canvas;
  const theme = scene.theme;
  const idSeed = JSON.stringify({
    title: scene.spec.title,
    w: width,
    h: height,
    canvas: theme.canvas,
    panels: scene.panels.map((p) => p.id),
    nodes: scene.nodes.map((n) => [n.id, n.box.x, n.box.y]),
    edges: scene.edges.map((e) => [e.id, e.from, e.to]),
  });
  const idPrefix = `ff${hashString(idSeed).toString(16).padStart(8, '0').slice(0, 6)}-`;
  const defs = createDefsCollector(Boolean(options.forPdf), idPrefix);

  const panelGroups = scene.panels
    .map((p, pi) => {
      const body = p.commands
        .map((c, ci) => renderCommandSvg(c, theme, mathAssets, proceduralAssets, defs, `panel-${pi}-${ci}`))
        .filter(Boolean)
        .join('\n    ');
      return `  <g id="panel-${escXml(p.id)}">\n    ${body}\n  </g>`;
    })
    .join('\n');

  const nodeGroups = scene.nodes
    .map((n, ni) => {
      const body = n.commands
        .map((c, ci) => renderCommandSvg(c, theme, mathAssets, proceduralAssets, defs, `node-${ni}-${ci}`))
        .filter(Boolean)
        .join('\n    ');
      return `  <g id="node-${escXml(n.id)}" data-kind="${escXml(n.kind)}" data-role="${escXml(n.role)}">\n    ${body}\n  </g>`;
    })
    .join('\n');

  const edgeGroups = scene.edges.map((e) => `  ${renderEdgeSvg(e, theme)}`).join('\n');

  const footerSvg = scene.footerCommands
    .map((c, i) => `    ${renderCommandSvg(c, theme, mathAssets, proceduralAssets, defs, `footer-${i}`)}`)
    .filter(Boolean)
    .join('\n');
  const legendSvg = scene.legendCommands
    .map((c, i) => `    ${renderCommandSvg(c, theme, mathAssets, proceduralAssets, defs, `legend-${i}`)}`)
    .filter(Boolean)
    .join('\n');
  const annSvg = scene.annotationCommands
    .map((c, i) => `    ${renderCommandSvg(c, theme, mathAssets, proceduralAssets, defs, `ann-${i}`)}`)
    .filter(Boolean)
    .join('\n');

  const defsXml = defs.buildDefsXml();
  const bodyAll = `${defsXml}${panelGroups}${edgeGroups}${nodeGroups}${annSvg}${footerSvg}${legendSvg}`;
  const xlinkAttr = /\bxlink:/.test(bodyAll) ? ' xmlns:xlink="http://www.w3.org/1999/xlink"' : '';

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg"${xlinkAttr} width="${round2(width)}pt" height="${round2(height)}pt" viewBox="0 0 ${round2(width)} ${round2(height)}" role="img" aria-label="${escXml(scene.spec.title)}">
  <title>${escXml(scene.spec.title)}</title>
  <desc>${escXml(scene.spec.thesis || scene.spec.title)}</desc>
${defsXml}  <rect id="canvas-bg" x="0" y="0" width="${round2(width)}" height="${round2(height)}" fill="${escXml(theme.canvas)}"/>
  <g id="layer-panels">
${panelGroups}
  </g>
  <g id="layer-edges">
${edgeGroups}
  </g>
  <g id="layer-nodes">
${nodeGroups}
  </g>
  <g id="layer-annotations">
${annSvg}
  </g>
  <g id="layer-footer">
${footerSvg}
  </g>
  <g id="layer-legend">
${legendSvg}
  </g>
</svg>
`;
}

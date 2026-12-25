import {
  arrowHeadPolygon,
  assertSafeImageSrc,
  clamp,
  escXml,
  hashString,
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

function renderRunsTspan(runs, baseFontSize) {
  return runs
    .map((r) => {
      const attrs = [];
      if (r.italic) attrs.push('font-style="italic"');
      if (r.bold) attrs.push('font-weight="bold"');
      if (r.sub) {
        attrs.push(`font-size="${round2(baseFontSize * 0.72)}"`);
        attrs.push('baseline-shift="sub"');
      } else if (r.sup) {
        attrs.push(`font-size="${round2(baseFontSize * 0.72)}"`);
        attrs.push('baseline-shift="super"');
      }
      return `<tspan${attrs.length ? ' ' + attrs.join(' ') : ''}>${escXml(r.text)}</tspan>`;
    })
    .join('');
}

function renderCommandSvg(cmd, theme, mathAssets, seedSalt) {
  const roughness = theme.style.roughness || 0;
  const safeOpacity = cmd.opacity !== undefined ? clamp(cmd.opacity, 0, 1, 1) : 1;
  const opacityAttr = safeOpacity < 1 ? ` opacity="${round2(safeOpacity)}"` : '';
  const dashAttr = cmd.dash ? ` stroke-dasharray="${escXml(cmd.dash)}"` : '';

  switch (cmd.type) {
    case 'rect': {
      const fill = cmd.fill || 'none';
      const stroke = cmd.stroke || 'none';
      const sw = cmd.strokeWidth ?? theme.style.strokeWidth;
      if (roughness > 0 && stroke !== 'none' && (!cmd.rx || cmd.rx <= 2)) {
        const { x, y, w, h } = cmd;
        const p1 = wobbleLinePoints(x, y, x + w, y, hashString(`${seedSalt}-t`), roughness);
        const p2 = wobbleLinePoints(x + w, y, x + w, y + h, hashString(`${seedSalt}-r`), roughness);
        const p3 = wobbleLinePoints(x + w, y + h, x, y + h, hashString(`${seedSalt}-b`), roughness);
        const p4 = wobbleLinePoints(x, y + h, x, y, hashString(`${seedSalt}-l`), roughness);
        const d = pointsToSvgPath([...p1, ...p2.slice(1), ...p3.slice(1), ...p4.slice(1)], true);
        return `<path d="${d}" fill="${escXml(fill)}" stroke="${escXml(stroke)}" stroke-width="${round2(sw)}"${dashAttr}${opacityAttr} stroke-linejoin="round"/>`;
      }
      const rxAttr = cmd.rx ? ` rx="${round2(cmd.rx)}" ry="${round2(cmd.rx)}"` : '';
      return `<rect x="${round2(cmd.x)}" y="${round2(cmd.y)}" width="${round2(cmd.w)}" height="${round2(cmd.h)}"${rxAttr} fill="${escXml(fill)}" stroke="${escXml(stroke)}" stroke-width="${round2(sw)}"${dashAttr}${opacityAttr}/>`;
    }

    case 'polygon': {
      const fill = cmd.fill || 'none';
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
      return `<polygon points="${ptStr}" fill="${escXml(fill)}" stroke="${escXml(stroke)}" stroke-width="${round2(sw)}"${dashAttr}${opacityAttr} stroke-linejoin="round"/>`;
    }

    case 'ellipse': {
      const fill = cmd.fill || 'none';
      const stroke = cmd.stroke || 'none';
      const sw = cmd.strokeWidth ?? theme.style.strokeWidth;
      return `<ellipse cx="${round2(cmd.cx)}" cy="${round2(cmd.cy)}" rx="${round2(cmd.rx)}" ry="${round2(cmd.ry)}" fill="${escXml(fill)}" stroke="${escXml(stroke)}" stroke-width="${round2(sw)}"${dashAttr}${opacityAttr}/>`;
    }

    case 'polyline': {
      const fill = cmd.fill || 'none';
      const stroke = cmd.stroke || theme.ink;
      const sw = cmd.strokeWidth ?? theme.style.strokeWidth;
      const pts = cmd.points || [];
      const ptStr = pts.map(([px, py]) => `${round2(px)},${round2(py)}`).join(' ');
      return `<polyline points="${ptStr}" fill="${escXml(fill)}" stroke="${escXml(stroke)}" stroke-width="${round2(sw)}"${dashAttr}${opacityAttr} stroke-linecap="round" stroke-linejoin="round"/>`;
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
        const shorten = Math.min(5.5, len * 0.25);
        endX = cmd.x2 - ((cmd.x2 - cmd.x1) / len) * shorten;
        endY = cmd.y2 - ((cmd.y2 - cmd.y1) / len) * shorten;
      }
      if (cmd.arrowStart) {
        const len = Math.hypot(cmd.x2 - cmd.x1, cmd.y2 - cmd.y1) || 1;
        const shorten = Math.min(5.5, len * 0.25);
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
        const poly = arrowHeadPolygon(cmd.x2, cmd.y2, cmd.x1, cmd.y1, 7.2, 3.0);
        const ptStr = poly.map(([px, py]) => `${px},${py}`).join(' ');
        pieces.push(`<polygon points="${ptStr}" fill="${escXml(stroke)}" stroke="none"${opacityAttr}/>`);
      }
      if (cmd.arrowStart) {
        const poly = arrowHeadPolygon(cmd.x1, cmd.y1, cmd.x2, cmd.y2, 7.2, 3.0);
        const ptStr = poly.map(([px, py]) => `${px},${py}`).join(' ');
        pieces.push(`<polygon points="${ptStr}" fill="${escXml(stroke)}" stroke="none"${opacityAttr}/>`);
      }
      return pieces.join('\n');
    }

    case 'text': {
      const anchorMap = { start: 'start', left: 'start', center: 'middle', middle: 'middle', end: 'end', right: 'end' };
      const anchor = anchorMap[cmd.align || 'start'] || 'start';
      const family = cmd.fontFamily || theme.style.fontFamily;
      const fs = round2(cmd.fontSize ?? 9.5);
      const fw = cmd.fontWeight ? ` font-weight="${escXml(cmd.fontWeight)}"` : '';
      const fst = cmd.fontStyle ? ` font-style="${escXml(cmd.fontStyle)}"` : '';
      const fill = cmd.fill || theme.ink;
      return `<text x="${round2(cmd.x)}" y="${round2(cmd.y)}" font-family="${escXml(family)}" font-size="${fs}" text-anchor="${anchor}" fill="${escXml(fill)}"${fw}${fst}${opacityAttr}>${escXml(cmd.text)}</text>`;
    }

    case 'math': {
      const asset = mathAssets?.[cmd.id];
      if (asset && asset.ok && asset.innerSvg) {
        const rawVb = Array.isArray(asset.viewBox) && asset.viewBox.length === 4 ? asset.viewBox.map(Number) : [0, 0, Number(asset.widthPt) || 100, Number(asset.heightPt) || 16];
        const vb = rawVb.every((v) => Number.isFinite(v)) && rawVb[2] > 0 && rawVb[3] > 0 ? rawVb : [0, 0, 100, 16];
        const rawW = vb[2];
        const rawH = vb[3];
        // Fit within target box cleanly while preserving crisp publication legibility
        const scale = Math.min(1.22, cmd.w / Math.max(rawW, 1), cmd.h / Math.max(rawH, 1));
        const dispW = round2(rawW * scale);
        const dispH = round2(rawH * scale);
        let dx = cmd.x;
        if (cmd.align === 'center') dx = cmd.x + (cmd.w - dispW) / 2;
        else if (cmd.align === 'right' || cmd.align === 'end') dx = cmd.x + cmd.w - dispW;
        const dy = cmd.y + (cmd.h - dispH) / 2;
        return `<g id="math-${escXml(cmd.id)}" data-tex="${escXml(cmd.tex)}"><svg x="${round2(dx)}" y="${round2(dy)}" width="${dispW}" height="${dispH}" viewBox="${vb.join(' ')}">${sanitizeSvgForRender(asset.innerSvg)}</svg></g>`;
      }
      // Clean Unicode + structured sub/sup tspan fallback (zero raw ASCII/LaTeX code leak)
      const anchorMap = { start: 'start', left: 'start', center: 'middle', right: 'end', end: 'end' };
      const anchor = anchorMap[cmd.align || 'left'] || 'start';
      const tx = cmd.align === 'center' ? cmd.x + cmd.w / 2 : (cmd.align === 'right' || cmd.align === 'end') ? cmd.x + cmd.w : cmd.x;
      const ty = cmd.y + cmd.h / 2 + (cmd.fontSize || 10.5) * 0.32;
      const content = Array.isArray(cmd.runs) && cmd.runs.length > 0
        ? renderRunsTspan(cmd.runs, cmd.fontSize || 10.5)
        : escXml(runsToPlainUnicode(cmd.runs || []));
      return `<text id="math-${escXml(cmd.id)}" x="${round2(tx)}" y="${round2(ty)}" font-family="${escXml(theme.style.serifFont)}" font-size="${round2(cmd.fontSize || 10.5)}" text-anchor="${anchor}" fill="${escXml(cmd.color || theme.ink)}">${content}</text>`;
    }

    case 'image': {
      const safeSrc = assertSafeImageSrc(cmd.src, 'image.src');
      return `<image x="${round2(cmd.x)}" y="${round2(cmd.y)}" width="${round2(cmd.w)}" height="${round2(cmd.h)}" href="${escXml(safeSrc)}" preserveAspectRatio="xMidYMid meet"/>`;
    }

    default:
      return '';
  }
}

function renderEdgeSvg(edge, theme) {
  const pts = edge.points || [];
  if (pts.length < 2) return '';
  const roughness = theme.style.roughness || 0;
  const dashAttr = edge.dash ? ` stroke-dasharray="${escXml(edge.dash)}"` : '';
  const lines = [];

  // Shorten last segment slightly so line cap does not poke past arrow tip
  const adjusted = pts.map((p) => [p[0], p[1]]);
  const lastIdx = adjusted.length - 1;
  let endArrowPoly = null;
  let startArrowPoly = null;

  if (edge.arrowEnd) {
    const pPrev = adjusted[lastIdx - 1];
    const pTip = adjusted[lastIdx];
    endArrowPoly = arrowHeadPolygon(pTip[0], pTip[1], pPrev[0], pPrev[1], 7.4, 3.1);
    const len = Math.hypot(pTip[0] - pPrev[0], pTip[1] - pPrev[1]) || 1;
    const shrink = Math.min(5.5, len * 0.35);
    adjusted[lastIdx] = [
      round2(pTip[0] - ((pTip[0] - pPrev[0]) / len) * shrink),
      round2(pTip[1] - ((pTip[1] - pPrev[1]) / len) * shrink),
    ];
  }
  if (edge.arrowStart) {
    const pStart = adjusted[0];
    const pNext = adjusted[1];
    startArrowPoly = arrowHeadPolygon(pStart[0], pStart[1], pNext[0], pNext[1], 7.4, 3.1);
    const len = Math.hypot(pNext[0] - pStart[0], pNext[1] - pStart[1]) || 1;
    const shrink = Math.min(5.5, len * 0.35);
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
    lines.push(`<path d="${pointsToSvgPath(wobbled)}" fill="none" stroke="${escXml(edge.stroke)}" stroke-width="${round2(edge.strokeWidth)}"${dashAttr} stroke-linecap="round" stroke-linejoin="round"/>`);
  } else {
    const ptStr = adjusted.map(([px, py]) => `${round2(px)},${round2(py)}`).join(' ');
    lines.push(`<polyline points="${ptStr}" fill="none" stroke="${escXml(edge.stroke)}" stroke-width="${round2(edge.strokeWidth)}"${dashAttr} stroke-linecap="round" stroke-linejoin="round"/>`);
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
    lines.push(`<text x="${round2(edge.labelPos.x)}" y="${round2(edge.labelPos.y)}" font-family="${escXml(theme.style.fontFamily)}" font-size="8.2" text-anchor="middle" fill="${escXml(theme.mutedInk)}">${escXml(edge.label)}</text>`);
  }

  return `<g id="edge-${escXml(edge.id)}" data-from="${escXml(edge.from || '')}" data-to="${escXml(edge.to || '')}">\n    ${lines.join('\n    ')}\n  </g>`;
}

/**
 * Export Scene IR to clean, editable, publication-ready SVG string.
 */
export function exportSvg(scene, options = {}) {
  const mathAssets = hydrateMathAssets(scene, options);
  const { width, height } = scene.canvas;
  const theme = scene.theme;

  const panelGroups = scene.panels
    .map((p, pi) => {
      const body = p.commands
        .map((c, ci) => renderCommandSvg(c, theme, mathAssets, `panel-${pi}-${ci}`))
        .join('\n    ');
      return `  <g id="panel-${escXml(p.id)}">\n    ${body}\n  </g>`;
    })
    .join('\n');

  const nodeGroups = scene.nodes
    .map((n, ni) => {
      const body = n.commands
        .map((c, ci) => renderCommandSvg(c, theme, mathAssets, `node-${ni}-${ci}`))
        .join('\n    ');
      return `  <g id="node-${escXml(n.id)}" data-kind="${escXml(n.kind)}" data-role="${escXml(n.role)}">\n    ${body}\n  </g>`;
    })
    .join('\n');

  const edgeGroups = scene.edges.map((e) => `  ${renderEdgeSvg(e, theme)}`).join('\n');

  const footerSvg = scene.footerCommands
    .map((c, i) => `    ${renderCommandSvg(c, theme, mathAssets, `footer-${i}`)}`)
    .join('\n');
  const legendSvg = scene.legendCommands
    .map((c, i) => `    ${renderCommandSvg(c, theme, mathAssets, `legend-${i}`)}`)
    .join('\n');
  const annSvg = scene.annotationCommands
    .map((c, i) => `    ${renderCommandSvg(c, theme, mathAssets, `ann-${i}`)}`)
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${round2(width)}pt" height="${round2(height)}pt" viewBox="0 0 ${round2(width)} ${round2(height)}" role="img" aria-label="${escXml(scene.spec.title)}">
  <title>${escXml(scene.spec.title)}</title>
  <desc>${escXml(scene.spec.thesis || scene.spec.title)}</desc>
  <rect id="canvas-bg" x="0" y="0" width="${round2(width)}" height="${round2(height)}" fill="${escXml(theme.canvas)}"/>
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

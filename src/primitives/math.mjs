import {
  catmullRomToBezierCmds,
  clamp,
  round2,
  shadeHex,
} from '../core/util.mjs';

/**
 * 1. `vector-projection`: Exact CVPR / RedNote publication-grade naked orthogonal projection geometry
 *    with circular unit-sphere arc, right-angle square, steel-blue g-hat, black f_cat, crimson r & r_perp.
 */
export function renderVectorProjection(node, theme) {
  const { x, y, w, h } = node;
  const props = node.props || {};
  const pRamp = theme.resolveRamp(props.primaryRole || 'primary', 'primary');
  const sRamp = theme.resolveRamp(props.secondaryRole || 'secondary', 'secondary');
  const topH = node.label ? 15 : 0;
  const botH = node.sublabel ? 14 : 0;
  const padX = Math.min(6, Math.max(2, w * 0.06));
  const plotX = x + padX;
  const plotY = y + topH + 2;
  const plotW = Math.max(12, w - padX * 2);
  const plotH = Math.max(16, h - topH - botH - 4);

  // Origin bottom-left with guaranteed vertical clearance for unit-sphere arc & r_hat_perp inside plotH
  const ox = plotX + plotW * 0.14;
  const oy = plotY + plotH * 0.67;
  const gAngle = -1.14; // ~ -65 deg steep up-right
  const maxRTop = Math.max(1, (oy - (plotY + Math.min(12, plotH * 0.18))) / Math.sin(-gAngle));
  const maxRBot = Math.max(1, (plotY + plotH - Math.min(12, plotH * 0.18) - oy) / Math.max(0.25, Math.sin(0.43)));
  const rightLimit = plotX + Math.min(plotW * 0.84, Math.max(ox - plotX + 4, plotW - 14));
  const maxRRight = Math.max(1, (rightLimit - ox) / 1.08);
  const fittedR = Math.min(maxRTop, maxRBot, maxRRight);
  const gLen = clamp(fittedR, 8, 170, Math.max(8, fittedR));

  const gx = ox + Math.cos(gAngle) * gLen;
  const gy = oy + Math.sin(gAngle) * gLen;
  const rAngle = -0.22; // ~ -12.5 deg slightly upward-right (exact Frame 00:30 geometry)
  const rLen = gLen * 1.06;
  const rx = ox + Math.cos(rAngle) * rLen;
  const ry = oy + Math.sin(rAngle) * rLen;

  // Exact projection of r onto g-hat
  const vx = gx - ox;
  const vy = gy - oy;
  const ux = vx / gLen;
  const uy = vy / gLen;
  const t = ((rx - ox) * vx + (ry - oy) * vy) / (gLen * gLen);
  const px = ox + t * vx;
  const py = oy + t * vy;

  // Orthogonal direction unit vector (from p toward r)
  const perpX = rx - px;
  const perpY = ry - py;
  const pLen = Math.hypot(perpX, perpY) || 1;
  const qx = perpX / pLen;
  const qy = perpY / pLen;

  // Unit-length orthogonal vector r-hat_perp starting from origin (exact unit-sphere radius = gLen!)
  const unitPerpX = ox + qx * gLen;
  const unitPerpY = oy + qy * gLen;

  // Fused vector f* = norm(g-hat + alpha * r-hat_perp)
  const alpha = clamp(Number(props.alpha ?? 0.25), 0.12, 0.55, 0.25);
  const tipX = gx + qx * gLen * alpha;
  const tipY = gy + qy * gLen * alpha;
  const fLen = Math.hypot(tipX - ox, tipY - oy) || 1;
  const fx = ox + ((tipX - ox) / fLen) * gLen;
  const fy = oy + ((tipY - oy) / fLen) * gLen;

  const sq = clamp(gLen * 0.09, 2.5, 6.2, 6.2);
  const commands = [];

  if (node.label) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + 11),
      text: node.label,
      fontSize: 9.8,
      fontWeight: 'bold',
      align: 'center',
      fill: theme.ink,
    });
  }

  // Optional card only when explicitly requested
  if (props.card === true) {
    commands.push({
      type: 'rect',
      x: round2(plotX),
      y: round2(plotY),
      w: round2(plotW),
      h: round2(plotH),
      rx: 4,
      fill: '#FFFFFF',
      stroke: theme.hairline,
      strokeWidth: 0.7,
    });
  }

  // Delicate circular unit-sphere arc sweeping from g-hat tip to unit r-hat_perp tip!
  const aStart = Math.atan2(gy - oy, gx - ox);
  const aEnd = Math.atan2(unitPerpY - oy, unitPerpX - ox);
  const arcPts = [];
  const arcSteps = 22;
  for (let i = 0; i <= arcSteps; i += 1) {
    const a = aStart + ((aEnd - aStart) * i) / arcSteps;
    arcPts.push([round2(ox + Math.cos(a) * gLen), round2(oy + Math.sin(a) * gLen)]);
  }
  commands.push({
    type: 'path',
    cmds: catmullRomToBezierCmds(arcPts, false, 0.5),
    fill: 'none',
    stroke: '#CBD5E1',
    strokeWidth: 0.85,
  });

  // Projection dotted drop r_perp from (px, py) to r
  commands.push({
    type: 'line',
    x1: round2(px),
    y1: round2(py),
    x2: round2(rx),
    y2: round2(ry),
    stroke: sRamp.strong,
    strokeWidth: 1.05,
    dash: '3,2.2',
  });

  // Right-angle square marker at (px, py)
  commands.push({
    type: 'polyline',
    points: [
      [round2(px + ux * sq), round2(py + uy * sq)],
      [round2(px + ux * sq + qx * sq), round2(py + uy * sq + qy * sq)],
      [round2(px + qx * sq), round2(py + qy * sq)],
    ],
    fill: 'none',
    stroke: theme.mutedInk,
    strokeWidth: 0.75,
  });

  // Unit orthogonal vector r-hat_perp from origin along perpendicular axis (subtle thin red)
  if (props.showUnitPerp !== false) {
    commands.push({
      type: 'line',
      x1: round2(ox),
      y1: round2(oy),
      x2: round2(unitPerpX),
      y2: round2(unitPerpY),
      stroke: sRamp.strong,
      strokeWidth: 0.9,
      opacity: 0.72,
      arrowEnd: true,
    });
    commands.push({
      type: 'text',
      x: round2(unitPerpX + 5),
      y: round2(unitPerpY + 3),
      text: props.vecUnitPerp || 'r\u0302\u22a5',
      runs: props.vecUnitPerp ? undefined : [
        { text: 'r\u0302', italic: true },
        { text: '\u22a5', sub: true },
      ],
      fontSize: 9.6,
      fontFamily: theme.style.serifFont,
      fontStyle: 'italic',
      align: 'start',
      fill: sRamp.strong,
    });
  }

  // Main vector g-hat (deep architectural steel blue)
  commands.push({
    type: 'line',
    x1: round2(ox),
    y1: round2(oy),
    x2: round2(gx),
    y2: round2(gy),
    stroke: pRamp.strong,
    strokeWidth: 1.75,
    arrowEnd: true,
  });

  // Secondary vector r (authoritative crimson)
  commands.push({
    type: 'line',
    x1: round2(ox),
    y1: round2(oy),
    x2: round2(rx),
    y2: round2(ry),
    stroke: sRamp.strong,
    strokeWidth: 1.65,
    arrowEnd: true,
  });

  // Small alpha * r-hat_perp residual addition vector at tip of g-hat -> tip of f_cat
  commands.push({
    type: 'line',
    x1: round2(gx),
    y1: round2(gy),
    x2: round2(fx),
    y2: round2(fy),
    stroke: sRamp.strong,
    strokeWidth: 1.25,
    arrowEnd: true,
  });

  // Fused vector f_cat (crisp print black)
  commands.push({
    type: 'line',
    x1: round2(ox),
    y1: round2(oy),
    x2: round2(fx),
    y2: round2(fy),
    stroke: theme.ink,
    strokeWidth: 1.85,
    arrowEnd: true,
  });

  // Origin dot
  commands.push({
    type: 'ellipse',
    cx: round2(ox),
    cy: round2(oy),
    rx: 2.3,
    ry: 2.3,
    fill: theme.ink,
    stroke: 'none',
  });

  // Crisp academic serif-italic math annotations
  commands.push({
    type: 'text',
    x: round2(gx - 6),
    y: round2(gy - 1),
    text: props.vecG || 'g\u0302',
    fontSize: 10.5,
    fontFamily: theme.style.serifFont,
    fontStyle: 'italic',
    fontWeight: 'bold',
    align: 'end',
    fill: pRamp.ink,
  });
  commands.push({
    type: 'text',
    x: round2((gx + fx) / 2 + 5),
    y: round2(Math.min(gy, fy) - 4),
    text: props.vecAlpha || '\u03b1 r\u0302\u22a5',
    runs: props.vecAlpha ? undefined : [
      { text: '\u03b1 r\u0302', italic: true },
      { text: '\u22a5', sub: true },
    ],
    fontSize: 9.5,
    fontFamily: theme.style.serifFont,
    fontStyle: 'italic',
    align: 'start',
    fill: sRamp.strong,
  });
  commands.push({
    type: 'text',
    x: round2(fx + 6),
    y: round2(fy + 5),
    text: props.vecFused || 'f*',
    runs: props.vecFused ? undefined : [
      { text: 'f', italic: true, bold: true },
      { text: '*', sup: true, bold: true },
    ],
    fontSize: 10.5,
    fontFamily: theme.style.serifFont,
    fontStyle: 'italic',
    fontWeight: 'bold',
    align: 'start',
    fill: theme.ink,
  });
  commands.push({
    type: 'text',
    x: round2(rx + 6),
    y: round2(ry + 3),
    text: props.vecR || 'r',
    fontSize: 10.6,
    fontFamily: theme.style.serifFont,
    fontStyle: 'italic',
    fontWeight: 'bold',
    align: 'start',
    fill: sRamp.ink,
  });
  commands.push({
    type: 'text',
    x: round2((px + rx) / 2 + 4),
    y: round2((py + ry) / 2 - 4),
    text: props.vecPerp || 'r\u22a5',
    runs: props.vecPerp ? undefined : [
      { text: 'r', italic: true },
      { text: '\u22a5', sub: true },
    ],
    fontSize: 9.8,
    fontFamily: theme.style.serifFont,
    fontStyle: 'italic',
    align: 'start',
    fill: sRamp.strong,
  });

  if (node.sublabel) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + h - 1.5),
      text: node.sublabel,
      fontSize: 8.6,
      fontStyle: 'italic',
      align: 'center',
      fill: theme.mutedInk,
    });
  }
  return { commands, isPlainBox: false };
}

/**
 * 2. `low-rank-factor`: Clean architectural W = W0 + B · A factorization (zero shadows).
 */
export function renderLowRankFactor(node, theme) {
  const { x, y, w, h } = node;
  const props = node.props || {};
  const fRamp = theme.resolveRamp('frozen', 'frozen');
  const sRamp = theme.resolveRamp(node.role, 'secondary');
  const topH = node.label ? 15 : 0;
  const botH = node.sublabel ? 14 : 0;
  const bodyY = y + topH + 4;
  const bodyH = Math.max(14, h - topH - botH - 8);
  const padX = Math.min(4, Math.max(1, w * 0.04));
  const usableW = Math.max(18, w - padX * 2);
  const isNarrow = usableW < 100;
  const plusGap = isNarrow ? clamp(usableW * 0.14, 8, 20, 14) : 20;
  const dotGap = isNarrow ? clamp(usableW * 0.10, 6, 14, 10) : 14;
  const sqSide = Math.max(8, Math.min(bodyH * 0.9, usableW * 0.28));
  const rankMin = isNarrow ? Math.min(8, Math.max(4, usableW * 0.10)) : 8;
  const rankW = clamp(sqSide * 0.26, rankMin, 14, 10);
  const midY = bodyY + bodyH / 2;

  const maxAw = Math.max(6, usableW - sqSide - rankW - plusGap - dotGap);
  const aw = Math.min(Math.max(isNarrow ? 6 : 22, sqSide * 1.15), maxAw);
  const totalW = sqSide + plusGap + rankW + dotGap + aw;
  const leftX = x + (w - totalW) / 2;

  const commands = [];
  if (node.label) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + 11),
      text: node.label,
      fontSize: 9.8,
      fontWeight: 'bold',
      align: 'center',
      fill: theme.ink,
    });
  }

  // Frozen base matrix W0 with subtle technical hatching corner line
  commands.push({
    type: 'rect',
    x: round2(leftX),
    y: round2(midY - sqSide / 2),
    w: round2(sqSide),
    h: round2(sqSide),
    rx: 2,
    fill: fRamp.fill,
    stroke: fRamp.border,
    strokeWidth: 0.85,
  });
  commands.push({
    type: 'text',
    x: round2(leftX + sqSide / 2),
    y: round2(midY + 3.5),
    text: props.baseLabel || 'W\u2080',
    fontSize: 10.0,
    fontFamily: theme.style.serifFont,
    fontStyle: 'italic',
    fontWeight: 'bold',
    align: 'center',
    fill: fRamp.ink,
  });

  const plusX = leftX + sqSide + plusGap / 2;
  commands.push({
    type: 'text',
    x: round2(plusX),
    y: round2(midY + 4),
    text: '+',
    fontSize: isNarrow ? 9.5 : 12,
    fontWeight: 'bold',
    align: 'center',
    fill: theme.ink,
  });

  const bx = leftX + sqSide + plusGap;
  commands.push({
    type: 'rect',
    x: round2(bx),
    y: round2(midY - sqSide / 2),
    w: round2(rankW),
    h: round2(sqSide),
    rx: 1.5,
    fill: sRamp.fill,
    stroke: sRamp.border,
    strokeWidth: 0.85,
  });
  commands.push({
    type: 'text',
    x: round2(bx + rankW / 2),
    y: round2(midY + 3.2),
    text: props.leftFactor || 'B',
    fontSize: 9.0,
    fontFamily: theme.style.serifFont,
    fontStyle: 'italic',
    fontWeight: 'bold',
    align: 'center',
    fill: sRamp.ink,
  });

  const dotX = bx + rankW + dotGap / 2;
  commands.push({
    type: 'text',
    x: round2(dotX),
    y: round2(midY + 3.5),
    text: '\u00b7',
    fontSize: isNarrow ? 10.0 : 12.5,
    fontWeight: 'bold',
    align: 'center',
    fill: theme.ink,
  });

  const ax = bx + rankW + dotGap;
  commands.push({
    type: 'rect',
    x: round2(ax),
    y: round2(midY - rankW / 2),
    w: round2(aw),
    h: round2(rankW),
    rx: 1.5,
    fill: sRamp.fill,
    stroke: sRamp.border,
    strokeWidth: 0.85,
  });
  commands.push({
    type: 'text',
    x: round2(ax + aw / 2),
    y: round2(midY + 3.2),
    text: props.rightFactor || 'A',
    fontSize: 9.0,
    fontFamily: theme.style.serifFont,
    fontStyle: 'italic',
    fontWeight: 'bold',
    align: 'center',
    fill: sRamp.ink,
  });

  if (node.sublabel) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + h - 1.5),
      text: node.sublabel,
      fontSize: 8.6,
      fontStyle: 'italic',
      align: 'center',
      fill: theme.mutedInk,
    });
  }
  return { commands, isPlainBox: false };
}

/**
 * 3. `latent-contrast`: Crisp 3D-equator hypersphere contrastive geometry (pure white paper).
 */
export function renderLatentContrast(node, theme) {
  const { x, y, w, h } = node;
  const pRamp = theme.resolveRamp('primary', 'primary');
  const sRamp = theme.resolveRamp('secondary', 'secondary');
  const topH = node.label ? 15 : 0;
  const botH = node.sublabel ? 14 : 0;
  const cx = x + w / 2;
  const cy = y + topH + (h - topH - botH) / 2;
  const rx = Math.max(24, (w - 16) * 0.45);
  const ry = Math.max(20, (h - topH - botH - 6) * 0.44);

  const anchor = [cx - rx * 0.1, cy + ry * 0.02];
  const pos1 = [cx - rx * 0.56, cy - ry * 0.44];
  const pos2 = [cx + rx * 0.12, cy - ry * 0.56];
  const neg1 = [cx + rx * 0.62, cy + ry * 0.44];
  const neg2 = [cx - rx * 0.56, cy + ry * 0.52];

  const commands = [];
  if (node.label) {
    commands.push({
      type: 'text',
      x: round2(cx),
      y: round2(y + 11),
      text: node.label,
      fontSize: 9.8,
      fontWeight: 'bold',
      align: 'center',
      fill: theme.ink,
    });
  }

  commands.push({
    type: 'ellipse',
    cx: round2(cx),
    cy: round2(cy),
    rx: round2(rx),
    ry: round2(ry),
    fill: pRamp.wash,
    stroke: shadeHex(pRamp.border, 0.35),
    strokeWidth: 0.85,
  });
  commands.push({
    type: 'ellipse',
    cx: round2(cx),
    cy: round2(cy),
    rx: round2(rx * 0.96),
    ry: round2(ry * 0.28),
    fill: 'none',
    stroke: shadeHex(pRamp.border, 0.45),
    strokeWidth: 0.65,
    dash: '3,2.5',
  });

  for (const p of [pos1, pos2]) {
    commands.push({
      type: 'line',
      x1: round2(p[0]),
      y1: round2(p[1]),
      x2: round2(anchor[0] + (p[0] - anchor[0]) * 0.26),
      y2: round2(anchor[1] + (p[1] - anchor[1]) * 0.26),
      stroke: pRamp.strong,
      strokeWidth: 1.15,
      arrowEnd: true,
    });
    commands.push({
      type: 'ellipse',
      cx: round2(p[0]),
      cy: round2(p[1]),
      rx: 3.6,
      ry: 3.6,
      fill: pRamp.fill,
      stroke: pRamp.strong,
      strokeWidth: 1.0,
    });
  }

  for (const n of [neg1, neg2]) {
    commands.push({
      type: 'line',
      x1: round2(anchor[0] + (n[0] - anchor[0]) * 0.26),
      y1: round2(anchor[1] + (n[1] - anchor[1]) * 0.26),
      x2: round2(n[0]),
      y2: round2(n[1]),
      stroke: sRamp.strong,
      strokeWidth: 1.05,
      dash: '3,2',
      arrowEnd: true,
    });
    commands.push({
      type: 'ellipse',
      cx: round2(n[0]),
      cy: round2(n[1]),
      rx: 3.6,
      ry: 3.6,
      fill: sRamp.fill,
      stroke: sRamp.strong,
      strokeWidth: 1.0,
    });
  }

  commands.push({
    type: 'ellipse',
    cx: round2(anchor[0]),
    cy: round2(anchor[1]),
    rx: 4.5,
    ry: 4.5,
    fill: pRamp.strong,
    stroke: '#FFFFFF',
    strokeWidth: 1.1,
  });

  if (node.sublabel) {
    commands.push({
      type: 'text',
      x: round2(cx),
      y: round2(y + h - 1.5),
      text: node.sublabel,
      fontSize: 8.6,
      fontStyle: 'italic',
      align: 'center',
      fill: theme.mutedInk,
    });
  }
  return { commands, isPlainBox: false };
}

/**
 * 4. `distribution-shift`: Smooth Bezier Gaussian densities with translucent fills & alignment bridge.
 */
export function renderDistributionShift(node, theme) {
  const { x, y, w, h } = node;
  const props = node.props || {};
  const pRamp = theme.resolveRamp('primary', 'primary');
  const sRamp = theme.resolveRamp('secondary', 'secondary');
  const topH = node.label ? 15 : 0;
  const botH = node.sublabel ? 14 : 0;
  const gx = x + 6;
  const gy = y + topH + 5;
  const gw = Math.max(40, w - 12);
  const gh = Math.max(26, h - topH - botH - 8);
  const baseY = gy + gh;

  const gaussian = (mu, sigma) => {
    const pts = [];
    for (let i = 0; i <= 28; i += 1) {
      const t = i / 28;
      const v = Math.exp(-0.5 * (((t - mu) / sigma) ** 2));
      pts.push([round2(gx + t * gw), round2(baseY - v * gh * 0.84)]);
    }
    return pts;
  };

  const pPts = gaussian(0.32, 0.13);
  const qPts = gaussian(0.68, 0.145);

  const commands = [];
  if (node.label) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + 11),
      text: node.label,
      fontSize: 9.8,
      fontWeight: 'bold',
      align: 'center',
      fill: theme.ink,
    });
  }

  commands.push({
    type: 'polygon',
    points: [[round2(gx), round2(baseY)], ...pPts, [round2(gx + gw), round2(baseY)]],
    fill: pRamp.fill,
    stroke: 'none',
    opacity: 0.52,
  });
  commands.push({
    type: 'polygon',
    points: [[round2(gx), round2(baseY)], ...qPts, [round2(gx + gw), round2(baseY)]],
    fill: sRamp.fill,
    stroke: 'none',
    opacity: 0.48,
  });

  commands.push({
    type: 'line',
    x1: round2(gx + gw * 0.32),
    y1: round2(gy + gh * 0.18),
    x2: round2(gx + gw * 0.32),
    y2: round2(baseY),
    stroke: pRamp.strong,
    strokeWidth: 0.7,
    dash: '2.5,2',
    opacity: 0.55,
  });
  commands.push({
    type: 'line',
    x1: round2(gx + gw * 0.68),
    y1: round2(gy + gh * 0.18),
    x2: round2(gx + gw * 0.68),
    y2: round2(baseY),
    stroke: sRamp.strong,
    strokeWidth: 0.7,
    dash: '2.5,2',
    opacity: 0.55,
  });

  commands.push({ type: 'path', cmds: catmullRomToBezierCmds(pPts, false, 0.5), fill: 'none', stroke: pRamp.strong, strokeWidth: 1.45 });
  commands.push({ type: 'path', cmds: catmullRomToBezierCmds(qPts, false, 0.5), fill: 'none', stroke: sRamp.strong, strokeWidth: 1.45 });

  const ay = gy + gh * 0.25;
  commands.push({
    type: 'line',
    x1: round2(gx + gw * 0.35),
    y1: round2(ay),
    x2: round2(gx + gw * 0.65),
    y2: round2(ay),
    stroke: theme.ink,
    strokeWidth: 1.05,
    arrowStart: true,
    arrowEnd: true,
  });
  commands.push({
    type: 'text',
    x: round2(gx + gw * 0.5),
    y: round2(ay - 5),
    text: props.metricLabel || 'KL / MMD',
    fontSize: 8.6,
    fontWeight: 'bold',
    align: 'center',
    fill: theme.ink,
  });

  commands.push({
    type: 'line',
    x1: round2(gx),
    y1: round2(baseY),
    x2: round2(gx + gw),
    y2: round2(baseY),
    stroke: theme.ink,
    strokeWidth: 0.8,
  });

  if (node.sublabel) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + h - 1.5),
      text: node.sublabel,
      fontSize: 8.6,
      fontStyle: 'italic',
      align: 'center',
      fill: theme.mutedInk,
    });
  }
  return { commands, isPlainBox: false };
}

/**
 * 5. `fourier-transform`: Smooth Bezier wave -> crisp frequency bars.
 */
export function renderFourierTransform(node, theme) {
  const { x, y, w, h } = node;
  const pRamp = theme.resolveRamp('primary', 'primary');
  const sRamp = theme.resolveRamp('secondary', 'secondary');
  const topH = node.label ? 15 : 0;
  const botH = node.sublabel ? 14 : 0;
  const gy = y + topH + 4;
  const gh = Math.max(24, h - topH - botH - 8);
  const padX = Math.min(6, Math.max(2, w * 0.06));
  const usableW = Math.max(24, w - padX * 2);
  const gapW = clamp(usableW * 0.22, 12, 32, 22);
  const leftX = x + padX;
  const sideW = Math.max(6, (usableW - gapW) / 2);
  const leftW = sideW;
  const rightX = leftX + leftW + gapW;
  const rightW = sideW;
  const midY = gy + gh / 2;

  // Dual-frequency composite wave matched 1:1 with DFT spectrum on the right
  const fLow = 2;
  const aLow = 0.60;
  const fHigh = 5;
  const aHigh = 0.34;
  const waveSample = (t) =>
    Math.sin(t * Math.PI * 2 * fLow) * aLow + Math.sin(t * Math.PI * 2 * fHigh) * aHigh;
  const wavePts = [];
  for (let i = 0; i <= 40; i += 1) {
    const t = i / 40;
    wavePts.push([round2(leftX + t * leftW), round2(midY + waveSample(t) * gh * 0.38)]);
  }

  const commands = [];
  if (node.label) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + 11),
      text: node.label,
      fontSize: 9.8,
      fontWeight: 'bold',
      align: 'center',
      fill: theme.ink,
    });
  }

  commands.push({
    type: 'line',
    x1: round2(leftX),
    y1: round2(midY),
    x2: round2(leftX + leftW),
    y2: round2(midY),
    stroke: theme.hairline,
    strokeWidth: 0.6,
    dash: '2.5,2',
  });
  commands.push({
    type: 'path',
    cmds: catmullRomToBezierCmds(wavePts, false, 0.5),
    fill: 'none',
    stroke: pRamp.strong,
    strokeWidth: 1.3,
  });

  const arrowInset = Math.min(4, gapW * 0.18);
  const arrowX1 = leftX + leftW + arrowInset;
  const arrowX2 = Math.max(arrowX1 + 4, rightX - arrowInset);
  commands.push({
    type: 'line',
    x1: round2(arrowX1),
    y1: round2(midY),
    x2: round2(arrowX2),
    y2: round2(midY),
    stroke: theme.ink,
    strokeWidth: 1.1,
    arrowEnd: true,
  });
  commands.push({
    type: 'text',
    x: round2((arrowX1 + arrowX2) / 2),
    y: round2(midY - 5.5),
    text: '\u2131',
    fontSize: 10.2,
    fontFamily: theme.style.serifFont,
    fontWeight: 'bold',
    align: 'center',
    fill: theme.ink,
  });

  const baseY = gy + gh - 2;
  commands.push({
    type: 'line',
    x1: round2(rightX),
    y1: round2(baseY),
    x2: round2(rightX + rightW),
    y2: round2(baseY),
    stroke: theme.ink,
    strokeWidth: 0.8,
  });
  // Exact discrete Fourier magnitudes for harmonic bins k = 1..6 matching fLow=2 and fHigh=5
  const dftN = 48;
  const binCount = 6;
  const mags = [];
  for (let k = 1; k <= binCount; k += 1) {
    let re = 0;
    let im = 0;
    for (let n = 0; n < dftN; n += 1) {
      const t = n / dftN;
      const sample = waveSample(t);
      const angle = (2 * Math.PI * k * n) / dftN;
      re += sample * Math.cos(angle);
      im -= sample * Math.sin(angle);
    }
    mags.push(Math.hypot(re, im) / (dftN / 2));
  }
  const maxMag = Math.max(...mags, 0.001);
  const barW = clamp((rightW / binCount) * 0.56, 1.4, 7.5, 4.5);
  for (let i = 0; i < binCount; i += 1) {
    const norm = mags[i] / maxMag;
    const isPeak = norm > 0.25;
    const sx = rightX + ((i + 0.5) / binCount) * rightW;
    const sh = isPeak ? norm * gh * 0.82 : Math.max(1.5, gh * 0.05);
    commands.push({
      type: 'rect',
      x: round2(sx - barW / 2),
      y: round2(baseY - sh),
      w: round2(barW),
      h: round2(sh),
      rx: 1,
      fill: isPeak ? sRamp.strong : pRamp.fill2,
      stroke: 'none',
    });
  }

  if (node.sublabel) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + h - 1.5),
      text: node.sublabel,
      fontSize: 8.6,
      fontStyle: 'italic',
      align: 'center',
      fill: theme.mutedInk,
    });
  }
  return { commands, isPlainBox: false };
}

/**
 * 6. `gradient-flow`: Crisp forward vs dashed stop-gradient flow.
 */
export function renderGradientFlow(node, theme) {
  const { x, y, w, h } = node;
  const props = node.props || {};
  const pRamp = theme.resolveRamp('primary', 'primary');
  const sRamp = theme.resolveRamp('secondary', 'secondary');
  const topH = node.label ? 16 : 0;
  const botH = node.sublabel ? 14 : 0;
  const yFwd = y + topH + Math.max(12, (h - topH - botH) * 0.34);
  const yBwd = y + topH + (h - topH - botH) * 0.76;
  const padX = Math.min(10, Math.max(3, w * 0.08));
  const x1 = x + padX;
  const x2 = x + Math.max(padX + 4, w - padX);
  const span = Math.max(4, x2 - x1);
  const midX = (x1 + x2) / 2;

  const commands = [];
  if (node.label) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + 11),
      text: node.label,
      fontSize: 9.8,
      fontWeight: 'bold',
      align: 'center',
      fill: theme.ink,
    });
  }

  commands.push({
    type: 'line',
    x1: round2(x1),
    y1: round2(yFwd),
    x2: round2(x2),
    y2: round2(yFwd),
    stroke: pRamp.strong,
    strokeWidth: 1.45,
    arrowEnd: true,
  });
  commands.push({
    type: 'text',
    x: round2(midX),
    y: round2(yFwd - 5),
    text: 'forward',
    fontSize: 8.6,
    fontStyle: 'italic',
    align: 'center',
    fill: pRamp.ink,
  });

  if (props.stopGrad !== false) {
    const sgW = Math.min(36, Math.max(20, span * 0.58));
    const sgGap = Math.min(4, Math.max(1.5, span * 0.06));
    const maxSgX = Math.max(x1, x2 - sgW - sgGap - 4);
    const sgX = clamp(midX - sgW * 0.67, x1, maxSgX, x1);
    const bwdEnd = Math.min(x2 - 2, sgX + sgW + sgGap);
    if (x2 - bwdEnd >= 2) {
      commands.push({
        type: 'line',
        x1: round2(x2),
        y1: round2(yBwd),
        x2: round2(bwdEnd),
        y2: round2(yBwd),
        stroke: sRamp.strong,
        strokeWidth: 1.25,
        dash: '3.5,2.2',
        arrowEnd: true,
      });
    }
    commands.push({
      type: 'rect',
      x: round2(sgX),
      y: round2(yBwd - 8),
      w: round2(sgW),
      h: 16,
      rx: 3,
      fill: '#FFFFFF',
      stroke: sRamp.strong,
      strokeWidth: 0.9,
    });
    commands.push({
      type: 'text',
      x: round2(sgX + sgW / 2),
      y: round2(yBwd + 3),
      text: 'sg(\u00b7)',
      fontSize: 8.6,
      fontStyle: 'italic',
      fontWeight: 'bold',
      align: 'center',
      fill: sRamp.ink,
    });
  } else {
    commands.push({
      type: 'line',
      x1: round2(x2),
      y1: round2(yBwd),
      x2: round2(x1),
      y2: round2(yBwd),
      stroke: sRamp.strong,
      strokeWidth: 1.25,
      dash: '3.5,2.2',
      arrowEnd: true,
    });
  }

  if (node.sublabel) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + h - 1.5),
      text: node.sublabel,
      fontSize: 8.6,
      fontStyle: 'italic',
      align: 'center',
      fill: theme.mutedInk,
    });
  }
  return { commands, isPlainBox: false };
}

/**
 * 7. `loss-landscape`: Tilted 4-ring smooth optimization contours + curved descent path to θ*.
 */
export function renderLossLandscape(node, theme) {
  const { x, y, w, h } = node;
  const pRamp = theme.resolveRamp('primary', 'primary');
  const sRamp = theme.resolveRamp('secondary', 'secondary');
  const topH = node.label ? 15 : 0;
  const botH = node.sublabel ? 14 : 0;
  const cx = x + w * 0.56;
  const cy = y + topH + (h - topH - botH) * 0.55;
  const rx = Math.max(18, w * 0.35);
  const ry = Math.max(14, (h - topH - botH) * 0.36);
  const tilt = -0.36;
  const cosT = Math.cos(tilt);
  const sinT = Math.sin(tilt);

  const rotatedEllipsePts = (scale) => {
    const pts = [];
    const n = 24;
    for (let i = 0; i < n; i += 1) {
      const a = (i / n) * Math.PI * 2;
      const ex = Math.cos(a) * rx * scale;
      const ey = Math.sin(a) * ry * scale;
      pts.push([round2(cx + ex * cosT - ey * sinT), round2(cy + ex * sinT + ey * cosT)]);
    }
    return pts;
  };

  const commands = [];
  if (node.label) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + 11),
      text: node.label,
      fontSize: 9.8,
      fontWeight: 'bold',
      align: 'center',
      fill: theme.ink,
    });
  }

  const rings = [
    [1.0, pRamp.wash, shadeHex(pRamp.border, 0.5)],
    [0.74, pRamp.fill, shadeHex(pRamp.border, 0.3)],
    [0.48, pRamp.fill2, pRamp.border],
    [0.24, pRamp.border, pRamp.strong],
  ];
  for (const [scale, fill, stroke] of rings) {
    commands.push({
      type: 'path',
      cmds: catmullRomToBezierCmds(rotatedEllipsePts(scale), true, 0.5),
      fill,
      stroke,
      strokeWidth: 0.7,
    });
  }

  const traj = [
    [round2(x + w * 0.16), round2(y + topH + (h - topH - botH) * 0.22)],
    [round2(x + w * 0.32), round2(y + topH + (h - topH - botH) * 0.42)],
    [round2(x + w * 0.45), round2(y + topH + (h - topH - botH) * 0.50)],
    [round2(cx), round2(cy)],
  ];
  commands.push({
    type: 'path',
    cmds: catmullRomToBezierCmds(traj, false, 0.5),
    fill: 'none',
    stroke: sRamp.strong,
    strokeWidth: 1.5,
  });
  for (let i = 0; i < traj.length - 1; i += 1) {
    commands.push({
      type: 'ellipse',
      cx: traj[i][0],
      cy: traj[i][1],
      rx: 2.5,
      ry: 2.5,
      fill: sRamp.strong,
      stroke: '#FFFFFF',
      strokeWidth: 0.75,
    });
  }

  commands.push({
    type: 'ellipse',
    cx: round2(cx),
    cy: round2(cy),
    rx: 3.6,
    ry: 3.6,
    fill: theme.ink,
    stroke: '#FFFFFF',
    strokeWidth: 0.9,
  });
  const thetaBadgeW = 18;
  const thetaBadgeH = 13;
  const thetaBadgeX = clamp(cx + 6, x + 2, Math.max(x + 2, x + w - thetaBadgeW - 2), cx + 6);
  const thetaBadgeY = clamp(cy - thetaBadgeH / 2, y + topH + 1, Math.max(y + topH + 1, y + h - botH - thetaBadgeH - 1), cy - thetaBadgeH / 2);
  commands.push({
    type: 'rect',
    x: round2(thetaBadgeX),
    y: round2(thetaBadgeY),
    w: thetaBadgeW,
    h: thetaBadgeH,
    rx: 2.5,
    fill: '#FFFFFF',
    stroke: pRamp.border,
    strokeWidth: 0.45,
    opacity: 0.92,
  });
  commands.push({
    type: 'text',
    x: round2(thetaBadgeX + thetaBadgeW / 2),
    y: round2(thetaBadgeY + 9.6),
    text: '\u03b8*',
    runs: [
      { text: '\u03b8', italic: true, bold: true },
      { text: '*', sup: true, bold: true },
    ],
    fontSize: 10.0,
    fontFamily: theme.style.serifFont,
    fontStyle: 'italic',
    fontWeight: 'bold',
    align: 'center',
    fill: theme.ink,
  });

  if (node.sublabel) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + h - 1.5),
      text: node.sublabel,
      fontSize: 8.6,
      fontStyle: 'italic',
      align: 'center',
      fill: theme.mutedInk,
    });
  }
  return { commands, isPlainBox: false };
}

/**
 * 8. `graph-message`: Clean publication GNN neighborhood aggregation (zero drop shadows).
 */
export function renderGraphMessage(node, theme) {
  const { x, y, w, h } = node;
  const pRamp = theme.resolveRamp('primary', 'primary');
  const sRamp = theme.resolveRamp('secondary', 'secondary');
  const topH = node.label ? 15 : 0;
  const botH = node.sublabel ? 14 : 0;
  const cx = x + w / 2;
  const cy = y + topH + (h - topH - botH) / 2;
  const rx = Math.max(4, (w - 24) * 0.42);
  const ry = Math.max(4, (h - topH - botH - 16) * 0.42);
  const nodeMinR = Math.min(rx, ry);
  const nbR = Math.min(5.5, Math.max(1.5, nodeMinR * 0.35));
  const nbInnerR = Math.min(2.3, Math.max(1.0, nbR * 0.42));
  const centerR = Math.min(8.2, Math.max(2.5, nodeMinR * 0.5));

  const neighbors = [
    [cx - rx, cy - ry * 0.62],
    [cx + rx * 0.88, cy - ry * 0.68],
    [cx - rx * 0.80, cy + ry * 0.78],
    [cx + rx * 0.96, cy + ry * 0.56],
  ];

  const commands = [];
  if (node.label) {
    commands.push({
      type: 'text',
      x: round2(cx),
      y: round2(y + 11),
      text: node.label,
      fontSize: 9.8,
      fontWeight: 'bold',
      align: 'center',
      fill: theme.ink,
    });
  }

  commands.push({
    type: 'ellipse',
    cx: round2(cx),
    cy: round2(cy),
    rx: round2(Math.max(1, rx * 1.05)),
    ry: round2(Math.max(1, ry * 1.02)),
    fill: pRamp.wash,
    stroke: shadeHex(pRamp.border, 0.45),
    strokeWidth: 0.7,
    dash: '3,2.5',
  });

  for (const nb of neighbors) {
    commands.push({
      type: 'line',
      x1: round2(nb[0]),
      y1: round2(nb[1]),
      x2: round2(cx + (nb[0] - cx) * 0.28),
      y2: round2(cy + (nb[1] - cy) * 0.28),
      stroke: pRamp.strong,
      strokeWidth: 1.05,
      arrowEnd: true,
    });
    commands.push({
      type: 'ellipse',
      cx: round2(nb[0]),
      cy: round2(nb[1]),
      rx: round2(Math.max(1, nbR)),
      ry: round2(Math.max(1, nbR)),
      fill: '#FFFFFF',
      stroke: pRamp.strong,
      strokeWidth: 1.0,
    });
    commands.push({
      type: 'ellipse',
      cx: round2(nb[0]),
      cy: round2(nb[1]),
      rx: round2(Math.max(1, nbInnerR)),
      ry: round2(Math.max(1, nbInnerR)),
      fill: pRamp.fill2,
      stroke: 'none',
    });
  }

  commands.push({
    type: 'ellipse',
    cx: round2(cx),
    cy: round2(cy),
    rx: round2(Math.max(1, centerR)),
    ry: round2(Math.max(1, centerR)),
    fill: sRamp.fill,
    stroke: sRamp.strong,
    strokeWidth: 1.25,
  });
  commands.push({
    type: 'text',
    x: round2(cx),
    y: round2(cy + 3.0),
    text: 'v',
    fontSize: 9.5,
    fontFamily: theme.style.serifFont,
    fontStyle: 'italic',
    fontWeight: 'bold',
    align: 'center',
    fill: sRamp.ink,
  });

  if (node.sublabel) {
    commands.push({
      type: 'text',
      x: round2(cx),
      y: round2(y + h - 1.5),
      text: node.sublabel,
      fontSize: 8.6,
      fontStyle: 'italic',
      align: 'center',
      fill: theme.mutedInk,
    });
  }
  return { commands, isPlainBox: false };
}

/**
 * 9. `operator-node`: Crisp compact circled math operator (⊕, ⊙, ⊗, Σ, ✓ — zero shadows, publication scale).
 */
export function renderOperatorNode(node, theme) {
  const { x, y, w, h } = node;
  const props = node.props || {};
  const symbol = props.symbol || node.label || '\u2295';
  const color = node.role ? theme.resolveRoleColor(node.role, 'ink') : theme.ink;
  const cx = x + w / 2;
  const cy = y + h / 2;
  const r = clamp(Math.min(w, h) * 0.45, 5.5, 16, 9);

  const commands = [
    {
      type: 'ellipse',
      cx: round2(cx),
      cy: round2(cy),
      rx: round2(r),
      ry: round2(r),
      fill: '#FFFFFF',
      stroke: color,
      strokeWidth: 0.95,
    },
    {
      type: 'text',
      x: round2(cx),
      y: round2(cy + (r <= 7.5 ? 3.0 : 3.8)),
      text: symbol,
      fontSize: symbol.length > 2 ? 8.4 : clamp(r * 1.15, 8.6, 13.5, 10.5),
      fontWeight: 'bold',
      align: 'center',
      fill: color,
    },
  ];
  if (node.sublabel) {
    commands.push({
      type: 'text',
      x: round2(cx),
      y: round2(cy + r + 10),
      text: node.sublabel,
      fontSize: 8.4,
      fontStyle: 'italic',
      align: 'center',
      fill: theme.mutedInk,
    });
  }
  return { commands, isPlainBox: false };
}

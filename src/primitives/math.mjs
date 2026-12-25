import { clamp, hashString, mulberry32, round2, shadeHex } from '../core/util.mjs';

/**
 * 1. `vector-projection`: Geometric orthogonal projection & residual decomposition (ĝ, r, r_⊥, fused vector + right-angle mark).
 * Directly visualizes the "verb" inside orthogonal projection formulas.
 */
export function renderVectorProjection(node, theme) {
  const { x, y, w, h } = node;
  const props = node.props || {};
  const primary = theme.resolveRoleColor(props.primaryRole || 'primary', 'primary');
  const secondary = theme.resolveRoleColor(props.secondaryRole || 'secondary', 'secondary');
  const topH = node.label ? 15 : 0;
  const botH = node.sublabel ? 14 : 0;
  const ox = x + w * 0.16;
  const oy = y + topH + (h - topH - botH) * 0.78;
  const gx = x + w * 0.44;
  const gy = y + topH + (h - topH - botH) * 0.16;
  const rx = x + w * 0.84;
  const ry = y + topH + (h - topH - botH) * 0.62;

  // Compute exact projection point of r onto g direction
  const vx = gx - ox;
  const vy = gy - oy;
  const vLen2 = vx * vx + vy * vy || 1;
  const t = ((rx - ox) * vx + (ry - oy) * vy) / vLen2;
  const px = ox + t * vx;
  const py = oy + t * vy;

  // Fused vector along g + alpha * r_perp
  const alpha = clamp(Number(props.alpha ?? 0.36), 0.15, 0.7);
  const fx = gx + alpha * (rx - px);
  const fy = gy + alpha * (ry - py);

  // Right-angle corner mark at (px, py)
  const gLen = Math.hypot(vx, vy) || 1;
  const ux = vx / gLen;
  const uy = vy / gLen;
  const perpX = rx - px;
  const perpY = ry - py;
  const pLen = Math.hypot(perpX, perpY) || 1;
  const qx = perpX / pLen;
  const qy = perpY / pLen;
  const sq = 6.5;

  const commands = [];
  if (node.label) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + 10),
      text: node.label,
      fontSize: 9.5,
      fontWeight: 'bold',
      align: 'center',
      fill: theme.ink,
    });
  }

  // Subtle coordinate axes
  commands.push({
    type: 'line',
    x1: round2(ox - 10),
    y1: round2(oy),
    x2: round2(x + w - 10),
    y2: round2(oy),
    stroke: theme.hairline,
    strokeWidth: 0.75,
  });
  commands.push({
    type: 'line',
    x1: round2(ox),
    y1: round2(oy + 10),
    x2: round2(ox),
    y2: round2(y + topH + 6),
    stroke: theme.hairline,
    strokeWidth: 0.75,
  });

  // Projection dotted line from r to ĝ
  commands.push({
    type: 'line',
    x1: round2(px),
    y1: round2(py),
    x2: round2(rx),
    y2: round2(ry),
    stroke: secondary,
    strokeWidth: 1.15,
    dash: '3,2.5',
  });

  // Right-angle square marker
  commands.push({
    type: 'polyline',
    points: [
      [round2(px + ux * sq), round2(py + uy * sq)],
      [round2(px + ux * sq + qx * sq), round2(py + uy * sq + qy * sq)],
      [round2(px + qx * sq), round2(py + qy * sq)],
    ],
    fill: 'none',
    stroke: theme.mutedInk,
    strokeWidth: 0.85,
  });

  // Main vector ĝ (blue)
  commands.push({
    type: 'line',
    x1: round2(ox),
    y1: round2(oy),
    x2: round2(gx),
    y2: round2(gy),
    stroke: primary,
    strokeWidth: 1.9,
    arrowEnd: true,
  });
  // Secondary vector r (coral)
  commands.push({
    type: 'line',
    x1: round2(ox),
    y1: round2(oy),
    x2: round2(rx),
    y2: round2(ry),
    stroke: secondary,
    strokeWidth: 1.9,
    arrowEnd: true,
  });
  // Orthogonal residual r_⊥ from g tip to fused tip
  commands.push({
    type: 'line',
    x1: round2(gx),
    y1: round2(gy),
    x2: round2(fx),
    y2: round2(fy),
    stroke: secondary,
    strokeWidth: 1.35,
    dash: '2.5,2',
    arrowEnd: true,
  });
  // Fused vector f_cat (charcoal)
  commands.push({
    type: 'line',
    x1: round2(ox),
    y1: round2(oy),
    x2: round2(fx),
    y2: round2(fy),
    stroke: theme.ink,
    strokeWidth: 1.8,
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

  // Crisp mathematical labels
  commands.push({
    type: 'text',
    x: round2(gx - 8),
    y: round2(gy - 2),
    text: props.vecG || 'g\u0302',
    fontSize: 10,
    fontStyle: 'italic',
    fontWeight: 'bold',
    align: 'end',
    fill: primary,
  });
  commands.push({
    type: 'text',
    x: round2(rx + 6),
    y: round2(ry + 3),
    text: props.vecR || 'r',
    fontSize: 10,
    fontStyle: 'italic',
    fontWeight: 'bold',
    align: 'start',
    fill: secondary,
  });
  commands.push({
    type: 'text',
    x: round2((px + rx) / 2 + 4),
    y: round2((py + ry) / 2 + 12),
    text: props.vecPerp || 'r\u22a5',
    fontSize: 9.5,
    fontStyle: 'italic',
    align: 'start',
    fill: secondary,
  });
  commands.push({
    type: 'text',
    x: round2(fx + 6),
    y: round2(fy - 1),
    text: props.vecFused || 'f*',
    fontSize: 9.8,
    fontStyle: 'italic',
    fontWeight: 'bold',
    align: 'start',
    fill: theme.ink,
  });

  if (node.sublabel) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + h - 2),
      text: node.sublabel,
      fontSize: 8.8,
      align: 'center',
      fill: theme.mutedInk,
    });
  }
  return { commands, isPlainBox: false };
}

/**
 * 2. `low-rank-factor`: Visualizes W = W_0 + B A (LoRA / SVD low-rank decomposition).
 */
export function renderLowRankFactor(node, theme) {
  const { x, y, w, h } = node;
  const props = node.props || {};
  const frozen = theme.roles.frozen;
  const secondary = theme.resolveRoleColor(node.role, 'secondary');
  const topH = node.label ? 15 : 0;
  const botH = node.sublabel ? 14 : 0;
  const bodyY = y + topH + 4;
  const bodyH = Math.max(26, h - topH - botH - 8);
  const sqSide = Math.min(bodyH, w * 0.34);
  const rankW = Math.max(7, sqSide * 0.24);
  const leftX = x + 6;
  const midY = bodyY + bodyH / 2;

  const commands = [];
  if (node.label) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + 10),
      text: node.label,
      fontSize: 9.5,
      fontWeight: 'bold',
      align: 'center',
      fill: theme.ink,
    });
  }

  // Frozen full-rank matrix W0
  commands.push({
    type: 'rect',
    x: round2(leftX),
    y: round2(midY - sqSide / 2),
    w: round2(sqSide),
    h: round2(sqSide),
    rx: 2,
    fill: shadeHex(frozen, 0.72),
    stroke: theme.darken(frozen, -0.2),
    strokeWidth: 1.0,
  });
  commands.push({
    type: 'text',
    x: round2(leftX + sqSide / 2),
    y: round2(midY + 3.5),
    text: props.baseLabel || 'W\u2080',
    fontSize: 9.5,
    fontStyle: 'italic',
    fontWeight: 'bold',
    align: 'center',
    fill: theme.ink,
  });

  // Plus sign
  const plusX = leftX + sqSide + 11;
  commands.push({
    type: 'text',
    x: round2(plusX),
    y: round2(midY + 4),
    text: '+',
    fontSize: 12,
    fontWeight: 'bold',
    align: 'center',
    fill: theme.ink,
  });

  // Tall thin matrix B (d x r)
  const bx = plusX + 11;
  commands.push({
    type: 'rect',
    x: round2(bx),
    y: round2(midY - sqSide / 2),
    w: round2(rankW),
    h: round2(sqSide),
    rx: 1.5,
    fill: shadeHex(secondary, 0.65),
    stroke: secondary,
    strokeWidth: 1.0,
  });
  commands.push({
    type: 'text',
    x: round2(bx + rankW / 2),
    y: round2(midY + 3),
    text: props.leftFactor || 'B',
    fontSize: 8.5,
    fontStyle: 'italic',
    fontWeight: 'bold',
    align: 'center',
    fill: theme.ink,
  });

  // Multiplication dot
  const dotX = bx + rankW + 7;
  commands.push({
    type: 'text',
    x: round2(dotX),
    y: round2(midY + 3.5),
    text: '\u00b7',
    fontSize: 12,
    fontWeight: 'bold',
    align: 'center',
    fill: theme.ink,
  });

  // Wide short matrix A (r x k)
  const ax = dotX + 7;
  const aw = Math.max(20, x + w - ax - 6);
  commands.push({
    type: 'rect',
    x: round2(ax),
    y: round2(midY - rankW / 2),
    w: round2(aw),
    h: round2(rankW),
    rx: 1.5,
    fill: shadeHex(secondary, 0.78),
    stroke: secondary,
    strokeWidth: 1.0,
  });
  commands.push({
    type: 'text',
    x: round2(ax + aw / 2),
    y: round2(midY + 3),
    text: props.rightFactor || 'A',
    fontSize: 8.5,
    fontStyle: 'italic',
    fontWeight: 'bold',
    align: 'center',
    fill: theme.ink,
  });

  if (node.sublabel) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + h - 2),
      text: node.sublabel,
      fontSize: 8.8,
      align: 'center',
      fill: theme.mutedInk,
    });
  }
  return { commands, isPlainBox: false };
}

/**
 * 3. `latent-contrast`: Contrastive learning pull-positive / push-negative geometry in latent space.
 */
export function renderLatentContrast(node, theme) {
  const { x, y, w, h } = node;
  const primary = theme.resolveRoleColor('primary', 'primary');
  const secondary = theme.resolveRoleColor('secondary', 'secondary');
  const topH = node.label ? 15 : 0;
  const botH = node.sublabel ? 14 : 0;
  const cx = x + w / 2;
  const cy = y + topH + (h - topH - botH) / 2;
  const rx = Math.max(22, (w - 16) * 0.46);
  const ry = Math.max(18, (h - topH - botH - 8) * 0.44);

  const anchor = [cx - rx * 0.12, cy + ry * 0.04];
  const pos1 = [cx - rx * 0.56, cy - ry * 0.46];
  const pos2 = [cx + rx * 0.08, cy - ry * 0.56];
  const neg1 = [cx + rx * 0.62, cy + ry * 0.46];
  const neg2 = [cx - rx * 0.58, cy + ry * 0.52];

  const commands = [];
  if (node.label) {
    commands.push({
      type: 'text',
      x: round2(cx),
      y: round2(y + 10),
      text: node.label,
      fontSize: 9.5,
      fontWeight: 'bold',
      align: 'center',
      fill: theme.ink,
    });
  }

  // Soft hypersphere / manifold boundary
  commands.push({
    type: 'ellipse',
    cx: round2(cx),
    cy: round2(cy),
    rx: round2(rx),
    ry: round2(ry),
    fill: theme.panelBg,
    stroke: theme.hairline,
    strokeWidth: 0.9,
    dash: '3,2.5',
  });

  // Pull arrows (positives toward anchor)
  for (const p of [pos1, pos2]) {
    commands.push({
      type: 'line',
      x1: round2(p[0]),
      y1: round2(p[1]),
      x2: round2(anchor[0] + (p[0] - anchor[0]) * 0.25),
      y2: round2(anchor[1] + (p[1] - anchor[1]) * 0.25),
      stroke: primary,
      strokeWidth: 1.2,
      arrowEnd: true,
    });
    commands.push({
      type: 'ellipse',
      cx: round2(p[0]),
      cy: round2(p[1]),
      rx: 3.4,
      ry: 3.4,
      fill: shadeHex(primary, 0.35),
      stroke: primary,
      strokeWidth: 1.0,
    });
  }

  // Push arrows (negatives away from anchor)
  for (const n of [neg1, neg2]) {
    commands.push({
      type: 'line',
      x1: round2(anchor[0] + (n[0] - anchor[0]) * 0.28),
      y1: round2(anchor[1] + (n[1] - anchor[1]) * 0.28),
      x2: round2(n[0]),
      y2: round2(n[1]),
      stroke: secondary,
      strokeWidth: 1.1,
      dash: '2.5,2',
      arrowEnd: true,
    });
    commands.push({
      type: 'ellipse',
      cx: round2(n[0]),
      cy: round2(n[1]),
      rx: 3.4,
      ry: 3.4,
      fill: shadeHex(secondary, 0.45),
      stroke: secondary,
      strokeWidth: 1.0,
    });
  }

  // Anchor point
  commands.push({
    type: 'ellipse',
    cx: round2(anchor[0]),
    cy: round2(anchor[1]),
    rx: 4.5,
    ry: 4.5,
    fill: primary,
    stroke: '#FFFFFF',
    strokeWidth: 1.2,
  });

  if (node.sublabel) {
    commands.push({
      type: 'text',
      x: round2(cx),
      y: round2(y + h - 2),
      text: node.sublabel,
      fontSize: 8.8,
      align: 'center',
      fill: theme.mutedInk,
    });
  }
  return { commands, isPlainBox: false };
}

/**
 * 4. `distribution-shift`: Two probability densities p(z) vs q(z) with alignment / KL divergence arrow.
 */
export function renderDistributionShift(node, theme) {
  const { x, y, w, h } = node;
  const props = node.props || {};
  const primary = theme.resolveRoleColor('primary', 'primary');
  const secondary = theme.resolveRoleColor('secondary', 'secondary');
  const topH = node.label ? 15 : 0;
  const botH = node.sublabel ? 14 : 0;
  const gx = x + 6;
  const gy = y + topH + 4;
  const gw = Math.max(40, w - 12);
  const gh = Math.max(24, h - topH - botH - 8);
  const baseY = gy + gh;

  const gaussian = (mu, sigma) => {
    const pts = [];
    for (let i = 0; i <= 36; i += 1) {
      const t = i / 36;
      const v = Math.exp(-0.5 * (((t - mu) / sigma) ** 2));
      pts.push([round2(gx + t * gw), round2(baseY - v * gh * 0.85)]);
    }
    return pts;
  };

  const pPts = gaussian(0.32, 0.13);
  const qPts = gaussian(0.68, 0.15);

  const commands = [];
  if (node.label) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + 10),
      text: node.label,
      fontSize: 9.5,
      fontWeight: 'bold',
      align: 'center',
      fill: theme.ink,
    });
  }

  // Filled density silhouettes
  commands.push({
    type: 'polygon',
    points: [[round2(gx), round2(baseY)], ...pPts, [round2(gx + gw), round2(baseY)]],
    fill: shadeHex(primary, 0.78),
    stroke: 'none',
    opacity: 0.72,
  });
  commands.push({
    type: 'polygon',
    points: [[round2(gx), round2(baseY)], ...qPts, [round2(gx + gw), round2(baseY)]],
    fill: shadeHex(secondary, 0.78),
    stroke: 'none',
    opacity: 0.65,
  });
  commands.push({ type: 'polyline', points: pPts, fill: 'none', stroke: primary, strokeWidth: 1.5 });
  commands.push({ type: 'polyline', points: qPts, fill: 'none', stroke: secondary, strokeWidth: 1.5 });

  // Alignment / KL bridge arrow between peaks
  commands.push({
    type: 'line',
    x1: round2(gx + gw * 0.36),
    y1: round2(gy + gh * 0.28),
    x2: round2(gx + gw * 0.64),
    y2: round2(gy + gh * 0.28),
    stroke: theme.ink,
    strokeWidth: 1.2,
    arrowStart: true,
    arrowEnd: true,
  });
  commands.push({
    type: 'text',
    x: round2(gx + gw * 0.5),
    y: round2(gy + gh * 0.2),
    text: props.metricLabel || 'KL / MMD',
    fontSize: 8.0,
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
    strokeWidth: 0.85,
  });

  if (node.sublabel) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + h - 2),
      text: node.sublabel,
      fontSize: 8.8,
      align: 'center',
      fill: theme.mutedInk,
    });
  }
  return { commands, isPlainBox: false };
}

/**
 * 5. `fourier-transform`: Visualizes time-domain wave -> frequency-domain spectrum peaks.
 */
export function renderFourierTransform(node, theme) {
  const { x, y, w, h } = node;
  const primary = theme.resolveRoleColor('primary', 'primary');
  const secondary = theme.resolveRoleColor('secondary', 'secondary');
  const topH = node.label ? 15 : 0;
  const botH = node.sublabel ? 14 : 0;
  const gy = y + topH + 4;
  const gh = Math.max(22, h - topH - botH - 8);
  const leftW = w * 0.38;
  const rightX = x + w * 0.58;
  const rightW = w * 0.38;
  const midY = gy + gh / 2;

  const wavePts = [];
  for (let i = 0; i <= 28; i += 1) {
    const t = i / 28;
    const val = Math.sin(t * Math.PI * 6) * 0.6 + Math.sin(t * Math.PI * 14) * 0.35;
    wavePts.push([round2(x + 4 + t * leftW), round2(midY + val * gh * 0.38)]);
  }

  const commands = [];
  if (node.label) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + 10),
      text: node.label,
      fontSize: 9.5,
      fontWeight: 'bold',
      align: 'center',
      fill: theme.ink,
    });
  }

  commands.push({ type: 'polyline', points: wavePts, fill: 'none', stroke: primary, strokeWidth: 1.3 });
  // Transform arrow ℱ
  commands.push({
    type: 'line',
    x1: round2(x + leftW + 8),
    y1: round2(midY),
    x2: round2(rightX - 6),
    y2: round2(midY),
    stroke: theme.ink,
    strokeWidth: 1.2,
    arrowEnd: true,
  });
  commands.push({
    type: 'text',
    x: round2((x + leftW + 8 + rightX - 6) / 2),
    y: round2(midY - 5),
    text: '\u2131',
    fontSize: 9.5,
    fontWeight: 'bold',
    align: 'center',
    fill: theme.ink,
  });

  // Frequency spikes on right
  const baseY = gy + gh - 2;
  commands.push({
    type: 'line',
    x1: round2(rightX),
    y1: round2(baseY),
    x2: round2(rightX + rightW),
    y2: round2(baseY),
    stroke: theme.ink,
    strokeWidth: 0.85,
  });
  const spikes = [0.18, 0.82, 0.28, 0.64, 0.15];
  for (let i = 0; i < spikes.length; i += 1) {
    const sx = rightX + ((i + 0.6) / spikes.length) * rightW;
    const sh = spikes[i] * gh * 0.8;
    commands.push({
      type: 'rect',
      x: round2(sx - 2.5),
      y: round2(baseY - sh),
      w: 5,
      h: round2(sh),
      rx: 1,
      fill: spikes[i] > 0.5 ? secondary : shadeHex(primary, 0.35),
      stroke: 'none',
    });
  }

  if (node.sublabel) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + h - 2),
      text: node.sublabel,
      fontSize: 8.8,
      align: 'center',
      fill: theme.mutedInk,
    });
  }
  return { commands, isPlainBox: false };
}

/**
 * 6. `gradient-flow`: Forward activation vs backward gradient flow with optional stop-gradient barrier.
 */
export function renderGradientFlow(node, theme) {
  const { x, y, w, h } = node;
  const props = node.props || {};
  const primary = theme.resolveRoleColor('primary', 'primary');
  const secondary = theme.resolveRoleColor('secondary', 'secondary');
  const topH = node.label ? 15 : 0;
  const botH = node.sublabel ? 14 : 0;
  const yFwd = y + topH + (h - topH - botH) * 0.3;
  const yBwd = y + topH + (h - topH - botH) * 0.72;
  const x1 = x + 10;
  const x2 = x + w - 10;
  const midX = (x1 + x2) / 2;

  const commands = [];
  if (node.label) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + 10),
      text: node.label,
      fontSize: 9.5,
      fontWeight: 'bold',
      align: 'center',
      fill: theme.ink,
    });
  }

  // Forward pass (solid blue ->)
  commands.push({
    type: 'line',
    x1: round2(x1),
    y1: round2(yFwd),
    x2: round2(x2),
    y2: round2(yFwd),
    stroke: primary,
    strokeWidth: 1.7,
    arrowEnd: true,
  });
  commands.push({
    type: 'text',
    x: round2(midX),
    y: round2(yFwd - 5),
    text: 'forward',
    fontSize: 8.0,
    align: 'center',
    fill: primary,
  });

  // Backward gradient (dashed coral <-) with stop-grad double slash
  if (props.stopGrad !== false) {
    commands.push({
      type: 'line',
      x1: round2(x2),
      y1: round2(yBwd),
      x2: round2(midX + 6),
      y2: round2(yBwd),
      stroke: secondary,
      strokeWidth: 1.5,
      dash: '3,2',
      arrowEnd: true,
    });
    // Barrier "//"
    commands.push({
      type: 'line',
      x1: round2(midX - 4),
      y1: round2(yBwd + 7),
      x2: round2(midX + 1),
      y2: round2(yBwd - 7),
      stroke: secondary,
      strokeWidth: 1.8,
    });
    commands.push({
      type: 'line',
      x1: round2(midX + 1),
      y1: round2(yBwd + 7),
      x2: round2(midX + 6),
      y2: round2(yBwd - 7),
      stroke: secondary,
      strokeWidth: 1.8,
    });
    commands.push({
      type: 'text',
      x: round2(x1 + 20),
      y: round2(yBwd + 3),
      text: 'sg(\u00b7)',
      fontSize: 8.8,
      fontWeight: 'bold',
      align: 'center',
      fill: secondary,
    });
  } else {
    commands.push({
      type: 'line',
      x1: round2(x2),
      y1: round2(yBwd),
      x2: round2(x1),
      y2: round2(yBwd),
      stroke: secondary,
      strokeWidth: 1.5,
      dash: '3,2',
      arrowEnd: true,
    });
  }

  if (node.sublabel) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + h - 2),
      text: node.sublabel,
      fontSize: 8.8,
      align: 'center',
      fill: theme.mutedInk,
    });
  }
  return { commands, isPlainBox: false };
}

/**
 * 7. `loss-landscape`: Concentric loss contour rings + optimization descent trajectory to optimum θ*.
 */
export function renderLossLandscape(node, theme) {
  const { x, y, w, h } = node;
  const primary = theme.resolveRoleColor('primary', 'primary');
  const secondary = theme.resolveRoleColor('secondary', 'secondary');
  const topH = node.label ? 15 : 0;
  const botH = node.sublabel ? 14 : 0;
  const cx = x + w * 0.58;
  const cy = y + topH + (h - topH - botH) * 0.56;
  const rx = Math.max(16, w * 0.34);
  const ry = Math.max(12, (h - topH - botH) * 0.38);

  const commands = [];
  if (node.label) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + 10),
      text: node.label,
      fontSize: 9.5,
      fontWeight: 'bold',
      align: 'center',
      fill: theme.ink,
    });
  }

  // Concentric contour ellipses
  for (const [scale, shade] of [[1.0, 0.92], [0.7, 0.82], [0.42, 0.68]]) {
    commands.push({
      type: 'ellipse',
      cx: round2(cx),
      cy: round2(cy),
      rx: round2(rx * scale),
      ry: round2(ry * scale),
      fill: shadeHex(primary, shade),
      stroke: shadeHex(primary, 0.35),
      strokeWidth: 0.75,
    });
  }

  // Optimization trajectory
  const traj = [
    [round2(x + w * 0.16), round2(y + topH + (h - topH - botH) * 0.22)],
    [round2(x + w * 0.34), round2(y + topH + (h - topH - botH) * 0.44)],
    [round2(x + w * 0.47), round2(y + topH + (h - topH - botH) * 0.48)],
    [round2(cx), round2(cy)],
  ];
  commands.push({
    type: 'polyline',
    points: traj,
    fill: 'none',
    stroke: secondary,
    strokeWidth: 1.5,
  });
  for (let i = 0; i < traj.length - 1; i += 1) {
    commands.push({
      type: 'ellipse',
      cx: traj[i][0],
      cy: traj[i][1],
      rx: 2.3,
      ry: 2.3,
      fill: secondary,
      stroke: '#FFFFFF',
      strokeWidth: 0.5,
    });
  }
  // Optimum star dot
  commands.push({
    type: 'ellipse',
    cx: round2(cx),
    cy: round2(cy),
    rx: 3.5,
    ry: 3.5,
    fill: theme.ink,
    stroke: '#FFFFFF',
    strokeWidth: 0.8,
  });
  commands.push({
    type: 'text',
    x: round2(cx + 8),
    y: round2(cy + 3),
    text: '\u03b8*',
    fontSize: 9.0,
    fontStyle: 'italic',
    fontWeight: 'bold',
    align: 'start',
    fill: theme.ink,
  });

  if (node.sublabel) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + h - 2),
      text: node.sublabel,
      fontSize: 8.8,
      align: 'center',
      fill: theme.mutedInk,
    });
  }
  return { commands, isPlainBox: false };
}

/**
 * 8. `graph-message`: Graph neural network neighborhood aggregation & message passing.
 */
export function renderGraphMessage(node, theme) {
  const { x, y, w, h } = node;
  const primary = theme.resolveRoleColor('primary', 'primary');
  const secondary = theme.resolveRoleColor('secondary', 'secondary');
  const topH = node.label ? 15 : 0;
  const botH = node.sublabel ? 14 : 0;
  const cx = x + w / 2;
  const cy = y + topH + (h - topH - botH) / 2;
  const rx = (w - 22) * 0.42;
  const ry = (h - topH - botH - 14) * 0.42;

  const neighbors = [
    [cx - rx, cy - ry * 0.6],
    [cx + rx * 0.85, cy - ry * 0.72],
    [cx - rx * 0.78, cy + ry * 0.82],
    [cx + rx, cy + ry * 0.55],
  ];

  const commands = [];
  if (node.label) {
    commands.push({
      type: 'text',
      x: round2(cx),
      y: round2(y + 10),
      text: node.label,
      fontSize: 9.5,
      fontWeight: 'bold',
      align: 'center',
      fill: theme.ink,
    });
  }

  for (const nb of neighbors) {
    commands.push({
      type: 'line',
      x1: round2(nb[0]),
      y1: round2(nb[1]),
      x2: round2(cx + (nb[0] - cx) * 0.24),
      y2: round2(cy + (nb[1] - cy) * 0.24),
      stroke: primary,
      strokeWidth: 1.15,
      arrowEnd: true,
    });
    commands.push({
      type: 'ellipse',
      cx: round2(nb[0]),
      cy: round2(nb[1]),
      rx: 5.5,
      ry: 5.5,
      fill: shadeHex(primary, 0.72),
      stroke: primary,
      strokeWidth: 1.0,
    });
  }

  // Target aggregated center node
  commands.push({
    type: 'ellipse',
    cx: round2(cx),
    cy: round2(cy),
    rx: 7.5,
    ry: 7.5,
    fill: shadeHex(secondary, 0.65),
    stroke: secondary,
    strokeWidth: 1.4,
  });
  commands.push({
    type: 'text',
    x: round2(cx),
    y: round2(cy + 3),
    text: 'v',
    fontSize: 8.5,
    fontStyle: 'italic',
    fontWeight: 'bold',
    align: 'center',
    fill: theme.ink,
  });

  if (node.sublabel) {
    commands.push({
      type: 'text',
      x: round2(cx),
      y: round2(y + h - 2),
      text: node.sublabel,
      fontSize: 8.8,
      align: 'center',
      fill: theme.mutedInk,
    });
  }
  return { commands, isPlainBox: false };
}

/**
 * 9. `operator-node`: Compact circled math operator (⊕, ⊗, ⊙, Σ, concat).
 */
export function renderOperatorNode(node, theme) {
  const { x, y, w, h } = node;
  const props = node.props || {};
  const symbol = props.symbol || node.label || '\u2295';
  const color = theme.resolveRoleColor(node.role, 'ink');
  const cx = x + w / 2;
  const cy = y + h / 2;
  const r = clamp(Math.min(w, h) * 0.44, 8, 18);

  const commands = [
    {
      type: 'ellipse',
      cx: round2(cx),
      cy: round2(cy),
      rx: round2(r),
      ry: round2(r),
      fill: '#FFFFFF',
      stroke: color,
      strokeWidth: 1.3,
    },
    {
      type: 'text',
      x: round2(cx),
      y: round2(cy + 4),
      text: symbol,
      fontSize: symbol.length > 2 ? 8.5 : 12.5,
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
      fontSize: 8.8,
      align: 'center',
      fill: theme.mutedInk,
    });
  }
  return { commands, isPlainBox: false };
}

import {
  blendHex,
  clamp,
  hashString,
  mulberry32,
  round2,
  sampleColormap,
  shadeHex,
} from '../core/util.mjs';
import { renderIconCommands } from './icons.mjs';

/**
 * Helper: crisp PlotNeuralNet / Illustrator 3D isometric slab (top + right side + gradient front).
 * Zero CSS drop shadows — depth comes purely from 3-face optical luminance shading.
 */
function isoBoxCommands(x, y, w, h, dx, dy, ramp, strokeWidth = 0.6, opts = {}) {
  const top = opts.topFill || shadeHex(ramp.fill, 0.52);
  const frontFrom = opts.frontFrom || ramp.fill;
  const frontTo = opts.frontTo || ramp.fill2;
  const side = opts.sideFill || ramp.strong;
  const border = opts.border || shadeHex(ramp.strong, -0.18);

  return [
    // Top face
    {
      type: 'polygon',
      points: [
        [round2(x), round2(y)],
        [round2(x + dx), round2(y - dy)],
        [round2(x + w + dx), round2(y - dy)],
        [round2(x + w), round2(y)],
      ],
      fill: top,
      stroke: border,
      strokeWidth,
    },
    // Right side face (deep architectural shade)
    {
      type: 'polygon',
      points: [
        [round2(x + w), round2(y)],
        [round2(x + w + dx), round2(y - dy)],
        [round2(x + w + dx), round2(y + h - dy)],
        [round2(x + w), round2(y + h)],
      ],
      fill: side,
      stroke: border,
      strokeWidth,
    },
    // Front face
    {
      type: 'rect',
      x: round2(x),
      y: round2(y),
      w: round2(w),
      h: round2(h),
      rx: 0,
      fill: frontFrom,
      gradFill: { from: frontFrom, to: frontTo, dir: 'v' },
      stroke: border,
      strokeWidth,
    },
  ];
}

/**
 * Helper: crisp PlotNeuralNet / Illustrator 3D tilted gridded feature slab
 * (smooth tonal receding parallelogram + single compound white spatial grid path + bright top rim + narrow vertical thickness spine).
 */
function tiltedGriddedSlabCommands(x, y, faceDx, faceSkewY, faceH, thick, ramp, opts = {}) {
  const cols = clamp(Number(opts.gridCols ?? 3), 2, 6, 3);
  const rows = clamp(Number(opts.gridRows ?? 9), 3, 14, 9);
  const isFrozen = Boolean(opts.frozen);
  const faceTop = isFrozen ? '#EAEFF5' : shadeHex(ramp.fill, 0.32);
  const faceBot = isFrozen ? '#BCC6D3' : blendHex(ramp.fill2, ramp.strong, 0.56);
  const topFill = isFrozen ? '#F3F6FA' : shadeHex(ramp.fill, 0.56);
  const edgeFill = isFrozen ? '#8B97A7' : ramp.strong;
  const edgeBorder = isFrozen ? '#5B6777' : shadeHex(ramp.strong, -0.25);
  const rng = mulberry32(hashString(opts.seed || 'slab'));

  const pt = (u, v) => [round2(x + u * faceDx), round2(y + u * faceSkewY + v * faceH)];
  const cmds = [];

  // 1. Silky vertical-gradient receding parallelogram face (matching authentic CVPR ViT slabs)
  cmds.push({
    type: 'polygon',
    points: [pt(0, 0), pt(1, 0), pt(1, 1), pt(0, 1)],
    fill: faceTop,
    gradFill: { from: faceTop, to: faceBot, dir: 'v' },
    stroke: 'none',
  });

  // 2. Subtle organic spatial activation band across mid-slab (zero noisy static!)
  const bandV0 = 0.22 + rng() * 0.20;
  const bandV1 = Math.min(0.86, bandV0 + 0.28 + rng() * 0.14);
  cmds.push({
    type: 'polygon',
    points: [pt(0, bandV0), pt(1, bandV0), pt(1, bandV1), pt(0, bandV1)],
    fill: isFrozen ? '#9AA6B5' : ramp.strong,
    stroke: 'none',
    opacity: isFrozen ? 0.14 : 0.22,
  });

  // 3. All etched white spatial lattice lines packed into ONE single compound path (clean, fast, editable!)
  const gridCmds = [];
  for (let c = 1; c < cols; c += 1) {
    const u = c / cols;
    const p0 = pt(u, 0);
    const p1 = pt(u, 1);
    gridCmds.push({ op: 'M', x: p0[0], y: p0[1] }, { op: 'L', x: p1[0], y: p1[1] });
  }
  for (let r = 1; r < rows; r += 1) {
    const v = r / rows;
    const p0 = pt(0, v);
    const p1 = pt(1, v);
    gridCmds.push({ op: 'M', x: p0[0], y: p0[1] }, { op: 'L', x: p1[0], y: p1[1] });
  }
  if (gridCmds.length > 0) {
    cmds.push({
      type: 'path',
      cmds: gridCmds,
      fill: 'none',
      stroke: '#FFFFFF',
      strokeWidth: 0.48,
      opacity: 0.85,
    });
  }

  // 4. Crisp outer perimeter of receding gridded face
  cmds.push({
    type: 'polygon',
    points: [pt(0, 0), pt(1, 0), pt(1, 1), pt(0, 1)],
    fill: 'none',
    stroke: edgeBorder,
    strokeWidth: 0.48,
  });

  // 5. Thin bright top rim
  cmds.push({
    type: 'polygon',
    points: [
      [round2(x), round2(y)],
      [round2(x + thick), round2(y)],
      [round2(x + faceDx + thick), round2(y + faceSkewY)],
      [round2(x + faceDx), round2(y + faceSkewY)],
    ],
    fill: topFill,
    stroke: edgeBorder,
    strokeWidth: 0.45,
  });

  // 6. Crisp narrow vertical front-right thickness edge
  cmds.push({
    type: 'rect',
    x: round2(x + faceDx),
    y: round2(y + faceSkewY),
    w: round2(thick),
    h: round2(faceH),
    rx: 0,
    fill: edgeFill,
    gradFill: { from: shadeHex(edgeFill, 0.16), to: shadeHex(edgeFill, -0.14), dir: 'v' },
    stroke: edgeBorder,
    strokeWidth: 0.52,
  });
  return cmds;
}

/**
 * 1. `iso-stack`: Architectural thin 3D tilted gridded isometric Transformer/CNN slabs
 *    (exact CVPR / PlotNeuralNet perspective: etched spatial grid face + narrow 3D thickness spine).
 */
export function renderIsoStack(node, theme) {
  const { x, y, w, h } = node;
  const props = node.props || {};
  const MAX_ISO_GROUPS = 8;
  const MAX_ISO_LAYERS = 48;
  const rawGroups = Array.isArray(props.groups) && props.groups.length > 0
    ? props.groups
    : [{ count: clamp(props.count ?? 8, 1, 24, 8), role: node.role || 'primary', label: props.groupLabel || '' }];
  const scanLimit = Math.min(rawGroups.length, MAX_ISO_GROUPS * 4);
  const groups = [];
  let totalLayers = 0;
  for (let gi = 0; gi < scanLimit; gi += 1) {
    if (groups.length >= MAX_ISO_GROUPS || totalLayers >= MAX_ISO_LAYERS) break;
    const raw = rawGroups[gi];
    if (!raw || typeof raw !== 'object') continue;
    const count = Math.min(
      MAX_ISO_LAYERS - totalLayers,
      Math.round(clamp(raw.count ?? 1, 1, 24, 1)),
    );
    if (count <= 0) continue;
    groups.push({ ...raw, count, label: raw.label ? String(raw.label) : '' });
    totalLayers += count;
  }
  if (groups.length === 0) {
    const fallbackCount = Math.round(clamp(props.count ?? 8, 1, 24, 8));
    groups.push({ count: fallbackCount, role: node.role || 'primary', label: props.groupLabel ? String(props.groupLabel) : '' });
    totalLayers = fallbackCount;
  }
  const headerH = node.label ? 15 : 0;
  const footerH = node.sublabel ? 13 : 0;
  const groupLabelH = groups.some((g) => g.label) ? 20 : 0;

  const faceDx = clamp(Number(props.faceDx ?? 15), 8, 28, 15);
  const faceSkewY = clamp(Number(props.faceSkewY ?? 7), 3, 14, 7);
  const slabTop = y + headerH + groupLabelH + 2;
  const faceH = Math.max(24, h - headerH - footerH - groupLabelH - faceSkewY - 4);
  const groupGap = groups.length > 1 ? 6 : 0;
  const availW = Math.max(30, w - faceDx - groupGap * (groups.length - 1) - 6);
  const pitch = availW / Math.max(1, totalLayers);
  const thick = clamp(pitch * 0.34, 2.4, 5.2, 3.4);

  const commands = [];

  if (node.label) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + 11),
      text: node.label,
      fontSize: 10.0,
      fontWeight: 'bold',
      align: 'center',
      fill: theme.ink,
    });
  }

  let cursorX = x + 2;
  let emittedLayers = 0;
  for (let gi = 0; gi < groups.length; gi += 1) {
    const g = groups[gi];
    const count = Math.max(0, Math.min(g.count, 48 - emittedLayers));
    if (count === 0) break;
    emittedLayers += count;
    const gRole = g.role || node.role || 'primary';
    const ramp = theme.resolveRamp(gRole, 'primary');
    const gStart = cursorX;

    for (let i = 0; i < count; i += 1) {
      const sx = cursorX + i * pitch;
      commands.push(
        ...tiltedGriddedSlabCommands(sx, slabTop, faceDx, faceSkewY, faceH, thick, ramp, {
          frozen: gRole === 'frozen',
          gridCols: props.gridCols ?? 3,
          gridRows: props.gridRows ?? 9,
          seed: `${node.id}-g${gi}-l${i}`,
        }),
      );
    }

    const gWidth = count * pitch;
    if (g.label) {
      const brY = slabTop - 5.5;
      const xL = gStart + 2;
      const xR = gStart + gWidth + faceDx - 3;
      commands.push({
        type: 'polyline',
        points: [
          [round2(xL), round2(brY + 2.5)],
          [round2(xL), round2(brY)],
          [round2(xR), round2(brY)],
          [round2(xR), round2(brY + 2.5)],
        ],
        fill: 'none',
        stroke: gRole === 'frozen' ? '#94A3B8' : ramp.border,
        strokeWidth: 0.65,
      });
      commands.push({
        type: 'text',
        x: round2((xL + xR) / 2),
        y: round2(brY - 3.5),
        text: g.label,
        fontSize: 9.0,
        fontStyle: gRole === 'frozen' ? 'italic' : 'normal',
        fontWeight: gRole === 'frozen' ? 'normal' : 'bold',
        align: 'center',
        fill: gRole === 'frozen' ? theme.mutedInk : ramp.ink,
      });
    }
    cursorX += gWidth + groupGap;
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
 * 2. `tensor-3d`: True CVPR 3D gridded volumetric feature cube (e.g. 16 x 8 x 768)
 *    with crisp etched spatial lattice on front face + deep shaded 3D side/top faces.
 */
export function renderTensor3D(node, theme) {
  const { x, y, w, h } = node;
  const props = node.props || {};
  const ramp = theme.resolveRamp(node.role, 'primary');
  const dx = clamp(Number(props.depthX ?? Math.min(20, w * 0.30)), 6, 28, 16);
  const dy = clamp(Number(props.depthY ?? Math.min(13, h * 0.18)), 4, 20, 11);
  const topLabelH = node.label ? 15 : 0;
  const botLabelH = node.sublabel ? 13 : 0;

  const bx = x + 2;
  const by = y + topLabelH + dy + 2;
  const bw = Math.max(16, w - dx - 4);
  const bh = Math.max(18, h - topLabelH - botLabelH - dy - 4);

  const commands = [];
  if (node.label) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + 11),
      text: node.label,
      fontSize: 9.2,
      fontWeight: 'bold',
      align: 'center',
      fill: theme.ink,
    });
  }

  commands.push(
    ...isoBoxCommands(bx, by, bw, bh, dx, dy, ramp, 0.7, {
      topFill: shadeHex(ramp.fill, 0.45),
      frontFrom: shadeHex(ramp.fill, 0.15),
      frontTo: ramp.fill2,
      sideFill: ramp.strong,
      border: shadeHex(ramp.strong, -0.22),
    }),
  );

  // Fine spatial feature grid etched on front face (iconic CVPR feature cube look!)
  const gCols = clamp(Number(props.gridCols ?? 6), 0, 12, 6);
  const gRows = clamp(Number(props.gridRows ?? 9), 0, 14, 9);
  const rng = mulberry32(hashString(node.id || 'tensor3d'));
  if (gCols >= 2 && gRows >= 2) {
    const cw = bw / gCols;
    const ch = bh / gRows;
    for (let r = 0; r < gRows; r += 1) {
      for (let c = 0; c < gCols; c += 1) {
        const cxn = (c + 0.5) / gCols - 0.5;
        const cyn = (r + 0.5) / gRows - 0.46;
        const focus = Math.exp(-((cxn * 2.2) ** 2 + (cyn * 1.8) ** 2));
        const tone = clamp(0.18 + focus * 0.55 + (rng() - 0.5) * 0.18, 0.08, 0.88);
        commands.push({
          type: 'rect',
          x: round2(bx + c * cw + 0.25),
          y: round2(by + r * ch + 0.25),
          w: round2(Math.max(1, cw - 0.5)),
          h: round2(Math.max(1, ch - 0.5)),
          fill: blendHex(ramp.wash, ramp.strong, tone),
          stroke: '#FFFFFF',
          strokeWidth: 0.3,
          opacity: 0.92,
        });
      }
    }
    // Re-stroke front face crisp outline over cells
    commands.push({
      type: 'rect',
      x: round2(bx),
      y: round2(by),
      w: round2(bw),
      h: round2(bh),
      fill: 'none',
      stroke: shadeHex(ramp.strong, -0.22),
      strokeWidth: 0.72,
    });
  }

  // Internal channel depth slices on top & right side faces
  const slices = clamp(Number(props.slices ?? 4), 0, 8, 4);
  for (let i = 1; i < slices; i += 1) {
    const t = i / slices;
    commands.push({
      type: 'line',
      x1: round2(bx + dx * t),
      y1: round2(by - dy * t),
      x2: round2(bx + bw + dx * t),
      y2: round2(by - dy * t),
      stroke: '#FFFFFF',
      strokeWidth: 0.45,
      opacity: 0.55,
    });
    commands.push({
      type: 'line',
      x1: round2(bx + bw + dx * t),
      y1: round2(by - dy * t),
      x2: round2(bx + bw + dx * t),
      y2: round2(by + bh - dy * t),
      stroke: '#FFFFFF',
      strokeWidth: 0.4,
      opacity: 0.35,
    });
  }

  if (props.dimText) {
    commands.push({
      type: 'text',
      x: round2(bx + bw / 2),
      y: round2(by + bh / 2 + 3.5),
      text: props.dimText,
      fontSize: 9.8,
      fontWeight: 'bold',
      fontStyle: props.dimText.length <= 3 ? 'italic' : 'normal',
      align: 'center',
      fill: '#FFFFFF',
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
 * 3. `perspective-grid` (NEW — Tilted 3D isometric patch-grid / VAR multi-scale sheet).
 */
export function renderPerspectiveGrid(node, theme) {
  const { x, y, w, h } = node;
  const props = node.props || {};
  const cols = clamp(Number(props.cols ?? 5), 2, 10, 5);
  const rows = clamp(Number(props.rows ?? 10), 2, 14, 10);
  const ramp = theme.resolveRamp(node.role, 'primary');
  const secRamp = theme.resolveRamp('secondary', 'secondary');
  const topH = node.label ? 15 : 0;
  const botH = node.sublabel ? 13 : 0;
  const skewY = clamp(Number(props.skewY ?? Math.min(12, h * 0.12)), 4, 20, 9);
  const thick = clamp(Number(props.thickness ?? 3.5), 1.5, 8, 3.5);

  const gx = x + 3;
  const gy = y + topH + 2;
  const gw = Math.max(14, w - thick - 6);
  const gh = Math.max(24, h - topH - botH - skewY - 4);
  const rng = mulberry32(hashString(node.id || 'pgrid'));

  const commands = [];
  if (node.label) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + 11),
      text: node.label,
      fontSize: 9.2,
      fontWeight: 'bold',
      align: 'center',
      fill: theme.ink,
    });
  }

  // Right thickness bevel
  commands.push({
    type: 'polygon',
    points: [
      [round2(gx + gw), round2(gy + skewY)],
      [round2(gx + gw + thick), round2(gy + skewY)],
      [round2(gx + gw + thick), round2(gy + skewY + gh)],
      [round2(gx + gw), round2(gy + skewY + gh)],
    ],
    fill: ramp.strong,
    stroke: shadeHex(ramp.strong, -0.2),
    strokeWidth: 0.55,
  });

  // Etched perspective patch cells
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const u0 = c / cols;
      const u1 = (c + 1) / cols;
      const v0 = r / rows;
      const v1 = (r + 1) / rows;
      const pt = (u, v) => [round2(gx + u * gw), round2(gy + u * skewY + v * gh)];

      // Mimic natural cropped pedestrian tones (crimson upper body, charcoal lower, soft gray bg)
      const cxn = (u0 + u1) / 2 - 0.5;
      const cyn = (v0 + v1) / 2;
      let fill;
      if (Math.abs(cxn) < 0.28 && cyn > 0.18 && cyn < 0.54) {
        fill = blendHex(secRamp.fill, secRamp.strong, 0.35 + rng() * 0.5);
      } else if (Math.abs(cxn) < 0.24 && cyn >= 0.54 && cyn < 0.85) {
        fill = blendHex('#94A3B8', '#334155', 0.35 + rng() * 0.45);
      } else {
        fill = blendHex('#F1F5F9', ramp.fill2, 0.12 + rng() * 0.32);
      }

      commands.push({
        type: 'polygon',
        points: [pt(u0, v0), pt(u1, v0), pt(u1, v1), pt(u0, v1)],
        fill,
        stroke: '#FFFFFF',
        strokeWidth: 0.4,
      });
    }
  }

  // Outer crisp parallelogram outline
  commands.push({
    type: 'polygon',
    points: [
      [round2(gx), round2(gy)],
      [round2(gx + gw), round2(gy + skewY)],
      [round2(gx + gw), round2(gy + skewY + gh)],
      [round2(gx), round2(gy + gh)],
    ],
    fill: 'none',
    stroke: '#334155',
    strokeWidth: 0.72,
  });

  if (node.sublabel) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + h - 1.5),
      text: node.sublabel,
      fontSize: 9.0,
      fontStyle: 'italic',
      align: 'center',
      fill: theme.mutedInk,
    });
  }
  return { commands, isPlainBox: false };
}

/**
 * 4. `prism-layer` (NEW — Slim architectural 3D vertical prism for GeM / BNNeck / L2 norm / Pooling).
 */
export function renderPrismLayer(node, theme) {
  const { x, y, w, h } = node;
  const props = node.props || {};
  const ramp = theme.resolveRamp(node.role, 'primary');
  const topH = node.label ? 15 : 0;
  const botH = node.sublabel ? 13 : 0;
  const dx = clamp(Number(props.depthX ?? 6), 3, 14, 6);
  const dy = clamp(Number(props.depthY ?? 5), 3, 12, 5);
  const bw = clamp(Number(props.barWidth ?? Math.min(18, w - dx - 4)), 6, Math.max(8, w - dx - 2), 14);
  const bx = x + (w - bw - dx) / 2;
  const by = y + topH + dy + 2;
  const bh = Math.max(20, h - topH - botH - dy - 4);

  const commands = [];
  if (node.label) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + 11),
      text: node.label,
      fontSize: 9.0,
      fontWeight: 'bold',
      align: 'center',
      fill: theme.ink,
    });
  }

  commands.push(...isoBoxCommands(bx, by, bw, bh, dx, dy, ramp, 0.65));

  // Subtle horizontal feature ticks on front face
  const bins = clamp(Number(props.bins ?? 8), 0, 16, 8);
  if (bins >= 2) {
    for (let i = 1; i < bins; i += 1) {
      const ly = by + (bh * i) / bins;
      commands.push({
        type: 'line',
        x1: round2(bx + 0.5),
        y1: round2(ly),
        x2: round2(bx + bw - 0.5),
        y2: round2(ly),
        stroke: '#FFFFFF',
        strokeWidth: 0.45,
        opacity: 0.65,
      });
    }
  }

  if (node.sublabel) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + h - 1.5),
      text: node.sublabel,
      fontSize: 9.0,
      fontStyle: 'italic',
      align: 'center',
      fill: theme.mutedInk,
    });
  }
  return { commands, isPlainBox: false };
}

/**
 * 5. `heatmap-strip` (Exact video barcode craft — crisp discrete vertical/horizontal tonal tiles with white gaps, zero heavy box!).
 */
export function renderHeatmapStrip(node, theme) {
  const { x, y, w, h } = node;
  const props = node.props || {};
  const orientation = props.orientation || (h > w * 1.4 ? 'vertical' : 'horizontal');
  const bins = clamp(Number(props.bins ?? 11), 4, 24, 11);
  const ramp = theme.resolveRamp(node.role, 'secondary');
  const baseHex = props.color || ramp.strong;
  const topH = node.label ? 13 : 0;
  const botH = node.sublabel ? 12 : 0;
  const rng = mulberry32(hashString(node.id || 'hstrip'));

  const commands = [];
  if (node.label) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + 8.5),
      text: node.label,
      runs: Array.isArray(props.labelRuns) ? props.labelRuns : undefined,
      fontSize: 9.4,
      fontWeight: 'bold',
      fontStyle: node.label.length <= 3 ? 'italic' : 'normal',
      align: 'center',
      fill: theme.ink,
    });
  }

  if (orientation === 'vertical') {
    const barW = clamp(Number(props.barThickness ?? Math.min(11, w - 4)), 6, Math.max(6, w - 2), 10);
    const bx = x + (w - barW) / 2;
    const by = y + topH + 1;
    const bh = Math.max(18, h - topH - botH - 2);
    const gap = 0.9;
    const cellH = Math.max(1.5, (bh - gap * (bins - 1)) / bins);
    for (let i = 0; i < bins; i += 1) {
      const v = clamp(0.14 + 0.78 * Math.abs(Math.sin((i + 1) * 0.85 + rng() * 0.95)), 0.08, 0.96);
      commands.push({
        type: 'rect',
        x: round2(bx),
        y: round2(by + i * (cellH + gap)),
        w: round2(barW),
        h: round2(cellH),
        fill: shadeHex(baseHex, clamp(0.86 - v * 0.84, 0.02, 0.88)),
        stroke: 'none',
      });
    }
  } else {
    const barH = clamp(Number(props.barThickness ?? Math.min(11, Math.max(7, h - topH - botH - 2))), 6, Math.max(6, h - topH - botH), 10);
    const bx = x + 2;
    const bw = Math.max(18, w - 4);
    const by = y + topH + (h - topH - botH - barH) / 2;
    const gap = 0.85;
    const cellW = Math.max(1.5, (bw - gap * (bins - 1)) / bins);
    for (let i = 0; i < bins; i += 1) {
      const v = clamp(0.14 + 0.78 * Math.abs(Math.sin((i + 0.7) * 0.92 + rng() * 1.1)), 0.06, 0.96);
      commands.push({
        type: 'rect',
        x: round2(bx + i * (cellW + gap)),
        y: round2(by),
        w: round2(cellW),
        h: round2(barH),
        fill: shadeHex(baseHex, clamp(0.88 - v * 0.86, 0.02, 0.9)),
        stroke: 'none',
      });
    }
  }

  if (node.sublabel) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + h - 1),
      text: node.sublabel,
      runs: Array.isArray(props.sublabelRuns) ? props.sublabelRuns : undefined,
      fontSize: 9.0,
      fontStyle: 'italic',
      align: 'center',
      fill: theme.mutedInk,
    });
  }
  return { commands, isPlainBox: false };
}

/**
 * 6. `depth-stack`: SAM 2 style perspective-fading ghost layer stack (flat pure-paper, zero shadow).
 */
export function renderDepthStack(node, theme) {
  const { x, y, w, h } = node;
  const props = node.props || {};
  const ramp = theme.resolveRamp(node.role, 'primary');
  const layers = clamp(Number(props.layers ?? 4), 2, 6, 4);
  const stepX = clamp(Number(props.stepX ?? 4.5), 1, 18, 4.5);
  const stepY = clamp(Number(props.stepY ?? 4.0), 1, 18, 4.0);
  const botH = node.sublabel ? 14 : 0;
  const padX = stepX * (layers - 1);
  const padY = stepY * (layers - 1);
  const cardW = Math.max(24, w - padX - 4);
  const cardH = Math.max(22, h - botH - padY - 4);
  const rx = clamp(Number(props.rx ?? 6), 0, 24, 6);

  const commands = [];
  for (let i = layers - 1; i >= 1; i -= 1) {
    const gx = x + 2 + i * stepX;
    const gy = y + 2 + (layers - 1 - i) * stepY;
    const opacity = round2(0.18 + ((layers - 1 - i) / Math.max(1, layers - 1)) * 0.42);
    commands.push({
      type: 'rect',
      x: round2(gx),
      y: round2(gy),
      w: round2(cardW),
      h: round2(cardH),
      rx,
      fill: ramp.fill,
      stroke: 'none',
      opacity,
    });
  }

  const fx = x + 2;
  const fy = y + 2 + padY;
  commands.push({
    type: 'rect',
    x: round2(fx),
    y: round2(fy),
    w: round2(cardW),
    h: round2(cardH),
    rx,
    fill: ramp.fill,
    stroke: props.borderless ? 'none' : ramp.border,
    strokeWidth: props.borderless ? 0 : 0.85,
  });

  if (props.icon) {
    const iconSz = Math.min(16, cardH * 0.34);
    commands.push(
      ...renderIconCommands(props.icon, fx + (cardW - iconSz) / 2, fy + 7, iconSz, ramp.strong, 1.2),
    );
  }

  if (node.label) {
    const textY = props.icon ? fy + cardH * 0.70 : fy + cardH / 2 + (props.meta ? -2.5 : 3.5);
    commands.push({
      type: 'text',
      x: round2(fx + cardW / 2),
      y: round2(textY),
      text: node.label,
      fontSize: 9.6,
      fontWeight: 'bold',
      align: 'center',
      fill: ramp.ink,
    });
  }
  if (props.meta) {
    commands.push({
      type: 'text',
      x: round2(fx + cardW / 2),
      y: round2(fy + cardH / 2 + 10),
      text: props.meta,
      fontSize: 8.6,
      fontStyle: 'italic',
      align: 'center',
      fill: theme.mutedInk,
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
 * 7. `token-grid`: VGGT / LaBraM style crisp borderless token matrix floating directly on white paper
 *    (optional delicate dashed frame like LaBraM, zero heavy SaaS card!).
 */
export function renderTokenGrid(node, theme) {
  const { x, y, w, h } = node;
  const props = node.props || {};
  const cols = clamp(Number(props.cols ?? 3), 2, 10, 3);
  const rows = clamp(Number(props.rows ?? 4), 2, 10, 4);
  const ramp = theme.resolveRamp(node.role, 'primary');
  const secRamp = theme.resolveRamp(props.highlightRole || 'secondary', 'secondary');
  const topH = node.label ? 15 : 0;
  const botH = node.sublabel ? 14 : 0;
  const fx = x + 2;
  const fy = y + topH + 2;
  const fw = Math.max(20, w - 4);
  const fh = Math.max(20, h - topH - botH - 4);
  const pad = props.dashedFrame ? 5 : 2;
  const gap = 3.2;
  const cw = (fw - pad * 2 - gap * (cols - 1)) / cols;
  const ch = (fh - pad * 2 - gap * (rows - 1)) / rows;
  const rng = mulberry32(hashString(node.id || 'tgrid'));

  const commands = [];
  if (node.label) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + 11),
      text: node.label,
      fontSize: 9.6,
      fontWeight: 'bold',
      align: 'center',
      fill: theme.ink,
    });
  }

  if (props.dashedFrame) {
    commands.push({
      type: 'rect',
      x: round2(fx),
      y: round2(fy),
      w: round2(fw),
      h: round2(fh),
      rx: 2,
      fill: 'none',
      stroke: '#94A3B8',
      strokeWidth: 0.75,
      dash: '3,2.5',
    });
  }

  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      let tileFill;
      if (props.specialTopRow && r === 0) {
        tileFill = secRamp.strong;
      } else if (props.uniform) {
        tileFill = blendHex(ramp.fill2, ramp.strong, 0.35);
      } else {
        tileFill = blendHex(ramp.fill, ramp.strong, 0.15 + rng() * 0.55);
      }
      commands.push({
        type: 'rect',
        x: round2(fx + pad + c * (cw + gap)),
        y: round2(fy + pad + r * (ch + gap)),
        w: round2(Math.max(2, cw)),
        h: round2(Math.max(2, ch)),
        rx: 1.2,
        fill: tileFill,
        stroke: 'none',
      });
    }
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
 * 8. `mlp-graph`: VGGT Camera-Head style minimalist neural network floating naked on pure white paper.
 */
export function renderMlpGraph(node, theme) {
  const { x, y, w, h } = node;
  const props = node.props || {};
  const layers = Array.isArray(props.layers) && props.layers.length >= 2
    ? props.layers.slice(0, 4).map((n) => clamp(Number(n), 2, 6, 3))
    : [3, 4, 2];
  const ramp = theme.resolveRamp(node.role, 'primary');
  const topH = node.label ? 15 : 0;
  const botH = node.sublabel ? 14 : 0;
  const bx = x + 4;
  const by = y + topH + 4;
  const bw = Math.max(28, w - 8);
  const bh = Math.max(24, h - topH - botH - 8);

  const commands = [];
  if (node.label) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + 11),
      text: node.label,
      fontSize: 9.6,
      fontWeight: 'bold',
      align: 'center',
      fill: theme.ink,
    });
  }

  const nodeR = clamp(Math.min(bw / (layers.length * 4.2), bh / (Math.max(...layers) * 2.8)), 3.2, 5.8, 4.2);
  const padX = nodeR + 4;
  const padY = nodeR + 3;
  const coords = layers.map((count, li) => {
    const lx = bx + padX + ((bw - padX * 2) * li) / Math.max(1, layers.length - 1);
    const pts = [];
    for (let j = 0; j < count; j += 1) {
      const ly = count === 1
        ? by + bh / 2
        : by + padY + ((bh - padY * 2) * j) / (count - 1);
      pts.push([round2(lx), round2(ly)]);
    }
    return pts;
  });

  for (let li = 0; li < coords.length - 1; li += 1) {
    for (const a of coords[li]) {
      for (const b of coords[li + 1]) {
        commands.push({
          type: 'line',
          x1: a[0],
          y1: a[1],
          x2: b[0],
          y2: b[1],
          stroke: ramp.fill2,
          strokeWidth: 0.9,
        });
      }
    }
  }

  for (let li = 0; li < coords.length; li += 1) {
    const isOut = li === coords.length - 1;
    for (const [nx, ny] of coords[li]) {
      commands.push({
        type: 'ellipse',
        cx: nx,
        cy: ny,
        rx: round2(nodeR),
        ry: round2(nodeR),
        fill: isOut ? ramp.strong : ramp.fill,
        stroke: ramp.strong,
        strokeWidth: 0.95,
      });
    }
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
 * 9. `patch-grid`: Crisp flat patch grid floating cleanly on white paper.
 */
export function renderPatchGrid(node, theme) {
  const { x, y, w, h } = node;
  const props = node.props || {};
  const cols = clamp(Number(props.cols ?? 4), 2, 10, 4);
  const rows = clamp(Number(props.rows ?? 6), 2, 12, 6);
  const ramp = theme.resolveRamp(node.role, 'primary');
  const secRamp = theme.resolveRamp('secondary', 'secondary');
  const topH = node.label ? 15 : 0;
  const botH = node.sublabel ? 14 : 0;
  const gx = x + 3;
  const gy = y + topH + 2;
  const gw = Math.max(16, w - 6);
  const gh = Math.max(16, h - topH - botH - 4);
  const cellW = gw / cols;
  const cellH = gh / rows;

  const commands = [];
  if (node.label) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + 11),
      text: node.label,
      fontSize: 9.6,
      fontWeight: 'bold',
      align: 'center',
      fill: theme.ink,
    });
  }

  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const cxNorm = (c + 0.5) / cols - 0.5;
      const cyNorm = (r + 0.5) / rows - 0.48;
      const dist = Math.hypot(cxNorm * 1.4, cyNorm);
      const highlight = props.highlightCenter && dist < 0.34;
      const cellFill = highlight
        ? blendHex(secRamp.fill, secRamp.strong, clamp(0.5 - dist, 0.15, 0.65))
        : blendHex(ramp.wash, ramp.fill2, clamp(0.75 - dist * 0.85, 0.15, 0.72));
      commands.push({
        type: 'rect',
        x: round2(gx + c * cellW),
        y: round2(gy + r * cellH),
        w: round2(cellW),
        h: round2(cellH),
        fill: cellFill,
        stroke: '#FFFFFF',
        strokeWidth: 0.55,
      });
    }
  }
  commands.push({
    type: 'rect',
    x: round2(gx),
    y: round2(gy),
    w: round2(gw),
    h: round2(gh),
    fill: 'none',
    stroke: ramp.border,
    strokeWidth: 0.75,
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
 * 10. `token-strip`: Clean 1D segmented embedding / feature vector bar (zero SaaS outer card).
 */
export function renderTokenStrip(node, theme) {
  const { x, y, w, h } = node;
  const props = node.props || {};
  const orientation = props.orientation || (h >= w ? 'vertical' : 'horizontal');
  const segments = clamp(Number(props.segments ?? 8), 3, 18, 8);
  const ramp = theme.resolveRamp(node.role, 'primary');
  const topH = node.label ? 15 : 0;
  const botH = node.sublabel ? 14 : 0;

  const commands = [];
  if (node.label) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + 11),
      text: node.label,
      fontSize: 9.6,
      fontWeight: 'bold',
      fontStyle: node.label.length <= 2 ? 'italic' : 'normal',
      align: 'center',
      fill: theme.ink,
    });
  }

  if (orientation === 'vertical') {
    const barW = clamp(Number(props.barThickness ?? Math.min(13, w * 0.55)), 7, Math.max(7, w - 4), 11);
    const bx = x + (w - barW) / 2;
    const by = y + topH + 2;
    const bh = Math.max(20, h - topH - botH - 4);
    const segH = bh / segments;
    for (let i = 0; i < segments; i += 1) {
      const wave = 0.22 + 0.62 * Math.abs(Math.sin((i + 1) * 0.95));
      commands.push({
        type: 'rect',
        x: round2(bx),
        y: round2(by + i * segH),
        w: round2(barW),
        h: round2(segH),
        fill: i === 0 && props.clsToken ? theme.resolveRamp('secondary', 'secondary').strong : blendHex(ramp.wash, ramp.strong, wave),
        stroke: '#FFFFFF',
        strokeWidth: 0.45,
      });
    }
    commands.push({
      type: 'rect',
      x: round2(bx),
      y: round2(by),
      w: round2(barW),
      h: round2(bh),
      fill: 'none',
      stroke: ramp.border,
      strokeWidth: 0.7,
    });
  } else {
    const barH = clamp(Number(props.barThickness ?? Math.min(13, (h - topH - botH) * 0.55)), 7, Math.max(7, h - topH - botH - 4), 11);
    const bx = x + 3;
    const bw = Math.max(20, w - 6);
    const by = y + topH + (h - topH - botH - barH) / 2;
    const segW = bw / segments;
    const paletteParts = Array.isArray(props.segmentRoles) ? props.segmentRoles : null;
    for (let i = 0; i < segments; i += 1) {
      const segRamp = paletteParts ? theme.resolveRamp(paletteParts[i % paletteParts.length], 'primary') : ramp;
      const wave = 0.22 + 0.62 * Math.abs(Math.sin((i + 1.2) * 0.85));
      commands.push({
        type: 'rect',
        x: round2(bx + i * segW),
        y: round2(by),
        w: round2(segW),
        h: round2(barH),
        fill: blendHex(segRamp.wash, segRamp.strong, wave),
        stroke: '#FFFFFF',
        strokeWidth: 0.45,
      });
    }
    commands.push({
      type: 'rect',
      x: round2(bx),
      y: round2(by),
      w: round2(bw),
      h: round2(barH),
      fill: 'none',
      stroke: ramp.border,
      strokeWidth: 0.7,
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
 * 11. `trapezoid`: SAM 2 style flat crisp tapered funnel (zero shadow).
 */
export function renderTrapezoid(node, theme) {
  const { x, y, w, h } = node;
  const props = node.props || {};
  const taper = props.taper || 'right';
  const ratio = clamp(Number(props.ratio ?? 0.58), 0.28, 0.88, 0.58);
  const ramp = theme.resolveRamp(node.role, 'primary');
  const padY = node.sublabel ? 14 : 2;
  const bh = Math.max(20, h - padY - 2);

  let points;
  if (taper === 'right') {
    const dy = (bh * (1 - ratio)) / 2;
    points = [[x + 2, y + 2], [x + w - 2, y + 2 + dy], [x + w - 2, y + 2 + bh - dy], [x + 2, y + 2 + bh]];
  } else if (taper === 'left') {
    const dy = (bh * (1 - ratio)) / 2;
    points = [[x + 2, y + 2 + dy], [x + w - 2, y + 2], [x + w - 2, y + 2 + bh], [x + 2, y + 2 + bh - dy]];
  } else if (taper === 'down') {
    const dx = (w * (1 - ratio)) / 2;
    points = [[x + 2, y + 2], [x + w - 2, y + 2], [x + w - 2 - dx, y + 2 + bh], [x + 2 + dx, y + 2 + bh]];
  } else {
    const dx = (w * (1 - ratio)) / 2;
    points = [[x + 2 + dx, y + 2], [x + w - 2 - dx, y + 2], [x + w - 2, y + 2 + bh], [x + 2, y + 2 + bh]];
  }

  const commands = [
    {
      type: 'polygon',
      points: points.map(([px, py]) => [round2(px), round2(py)]),
      fill: ramp.fill,
      stroke: props.borderless ? 'none' : ramp.border,
      strokeWidth: props.borderless ? 0 : 0.85,
    },
  ];
  if (node.label) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + 2 + bh / 2 + 3.5),
      text: node.label,
      fontSize: 9.6,
      fontWeight: 'bold',
      align: 'center',
      fill: ramp.ink,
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
 * 12. `attention-heatmap`: Crisp publication attention matrix (zero outer card/shadow).
 */
export function renderAttentionHeatmap(node, theme) {
  const { x, y, w, h } = node;
  const props = node.props || {};
  const size = clamp(Number(props.gridSize ?? 7), 4, 10, 7);
  const ramp = theme.resolveRamp(node.role, 'primary');
  const topH = node.label ? 15 : 0;
  const botH = node.sublabel ? 14 : 0;
  const side = Math.max(4, Math.min(w - 6, h - topH - botH - 4));
  const gx = x + (w - side) / 2;
  const gy = y + topH + 2;
  const cell = side / size;

  const commands = [];
  if (node.label) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + 11),
      text: node.label,
      fontSize: 9.6,
      fontWeight: 'bold',
      align: 'center',
      fill: theme.ink,
    });
  }

  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      const causalMasked = props.causal && c > r;
      let intensity = 0.08;
      if (!causalMasked) {
        const dist = Math.abs(r - c);
        if (dist === 0) intensity = 0.92;
        else if (dist === 1) intensity = 0.56;
        else if (c === 0) intensity = 0.65;
        else if (dist === 2) intensity = 0.28;
        else intensity = 0.1 + 0.12 * Math.abs(Math.sin(r * 1.7 + c * 2.1));
      }
      const fill = causalMasked
        ? '#F3F4F6'
        : props.colormap
          ? sampleColormap(props.colormap, intensity)
          : blendHex(ramp.wash, ramp.strong, intensity);
      commands.push({
        type: 'rect',
        x: round2(gx + c * cell),
        y: round2(gy + r * cell),
        w: round2(cell),
        h: round2(cell),
        fill,
        stroke: '#FFFFFF',
        strokeWidth: 0.4,
      });
    }
  }
  commands.push({
    type: 'rect',
    x: round2(gx),
    y: round2(gy),
    w: round2(side),
    h: round2(side),
    fill: 'none',
    stroke: ramp.border,
    strokeWidth: 0.75,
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
 * 13. `image-slot`: Crisp photographic frame — supports real base64 images OR procedural 3D-lit
 *     studio anatomical figure + soft semantic part confidence heatmap (zero stick-figure clipart!).
 */
export function renderImageSlot(node, theme) {
  const { x, y, w, h } = node;
  const props = node.props || {};
  const topH = node.label ? 14 : 0;
  const botH = node.sublabel ? 13 : 0;
  const bx = x + 1;
  const by = y + topH + 1;
  const bw = Math.max(20, w - 2);
  const bh = Math.max(24, h - topH - botH - 2);
  const ramp = theme.resolveRamp(node.role, 'primary');
  const secRamp = theme.resolveRamp('secondary', 'secondary');

  const commands = [];
  if (node.label) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + 10.5),
      text: node.label,
      fontSize: 9.2,
      fontWeight: 'bold',
      align: 'center',
      fill: theme.ink,
    });
  }

  if (props.src) {
    commands.push({
      type: 'image',
      x: round2(bx),
      y: round2(by),
      w: round2(bw),
      h: round2(bh),
      src: props.src,
    });
    commands.push({
      type: 'rect',
      x: round2(bx),
      y: round2(by),
      w: round2(bw),
      h: round2(bh),
      fill: 'none',
      stroke: '#475569',
      strokeWidth: 0.65,
    });
  } else {
    const motif = props.motif || 'spatial-field';
    const isField = motif === 'spatial-field' || motif === 'photo' || motif === 'grid-overlay';
    const isRegion = motif === 'region-mask';
    const highlightPart = props.highlightPart || props.focus || 'global';
    const cmapName = props.colormap || theme.colormap || 'batlow';
    const cx = bx + bw / 2;

    let procKind = 'spatial-field';
    let fallbackCommands = [];

    if (isField || isRegion) {
      procKind = isField ? 'spatial-field' : 'region-mask';
      // Crisp pure-vector multi-cell scientific heatmap fallback (used in Visio and Python-less CI)
      const fCols = 5;
      const fRows = 5;
      const cw = bw / fCols;
      const ch = bh / fRows;
      const regionFocusMap = Object.assign(Object.create(null), {
        r1: [0.34, 0.26], r2: [0.52, 0.46], r3: [0.28, 0.66], r4: [0.70, 0.64], global: [0.5, 0.48],
      });
      const [fcx, fcy] = Object.hasOwn(regionFocusMap, highlightPart) ? regionFocusMap[highlightPart] : [0.46, 0.48];
      for (let r = 0; r < fRows; r += 1) {
        for (let c = 0; c < fCols; c += 1) {
          const u = (c + 0.5) / fCols;
          const v = (r + 0.5) / fRows;
          const d = Math.hypot((u - fcx) * 2.1, (v - fcy) * 2.1);
          const val = clamp(Math.exp(-(d * d)), 0.08, 0.96);
          const cellFill = isField
            ? blendHex(ramp.wash, ramp.strong, val)
            : blendHex('#F4F6F8', secRamp.strong, val * 0.85);
          fallbackCommands.push({
            type: 'rect',
            x: round2(bx + c * cw),
            y: round2(by + r * ch),
            w: round2(cw + 0.2),
            h: round2(ch + 0.2),
            fill: cellFill,
            stroke: 'none',
          });
        }
      }
    } else {
      procKind = 'figure-part';
      fallbackCommands = [
        { type: 'rect', x: round2(bx), y: round2(by), w: round2(bw), h: round2(bh), fill: '#ECEEF1', stroke: 'none' },
        { type: 'ellipse', cx: round2(cx), cy: round2(by + bh * 0.5), rx: round2(bw * 0.28), ry: round2(bh * 0.34), fill: secRamp.fill2, stroke: secRamp.border, strokeWidth: 0.7 },
      ];
    }

    commands.push({
      type: 'procedural-image',
      id: `proc-${node.id}-fig`,
      kind: procKind,
      x: round2(bx),
      y: round2(by),
      w: round2(bw),
      h: round2(bh),
      widthPx: Math.round(clamp(bw * 2.4, 96, 260, 160)),
      heightPx: Math.round(clamp(bh * 2.4, 96, 260, 160)),
      focus: highlightPart,
      colormap: cmapName,
      seed: hashString(node.id || 'fig') % 10000,
      fallbackCommands,
    });

    if (motif === 'grid-overlay' || props.patchGrid) {
      const pCols = clamp(Number(props.patchGrid?.[0] ?? 4), 2, 10, 4);
      const pRows = clamp(Number(props.patchGrid?.[1] ?? 4), 2, 10, 4);
      const gridCmds = [];
      for (let i = 1; i < pCols; i += 1) {
        const gx = round2(bx + (bw * i) / pCols);
        gridCmds.push({ op: 'M', x: gx, y: round2(by) }, { op: 'L', x: gx, y: round2(by + bh) });
      }
      for (let j = 1; j < pRows; j += 1) {
        const gy = round2(by + (bh * j) / pRows);
        gridCmds.push({ op: 'M', x: round2(bx), y: gy }, { op: 'L', x: round2(bx + bw), y: gy });
      }
      if (gridCmds.length > 0) {
        commands.push({
          type: 'path',
          cmds: gridCmds,
          fill: 'none',
          stroke: '#FFFFFF',
          strokeWidth: 0.75,
          opacity: 0.82,
        });
      }
    }

    const safeBorder = typeof props.borderColor === 'string' && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(props.borderColor.trim())
      ? props.borderColor.trim()
      : (isField ? '#475569' : '#CBD5E1');
    commands.push({
      type: 'rect',
      x: round2(bx),
      y: round2(by),
      w: round2(bw),
      h: round2(bh),
      fill: 'none',
      stroke: safeBorder,
      strokeWidth: 0.65,
    });
  }

  if (node.sublabel) {
    const safeSubColor = typeof props.sublabelColor === 'string' && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(props.sublabelColor.trim())
      ? props.sublabelColor.trim()
      : theme.mutedInk;
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + h - 1.5),
      text: node.sublabel,
      fontSize: 9.0,
      fontWeight: props.sublabelBold ? 'bold' : 'normal',
      align: 'center',
      fill: safeSubColor,
    });
  }
  return { commands, isPlainBox: false };
}

/**
 * 14. `layer-bar`: LaBraM-style clean flat architectural layer bar (Conv / GroupNorm / GELU / LN / Add & Norm).
 */
export function renderLayerBar(node, theme) {
  const { x, y, w, h } = node;
  const props = node.props || {};
  const ramp = theme.resolveRamp(node.role, 'neutral');
  const botH = node.sublabel ? 12 : 0;
  const bh = Math.max(16, h - botH);

  const commands = [
    {
      type: 'rect',
      x: round2(x),
      y: round2(y),
      w: round2(w),
      h: round2(bh),
      rx: clamp(Number(props.rx ?? 3), 0, 40, 3),
      fill: props.hollow ? '#FFFFFF' : ramp.fill,
      stroke: props.borderless ? 'none' : ramp.border,
      strokeWidth: props.borderless ? 0 : 0.75,
    },
  ];
  if (node.label) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + bh / 2 + 3.2),
      text: node.label,
      fontSize: clamp(Number(props.fontSize ?? 9.0), 6, 32, 9.0),
      fontWeight: 'bold',
      align: 'center',
      fill: ramp.ink,
    });
  }
  if (node.sublabel) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + h - 1),
      text: node.sublabel,
      runs: Array.isArray(props.sublabelRuns) ? props.sublabelRuns : undefined,
      fontSize: 9.0,
      fontStyle: 'italic',
      align: 'center',
      fill: theme.mutedInk,
    });
  }
  return { commands, isPlainBox: false };
}

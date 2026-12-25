import { clamp, hashString, mulberry32, round2, shadeHex } from '../core/util.mjs';

/**
 * Helper to draw an isometric 3D slab/box at (x, y, w, h) with depth (dx, dy).
 */
function isoBoxCommands(x, y, w, h, dx, dy, baseHex, strokeHex, strokeWidth = 0.85, fillFront = null) {
  const front = fillFront || shadeHex(baseHex, 0.72);
  const top = shadeHex(baseHex, 0.52);
  const side = shadeHex(baseHex, 0.25);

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
      stroke: strokeHex,
      strokeWidth,
    },
    // Right side face
    {
      type: 'polygon',
      points: [
        [round2(x + w), round2(y)],
        [round2(x + w + dx), round2(y - dy)],
        [round2(x + w + dx), round2(y + h - dy)],
        [round2(x + w), round2(y + h)],
      ],
      fill: side,
      stroke: strokeHex,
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
      fill: front,
      stroke: strokeHex,
      strokeWidth,
    },
  ];
}

/**
 * 1. `iso-stack`: 3D isometric stacked transformer/CNN layers (e.g., Blocks 1-4 frozen gray + Blocks 5-12 adapted blue).
 */
export function renderIsoStack(node, theme) {
  const { x, y, w, h } = node;
  const props = node.props || {};
  const rawGroups = Array.isArray(props.groups) && props.groups.length > 0
    ? props.groups
    : [{ count: clamp(props.count ?? 6, 1, 24, 6), role: node.role || 'primary', label: props.groupLabel || '' }];
  const groups = rawGroups.slice(0, 8).map((g) => ({
    ...g,
    count: Math.round(clamp(g.count ?? 1, 1, 24, 1)),
  }));
  const totalLayers = Math.min(48, groups.reduce((acc, g) => acc + g.count, 0));
  const headerH = node.label ? 16 : 0;
  const footerH = node.sublabel ? 14 : 0;
  const groupLabelH = groups.some((g) => g.label) ? 14 : 0;
  const depthX = clamp(Number(props.depthX ?? 6), 3, 12);
  const depthY = clamp(Number(props.depthY ?? 6), 3, 12);
  const slabTop = y + headerH + groupLabelH + depthY + 2;
  const slabH = Math.max(24, h - headerH - footerH - groupLabelH - depthY - 4);
  const groupGap = groups.length > 1 ? 8 : 0;
  const availW = w - depthX - groupGap * (groups.length - 1) - 4;
  const pitch = availW / Math.max(1, totalLayers);
  const slabW = clamp(pitch * 0.72, 4.5, 16);

  const commands = [];

  if (node.label) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + 11),
      text: node.label,
      fontSize: 10,
      fontWeight: 'bold',
      align: 'center',
      fill: theme.ink,
    });
  }

  let cursorX = x + 2;
  let emittedLayers = 0;
  for (const g of groups) {
    const count = Math.max(0, Math.min(g.count, 48 - emittedLayers));
    if (count === 0) break;
    emittedLayers += count;
    const gColor = theme.resolveRoleColor(g.role || node.role, 'primary');
    const gStart = cursorX;
    for (let i = 0; i < count; i += 1) {
      const sx = cursorX + i * pitch;
      commands.push(...isoBoxCommands(sx, slabTop, slabW, slabH, depthX, depthY, gColor, theme.darken(gColor, -0.25), 0.75));
      if (props.adapterStripe && g.adapted) {
        commands.push({
          type: 'rect',
          x: round2(sx + 1),
          y: round2(slabTop + slabH - 7),
          w: round2(Math.max(2, slabW - 2)),
          h: 5,
          fill: theme.roles.secondary,
          stroke: 'none',
        });
      }
    }
    const gWidth = count * pitch;
    if (g.label) {
      commands.push({
        type: 'text',
        x: round2(gStart + gWidth / 2),
        y: round2(y + headerH + 10),
        text: g.label,
        fontSize: 8.8,
        fontWeight: g.role === 'frozen' ? 'normal' : 'bold',
        align: 'center',
        fill: g.role === 'frozen' ? theme.mutedInk : gColor,
      });
    }
    cursorX += gWidth + groupGap;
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
 * 2. `tensor-3d`: Volumetric 3D feature map / tensor cube with optional internal slices.
 */
export function renderTensor3D(node, theme) {
  const { x, y, w, h } = node;
  const props = node.props || {};
  const color = theme.resolveRoleColor(node.role, 'primary');
  const stroke = theme.darken(color, -0.28);
  const dx = clamp(Number(props.depthX ?? Math.min(18, w * 0.28)), 6, 24);
  const dy = clamp(Number(props.depthY ?? Math.min(14, h * 0.22)), 5, 18);
  const topLabelH = node.label ? 14 : 0;
  const botLabelH = node.sublabel ? 14 : 0;

  const bx = x + 2;
  const by = y + topLabelH + dy + 2;
  const bw = Math.max(16, w - dx - 4);
  const bh = Math.max(16, h - topLabelH - botLabelH - dy - 4);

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

  commands.push(...isoBoxCommands(bx, by, bw, bh, dx, dy, color, stroke, 0.95));

  // Optional internal feature slices
  const slices = clamp(Number(props.slices ?? 3), 0, 8);
  for (let i = 1; i < slices; i += 1) {
    const t = i / slices;
    commands.push({
      type: 'line',
      x1: round2(bx + dx * t),
      y1: round2(by - dy * t),
      x2: round2(bx + bw + dx * t),
      y2: round2(by - dy * t),
      stroke,
      strokeWidth: 0.55,
      opacity: 0.55,
    });
    commands.push({
      type: 'line',
      x1: round2(bx + bw + dx * t),
      y1: round2(by - dy * t),
      x2: round2(bx + bw + dx * t),
      y2: round2(by + bh - dy * t),
      stroke,
      strokeWidth: 0.55,
      opacity: 0.55,
    });
  }

  if (props.dimText) {
    commands.push({
      type: 'text',
      x: round2(bx + bw / 2),
      y: round2(by + bh / 2 + 3),
      text: props.dimText,
      fontSize: 8.8,
      fontWeight: 'bold',
      align: 'center',
      fill: stroke,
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
 * 3. `patch-grid`: Visual patchification / input tokenization grid.
 */
export function renderPatchGrid(node, theme) {
  const { x, y, w, h } = node;
  const props = node.props || {};
  const cols = clamp(Number(props.cols ?? 4), 2, 10);
  const rows = clamp(Number(props.rows ?? 6), 2, 12);
  const color = theme.resolveRoleColor(node.role, 'primary');
  const sec = theme.roles.secondary;
  const topH = node.label ? 14 : 0;
  const botH = node.sublabel ? 14 : 0;
  const gx = x + 3;
  const gy = y + topH + 2;
  const gw = Math.max(16, w - 6);
  const gh = Math.max(16, h - topH - botH - 4);
  const cellW = gw / cols;
  const cellH = gh / rows;
  const rng = mulberry32(hashString(node.id || 'patch'));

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

  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const v = rng();
      const highlight = props.highlightCenter && r >= 1 && r <= rows - 2 && c >= 1 && c <= cols - 2;
      const cellFill = highlight
        ? shadeHex(sec, 0.45 + v * 0.35)
        : shadeHex(color, 0.35 + v * 0.55);
      commands.push({
        type: 'rect',
        x: round2(gx + c * cellW + 0.6),
        y: round2(gy + r * cellH + 0.6),
        w: round2(Math.max(1.5, cellW - 1.2)),
        h: round2(Math.max(1.5, cellH - 1.2)),
        rx: 0.8,
        fill: cellFill,
        stroke: '#FFFFFF',
        strokeWidth: 0.6,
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
    stroke: theme.darken(color, -0.2),
    strokeWidth: 0.9,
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
 * 4. `token-strip`: 1D segmented embedding / feature vector bar (vertical or horizontal).
 */
export function renderTokenStrip(node, theme) {
  const { x, y, w, h } = node;
  const props = node.props || {};
  const orientation = props.orientation || (h >= w ? 'vertical' : 'horizontal');
  const segments = clamp(Number(props.segments ?? 8), 3, 18);
  const color = theme.resolveRoleColor(node.role, 'primary');
  const topH = node.label ? 14 : 0;
  const botH = node.sublabel ? 14 : 0;
  const rng = mulberry32(hashString(node.id || 'strip'));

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

  if (orientation === 'vertical') {
    const barW = clamp(Number(props.barThickness ?? Math.min(18, w * 0.55)), 8, w - 4);
    const bx = x + (w - barW) / 2;
    const by = y + topH + 2;
    const bh = Math.max(18, h - topH - botH - 4);
    const segH = bh / segments;
    for (let i = 0; i < segments; i += 1) {
      const shade = 0.25 + rng() * 0.62;
      commands.push({
        type: 'rect',
        x: round2(bx),
        y: round2(by + i * segH),
        w: round2(barW),
        h: round2(segH),
        fill: shadeHex(color, shade),
        stroke: '#FFFFFF',
        strokeWidth: 0.65,
      });
    }
    commands.push({
      type: 'rect',
      x: round2(bx),
      y: round2(by),
      w: round2(barW),
      h: round2(bh),
      fill: 'none',
      stroke: theme.darken(color, -0.25),
      strokeWidth: 0.9,
    });
  } else {
    const barH = clamp(Number(props.barThickness ?? Math.min(16, (h - topH - botH) * 0.65)), 8, Math.max(8, h - topH - botH - 4));
    const bx = x + 3;
    const bw = Math.max(20, w - 6);
    const by = y + topH + (h - topH - botH - barH) / 2;
    const segW = bw / segments;
    const paletteParts = Array.isArray(props.segmentRoles) ? props.segmentRoles : null;
    for (let i = 0; i < segments; i += 1) {
      const segColor = paletteParts
        ? theme.resolveRoleColor(paletteParts[i % paletteParts.length], 'primary')
        : color;
      const shade = 0.22 + rng() * 0.58;
      commands.push({
        type: 'rect',
        x: round2(bx + i * segW),
        y: round2(by),
        w: round2(segW),
        h: round2(barH),
        fill: shadeHex(segColor, shade),
        stroke: '#FFFFFF',
        strokeWidth: 0.65,
      });
    }
    commands.push({
      type: 'rect',
      x: round2(bx),
      y: round2(by),
      w: round2(bw),
      h: round2(barH),
      fill: 'none',
      stroke: theme.darken(color, -0.25),
      strokeWidth: 0.9,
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
 * 5. `trapezoid`: Dimensional projection / pooling / encoder-decoder funnel shape.
 */
export function renderTrapezoid(node, theme) {
  const { x, y, w, h } = node;
  const props = node.props || {};
  const taper = props.taper || 'right'; // 'right' | 'left' | 'down' | 'up'
  const ratio = clamp(Number(props.ratio ?? 0.56), 0.25, 0.88);
  const color = theme.resolveRoleColor(node.role, 'primary');
  const stroke = theme.darken(color, -0.24);
  const fill = shadeHex(color, 0.84);
  const padY = node.sublabel ? 12 : 2;
  const bh = Math.max(16, h - padY - 2);

  let points;
  if (taper === 'right') {
    const dy = (bh * (1 - ratio)) / 2;
    points = [
      [x + 2, y + 2],
      [x + w - 2, y + 2 + dy],
      [x + w - 2, y + 2 + bh - dy],
      [x + 2, y + 2 + bh],
    ];
  } else if (taper === 'left') {
    const dy = (bh * (1 - ratio)) / 2;
    points = [
      [x + 2, y + 2 + dy],
      [x + w - 2, y + 2],
      [x + w - 2, y + 2 + bh],
      [x + 2, y + 2 + bh - dy],
    ];
  } else if (taper === 'down') {
    const dx = (w * (1 - ratio)) / 2;
    points = [
      [x + 2, y + 2],
      [x + w - 2, y + 2],
      [x + w - 2 - dx, y + 2 + bh],
      [x + 2 + dx, y + 2 + bh],
    ];
  } else {
    const dx = (w * (1 - ratio)) / 2;
    points = [
      [x + 2 + dx, y + 2],
      [x + w - 2 - dx, y + 2],
      [x + w - 2, y + 2 + bh],
      [x + 2, y + 2 + bh],
    ];
  }

  const commands = [
    {
      type: 'polygon',
      points: points.map(([px, py]) => [round2(px), round2(py)]),
      fill,
      stroke,
      strokeWidth: theme.style.strokeWidth,
    },
  ];

  if (node.label) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + 2 + bh / 2 + 3.5),
      text: node.label,
      fontSize: 9.5,
      fontWeight: 'bold',
      align: 'center',
      fill: theme.ink,
    });
  }
  if (node.sublabel) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + h - 1),
      text: node.sublabel,
      fontSize: 8.8,
      align: 'center',
      fill: theme.mutedInk,
    });
  }
  return { commands, isPlainBox: false };
}

/**
 * 6. `attention-heatmap`: Self/cross-attention matrix visualization.
 */
export function renderAttentionHeatmap(node, theme) {
  const { x, y, w, h } = node;
  const props = node.props || {};
  const size = clamp(Number(props.gridSize ?? 6), 4, 10);
  const color = theme.resolveRoleColor(node.role, 'primary');
  const topH = node.label ? 14 : 0;
  const botH = node.sublabel ? 14 : 0;
  const side = Math.min(w - 8, h - topH - botH - 4);
  const gx = x + (w - side) / 2;
  const gy = y + topH + 2;
  const cell = side / size;
  const rng = mulberry32(hashString(node.id || 'attn'));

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

  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      const diagBias = r === c ? 0.15 : Math.abs(r - c) === 1 ? 0.42 : 0.72;
      const causalMasked = props.causal && c > r;
      const shade = causalMasked ? 0.96 : clamp(diagBias + (rng() - 0.5) * 0.22, 0.08, 0.94);
      commands.push({
        type: 'rect',
        x: round2(gx + c * cell),
        y: round2(gy + r * cell),
        w: round2(cell),
        h: round2(cell),
        fill: causalMasked ? '#F3F4F6' : shadeHex(color, shade),
        stroke: '#FFFFFF',
        strokeWidth: 0.45,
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
    stroke: theme.darken(color, -0.25),
    strokeWidth: 0.9,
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
 * 7. `image-slot`: Sample visual / silhouette / anatomical-parts cutout slot (supports real image or clean schematic figure).
 */
export function renderImageSlot(node, theme) {
  const { x, y, w, h } = node;
  const props = node.props || {};
  const topH = node.label ? 14 : 0;
  const botH = node.sublabel ? 14 : 0;
  const bx = x + 2;
  const by = y + topH + 2;
  const bw = Math.max(20, w - 4);
  const bh = Math.max(20, h - topH - botH - 4);
  const color = theme.resolveRoleColor(node.role, 'primary');
  const sec = theme.roles.secondary;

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

  if (props.src) {
    commands.push({
      type: 'image',
      x: round2(bx),
      y: round2(by),
      w: round2(bw),
      h: round2(bh),
      src: props.src,
    });
  } else {
    // Crisp academic vector placeholder motif (human silhouette / scene patches, never empty grey box)
    commands.push({
      type: 'rect',
      x: round2(bx),
      y: round2(by),
      w: round2(bw),
      h: round2(bh),
      rx: 3,
      fill: '#F1F5F9',
      stroke: theme.hairline,
      strokeWidth: 0.9,
    });

    const motif = props.motif || 'silhouette';
    const cx = bx + bw / 2;
    if (motif === 'silhouette') {
      const highlightPart = props.highlightPart || 'all';
      const partFill = (part) => {
        if (highlightPart === 'all') return part === 'head' || part === 'torso' ? shadeHex(sec, 0.35) : shadeHex(color, 0.4);
        return highlightPart === part ? sec : '#CBD5E1';
      };
      // Head
      commands.push({
        type: 'ellipse',
        cx: round2(cx),
        cy: round2(by + bh * 0.19),
        rx: round2(Math.min(bw * 0.16, bh * 0.1)),
        ry: round2(Math.min(bw * 0.16, bh * 0.1)),
        fill: partFill('head'),
        stroke: theme.ink,
        strokeWidth: 0.65,
      });
      // Torso
      commands.push({
        type: 'rect',
        x: round2(cx - bw * 0.18),
        y: round2(by + bh * 0.31),
        w: round2(bw * 0.36),
        h: round2(bh * 0.31),
        rx: 4,
        fill: partFill('torso'),
        stroke: theme.ink,
        strokeWidth: 0.65,
      });
      // Arms
      commands.push({
        type: 'rect',
        x: round2(cx - bw * 0.31),
        y: round2(by + bh * 0.33),
        w: round2(bw * 0.11),
        h: round2(bh * 0.28),
        rx: 3,
        fill: partFill('arms'),
        stroke: theme.ink,
        strokeWidth: 0.6,
      });
      commands.push({
        type: 'rect',
        x: round2(cx + bw * 0.2),
        y: round2(by + bh * 0.33),
        w: round2(bw * 0.11),
        h: round2(bh * 0.28),
        rx: 3,
        fill: partFill('arms'),
        stroke: theme.ink,
        strokeWidth: 0.6,
      });
      // Legs
      commands.push({
        type: 'rect',
        x: round2(cx - bw * 0.16),
        y: round2(by + bh * 0.64),
        w: round2(bw * 0.13),
        h: round2(bh * 0.29),
        rx: 3,
        fill: partFill('legs'),
        stroke: theme.ink,
        strokeWidth: 0.6,
      });
      commands.push({
        type: 'rect',
        x: round2(cx + bw * 0.03),
        y: round2(by + bh * 0.64),
        w: round2(bw * 0.13),
        h: round2(bh * 0.29),
        rx: 3,
        fill: partFill('legs'),
        stroke: theme.ink,
        strokeWidth: 0.6,
      });
    } else if (motif === 'grid-overlay') {
      // Scene silhouette with subtle patch grid overlay
      commands.push({
        type: 'ellipse',
        cx: round2(cx),
        cy: round2(by + bh * 0.24),
        rx: round2(bw * 0.15),
        ry: round2(bh * 0.11),
        fill: shadeHex(sec, 0.52),
        stroke: 'none',
      });
      commands.push({
        type: 'rect',
        x: round2(cx - bw * 0.22),
        y: round2(by + bh * 0.36),
        w: round2(bw * 0.44),
        h: round2(bh * 0.44),
        rx: 5,
        fill: shadeHex(color, 0.56),
        stroke: 'none',
      });
      for (let i = 1; i < 4; i += 1) {
        commands.push({
          type: 'line',
          x1: round2(bx + (bw * i) / 4),
          y1: round2(by),
          x2: round2(bx + (bw * i) / 4),
          y2: round2(by + bh),
          stroke: '#FFFFFF',
          strokeWidth: 0.65,
          opacity: 0.85,
        });
      }
      for (let j = 1; j < 6; j += 1) {
        commands.push({
          type: 'line',
          x1: round2(bx),
          y1: round2(by + (bh * j) / 6),
          x2: round2(bx + bw),
          y2: round2(by + (bh * j) / 6),
          stroke: '#FFFFFF',
          strokeWidth: 0.65,
          opacity: 0.85,
        });
      }
    }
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
 * 8. `layer-bar`: Compact slim normalization/head capsule (e.g. BNNeck, LN, Softmax) with clean hairline style.
 */
export function renderLayerBar(node, theme) {
  const { x, y, w, h } = node;
  const props = node.props || {};
  const color = theme.resolveRoleColor(node.role, 'neutral');
  const stroke = theme.darken(color, -0.18);
  const fill = props.hollow ? '#FFFFFF' : shadeHex(color, 0.88);
  const botH = node.sublabel ? 12 : 0;
  const bh = Math.max(16, h - botH);

  const commands = [
    {
      type: 'rect',
      x: round2(x),
      y: round2(y),
      w: round2(w),
      h: round2(bh),
      rx: Math.min(4, bh / 4),
      fill,
      stroke,
      strokeWidth: 1.0,
    },
  ];
  if (node.label) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + bh / 2 + 3.2),
      text: node.label,
      fontSize: 9.0,
      fontWeight: 'bold',
      align: 'center',
      fill: theme.ink,
    });
  }
  if (node.sublabel) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + h - 1),
      text: node.sublabel,
      fontSize: 8.8,
      align: 'center',
      fill: theme.mutedInk,
    });
  }
  return { commands, isPlainBox: false };
}

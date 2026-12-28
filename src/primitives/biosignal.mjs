import {
  catmullRomToBezierCmds,
  clamp,
  hashString,
  mulberry32,
  round2,
  sampleColormap,
  shadeHex,
} from '../core/util.mjs';

/**
 * 1. `eeg-traces`: Nature BME style multi-channel smooth Bezier EEG waveforms
 *    with translucent event window and authentic L-shaped calibration scale bar (zero box clutter).
 */
export function renderEegTraces(node, theme) {
  const { x, y, w, h } = node;
  const props = node.props || {};
  const channels = Array.isArray(props.channels) && props.channels.length > 0
    ? props.channels
    : ['Fp1', 'C3', 'Cz', 'C4', 'Oz'];
  const ramp = theme.resolveRamp(node.role, 'primary');
  const secRamp = theme.resolveRamp('secondary', 'secondary');
  const topH = node.label ? 17 : 0;
  const botH = node.sublabel ? 15 : 0;
  const scaleBandH = 20;
  const labelW = clamp(w * 0.24, 16, 24, 24);
  const sideGap = Math.min(5, Math.max(2, w * 0.04));
  const gx = x + labelW + sideGap;
  const gw = Math.max(8, x + w - sideGap - gx);
  const gy = y + topH + 3;
  const gh = Math.max(12, h - topH - botH - scaleBandH - 5);
  const rowH = gh / channels.length;
  const hasEventWin = Boolean(props.eventWindow);
  const winT0 = hasEventWin ? clamp(Number(props.eventWindow[0] ?? 0.34), 0, 1, 0.34) : 0;
  const winT1 = hasEventWin ? clamp(Number(props.eventWindow[1] ?? 0.66), winT0, 1, 0.66) : 0;
  const rng = mulberry32(hashString(node.id || 'eeg'));

  const commands = [];
  if (node.label) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + 12),
      text: node.label,
      fontSize: 10.0,
      fontWeight: 'bold',
      align: 'center',
      fill: theme.ink,
    });
  }

  // Soft translucent rounded event/patch window (Nature / LaBraM aesthetic)
  if (hasEventWin) {
    commands.push({
      type: 'rect',
      x: round2(gx + gw * winT0),
      y: round2(gy - 2),
      w: round2(gw * (winT1 - winT0)),
      h: round2(gh + 4),
      rx: 2,
      fill: secRamp.wash,
      stroke: secRamp.border,
      strokeWidth: 0.6,
      dash: '3,2.5',
      opacity: 0.85,
    });
  }
  if (props.patchDividers) {
    const divs = clamp(Number(props.patchDividers), 2, 6, 3);
    for (let d = 1; d < divs; d += 1) {
      const dx = gx + (gw * d) / divs;
      commands.push({
        type: 'line',
        x1: round2(dx),
        y1: round2(gy - 1),
        x2: round2(dx),
        y2: round2(gy + gh + 1),
        stroke: '#94A3B8',
        strokeWidth: 0.65,
        dash: '2.5,2.5',
      });
    }
  }

  for (let ch = 0; ch < channels.length; ch += 1) {
    const cy = gy + (ch + 0.5) * rowH;
    const isHl = props.highlightChannel === channels[ch];

    // Subtle baseline guide
    commands.push({
      type: 'line',
      x1: round2(gx),
      y1: round2(cy),
      x2: round2(gx + gw),
      y2: round2(cy),
      stroke: theme.hairline,
      strokeWidth: 0.45,
      opacity: 0.6,
    });

    commands.push({
      type: 'text',
      x: round2(x + labelW),
      y: round2(cy + 3),
      text: String(channels[ch]),
      fontSize: 8.8,
      fontWeight: isHl ? 'bold' : 'normal',
      align: 'end',
      fill: isHl ? secRamp.ink : theme.mutedInk,
    });

    // Smooth physiological delta/theta/alpha/beta oscillations via cubic Bezier Catmull-Rom
    const pts = [];
    const samples = 56;
    const f1 = 2.2 + rng() * 1.4;
    const f2 = 6.2 + rng() * 2.4;
    const f3 = 11.5 + rng() * 3.0;
    const ph1 = rng() * Math.PI * 2;
    const ph2 = rng() * Math.PI * 2;
    const ph3 = rng() * Math.PI * 2;
    const amp = rowH * 0.35;
    for (let s = 0; s <= samples; s += 1) {
      const t = s / samples;
      const inWin = hasEventWin && t >= winT0 && t <= winT1;
      const env = inWin ? 1.0 + 0.45 * Math.sin(((t - winT0) / Math.max(0.05, winT1 - winT0)) * Math.PI) : 1.0;
      const val =
        (Math.sin(t * Math.PI * 2 * f1 + ph1) * 0.46 +
          Math.sin(t * Math.PI * 2 * f2 + ph2) * 0.34 +
          Math.sin(t * Math.PI * 2 * f3 + ph3) * 0.18) *
        amp *
        env;
      pts.push([round2(gx + t * gw), round2(cy + val)]);
    }

    commands.push({
      type: 'path',
      cmds: catmullRomToBezierCmds(pts, false, 0.55),
      fill: 'none',
      stroke: isHl ? secRamp.strong : ramp.strong,
      strokeWidth: isHl ? 1.4 : 0.95,
    });
  }

  // Authentic Nature L-shaped calibration scale bar tucked cleanly in reserved scale band
  const scaleBarW = Math.min(30, Math.max(8, gw * 0.45));
  const scaleTickH = Math.min(9, Math.max(5, gh * 0.4));
  const sx = Math.max(gx + 2, gx + gw - scaleBarW - 2);
  const sy = Math.min(y + h - botH - 10, gy + gh + scaleTickH + 1);
  commands.push({
    type: 'polyline',
    points: [
      [round2(sx), round2(sy - scaleTickH)],
      [round2(sx), round2(sy)],
      [round2(sx + scaleBarW), round2(sy)],
    ],
    fill: 'none',
    stroke: theme.mutedInk,
    strokeWidth: 1.0,
  });
  commands.push({
    type: 'text',
    x: round2(sx - 3),
    y: round2(sy - 1),
    text: props.ampScale || '50 \u00b5V',
    fontSize: 9.0,
    align: 'end',
    fill: theme.mutedInk,
  });
  commands.push({
    type: 'text',
    x: round2(sx + scaleBarW / 2),
    y: round2(sy + 9),
    text: props.timeScale || '0.5 s',
    fontSize: 9.0,
    align: 'center',
    fill: theme.mutedInk,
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
 * 2. `emg-burst`: Surface EMG bipolar contraction bursts + silky Bezier RMS activation envelope.
 */
export function renderEmgBurst(node, theme) {
  const { x, y, w, h } = node;
  const ramp = theme.resolveRamp(node.role, 'secondary');
  const envRamp = theme.resolveRamp('primary', 'primary');
  const topH = node.label ? 17 : 0;
  const botH = node.sublabel ? 15 : 0;
  const gx = x + 8;
  const gy = y + topH + 4;
  const gw = Math.max(40, w - 16);
  const gh = Math.max(28, h - topH - botH - 8);
  const midY = gy + gh * 0.58;
  const rng = mulberry32(hashString(node.id || 'emg'));

  const commands = [];
  if (node.label) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + 12),
      text: node.label,
      fontSize: 10.0,
      fontWeight: 'bold',
      align: 'center',
      fill: theme.ink,
    });
  }

  const samples = 96;
  const rawPts = [];
  const envPts = [];
  for (let i = 0; i <= samples; i += 1) {
    const t = i / samples;
    const b1 = Math.exp(-(((t - 0.28) / 0.105) ** 2));
    const b2 = Math.exp(-(((t - 0.72) / 0.125) ** 2));
    const env = 0.07 + 0.88 * Math.max(b1, b2);
    const osc = Math.sin(i * 2.15) * 0.62 + (rng() - 0.5) * 0.72;
    rawPts.push([round2(gx + t * gw), round2(midY + osc * env * gh * 0.36)]);
    if (i % 3 === 0) {
      envPts.push([round2(gx + t * gw), round2(midY - env * gh * 0.46)]);
    }
  }

  // Soft translucent RMS envelope area fill
  const fillPts = [[round2(gx), round2(midY)], ...envPts, [round2(gx + gw), round2(midY)]];
  commands.push({
    type: 'polygon',
    points: fillPts,
    fill: envRamp.wash,
    stroke: 'none',
    opacity: 0.9,
  });

  // Zero baseline
  commands.push({
    type: 'line',
    x1: round2(gx),
    y1: round2(midY),
    x2: round2(gx + gw),
    y2: round2(midY),
    stroke: theme.hairline,
    strokeWidth: 0.75,
    dash: '3,2.5',
  });

  // Raw bipolar sEMG trace
  commands.push({
    type: 'polyline',
    points: rawPts,
    fill: 'none',
    stroke: ramp.strong,
    strokeWidth: 0.78,
    opacity: 0.78,
  });

  // Smooth cubic Bezier RMS activation envelope
  commands.push({
    type: 'path',
    cmds: catmullRomToBezierCmds(envPts, false, 0.5),
    fill: 'none',
    stroke: envRamp.strong,
    strokeWidth: 1.6,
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
 * 3. `spectrogram`: Smooth high-resolution Morlet time-frequency spectrogram (procedural viridis/batlow raster)
 *    with despined Nature axes, vertical colorbar, and smooth colormap vector fallback.
 */
export function renderSpectrogram(node, theme) {
  const { x, y, w, h } = node;
  const props = node.props || {};
  const cmapName = props.colormap || theme.colormap || 'viridis';
  const topH = node.label ? 17 : 0;
  const botH = node.sublabel ? 15 : 0;
  const leftAxisW = 19;
  const cbW = 8;
  const cbGap = 6;
  const gx = x + leftAxisW;
  const gy = y + topH + 3;
  const gw = Math.max(32, w - leftAxisW - cbW - cbGap - 4);
  const gh = Math.max(26, h - topH - botH - 8);

  const commands = [];
  if (node.label) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + 12),
      text: node.label,
      fontSize: 10.0,
      fontWeight: 'bold',
      align: 'center',
      fill: theme.ink,
    });
  }

  // Smooth vector fallback grid for Visio or Python-less builds
  const fbCols = 18;
  const fbRows = 10;
  const cw = gw / fbCols;
  const ch = gh / fbRows;
  const fallbackCommands = [];
  for (let r = 0; r < fbRows; r += 1) {
    for (let c = 0; c < fbCols; c += 1) {
      const fx = c / (fbCols - 1);
      const fy = 1 - r / (fbRows - 1);
      const val = clamp(
        0.2 * Math.exp(-fy * 2.2) +
          0.74 * Math.exp(-(((fx - 0.48) / 0.22) ** 2 + ((fy - 0.34) / 0.16) ** 2)) +
          0.45 * Math.exp(-(((fx - 0.58) / 0.18) ** 2 + ((fy - 0.60) / 0.14) ** 2)),
        0.04,
        0.98,
      );
      fallbackCommands.push({
        type: 'rect',
        x: round2(gx + c * cw),
        y: round2(gy + r * ch),
        w: round2(cw + 0.35),
        h: round2(ch + 0.35),
        fill: sampleColormap(cmapName, val),
        stroke: 'none',
      });
    }
  }

  commands.push({
    type: 'procedural-image',
    id: `proc-${node.id}-spec`,
    kind: 'spectrogram',
    x: round2(gx),
    y: round2(gy),
    w: round2(gw),
    h: round2(gh),
    rx: 4,
    widthPx: 260,
    heightPx: 130,
    colormap: cmapName,
    seed: hashString(node.id || 'spec') % 10000,
    fallbackCommands,
  });

  // Despined L-axes (left + bottom only, publication journal standard)
  commands.push({
    type: 'polyline',
    points: [
      [round2(gx), round2(gy)],
      [round2(gx), round2(gy + gh)],
      [round2(gx + gw), round2(gy + gh)],
    ],
    fill: 'none',
    stroke: theme.ink,
    strokeWidth: 0.9,
  });

  // Compact Hz tick labels
  commands.push({
    type: 'text',
    x: round2(gx - 3),
    y: round2(gy + 7.5),
    text: props.maxFreq || '45',
    fontSize: 8.4,
    align: 'end',
    fill: theme.mutedInk,
  });
  commands.push({
    type: 'text',
    x: round2(gx - 3),
    y: round2(gy + gh / 2 + 2.5),
    text: 'Hz',
    fontSize: 8.4,
    fontStyle: 'italic',
    align: 'end',
    fill: theme.subtleInk,
  });
  commands.push({
    type: 'text',
    x: round2(gx - 3),
    y: round2(gy + gh),
    text: props.minFreq || '1',
    fontSize: 8.4,
    align: 'end',
    fill: theme.mutedInk,
  });

  // Smooth continuous vertical colorbar on right (linearGradient, zero step banding)
  const cbx = gx + gw + cbGap;
  commands.push({
    type: 'rect',
    x: round2(cbx),
    y: round2(gy),
    w: cbW,
    h: round2(gh),
    rx: 2,
    fill: theme.resolveRoleColor(node.role, 'primary'),
    gradFill: { from: sampleColormap(cmapName, 0.94), to: sampleColormap(cmapName, 0.08), dir: 'v' },
    stroke: theme.hairline,
    strokeWidth: 0.65,
  });

  if (node.sublabel) {
    commands.push({
      type: 'text',
      x: round2(gx + gw / 2),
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
 * 4. `topomap`: MNE-Python publication-grade 10-20 EEG scalp topography map
 *    with smooth antialiased dipole interpolation + vector Bezier head, nose, ears & 10-20 electrodes.
 */
export function renderTopomap(node, theme) {
  const { x, y, w, h } = node;
  const props = node.props || {};
  const focus = props.focus || 'motor';
  const cmapName = props.colormap || theme.divergingMap || 'rdbu';
  const topH = node.label ? 17 : 0;
  const botH = node.sublabel ? 15 : 0;
  const padX = Math.min(7, Math.max(2, w * 0.05));
  const padY = 3;
  const availW = Math.max(12, w - padX * 2);
  const availH = Math.max(12, h - topH - botH - padY * 2);
  // Equal-aspect square containment accounting for ears (±1.13r) and nose (-1.15r)
  const radius = Math.max(4, Math.min(availW / 2.32, availH / 2.24));
  const cx = x + w / 2;
  const boxTop = y + topH + padY;
  const cy = boxTop + (availH - 2.24 * radius) / 2 + 1.18 * radius;

  const commands = [];
  if (node.label) {
    commands.push({
      type: 'text',
      x: round2(cx),
      y: round2(y + 12),
      text: node.label,
      fontSize: 10.0,
      fontWeight: 'bold',
      align: 'center',
      fill: theme.ink,
    });
  }

  // Smooth vector fallback for Visio / Python-less environments
  const primary = theme.resolveRoleColor(node.role, 'primary');
  const hot = theme.roles.secondary;
  const fallbackCommands = [
    {
      type: 'ellipse',
      cx: round2(cx),
      cy: round2(cy),
      rx: round2(radius),
      ry: round2(radius),
      fill: '#F2F5F8',
      stroke: 'none',
    },
    {
      type: 'ellipse',
      cx: round2(cx - radius * 0.38),
      cy: round2(cy - radius * 0.02),
      rx: round2(radius * 0.38),
      ry: round2(radius * 0.42),
      fill: shadeHex(hot, 0.35),
      stroke: 'none',
      opacity: 0.72,
    },
    {
      type: 'ellipse',
      cx: round2(cx + radius * 0.38),
      cy: round2(cy - radius * 0.02),
      rx: round2(radius * 0.36),
      ry: round2(radius * 0.4),
      fill: shadeHex(primary, 0.38),
      stroke: 'none',
      opacity: 0.72,
    },
  ];

  // Anatomically curved vector nose & ears (behind scalp disc)
  commands.push({
    type: 'path',
    cmds: [
      { op: 'M', x: round2(cx - radius * 0.14), y: round2(cy - radius * 0.96) },
      { op: 'Q', x: round2(cx), y: round2(cy - radius * 1.15), cx: round2(cx - radius * 0.05), cy: round2(cy - radius * 1.13) },
      { op: 'Q', x: round2(cx + radius * 0.14), y: round2(cy - radius * 0.96), cx: round2(cx + radius * 0.05), cy: round2(cy - radius * 1.13) },
    ],
    fill: '#FFFFFF',
    stroke: theme.ink,
    strokeWidth: 1.05,
  });
  commands.push({
    type: 'path',
    cmds: [
      { op: 'M', x: round2(cx - radius * 0.97), y: round2(cy - radius * 0.18) },
      { op: 'C', x1: round2(cx - radius * 1.13), y1: round2(cy - radius * 0.18), x2: round2(cx - radius * 1.13), y2: round2(cy + radius * 0.18), x: round2(cx - radius * 0.97), y: round2(cy + radius * 0.18) },
    ],
    fill: '#FFFFFF',
    stroke: theme.ink,
    strokeWidth: 0.95,
  });
  commands.push({
    type: 'path',
    cmds: [
      { op: 'M', x: round2(cx + radius * 0.97), y: round2(cy - radius * 0.18) },
      { op: 'C', x1: round2(cx + radius * 1.13), y1: round2(cy - radius * 0.18), x2: round2(cx + radius * 1.13), y2: round2(cy + radius * 0.18), x: round2(cx + radius * 0.97), y: round2(cy + radius * 0.18) },
    ],
    fill: '#FFFFFF',
    stroke: theme.ink,
    strokeWidth: 0.95,
  });

  // High-res smooth MNE-style dipole potential field with antialiased circular alpha mask
  commands.push({
    type: 'procedural-image',
    id: `proc-${node.id}-topo`,
    kind: 'topomap',
    x: round2(cx - radius),
    y: round2(cy - radius),
    w: round2(radius * 2),
    h: round2(radius * 2),
    sizePx: 220,
    focus,
    colormap: cmapName,
    seed: hashString(node.id || 'topo') % 10000,
    fallbackCommands,
  });

  // Crisp vector scalp ring over topomap edge
  commands.push({
    type: 'ellipse',
    cx: round2(cx),
    cy: round2(cy),
    rx: round2(radius),
    ry: round2(radius),
    fill: 'none',
    stroke: theme.ink,
    strokeWidth: 1.15,
  });

  // Standard 10-20 electrode sites
  const sites = [
    [-0.28, -0.66], [0.28, -0.66],
    [-0.52, -0.34], [0, -0.36], [0.52, -0.34],
    [-0.66, 0], [-0.34, 0], [0, 0], [0.34, 0], [0.66, 0],
    [-0.52, 0.36], [0, 0.36], [0.52, 0.36],
    [-0.28, 0.66], [0.28, 0.66],
  ];
  const dotR = Math.min(1.45, Math.max(0.6, radius * 0.055));
  for (const [sx, sy] of sites) {
    commands.push({
      type: 'ellipse',
      cx: round2(cx + radius * sx),
      cy: round2(cy + radius * sy),
      rx: round2(dotR),
      ry: round2(dotR),
      fill: theme.ink,
      stroke: '#FFFFFF',
      strokeWidth: 0.45,
    });
  }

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
 * 5. `filter-bank`: Smooth Bezier Gaussian bandpass curves with soft translucent pastel fills.
 */
export function renderFilterBank(node, theme) {
  const { x, y, w, h } = node;
  const props = node.props || {};
  const bands = Array.isArray(props.bands) && props.bands.length > 0
    ? props.bands
    : ['\u03b4', '\u03b8', '\u03b1', '\u03b2', '\u03b3'];
  const ramp = theme.resolveRamp(node.role, 'primary');
  const secRamp = theme.resolveRamp('secondary', 'secondary');
  const topH = node.label ? 17 : 0;
  const botH = node.sublabel ? 15 : 0;
  const gx = x + 6;
  const gy = y + topH + 4;
  const gw = Math.max(40, w - 12);
  const gh = Math.max(24, h - topH - botH - 16);
  const baseY = gy + gh;

  const commands = [];
  if (node.label) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + 12),
      text: node.label,
      fontSize: 10.0,
      fontWeight: 'bold',
      align: 'center',
      fill: theme.ink,
    });
  }

  for (let b = 0; b < bands.length; b += 1) {
    const center = (b + 0.78) / (bands.length + 0.56);
    const spread = 0.125;
    const isHighlight = props.highlightBand === bands[b] || (!props.highlightBand && (b === 2 || b === 3));
    const bandRamp = isHighlight ? secRamp : ramp;
    const pts = [];
    for (let s = 0; s <= 24; s += 1) {
      const t = s / 24;
      const v = Math.exp(-(((t - center) / spread) ** 2));
      pts.push([round2(gx + t * gw), round2(baseY - v * gh * 0.86)]);
    }
    commands.push({
      type: 'polygon',
      points: [[round2(gx), round2(baseY)], ...pts, [round2(gx + gw), round2(baseY)]],
      fill: bandRamp.fill,
      stroke: 'none',
      opacity: isHighlight ? 0.55 : 0.34,
    });
    commands.push({
      type: 'path',
      cmds: catmullRomToBezierCmds(pts, false, 0.5),
      fill: 'none',
      stroke: bandRamp.strong,
      strokeWidth: isHighlight ? 1.55 : 1.0,
    });
    commands.push({
      type: 'text',
      x: round2(gx + center * gw),
      y: round2(baseY + 10),
      text: String(bands[b]),
      fontSize: 9.0,
      fontWeight: isHighlight ? 'bold' : 'normal',
      align: 'center',
      fill: isHighlight ? bandRamp.ink : theme.mutedInk,
    });
  }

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
      y: round2(y + h - 1.5),
      text: node.sublabel,
      fontSize: 8.8,
      align: 'center',
      fill: theme.mutedInk,
    });
  }
  return { commands, isPlainBox: false };
}

/**
 * 6. `brain-cortex` (NEW — Nature Neuroscience / EEG lateral cortex editorial silhouette)
 *    with smooth sulci lines and translucent cortical activation focus.
 */
export function renderBrainCortex(node, theme) {
  const { x, y, w, h } = node;
  const props = node.props || {};
  const ramp = theme.resolveRamp(node.role, 'primary');
  const secRamp = theme.resolveRamp('secondary', 'secondary');
  const topH = node.label ? 17 : 0;
  const botH = node.sublabel ? 15 : 0;
  const padX = Math.min(6, Math.max(2, w * 0.05));
  const padY = 4;
  const availW = Math.max(12, w - padX * 2);
  const availH = Math.max(12, h - topH - botH - padY * 2);
  // Uniform contain fit preserving anatomical lateral cortex proportions (1.22:1)
  const targetAspect = 1.22;
  let bw = availW;
  let bh = bw / targetAspect;
  if (bh > availH) {
    bh = availH;
    bw = bh * targetAspect;
  }
  const bx = x + (w - bw) / 2;
  const by = y + topH + padY + (availH - bh) / 2;
  const mx = (u) => round2(bx + u * bw);
  const my = (v) => round2(by + v * bh);

  const commands = [];
  if (node.label) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + 12),
      text: node.label,
      fontSize: 10.0,
      fontWeight: 'bold',
      align: 'center',
      fill: theme.ink,
    });
  }

  // Smooth lateral cerebral cortex contour (zero drop shadow, pure Nature print line)
  commands.push({
    type: 'path',
    cmds: [
      { op: 'M', x: mx(0.14), y: my(0.62) },
      { op: 'C', x1: mx(0.04), y1: my(0.45), x2: mx(0.08), y2: my(0.18), x: mx(0.32), y: my(0.10) },
      { op: 'C', x1: mx(0.56), y1: my(0.03), x2: mx(0.86), y2: my(0.14), x: mx(0.92), y: my(0.42) },
      { op: 'C', x1: mx(0.96), y1: my(0.60), x2: mx(0.84), y2: my(0.76), x: mx(0.68), y: my(0.76) },
      { op: 'C', x1: mx(0.66), y1: my(0.88), x2: mx(0.52), y2: my(0.92), x: mx(0.44), y: my(0.80) },
      { op: 'C', x1: mx(0.30), y1: my(0.82), x2: mx(0.20), y2: my(0.74), x: mx(0.14), y: my(0.62) },
      { op: 'Z' },
    ],
    fill: '#F4F6F8',
    stroke: '#475569',
    strokeWidth: 1.0,
  });

  // Soft translucent motor/frontal cortical activation zone
  const fx = props.region === 'frontal' ? 0.28 : props.region === 'occipital' ? 0.78 : 0.48;
  const fy = props.region === 'frontal' ? 0.36 : props.region === 'occipital' ? 0.50 : 0.30;
  commands.push({
    type: 'ellipse',
    cx: mx(fx),
    cy: my(fy),
    rx: round2(Math.max(1, bw * 0.17)),
    ry: round2(Math.max(1, bh * 0.18)),
    fill: secRamp.border,
    stroke: secRamp.strong,
    strokeWidth: 0.75,
    opacity: 0.48,
  });
  commands.push({
    type: 'ellipse',
    cx: mx(fx),
    cy: my(fy),
    rx: round2(Math.max(1, bw * 0.085)),
    ry: round2(Math.max(1, bh * 0.09)),
    fill: secRamp.strong,
    stroke: 'none',
    opacity: 0.65,
  });

  // Subtle anatomical sulci curves
  commands.push({
    type: 'path',
    cmds: [
      { op: 'M', x: mx(0.46), y: my(0.10) },
      { op: 'C', x1: mx(0.44), y1: my(0.26), x2: mx(0.42), y2: my(0.40), x: mx(0.38), y: my(0.50) },
    ],
    fill: 'none',
    stroke: '#7A8C99',
    strokeWidth: 0.85,
  });
  commands.push({
    type: 'path',
    cmds: [
      { op: 'M', x: mx(0.24), y: my(0.56) },
      { op: 'C', x1: mx(0.40), y1: my(0.52), x2: mx(0.56), y2: my(0.48), x: mx(0.72), y: my(0.42) },
    ],
    fill: 'none',
    stroke: '#7A8C99',
    strokeWidth: 0.85,
  });
  commands.push({
    type: 'path',
    cmds: [
      { op: 'M', x: mx(0.64), y: my(0.18) },
      { op: 'Q', cx: mx(0.68), cy: my(0.32), x: mx(0.78), y: my(0.40) },
    ],
    fill: 'none',
    stroke: '#94A3B8',
    strokeWidth: 0.75,
  });

  // Micro-electrode contact dots over target cortex
  const contactR = Math.min(1.5, Math.max(0.6, Math.min(bw, bh) * 0.03));
  for (const [dx, dy] of [[-0.06, -0.05], [0, -0.02], [0.06, 0.02], [-0.04, 0.06], [0.04, 0.08]]) {
    commands.push({
      type: 'ellipse',
      cx: mx(fx + dx),
      cy: my(fy + dy),
      rx: round2(contactR),
      ry: round2(contactR),
      fill: ramp.ink,
      stroke: '#FFFFFF',
      strokeWidth: 0.45,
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

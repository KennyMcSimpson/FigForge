import { clamp, hashString, mulberry32, round2, shadeHex } from '../core/util.mjs';

/**
 * 1. `eeg-traces`: Multi-channel physiological EEG time-series waveforms with channel labels.
 */
export function renderEegTraces(node, theme) {
  const { x, y, w, h } = node;
  const props = node.props || {};
  const channels = Array.isArray(props.channels) && props.channels.length > 0
    ? props.channels
    : ['Fp1', 'C3', 'Cz', 'C4', 'Oz'];
  const color = theme.resolveRoleColor(node.role, 'primary');
  const sec = theme.roles.secondary;
  const topH = node.label ? 15 : 0;
  const botH = node.sublabel ? 14 : 0;
  const labelW = 24;
  const gx = x + labelW + 4;
  const gy = y + topH + 3;
  const gw = Math.max(36, w - labelW - 8);
  const gh = Math.max(24, h - topH - botH - 6);
  const rowH = gh / channels.length;
  const rng = mulberry32(hashString(node.id || 'eeg'));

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

  // Subtle background band for event window if specified
  if (props.eventWindow) {
    const t0 = clamp(Number(props.eventWindow[0] ?? 0.35), 0, 1);
    const t1 = clamp(Number(props.eventWindow[1] ?? 0.65), t0, 1);
    commands.push({
      type: 'rect',
      x: round2(gx + gw * t0),
      y: round2(gy),
      w: round2(gw * (t1 - t0)),
      h: round2(gh),
      fill: shadeHex(sec, 0.88),
      stroke: 'none',
    });
  }

  for (let ch = 0; ch < channels.length; ch += 1) {
    const cy = gy + (ch + 0.5) * rowH;
    commands.push({
      type: 'text',
      x: round2(x + labelW),
      y: round2(cy + 3),
      text: String(channels[ch]),
      fontSize: 8.8,
      align: 'end',
      fill: theme.mutedInk,
    });

    const pts = [];
    const samples = 44;
    const f1 = 2.5 + rng() * 2.5;
    const f2 = 6.5 + rng() * 4.5;
    const ph1 = rng() * Math.PI * 2;
    const ph2 = rng() * Math.PI * 2;
    const amp = rowH * 0.34;
    for (let s = 0; s <= samples; s += 1) {
      const t = s / samples;
      const burst = props.eventWindow && t >= 0.35 && t <= 0.65 ? 1.45 : 1.0;
      const val =
        (Math.sin(t * Math.PI * 2 * f1 + ph1) * 0.55 +
          Math.sin(t * Math.PI * 2 * f2 + ph2) * 0.32 +
          (rng() - 0.5) * 0.22) *
        amp *
        burst;
      pts.push([round2(gx + t * gw), round2(cy + val)]);
    }
    const chColor = props.highlightChannel === channels[ch] ? sec : color;
    commands.push({
      type: 'polyline',
      points: pts,
      fill: 'none',
      stroke: chColor,
      strokeWidth: props.highlightChannel === channels[ch] ? 1.35 : 0.95,
    });
  }

  // Hairline bottom axis
  commands.push({
    type: 'line',
    x1: round2(gx),
    y1: round2(gy + gh + 1),
    x2: round2(gx + gw),
    y2: round2(gy + gh + 1),
    stroke: theme.hairline,
    strokeWidth: 0.8,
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
 * 2. `emg-burst`: Surface EMG raw bursts + rectified RMS activation envelope.
 */
export function renderEmgBurst(node, theme) {
  const { x, y, w, h } = node;
  const props = node.props || {};
  const color = theme.resolveRoleColor(node.role, 'secondary');
  const envColor = theme.roles.primary;
  const topH = node.label ? 15 : 0;
  const botH = node.sublabel ? 14 : 0;
  const gx = x + 6;
  const gy = y + topH + 3;
  const gw = Math.max(36, w - 12);
  const gh = Math.max(24, h - topH - botH - 6);
  const midY = gy + gh * 0.55;
  const rng = mulberry32(hashString(node.id || 'emg'));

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

  const samples = 64;
  const rawPts = [];
  const envPts = [];
  for (let i = 0; i <= samples; i += 1) {
    const t = i / samples;
    // Two muscle contraction bursts around t=0.28 and t=0.72
    const b1 = Math.exp(-(((t - 0.28) / 0.11) ** 2));
    const b2 = Math.exp(-(((t - 0.72) / 0.13) ** 2));
    const env = 0.08 + 0.88 * Math.max(b1, b2);
    const osc = Math.sin(i * 2.3) * 0.65 + (rng() - 0.5) * 0.7;
    rawPts.push([round2(gx + t * gw), round2(midY + osc * env * gh * 0.38)]);
    envPts.push([round2(gx + t * gw), round2(midY - env * gh * 0.42)]);
  }

  commands.push({
    type: 'line',
    x1: round2(gx),
    y1: round2(midY),
    x2: round2(gx + gw),
    y2: round2(midY),
    stroke: theme.hairline,
    strokeWidth: 0.7,
    dash: '3,2',
  });
  commands.push({
    type: 'polyline',
    points: rawPts,
    fill: 'none',
    stroke: shadeHex(color, 0.25),
    strokeWidth: 0.8,
  });
  commands.push({
    type: 'polyline',
    points: envPts,
    fill: 'none',
    stroke: envColor,
    strokeWidth: 1.5,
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
 * 3. `spectrogram`: Time-frequency power spectrogram (STFT / Morlet wavelet).
 */
export function renderSpectrogram(node, theme) {
  const { x, y, w, h } = node;
  const props = node.props || {};
  const cols = clamp(Number(props.cols ?? 12), 6, 18);
  const rows = clamp(Number(props.rows ?? 8), 4, 14);
  const primary = theme.resolveRoleColor(node.role, 'primary');
  const hot = theme.roles.secondary;
  const topH = node.label ? 15 : 0;
  const botH = node.sublabel ? 14 : 0;
  const gx = x + 14;
  const gy = y + topH + 2;
  const gw = Math.max(24, w - 18);
  const gh = Math.max(20, h - topH - botH - 6);
  const cw = gw / cols;
  const ch = gh / rows;
  const rng = mulberry32(hashString(node.id || 'spec'));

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
      const fx = c / (cols - 1);
      const fy = 1 - r / (rows - 1);
      // Alpha/Beta rhythmic band peak around mid-frequency and mid-time
      const peak = Math.exp(-(((fx - 0.52) / 0.28) ** 2 + ((fy - 0.42) / 0.24) ** 2));
      const energy = clamp(peak * 0.85 + rng() * 0.2, 0, 1);
      const cellColor = energy > 0.58
        ? shadeHex(hot, clamp(0.65 - (energy - 0.58) * 1.3, 0.05, 0.7))
        : shadeHex(primary, clamp(0.92 - energy * 0.9, 0.25, 0.95));
      commands.push({
        type: 'rect',
        x: round2(gx + c * cw),
        y: round2(gy + r * ch),
        w: round2(cw + 0.3),
        h: round2(ch + 0.3),
        fill: cellColor,
        stroke: 'none',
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
    stroke: theme.ink,
    strokeWidth: 0.85,
  });

  // Compact Hz tick labels
  commands.push({
    type: 'text',
    x: round2(gx - 3),
    y: round2(gy + 7),
    text: props.maxFreq || '40',
    fontSize: 8.8,
    align: 'end',
    fill: theme.mutedInk,
  });
  commands.push({
    type: 'text',
    x: round2(gx - 3),
    y: round2(gy + gh),
    text: props.minFreq || '1',
    fontSize: 8.8,
    align: 'end',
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
 * 4. `topomap`: 10-20 EEG scalp topography map with nose, ears, contour activation, and electrode dots.
 */
export function renderTopomap(node, theme) {
  const { x, y, w, h } = node;
  const props = node.props || {};
  const primary = theme.resolveRoleColor(node.role, 'primary');
  const hot = theme.roles.secondary;
  const topH = node.label ? 15 : 0;
  const botH = node.sublabel ? 14 : 0;
  const availW = w - 12;
  const availH = h - topH - botH - 10;
  const radius = Math.max(14, Math.min(availW, availH) * 0.44);
  const cx = x + w / 2;
  const cy = y + topH + 6 + radius;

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

  // Nose triangle
  commands.push({
    type: 'polygon',
    points: [
      [round2(cx - radius * 0.16), round2(cy - radius * 0.96)],
      [round2(cx), round2(cy - radius * 1.16)],
      [round2(cx + radius * 0.16), round2(cy - radius * 0.96)],
    ],
    fill: '#FFFFFF',
    stroke: theme.ink,
    strokeWidth: 1.0,
  });

  // Left & right ears
  commands.push({
    type: 'ellipse',
    cx: round2(cx - radius * 1.02),
    cy: round2(cy),
    rx: round2(radius * 0.09),
    ry: round2(radius * 0.22),
    fill: '#FFFFFF',
    stroke: theme.ink,
    strokeWidth: 0.9,
  });
  commands.push({
    type: 'ellipse',
    cx: round2(cx + radius * 1.02),
    cy: round2(cy),
    rx: round2(radius * 0.09),
    ry: round2(radius * 0.22),
    fill: '#FFFFFF',
    stroke: theme.ink,
    strokeWidth: 0.9,
  });

  // Head circle
  commands.push({
    type: 'ellipse',
    cx: round2(cx),
    cy: round2(cy),
    rx: round2(radius),
    ry: round2(radius),
    fill: shadeHex(primary, 0.88),
    stroke: theme.ink,
    strokeWidth: 1.15,
  });

  // Sensorimotor / cortical activation lobes (e.g. C3/C4 focal activation)
  const focus = props.focus || 'motor'; // 'motor' | 'frontal' | 'occipital'
  const lobes = focus === 'frontal'
    ? [{ dx: 0, dy: -0.42, rx: 0.42, ry: 0.28, c: hot }]
    : focus === 'occipital'
      ? [{ dx: 0, dy: 0.45, rx: 0.44, ry: 0.26, c: hot }]
      : [
          { dx: -0.4, dy: -0.02, rx: 0.32, ry: 0.36, c: hot },
          { dx: 0.4, dy: -0.02, rx: 0.28, ry: 0.32, c: primary },
        ];

  for (const lobe of lobes) {
    commands.push({
      type: 'ellipse',
      cx: round2(cx + radius * lobe.dx),
      cy: round2(cy + radius * lobe.dy),
      rx: round2(radius * lobe.rx),
      ry: round2(radius * lobe.ry),
      fill: shadeHex(lobe.c, 0.42),
      stroke: lobe.c,
      strokeWidth: 0.7,
      opacity: 0.82,
    });
    commands.push({
      type: 'ellipse',
      cx: round2(cx + radius * lobe.dx),
      cy: round2(cy + radius * lobe.dy),
      rx: round2(radius * lobe.rx * 0.55),
      ry: round2(radius * lobe.ry * 0.55),
      fill: shadeHex(lobe.c, 0.15),
      stroke: 'none',
      opacity: 0.88,
    });
  }

  // Standard 10-20 electrode sites
  const sites = [
    [-0.28, -0.66], [0.28, -0.66],
    [-0.52, -0.34], [0, -0.36], [0.52, -0.34],
    [-0.64, 0], [-0.32, 0], [0, 0], [0.32, 0], [0.64, 0],
    [-0.5, 0.36], [0, 0.36], [0.5, 0.36],
    [-0.26, 0.66], [0.26, 0.66],
  ];
  for (const [sx, sy] of sites) {
    commands.push({
      type: 'ellipse',
      cx: round2(cx + radius * sx),
      cy: round2(cy + radius * sy),
      rx: 1.6,
      ry: 1.6,
      fill: theme.ink,
      stroke: '#FFFFFF',
      strokeWidth: 0.4,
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
 * 5. `filter-bank`: Frequency bandpass filter bank curves (delta, theta, alpha, beta, gamma).
 */
export function renderFilterBank(node, theme) {
  const { x, y, w, h } = node;
  const props = node.props || {};
  const bands = Array.isArray(props.bands) && props.bands.length > 0
    ? props.bands
    : ['\u03b4', '\u03b8', '\u03b1', '\u03b2', '\u03b3'];
  const primary = theme.resolveRoleColor(node.role, 'primary');
  const sec = theme.roles.secondary;
  const topH = node.label ? 15 : 0;
  const botH = node.sublabel ? 14 : 0;
  const gx = x + 6;
  const gy = y + topH + 4;
  const gw = Math.max(36, w - 12);
  const gh = Math.max(22, h - topH - botH - 14);
  const baseY = gy + gh;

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

  for (let b = 0; b < bands.length; b += 1) {
    const center = (b + 0.8) / (bands.length + 0.6);
    const spread = 0.13;
    const isHighlight = props.highlightBand === bands[b] || b === 2 || b === 3;
    const c = isHighlight ? sec : primary;
    const pts = [];
    for (let s = 0; s <= 28; s += 1) {
      const t = s / 28;
      const v = Math.exp(-(((t - center) / spread) ** 2));
      pts.push([round2(gx + t * gw), round2(baseY - v * gh * 0.86)]);
    }
    commands.push({
      type: 'polyline',
      points: pts,
      fill: 'none',
      stroke: c,
      strokeWidth: isHighlight ? 1.5 : 1.05,
    });
    commands.push({
      type: 'text',
      x: round2(gx + center * gw),
      y: round2(baseY + 9),
      text: String(bands[b]),
      fontSize: 8.8,
      fontWeight: isHighlight ? 'bold' : 'normal',
      align: 'center',
      fill: isHighlight ? c : theme.mutedInk,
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
      y: round2(y + h - 1),
      text: node.sublabel,
      fontSize: 8.8,
      align: 'center',
      fill: theme.mutedInk,
    });
  }
  return { commands, isPlainBox: false };
}

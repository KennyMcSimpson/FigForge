import { clamp, round2, shadeHex } from '../core/util.mjs';

/**
 * 1. `orchestrator-hub`: Central coordinator ring with radial spoke indicators.
 */
export function renderOrchestratorHub(node, theme) {
  const { x, y, w, h } = node;
  const props = node.props || {};
  const color = theme.resolveRoleColor(node.role, 'primary');
  const cx = x + w / 2;
  const cy = y + (node.sublabel ? (h - 12) / 2 : h / 2);
  const r = Math.max(16, Math.min(w, h - (node.sublabel ? 14 : 0)) * 0.42);

  const commands = [
    // Outer dashed orchestration ring
    {
      type: 'ellipse',
      cx: round2(cx),
      cy: round2(cy),
      rx: round2(r * 1.12),
      ry: round2(r * 1.12),
      fill: 'none',
      stroke: shadeHex(color, 0.35),
      strokeWidth: 1.0,
      dash: '3,2.5',
    },
    // Core hub circle
    {
      type: 'ellipse',
      cx: round2(cx),
      cy: round2(cy),
      rx: round2(r * 0.88),
      ry: round2(r * 0.88),
      fill: shadeHex(color, 0.84),
      stroke: color,
      strokeWidth: 1.5,
    },
  ];

  // Radial satellite dots
  const spokes = clamp(Number(props.spokes ?? 6), 3, 8);
  for (let i = 0; i < spokes; i += 1) {
    const a = (i / spokes) * Math.PI * 2 - Math.PI / 2;
    commands.push({
      type: 'ellipse',
      cx: round2(cx + Math.cos(a) * r * 1.12),
      cy: round2(cy + Math.sin(a) * r * 1.12),
      rx: 2.3,
      ry: 2.3,
      fill: color,
      stroke: '#FFFFFF',
      strokeWidth: 0.6,
    });
  }

  if (node.label) {
    commands.push({
      type: 'text',
      x: round2(cx),
      y: round2(cy + 3.5),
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
 * 2. `agent-role`: Clean role pill with left semantic accent bar and role badge (NOT a heavy flat box).
 */
export function renderAgentRole(node, theme) {
  const { x, y, w, h } = node;
  const props = node.props || {};
  const color = theme.resolveRoleColor(node.role, 'primary');
  const badge = String(props.badge || 'A').slice(0, 3).toUpperCase();
  const botH = node.sublabel ? 12 : 0;
  const bh = Math.max(22, h - botH);
  const br = Math.min(10, bh * 0.34);

  const commands = [
    // Subtle underline card (open minimalist feel)
    {
      type: 'rect',
      x: round2(x),
      y: round2(y),
      w: round2(w),
      h: round2(bh),
      rx: 6,
      fill: '#FFFFFF',
      stroke: shadeHex(color, 0.35),
      strokeWidth: 1.1,
    },
    // Role icon medallion
    {
      type: 'ellipse',
      cx: round2(x + br + 6),
      cy: round2(y + bh / 2),
      rx: round2(br),
      ry: round2(br),
      fill: shadeHex(color, 0.8),
      stroke: color,
      strokeWidth: 1.0,
    },
    {
      type: 'text',
      x: round2(x + br + 6),
      y: round2(y + bh / 2 + 3),
      text: badge,
      fontSize: 8.8,
      fontWeight: 'bold',
      align: 'center',
      fill: theme.darken(color, -0.2),
    },
  ];

  if (node.label) {
    commands.push({
      type: 'text',
      x: round2(x + br * 2 + 12),
      y: round2(y + bh / 2 + (props.meta ? -1 : 3.2)),
      text: node.label,
      fontSize: 9.5,
      fontWeight: 'bold',
      align: 'start',
      fill: theme.ink,
    });
  }
  if (props.meta) {
    commands.push({
      type: 'text',
      x: round2(x + br * 2 + 12),
      y: round2(y + bh / 2 + 9.5),
      text: props.meta,
      fontSize: 8.8,
      align: 'start',
      fill: theme.mutedInk,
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
 * 3. `tool-belt`: Horizontal rail of compact callable tools / APIs.
 */
export function renderToolBelt(node, theme) {
  const { x, y, w, h } = node;
  const props = node.props || {};
  const tools = Array.isArray(props.tools) && props.tools.length > 0
    ? props.tools
    : ['Search', 'Code', 'Exec', 'Verify'];
  const color = theme.resolveRoleColor(node.role, 'accent');
  const topH = node.label ? 14 : 0;
  const botH = node.sublabel ? 12 : 0;
  const railY = y + topH + (h - topH - botH) / 2;
  const chipH = Math.min(20, Math.max(14, h - topH - botH - 4));
  const gap = 6;
  const chipW = Math.max(24, (w - gap * (tools.length - 1) - 6) / tools.length);

  const commands = [];
  if (node.label) {
    commands.push({
      type: 'text',
      x: round2(x + w / 2),
      y: round2(y + 10),
      text: node.label,
      fontSize: 9.2,
      fontWeight: 'bold',
      align: 'center',
      fill: theme.ink,
    });
  }

  // Spine rail connecting tools
  commands.push({
    type: 'line',
    x1: round2(x + 4),
    y1: round2(railY),
    x2: round2(x + w - 4),
    y2: round2(railY),
    stroke: shadeHex(color, 0.4),
    strokeWidth: 1.5,
  });

  for (let i = 0; i < tools.length; i += 1) {
    const cx = x + 3 + i * (chipW + gap);
    commands.push({
      type: 'rect',
      x: round2(cx),
      y: round2(railY - chipH / 2),
      w: round2(chipW),
      h: round2(chipH),
      rx: round2(chipH / 2),
      fill: '#FFFFFF',
      stroke: color,
      strokeWidth: 1.0,
    });
    commands.push({
      type: 'text',
      x: round2(cx + chipW / 2),
      y: round2(railY + 3),
      text: String(tools[i]),
      fontSize: 8.8,
      fontWeight: 'bold',
      align: 'center',
      fill: theme.darken(color, -0.15),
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
 * 4. `memory-bank`: Layered cylindrical persistent memory / knowledge store.
 */
export function renderMemoryBank(node, theme) {
  const { x, y, w, h } = node;
  const props = node.props || {};
  const color = theme.resolveRoleColor(node.role, 'primary');
  const stroke = theme.darken(color, -0.2);
  const topH = node.label ? 14 : 0;
  const botH = node.sublabel ? 13 : 0;
  const cx = x + w / 2;
  const cw = Math.min(w - 8, 76);
  const rx = cw / 2;
  const ry = Math.min(8, (h - topH - botH) * 0.14);
  const topY = y + topH + ry + 2;
  const botY = y + h - botH - ry - 2;
  const bodyH = Math.max(16, botY - topY);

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

  // Cylinder body
  commands.push({
    type: 'rect',
    x: round2(cx - rx),
    y: round2(topY),
    w: round2(cw),
    h: round2(bodyH),
    fill: shadeHex(color, 0.85),
    stroke: 'none',
  });
  // Bottom cap
  commands.push({
    type: 'ellipse',
    cx: round2(cx),
    cy: round2(botY),
    rx: round2(rx),
    ry: round2(ry),
    fill: shadeHex(color, 0.78),
    stroke,
    strokeWidth: 1.0,
  });
  // Side walls
  commands.push({
    type: 'line',
    x1: round2(cx - rx),
    y1: round2(topY),
    x2: round2(cx - rx),
    y2: round2(botY),
    stroke,
    strokeWidth: 1.0,
  });
  commands.push({
    type: 'line',
    x1: round2(cx + rx),
    y1: round2(topY),
    x2: round2(cx + rx),
    y2: round2(botY),
    stroke,
    strokeWidth: 1.0,
  });
  // Mid tier dividers
  const tiers = clamp(Number(props.tiers ?? 2), 1, 4);
  for (let i = 1; i < tiers; i += 1) {
    const ty = topY + (bodyH * i) / tiers;
    commands.push({
      type: 'line',
      x1: round2(cx - rx + 2),
      y1: round2(ty),
      x2: round2(cx + rx - 2),
      y2: round2(ty),
      stroke: shadeHex(color, 0.35),
      strokeWidth: 0.75,
      dash: '2,2',
    });
  }
  // Top cap
  commands.push({
    type: 'ellipse',
    cx: round2(cx),
    cy: round2(topY),
    rx: round2(rx),
    ry: round2(ry),
    fill: shadeHex(color, 0.62),
    stroke,
    strokeWidth: 1.0,
  });

  if (props.innerLabel) {
    commands.push({
      type: 'text',
      x: round2(cx),
      y: round2(topY + bodyH / 2 + 4),
      text: props.innerLabel,
      fontSize: 8.8,
      fontWeight: 'bold',
      align: 'center',
      fill: stroke,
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
 * 5. `gate-shield`: Deterministic verification / red-team / policy gate shield.
 */
export function renderGateShield(node, theme) {
  const { x, y, w, h } = node;
  const props = node.props || {};
  const color = theme.resolveRoleColor(node.role, 'secondary');
  const stroke = theme.darken(color, -0.2);
  const botH = node.sublabel ? 13 : 0;
  const sx = x + 4;
  const sy = y + 3;
  const sw = Math.max(24, w - 8);
  const sh = Math.max(26, h - botH - 6);
  const cx = sx + sw / 2;

  const shieldPts = [
    [round2(cx), round2(sy)],
    [round2(sx + sw), round2(sy + sh * 0.16)],
    [round2(sx + sw * 0.92), round2(sy + sh * 0.64)],
    [round2(cx), round2(sy + sh)],
    [round2(sx + sw * 0.08), round2(sy + sh * 0.64)],
    [round2(sx), round2(sy + sh * 0.16)],
  ];

  const commands = [
    {
      type: 'polygon',
      points: shieldPts,
      fill: shadeHex(color, 0.85),
      stroke,
      strokeWidth: 1.35,
    },
  ];

  if (node.label) {
    commands.push({
      type: 'text',
      x: round2(cx),
      y: round2(sy + sh * 0.48),
      text: node.label,
      fontSize: 9.0,
      fontWeight: 'bold',
      align: 'center',
      fill: theme.ink,
    });
  }
  if (props.verdictText) {
    commands.push({
      type: 'text',
      x: round2(cx),
      y: round2(sy + sh * 0.68),
      text: props.verdictText,
      fontSize: 8.8,
      fontWeight: 'bold',
      align: 'center',
      fill: stroke,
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

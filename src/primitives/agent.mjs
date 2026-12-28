import { clamp, estimateTextWidth, round2, shadeHex } from '../core/util.mjs';
import { renderIconCommands } from './icons.mjs';

function inferRoleIcon(props, label) {
  if (props.icon) return props.icon;
  const s = `${props.badge || ''} ${label || ''}`.toLowerCase();
  if (/research|search|retriev|survey|explor/.test(s)) return 'search';
  if (/build|code|dev|implement|coder|edit/.test(s)) return 'code';
  if (/test|runner|exec|eval|bench/.test(s)) return 'terminal';
  if (/verify|audit|gate|red|critic|review/.test(s)) return 'shield-check';
  if (/plan|coord|orchestr|router/.test(s)) return 'compass';
  if (/mem|store|db|index/.test(s)) return 'database';
  return 'bot';
}

function inferToolIcon(toolName) {
  const s = String(toolName || '').toLowerCase();
  if (/read|doc|file|note/.test(s)) return 'file-text';
  if (/search|web|query|find/.test(s)) return 'search';
  if (/build|make|tool|fix|compile/.test(s)) return 'wrench';
  if (/lint|clean|format|spark/.test(s)) return 'sparkles';
  if (/test|run|exec|cli|shell/.test(s)) return 'terminal';
  if (/git|diff|branch|pr/.test(s)) return 'git-branch';
  if (/code|edit|ast/.test(s)) return 'code';
  if (/check|verify|guard|gate/.test(s)) return 'shield-check';
  return 'cpu';
}

function fitTextWithShrink(rawText, baseFontSize, maxW, minFontSize = 8.0) {
  const s = String(rawText ?? '');
  if (!s || maxW <= 0) return { text: s, fontSize: baseFontSize };
  const baseW = estimateTextWidth(s, baseFontSize);
  if (baseW <= maxW) return { text: s, fontSize: baseFontSize };
  const unitW = estimateTextWidth(s, 1);
  if (unitW > 0) {
    const fitted = (maxW / unitW) * 0.96;
    if (fitted >= minFontSize) {
      return { text: s, fontSize: round2(clamp(fitted, minFontSize, baseFontSize, minFontSize)) };
    }
  }
  const ellipsis = '\u2026';
  let lo = 0;
  let hi = s.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const candidate = `${s.slice(0, mid)}${ellipsis}`;
    if (estimateTextWidth(candidate, minFontSize) <= maxW) lo = mid;
    else hi = mid - 1;
  }
  return {
    text: lo > 0 ? `${s.slice(0, lo)}${ellipsis}` : ellipsis,
    fontSize: minFontSize,
  };
}

/**
 * 1. `orchestrator-hub`: Clean academic systems coordinator node (pure-white paper craft, zero SaaS shadows).
 */
export function renderOrchestratorHub(node, theme) {
  const { x, y, w, h } = node;
  const props = node.props || {};
  const ramp = theme.resolveRamp(node.role, 'primary');
  const botH = node.sublabel ? 15 : 0;
  const availH = Math.max(12, h - botH);
  const cx = x + w / 2;
  const cy = y + availH / 2;
  // Reserve clearance for outer 1.12x dashed ring plus spoke dots so nothing clips at bottom or sides
  const dotClearance = 4.0;
  const maxR = Math.max(6, (Math.min(w, availH) / 2 - dotClearance) / 1.12);
  const r = Math.min(maxR, Math.min(w, availH) * 0.41);
  const spokeR = Math.min(2.2, Math.max(1.2, r * 0.08));

  const commands = [
    {
      type: 'ellipse',
      cx: round2(cx),
      cy: round2(cy),
      rx: round2(r * 1.12),
      ry: round2(r * 1.12),
      fill: 'none',
      stroke: shadeHex(ramp.border, 0.42),
      strokeWidth: 0.8,
      dash: '3.5,3',
    },
    {
      type: 'ellipse',
      cx: round2(cx),
      cy: round2(cy),
      rx: round2(r * 0.88),
      ry: round2(r * 0.88),
      fill: ramp.wash,
      stroke: ramp.border,
      strokeWidth: 1.15,
    },
  ];

  const spokes = clamp(Number(props.spokes ?? 6), 3, 8, 6);
  for (let i = 0; i < spokes; i += 1) {
    const a = (i / spokes) * Math.PI * 2 - Math.PI / 2;
    commands.push({
      type: 'ellipse',
      cx: round2(cx + Math.cos(a) * r * 1.12),
      cy: round2(cy + Math.sin(a) * r * 1.12),
      rx: round2(spokeR),
      ry: round2(spokeR),
      fill: ramp.strong,
      stroke: '#FFFFFF',
      strokeWidth: 0.6,
    });
  }

  const iconSz = clamp(r * 0.42, 13, 20, 16);
  const iconY = node.label ? cy - iconSz * 0.78 : cy - iconSz / 2;
  commands.push(
    ...renderIconCommands(props.icon || 'compass', cx - iconSz / 2, iconY, iconSz, ramp.strong, 1.2),
  );

  if (node.label) {
    commands.push({
      type: 'text',
      x: round2(cx),
      y: round2(cy + iconSz * 0.62 + 3),
      text: node.label,
      fontSize: 10.0,
      fontWeight: 'bold',
      align: 'center',
      fill: ramp.ink,
    });
  }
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
 * 2. `agent-role`: Crisp flat academic systems role module with left accent rail & minimalist icon.
 */
export function renderAgentRole(node, theme) {
  const { x, y, w, h } = node;
  const props = node.props || {};
  const ramp = theme.resolveRamp(node.role, 'primary');
  const botH = node.sublabel ? 13 : 0;
  const bh = Math.max(24, h - botH);
  const iconBox = clamp(bh - 14, 16, 26, 22);
  const iconBoxX = x + 9;
  const iconBoxY = y + (bh - iconBox) / 2;
  const iconName = inferRoleIcon(props, node.label);

  const commands = [
    {
      type: 'rect',
      x: round2(x),
      y: round2(y),
      w: round2(w),
      h: round2(bh),
      rx: 4,
      fill: '#FFFFFF',
      stroke: ramp.border,
      strokeWidth: 0.9,
    },
    {
      type: 'rect',
      x: round2(x),
      y: round2(y),
      w: 3.2,
      h: round2(bh),
      rx: 1.5,
      fill: ramp.strong,
      stroke: 'none',
    },
    {
      type: 'rect',
      x: round2(iconBoxX),
      y: round2(iconBoxY),
      w: round2(iconBox),
      h: round2(iconBox),
      rx: 4,
      fill: ramp.wash,
      stroke: 'none',
    },
    ...renderIconCommands(
      iconName,
      iconBoxX + iconBox * 0.2,
      iconBoxY + iconBox * 0.2,
      iconBox * 0.6,
      ramp.strong,
      1.15,
    ),
  ];

  const textX = iconBoxX + iconBox + 9;
  const hasTag = Boolean(props.tag);
  const tagStr = hasTag ? String(props.tag) : '';
  const maxTagW = Math.max(22, w * 0.42);
  const tw = hasTag ? Math.min(maxTagW, Math.max(28, round2(estimateTextWidth(tagStr, 8.2) + 8))) : 0;
  const tx = hasTag ? x + w - tw - 7 : x + w - 7;
  const ty = y + 6;
  const tagBottom = ty + 13.5;

  const labelBaseY = props.meta
    ? clamp(y + bh / 2 - 1.5, y + 11, Math.max(y + 11, y + bh - 15), y + bh / 2 - 1.5)
    : y + bh / 2 + 3.5;
  const metaBaseY = props.meta
    ? clamp(labelBaseY + 11.5, labelBaseY + 10, Math.max(labelBaseY + 10, y + bh - 4.5), y + bh - 4.5)
    : 0;

  const labelRight = hasTag && labelBaseY - 9.8 < tagBottom ? tx - 6 : x + w - 7;
  const availLabelW = Math.max(12, labelRight - textX);
  if (node.label) {
    const fittedLabel = fitTextWithShrink(node.label, 9.8, availLabelW, 8.0);
    commands.push({
      type: 'text',
      x: round2(textX),
      y: round2(labelBaseY),
      text: fittedLabel.text,
      fontSize: fittedLabel.fontSize,
      fontWeight: 'bold',
      align: 'start',
      fill: theme.ink,
    });
  }
  if (props.meta) {
    const metaRight = hasTag && metaBaseY - 8.6 < tagBottom ? tx - 6 : x + w - 7;
    const availMetaW = Math.max(12, metaRight - textX);
    const fittedMeta = fitTextWithShrink(props.meta, 8.6, availMetaW, 8.0);
    commands.push({
      type: 'text',
      x: round2(textX),
      y: round2(metaBaseY),
      text: fittedMeta.text,
      fontSize: fittedMeta.fontSize,
      fontStyle: 'italic',
      align: 'start',
      fill: theme.mutedInk,
    });
  }
  if (hasTag) {
    const fittedTag = fitTextWithShrink(tagStr, 8.2, Math.max(10, tw - 6), 8.0);
    commands.push({
      type: 'rect',
      x: round2(tx),
      y: round2(ty),
      w: round2(tw),
      h: 13.5,
      rx: 2.5,
      fill: ramp.wash,
      stroke: shadeHex(ramp.border, 0.5),
      strokeWidth: 0.55,
    });
    commands.push({
      type: 'text',
      x: round2(tx + tw / 2),
      y: round2(ty + 9.6),
      text: fittedTag.text,
      fontSize: fittedTag.fontSize,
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
 * 3. `tool-belt`: Clean horizontal bus rail of callable CLI tool modules (pure paper craft).
 */
export function renderToolBelt(node, theme) {
  const { x, y, w, h } = node;
  const props = node.props || {};
  const tools = Array.isArray(props.tools) && props.tools.length > 0
    ? props.tools
    : ['Read', 'Build', 'Lint', 'Test'];
  const ramp = theme.resolveRamp(node.role, 'accent');
  const topH = node.label ? 15 : 0;
  const botH = node.sublabel ? 14 : 0;
  const dockY = y + topH + 2;
  const dockH = Math.max(24, h - topH - botH - 4);
  const chipH = Math.min(22, dockH - 6);
  const pad = tools.length > 1 ? clamp(w * 0.025, 2, 4, 4) : 4;
  const rawAvail = Math.max(10, w - pad * 2);
  const gap = tools.length > 1 ? clamp(rawAvail / (tools.length * 7), 2, 6, 4) : 0;
  const chipW = Math.max(6, (rawAvail - gap * (tools.length - 1)) / tools.length);
  const chipY = dockY + (dockH - chipH) / 2;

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

  // Clean horizontal bus line connecting tools
  commands.push({
    type: 'line',
    x1: round2(x + 2),
    y1: round2(chipY + chipH / 2),
    x2: round2(x + w - 2),
    y2: round2(chipY + chipH / 2),
    stroke: ramp.border,
    strokeWidth: 1.0,
  });

  for (let i = 0; i < tools.length; i += 1) {
    const cx = x + pad + i * (chipW + gap);
    const tLabel = String(tools[i]);
    const showIcon = chipW >= 46;
    commands.push({
      type: 'rect',
      x: round2(cx),
      y: round2(chipY),
      w: round2(chipW),
      h: round2(chipH),
      rx: 3.5,
      fill: '#FFFFFF',
      stroke: ramp.border,
      strokeWidth: 0.85,
    });
    if (showIcon) {
      const iSz = 10;
      const fittedTool = fitTextWithShrink(tLabel, 8.8, Math.max(8, chipW - 22), 8.0);
      commands.push(
        ...renderIconCommands(inferToolIcon(tLabel), cx + 6, chipY + (chipH - iSz) / 2, iSz, ramp.strong, 1.1),
      );
      commands.push({
        type: 'text',
        x: round2(cx + 19),
        y: round2(chipY + chipH / 2 + 3.2),
        text: fittedTool.text,
        fontSize: fittedTool.fontSize,
        fontWeight: 'bold',
        align: 'start',
        fill: ramp.ink,
      });
    } else {
      const fittedTool = fitTextWithShrink(tLabel, 8.8, Math.max(6, chipW - 4), 8.0);
      commands.push({
        type: 'text',
        x: round2(cx + chipW / 2),
        y: round2(chipY + chipH / 2 + 3.2),
        text: fittedTool.text,
        fontSize: fittedTool.fontSize,
        fontWeight: 'bold',
        align: 'center',
        fill: ramp.ink,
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
 * 4. `memory-bank`: Clean tiered architectural persistent memory store (flat pure-paper craft).
 */
export function renderMemoryBank(node, theme) {
  const { x, y, w, h } = node;
  const props = node.props || {};
  const ramp = theme.resolveRamp(node.role, 'primary');
  const topH = node.label ? 15 : 0;
  const botH = node.sublabel ? 14 : 0;
  const bx = x + 3;
  const by = y + topH + 2;
  const bw = Math.max(46, w - 6);
  const bh = Math.max(36, h - topH - botH - 4);
  const tiers = clamp(Number(props.tiers ?? 3), 2, 4, 3);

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

  commands.push({
    type: 'rect',
    x: round2(bx),
    y: round2(by),
    w: round2(bw),
    h: round2(bh),
    rx: 4,
    fill: '#FFFFFF',
    stroke: ramp.border,
    strokeWidth: 0.9,
  });

  const headH = Math.min(22, bh * 0.30);
  commands.push({
    type: 'rect',
    x: round2(bx + 0.8),
    y: round2(by + 0.8),
    w: round2(bw - 1.6),
    h: round2(headH),
    rx: 3,
    fill: ramp.wash,
    stroke: 'none',
  });
  const iSz = 11.5;
  commands.push(
    ...renderIconCommands(props.icon || 'database', bx + 7, by + (headH - iSz) / 2 + 0.8, iSz, ramp.strong, 1.15),
  );
  if (props.innerLabel) {
    commands.push({
      type: 'text',
      x: round2(bx + 23),
      y: round2(by + headH / 2 + 3.8),
      text: props.innerLabel,
      fontSize: 8.8,
      fontWeight: 'bold',
      align: 'start',
      fill: ramp.ink,
    });
  }

  const bodyTop = by + headH + 5;
  const bodyH = Math.max(14, bh - headH - 10);
  const rowGap = 3.5;
  const rowH = Math.max(4, (bodyH - rowGap * (tiers - 1)) / tiers);
  for (let i = 0; i < tiers; i += 1) {
    const ry = bodyTop + i * (rowH + rowGap);
    commands.push({
      type: 'rect',
      x: round2(bx + 7),
      y: round2(ry),
      w: round2(bw - 14),
      h: round2(rowH),
      rx: 2,
      fill: i === 0 ? ramp.fill : ramp.wash,
      stroke: shadeHex(ramp.border, 0.5),
      strokeWidth: 0.55,
    });
    commands.push({
      type: 'rect',
      x: round2(bx + 10),
      y: round2(ry + rowH * 0.28),
      w: round2(Math.min(18, (bw - 24) * (0.45 + 0.16 * (tiers - i)))),
      h: round2(Math.max(2, rowH * 0.44)),
      rx: 1,
      fill: ramp.strong,
      stroke: 'none',
      opacity: 0.72 - i * 0.15,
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
 * 5. `gate-shield`: High-contrast deterministic verification gate (flat sharp paper craft).
 */
export function renderGateShield(node, theme) {
  const { x, y, w, h } = node;
  const props = node.props || {};
  const ramp = theme.resolveRamp(node.role, 'secondary');
  const posRamp = theme.resolveRamp('positive', 'accent');
  const botH = node.sublabel ? 14 : 0;
  const sx = x + 2;
  const sy = y + 2;
  const sw = Math.max(20, w - 4);
  const sh = Math.max(24, h - botH - 4);
  const cx = sx + sw / 2;

  // Reserve minimum height for middle title/meta band before sizing top ribbon and verdict pills
  const hasVerdict = Boolean(props.verdictText);
  const minMidH = node.label ? (props.meta ? 28 : 16) : 6;
  const pillH = hasVerdict ? clamp(sh - minMidH - 14, 10, 14.5, 14.5) : 0;
  const pillBottomPad = hasVerdict ? Math.min(6, Math.max(2, (sh - minMidH - pillH) * 0.35)) : 0;
  const pillAreaH = hasVerdict ? pillH + pillBottomPad + 2 : 2;
  const maxRibbonH = Math.max(10, sh - minMidH - pillAreaH);
  const topRibbonH = Math.min(30, sh * 0.34, maxRibbonH);

  const commands = [
    {
      type: 'rect',
      x: round2(sx),
      y: round2(sy),
      w: round2(sw),
      h: round2(sh),
      rx: 5,
      fill: '#FFFFFF',
      stroke: ramp.strong,
      strokeWidth: 1.3,
    },
    {
      type: 'rect',
      x: round2(sx + 1),
      y: round2(sy + 1),
      w: round2(sw - 2),
      h: round2(topRibbonH),
      rx: 4,
      fill: ramp.wash,
      stroke: 'none',
    },
  ];

  const iSz = clamp(topRibbonH * 0.64, 9, 19, 16);
  commands.push(
    ...renderIconCommands('shield-check', cx - iSz / 2, sy + (topRibbonH - iSz) / 2 + 1, iSz, ramp.strong, 1.35),
  );

  const pillY = sy + sh - pillH - pillBottomPad;
  if (node.label) {
    const midAreaTop = sy + topRibbonH + 1;
    const midAreaBot = hasVerdict ? pillY - 1 : sy + sh - 2;
    const midY = (midAreaTop + midAreaBot) / 2;
    const labelY = props.meta
      ? clamp(midY - 2, midAreaTop + 9, Math.max(midAreaTop + 9, midAreaBot - 11.5), midY - 2)
      : clamp(midY + 3.5, midAreaTop + 9, Math.max(midAreaTop + 9, midAreaBot - 2), midY + 3.5);
    const fittedLabel = fitTextWithShrink(node.label, 9.8, Math.max(12, sw - 8), 8.0);
    commands.push({
      type: 'text',
      x: round2(cx),
      y: round2(labelY),
      text: fittedLabel.text,
      fontSize: fittedLabel.fontSize,
      fontWeight: 'bold',
      align: 'center',
      fill: theme.ink,
    });
    if (props.meta) {
      const metaY = clamp(labelY + 11.5, labelY + 9.5, Math.max(labelY + 9.5, midAreaBot - 2), labelY + 11.5);
      const fittedMeta = fitTextWithShrink(props.meta, 8.4, Math.max(12, sw - 8), 8.0);
      commands.push({
        type: 'text',
        x: round2(cx),
        y: round2(metaY),
        text: fittedMeta.text,
        fontSize: fittedMeta.fontSize,
        fontStyle: 'italic',
        align: 'center',
        fill: theme.mutedInk,
      });
    }
  }

  if (props.verdictText && props.verdictText.includes('/')) {
    const parts = props.verdictText.split('/').map((s) => s.trim());
    const pSide = sw < 56 ? 4 : 7;
    const pGap = sw < 56 ? 2 : 4;
    const halfW = Math.max(4, (sw - pSide * 2 - pGap) / 2);
    const passText = fitTextWithShrink(parts[0] || 'PASS', 8.2, Math.max(6, halfW - 3), 8.0);
    const rejectText = fitTextWithShrink(parts[1] || 'REJECT', 8.2, Math.max(6, halfW - 3), 8.0);
    commands.push({
      type: 'rect',
      x: round2(sx + pSide),
      y: round2(pillY),
      w: round2(halfW),
      h: round2(pillH),
      rx: 3,
      fill: posRamp.wash,
      stroke: posRamp.border,
      strokeWidth: 0.7,
    });
    commands.push({
      type: 'text',
      x: round2(sx + pSide + halfW / 2),
      y: round2(pillY + pillH * 0.7),
      text: passText.text,
      fontSize: passText.fontSize,
      fontWeight: 'bold',
      align: 'center',
      fill: posRamp.ink,
    });
    commands.push({
      type: 'rect',
      x: round2(sx + pSide + pGap + halfW),
      y: round2(pillY),
      w: round2(halfW),
      h: round2(pillH),
      rx: 3,
      fill: ramp.wash,
      stroke: ramp.border,
      strokeWidth: 0.7,
    });
    commands.push({
      type: 'text',
      x: round2(sx + pSide + pGap + halfW * 1.5),
      y: round2(pillY + pillH * 0.7),
      text: rejectText.text,
      fontSize: rejectText.fontSize,
      fontWeight: 'bold',
      align: 'center',
      fill: ramp.ink,
    });
  } else if (props.verdictText) {
    const fittedVerdict = fitTextWithShrink(props.verdictText, 8.6, Math.max(12, sw - 8), 8.0);
    commands.push({
      type: 'text',
      x: round2(cx),
      y: round2(pillY + pillH * 0.7),
      text: fittedVerdict.text,
      fontSize: fittedVerdict.fontSize,
      fontWeight: 'bold',
      align: 'center',
      fill: ramp.ink,
    });
  }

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

import { validateSpec } from './spec.mjs';
import { resolveTheme } from './themes.mjs';
import { renderNodePrimitive } from '../primitives/index.mjs';
import { parseTexToRuns } from '../primitives/formula.mjs';
import {
  bezierConnectorCmds,
  clamp,
  estimateTextWidth,
  flattenPathCmds,
  round2,
  roundedOrthoPathCmds,
  shadeHex,
} from './util.mjs';

function portPoint(node, side, offset = 0) {
  const { x, y, w, h } = node;
  if (side === 'left') return [round2(x), round2(y + h / 2 + offset)];
  if (side === 'right') return [round2(x + w), round2(y + h / 2 + offset)];
  if (side === 'top') return [round2(x + w / 2 + offset), round2(y)];
  if (side === 'bottom') return [round2(x + w / 2 + offset), round2(y + h)];
  return [round2(x + w / 2), round2(y + h / 2)];
}

function autoPorts(src, dst) {
  const sx = src.x + src.w / 2;
  const sy = src.y + src.h / 2;
  const dx = dst.x + dst.w / 2;
  const dy = dst.y + dst.h / 2;
  const vx = dx - sx;
  const vy = dy - sy;
  if (Math.abs(vx) >= Math.abs(vy)) {
    return vx >= 0 ? ['right', 'left'] : ['left', 'right'];
  }
  return vy >= 0 ? ['bottom', 'top'] : ['top', 'bottom'];
}

function routeEdgeGeometry(edge, nodeMap, theme) {
  const cornerR = Number(edge.cornerRadius ?? theme.style.edgeCornerRadius ?? 5.5);

  if (Array.isArray(edge.points) && edge.points.length >= 2) {
    const pts = edge.points.map(([px, py]) => [round2(px), round2(py)]);
    const route = edge.route || (pts.length > 2 ? 'rounded-ortho' : 'straight');
    const pathCmds = route === 'rounded-ortho' && pts.length > 2
      ? roundedOrthoPathCmds(pts, cornerR)
      : null;
    return {
      points: pts,
      pathCmds,
      fromPort: null,
      toPort: null,
      route,
    };
  }

  const src = nodeMap.get(edge.from);
  const dst = nodeMap.get(edge.to);
  const [autoFrom, autoTo] = autoPorts(src, dst);
  const fromPort = edge.fromPort || autoFrom;
  const toPort = edge.toPort || autoTo;
  let start = portPoint(src, fromPort, Number(edge.fromOffset ?? 0));
  let end = portPoint(dst, toPort, Number(edge.toOffset ?? 0));

  if (Array.isArray(edge.waypoints) && edge.waypoints.length > 0) {
    const pts = [start, ...edge.waypoints.map(([wx, wy]) => [round2(wx), round2(wy)]), end];
    const route = edge.route || 'rounded-ortho';
    const pathCmds = route === 'straight' ? null : roundedOrthoPathCmds(pts, cornerR);
    return { points: pts, pathCmds, fromPort, toPort, route };
  }

  const route = edge.route || 'straight';

  if (route === 'bezier') {
    const pathCmds = bezierConnectorCmds(start, end, fromPort, toPort);
    const flat = flattenPathCmds(pathCmds, 12);
    return { points: flat.length >= 2 ? flat : [start, end], pathCmds, fromPort, toPort, route };
  }

  const horizontalStart = fromPort === 'left' || fromPort === 'right';
  const horizontalEnd = toPort === 'left' || toPort === 'right';
  const hasExplicitOffsets = edge.fromOffset !== undefined || edge.toOffset !== undefined;

  // Anti-crooked-arrow guarantee: snap near-aligned straight edges onto dead-horizontal/vertical lines,
  // and upgrade large off-axis jumps to crisp 90-degree orthogonal routing (unless route === 'diagonal').
  if (route === 'straight') {
    if (horizontalStart && horizontalEnd) {
      const ovTop = Math.max(src.y, dst.y);
      const ovBot = Math.min(src.y + src.h, dst.y + dst.h);
      const overlapH = ovBot - ovTop;
      if (!hasExplicitOffsets && overlapH >= 10) {
        const midY = (start[1] + end[1]) / 2;
        const snapY = round2(clamp(midY, ovTop + 5, ovBot - 5, (ovTop + ovBot) / 2));
        start = [start[0], snapY];
        end = [end[0], snapY];
        return { points: [start, end], pathCmds: null, fromPort, toPort, route: 'straight' };
      }
      if (Math.abs(start[1] - end[1]) >= 2) {
        const midX = Number.isFinite(edge.busX) ? round2(edge.busX) : round2((start[0] + end[0]) / 2);
        const pts = [start, [midX, start[1]], [midX, end[1]], end];
        return { points: pts, pathCmds: roundedOrthoPathCmds(pts, cornerR), fromPort, toPort, route: 'rounded-ortho' };
      }
      return { points: [start, end], pathCmds: null, fromPort, toPort, route: 'straight' };
    }
    if (!horizontalStart && !horizontalEnd) {
      const ovLeft = Math.max(src.x, dst.x);
      const ovRight = Math.min(src.x + src.w, dst.x + dst.w);
      const overlapW = ovRight - ovLeft;
      if (!hasExplicitOffsets && overlapW >= 10) {
        const midX = (start[0] + end[0]) / 2;
        const snapX = round2(clamp(midX, ovLeft + 5, ovRight - 5, (ovLeft + ovRight) / 2));
        start = [snapX, start[1]];
        end = [snapX, end[1]];
        return { points: [start, end], pathCmds: null, fromPort, toPort, route: 'straight' };
      }
      if (Math.abs(start[0] - end[0]) >= 2) {
        const midY = Number.isFinite(edge.busY) ? round2(edge.busY) : round2((start[1] + end[1]) / 2);
        const pts = [start, [start[0], midY], [end[0], midY], end];
        return { points: pts, pathCmds: roundedOrthoPathCmds(pts, cornerR), fromPort, toPort, route: 'rounded-ortho' };
      }
      return { points: [start, end], pathCmds: null, fromPort, toPort, route: 'straight' };
    }
    // Perpendicular ports (e.g. bottom -> left): always crisp 90-degree L-elbow instead of diagonal slant
    const corner = horizontalStart ? [end[0], start[1]] : [start[0], end[1]];
    const pts = [start, corner, end];
    return { points: pts, pathCmds: roundedOrthoPathCmds(pts, cornerR), fromPort, toPort, route: 'rounded-ortho' };
  }

  if (route === 'elbow' || route === 'ortho' || route === 'rounded-ortho') {
    let pts;
    if (horizontalStart && horizontalEnd) {
      if (Math.abs(start[1] - end[1]) < 1.5) {
        pts = [start, end];
      } else {
        const midX = Number.isFinite(edge.busX) ? round2(edge.busX) : round2((start[0] + end[0]) / 2);
        pts = [start, [midX, start[1]], [midX, end[1]], end];
      }
    } else if (!horizontalStart && !horizontalEnd) {
      if (Math.abs(start[0] - end[0]) < 1.5) {
        pts = [start, end];
      } else {
        const midY = Number.isFinite(edge.busY) ? round2(edge.busY) : round2((start[1] + end[1]) / 2);
        pts = [start, [start[0], midY], [end[0], midY], end];
      }
    } else if (horizontalStart && !horizontalEnd) {
      pts = [start, [end[0], start[1]], end];
    } else {
      pts = [start, [start[0], end[1]], end];
    }
    const pathCmds = pts.length > 2 ? roundedOrthoPathCmds(pts, cornerR) : null;
    return { points: pts, pathCmds, fromPort, toPort, route };
  }

  return { points: [start, end], pathCmds: null, fromPort, toPort, route };
}

function buildPanelCommands(p, theme) {
  const ramp = p.role ? theme.resolveRamp(p.role, 'neutral') : null;
  const pColor = p.role ? theme.resolveRoleColor(p.role, 'neutral') : theme.hairline;
  const mode = p.style || 'header-rule';
  const cmds = [];

  if (mode === 'nature-panel') {
    // Official Nature Portfolio panel label: bold upright lowercase sans-serif letter (a, b, c, d) in top-left, zero box/rule!
    const hasBadge = p.badge !== undefined && p.badge !== null && p.badge !== '';
    const letter = String(hasBadge ? p.badge : (p.label ?? 'a')).trim();
    cmds.push({
      type: 'text',
      x: round2(p.x),
      y: round2(p.y + 11),
      text: letter,
      fontFamily: theme.style.sansFont,
      fontSize: Number(p.fontSize ?? 11.5),
      fontWeight: 'bold',
      align: 'start',
      fill: theme.ink,
    });
    if (p.sublabel) {
      cmds.push({
        type: 'text',
        x: round2(p.x + 14),
        y: round2(p.y + 10.5),
        text: p.sublabel,
        fontFamily: theme.style.sansFont,
        fontSize: 9.2,
        fontWeight: 'bold',
        align: 'start',
        fill: theme.mutedInk,
      });
    }
    return cmds;
  }

  if (mode === 'dashed-capsule') {
    // VGGT / SAM 2 / ControlNet style tight dashed functional enclosure with compact bottom or corner tag (zero top banner!)
    const rx = Number(p.rx ?? 12);
    const fill = p.fill || 'none';
    const stroke = p.borderColor || (ramp ? shadeHex(ramp.border, 0.35) : '#94A3B8');
    cmds.push({
      type: 'rect',
      x: round2(p.x),
      y: round2(p.y),
      w: round2(p.w),
      h: round2(p.h),
      rx,
      fill,
      stroke,
      strokeWidth: 0.95,
      dash: p.dashed === false ? undefined : '4.5,3',
    });
    if (p.label) {
      const atBottom = p.labelPos === 'bottom';
      cmds.push({
        type: 'text',
        x: round2(p.x + p.w / 2),
        y: round2(atBottom ? p.y + p.h + 11 : p.y + 12),
        text: p.label,
        fontSize: Number(p.fontSize ?? 9.2),
        fontWeight: atBottom ? 'normal' : 'bold',
        fontStyle: atBottom ? 'italic' : 'normal',
        align: 'center',
        fill: p.labelColor || theme.mutedInk,
      });
    }
    return cmds;
  }

  if (mode === 'systems-lane') {
    // SOSP / OSDI / Anthropic Systems ultra-clean architectural lane tray with crisp numbered step chip (1, 2, 3)
    const rx = Number(p.rx ?? 8);
    const fill = p.fill || '#FAF9F6';
    const stroke = p.borderColor || '#DDD8CE';
    cmds.push({
      type: 'rect',
      x: round2(p.x),
      y: round2(p.y),
      w: round2(p.w),
      h: round2(p.h),
      rx,
      fill,
      stroke,
      strokeWidth: 0.8,
      dash: p.dashed ? '4,3' : undefined,
    });
    let labelX = p.x + 10;
    const topY = p.y + 12;
    if (p.badge !== undefined && p.badge !== null && p.badge !== '') {
      const badgeBg = p.badgeBg || (ramp ? ramp.strong : '#334155');
      cmds.push({
        type: 'rect',
        x: round2(p.x + 8),
        y: round2(p.y + 6),
        w: 14,
        h: 14,
        rx: 3.5,
        fill: badgeBg,
        stroke: 'none',
      });
      cmds.push({
        type: 'text',
        x: round2(p.x + 15),
        y: round2(p.y + 16),
        text: String(p.badge),
        fontFamily: theme.style.sansFont,
        fontSize: 8.6,
        fontWeight: 'bold',
        align: 'center',
        fill: '#FFFFFF',
      });
      labelX = p.x + 27;
    }
    if (p.label) {
      cmds.push({
        type: 'text',
        x: round2(labelX),
        y: round2(topY + 4),
        text: p.label,
        fontFamily: theme.style.sansFont,
        fontSize: Number(p.fontSize ?? 9.2),
        fontWeight: 'bold',
        align: 'start',
        fill: theme.mutedInk,
      });
    }
    return cmds;
  }

  if (mode === 'divider-v') {
    // FlashAttention / VAR style ultra-minimal thin vertical hairline separator (zero box, zero banner)
    const lx = round2(p.x + p.w / 2);
    cmds.push({
      type: 'line',
      x1: lx,
      y1: round2(p.y),
      x2: lx,
      y2: round2(p.y + p.h),
      stroke: p.borderColor || '#CBD5E1',
      strokeWidth: 0.85,
      dash: p.dashed ? '4,3' : undefined,
    });
    return cmds;
  }

  if (mode === 'paper-header') {
    // Classic CVPR / TPAMI / Nature pure-white publication section header (zero outer boxes, zero UI badges)
    const cx = p.align === 'center' ? p.x + p.w / 2 : p.x;
    const titleY = round2(p.y + 13);
    if (p.label) {
      cmds.push({
        type: 'text',
        x: round2(cx),
        y: titleY,
        text: p.label,
        fontSize: Number(p.fontSize ?? 11.5),
        fontWeight: 'bold',
        align: p.align === 'center' ? 'center' : 'start',
        fill: theme.ink,
      });
    }
    if (p.rule !== false) {
      cmds.push({
        type: 'line',
        x1: round2(p.x),
        y1: round2(p.y + 18),
        x2: round2(p.x + p.w),
        y2: round2(p.y + 18),
        stroke: p.borderColor || (ramp ? shadeHex(ramp.border, 0.45) : theme.hairline),
        strokeWidth: 0.75,
      });
    }
    if (p.sublabel) {
      cmds.push({
        type: 'text',
        x: round2(p.align === 'center' ? p.x + p.w / 2 : p.x),
        y: round2(p.y + (p.rule !== false ? 29 : 25)),
        text: p.sublabel,
        fontSize: 9.0,
        fontStyle: 'italic',
        align: p.align === 'center' ? 'center' : 'start',
        fill: theme.mutedInk,
      });
    }
    return cmds;
  }

  if (mode === 'compact-module') {
    // LaBraM / VGGT style tight functional enclosure strictly around an internal core module
    const rx = Number(p.rx ?? 12);
    const fill = p.fill || (ramp ? ramp.wash : theme.panelBg);
    const stroke = p.border === false ? 'none' : (p.borderColor || (ramp ? shadeHex(ramp.border, 0.45) : theme.panelBorder));
    cmds.push({
      type: 'rect',
      x: round2(p.x),
      y: round2(p.y),
      w: round2(p.w),
      h: round2(p.h),
      rx,
      fill,
      stroke,
      strokeWidth: stroke === 'none' ? 0 : 0.85,
      dash: p.dashed ? '4,3' : undefined,
    });
    if (p.label) {
      cmds.push({
        type: 'text',
        x: round2(p.x + p.w / 2),
        y: round2(p.y - 6),
        text: p.label,
        fontSize: Number(p.fontSize ?? 10.5),
        fontWeight: 'bold',
        align: 'center',
        fill: theme.ink,
      });
    }
    return cmds;
  }

  if (mode === 'soft-zone') {
    // VGGT / LaBraM / PaperBanana ultra-light pastel rounded zone container
    const rx = Number(p.rx ?? 14);
    const fill = p.fill || (ramp ? ramp.wash : theme.panelBg);
    const stroke = p.border === false
      ? 'none'
      : (p.borderColor || (ramp ? shadeHex(ramp.border, 0.42) : theme.panelBorder));
    cmds.push({
      type: 'rect',
      x: round2(p.x),
      y: round2(p.y),
      w: round2(p.w),
      h: round2(p.h),
      rx,
      fill,
      stroke,
      strokeWidth: stroke === 'none' ? 0 : 0.85,
      dash: p.dashed ? '4,3' : undefined,
      shadow: p.shadow ? 'sm' : undefined,
    });

    const headerY = round2(p.y + 18);
    let labelX = p.align === 'center' ? p.x + p.w / 2 : p.x + 14;

    if (p.badge) {
      const badgeStr = String(p.badge);
      const badgeW = Math.max(17, round2(estimateTextWidth(badgeStr, 8.2) + 10));
      const badgeX = round2(p.x + 12);
      const badgeY = round2(p.y + 8);
      cmds.push({
        type: 'rect',
        x: badgeX,
        y: badgeY,
        w: badgeW,
        h: 15,
        rx: 7.5,
        fill: ramp ? ramp.strong : theme.roles.primary,
        stroke: 'none',
      });
      cmds.push({
        type: 'text',
        x: round2(badgeX + badgeW / 2),
        y: round2(badgeY + 10.6),
        text: badgeStr,
        fontSize: 8.2,
        fontWeight: 'bold',
        align: 'center',
        fill: '#FFFFFF',
      });
      if (p.align !== 'center') {
        labelX = round2(badgeX + badgeW + 7);
      }
    }

    if (p.label) {
      cmds.push({
        type: 'text',
        x: round2(labelX),
        y: headerY,
        text: p.label,
        fontSize: Number(p.fontSize ?? 10.5),
        fontWeight: 'bold',
        align: p.align === 'center' ? 'center' : 'start',
        fill: ramp ? ramp.ink : theme.ink,
      });
    }
    if (p.sublabel) {
      cmds.push({
        type: 'text',
        x: round2(p.x + p.w - 14),
        y: headerY,
        text: p.sublabel,
        fontSize: 8.8,
        fontStyle: 'italic',
        align: 'end',
        fill: theme.mutedInk,
      });
    }
    return cmds;
  }

  if (mode === 'dashed-loop') {
    // VGGT / DiT style dashed rounded repetition loop frame with crisp pill badge (e.g. "x L Blocks")
    const rx = Number(p.rx ?? 16);
    const stroke = p.borderColor || (ramp ? ramp.border : '#AEB8C4');
    cmds.push({
      type: 'rect',
      x: round2(p.x),
      y: round2(p.y),
      w: round2(p.w),
      h: round2(p.h),
      rx,
      fill: p.fill || 'none',
      stroke,
      strokeWidth: 1.15,
      dash: p.dash || '5,4',
    });

    if (p.label) {
      const fs = Number(p.fontSize ?? 8.8);
      const pillW = Math.max(46, round2(estimateTextWidth(p.label, fs) + 16));
      const pillH = 16;
      const isBottom = p.labelPos === 'bottom';
      const px = p.align === 'left'
        ? round2(p.x + 12)
        : p.align === 'right'
          ? round2(p.x + p.w - pillW - 12)
          : round2(p.x + (p.w - pillW) / 2);
      const py = isBottom ? round2(p.y + p.h - pillH / 2) : round2(p.y - pillH / 2);
      cmds.push({
        type: 'rect',
        x: px,
        y: py,
        w: pillW,
        h: pillH,
        rx: 8,
        fill: p.badgeBg || theme.canvas,
        stroke,
        strokeWidth: 0.85,
      });
      cmds.push({
        type: 'text',
        x: round2(px + pillW / 2),
        y: round2(py + 11.2),
        text: p.label,
        fontSize: fs,
        fontWeight: 'bold',
        align: 'center',
        fill: ramp ? ramp.ink : theme.mutedInk,
      });
    }
    return cmds;
  }

  if (mode === 'clean-divider') {
    // VAR-style clean vertical or horizontal dash-dot section separator
    const vertical = p.orientation !== 'horizontal' && p.h >= p.w;
    if (vertical) {
      const mx = round2(p.x + p.w / 2);
      cmds.push({
        type: 'line',
        x1: mx,
        y1: round2(p.y),
        x2: mx,
        y2: round2(p.y + p.h),
        stroke: ramp ? ramp.border : theme.hairline,
        strokeWidth: 1.0,
        dash: p.dash || '6,3,1.5,3',
      });
    } else {
      const my = round2(p.y + p.h / 2);
      cmds.push({
        type: 'line',
        x1: round2(p.x),
        y1: my,
        x2: round2(p.x + p.w),
        y2: my,
        stroke: ramp ? ramp.border : theme.hairline,
        strokeWidth: 1.0,
        dash: p.dash || '6,3,1.5,3',
      });
    }
    if (p.label) {
      cmds.push({
        type: 'text',
        x: round2(p.x + p.w / 2),
        y: round2(p.y - 4),
        text: p.label,
        fontSize: 9.2,
        fontWeight: 'bold',
        align: 'center',
        fill: ramp ? ramp.ink : theme.mutedInk,
      });
    }
    return cmds;
  }

  if (mode === 'subtle-band') {
    cmds.push({
      type: 'rect',
      x: round2(p.x),
      y: round2(p.y),
      w: round2(p.w),
      h: round2(p.h),
      rx: Number(p.rx ?? 10),
      fill: ramp ? ramp.wash : theme.panelBg,
      stroke: ramp ? shadeHex(ramp.border, 0.35) : theme.panelBorder,
      strokeWidth: 0.8,
      dash: p.dashed ? '4,3' : undefined,
    });
  } else if (mode === 'dashed-zone') {
    cmds.push({
      type: 'rect',
      x: round2(p.x),
      y: round2(p.y),
      w: round2(p.w),
      h: round2(p.h),
      rx: Number(p.rx ?? 10),
      fill: 'none',
      stroke: ramp ? ramp.border : theme.hairline,
      strokeWidth: 1.0,
      dash: '5,4',
    });
  } else {
    // Minimal refined top hairline rule
    cmds.push({
      type: 'line',
      x1: round2(p.x),
      y1: round2(p.y + 18),
      x2: round2(p.x + p.w),
      y2: round2(p.y + 18),
      stroke: ramp ? shadeHex(ramp.border, 0.25) : theme.hairline,
      strokeWidth: 0.95,
    });
  }

  if (p.label) {
    cmds.push({
      type: 'text',
      x: round2(p.align === 'center' ? p.x + p.w / 2 : p.x + (mode === 'header-rule' ? 2 : 10)),
      y: round2(p.y + 12.5),
      text: p.label,
      fontSize: Number(p.fontSize ?? 10.5),
      fontWeight: 'bold',
      align: p.align === 'center' ? 'center' : 'start',
      fill: ramp ? ramp.ink : theme.ink,
    });
  }
  if (p.sublabel) {
    cmds.push({
      type: 'text',
      x: round2(p.x + p.w - (mode === 'header-rule' ? 2 : 10)),
      y: round2(p.y + 12.5),
      text: p.sublabel,
      fontSize: 8.8,
      fontStyle: 'italic',
      align: 'end',
      fill: theme.mutedInk,
    });
  }
  return cmds;
}

function findPanelBgColor(panel) {
  const { x, y, w, h } = panel.box;
  for (const cmd of panel.commands) {
    if (
      cmd.type === 'rect'
      && cmd.x <= x + 1
      && cmd.y <= y + 1
      && cmd.w >= w - 2
      && cmd.h >= h - 2
      && typeof cmd.fill === 'string'
      && cmd.fill !== 'none'
      && cmd.fill !== 'transparent'
    ) {
      return cmd.fill;
    }
  }
  return null;
}

function pointInBox(px, py, box) {
  return px >= box.x && px <= box.x + box.w && py >= box.y && py <= box.y + box.h;
}

function resolveEdgeHaloColor(routed, filledPanels, fallbackColor) {
  if (filledPanels.length === 0) return fallbackColor;
  const pts = routed.pathCmds && routed.pathCmds.length >= 2
    ? flattenPathCmds(routed.pathCmds, 6)
    : routed.points;
  if (!Array.isArray(pts) || pts.length === 0) return fallbackColor;

  let bestColor = fallbackColor;
  let bestArea = Infinity;
  let bestRatio = 0;

  if (pts.length === 1) {
    for (const fp of filledPanels) {
      if (pointInBox(pts[0][0], pts[0][1], fp.box) && fp.area <= bestArea) {
        bestArea = fp.area;
        bestColor = fp.fill;
      }
    }
    return bestColor;
  }

  const samples = [];
  let totalLen = 0;
  for (let k = 0; k < pts.length - 1; k += 1) {
    const [x1, y1] = pts[k];
    const [x2, y2] = pts[k + 1];
    const segLen = Math.hypot(x2 - x1, y2 - y1);
    if (segLen <= 0.001) continue;
    const steps = clamp(Math.ceil(segLen / 10), 1, 20, 1);
    const weight = segLen / steps;
    for (let s = 0; s < steps; s += 1) {
      const t = (s + 0.5) / steps;
      samples.push([x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, weight]);
    }
    totalLen += segLen;
  }

  if (totalLen <= 0.001) {
    const [mx, my] = pts[0];
    for (const fp of filledPanels) {
      if (pointInBox(mx, my, fp.box) && fp.area <= bestArea) {
        bestArea = fp.area;
        bestColor = fp.fill;
      }
    }
    return bestColor;
  }

  for (const fp of filledPanels) {
    let insideLen = 0;
    for (const [sx, sy, w] of samples) {
      if (pointInBox(sx, sy, fp.box)) insideLen += w;
    }
    const ratio = insideLen / totalLen;
    if (ratio >= 0.5 && (fp.area < bestArea || (fp.area === bestArea && ratio >= bestRatio))) {
      bestArea = fp.area;
      bestRatio = ratio;
      bestColor = fp.fill;
    }
  }
  return bestColor;
}

/**
 * Compile validated diagram.spec.json into a format-agnostic Scene IR (v2).
 */
export function compileScene(rawSpec) {
  const validation = validateSpec(rawSpec);
  if (!validation.ok) {
    throw new Error(`Invalid diagram spec:\n- ${validation.errors.join('\n- ')}`);
  }
  const spec = validation.normalized;
  const theme = resolveTheme(spec);
  const nodeMap = new Map();
  for (const n of spec.nodes) nodeMap.set(n.id, n);

  const panels = [];
  const filledPanels = [];
  for (const p of spec.panels) {
    const mode = p.style || 'header-rule';
    const cmds = buildPanelCommands(p, theme);
    const panelEntry = { id: p.id, box: { x: p.x, y: p.y, w: p.w, h: p.h }, style: mode, commands: cmds };
    panels.push(panelEntry);
    const bgFill = findPanelBgColor(panelEntry);
    if (bgFill) {
      filledPanels.push({ box: panelEntry.box, fill: bgFill, area: Math.max(0, p.w) * Math.max(0, p.h) });
    }
  }

  const nodes = [];
  const mathItems = [];
  const proceduralItems = [];
  let plainBoxCount = 0;

  for (const n of spec.nodes) {
    const rendered = renderNodePrimitive(n, theme);
    if (rendered.isPlainBox) plainBoxCount += 1;
    for (const cmd of rendered.commands) {
      if (cmd.type === 'math') {
        mathItems.push(cmd);
      } else if (cmd.type === 'procedural-image') {
        proceduralItems.push(cmd);
      }
    }
    nodes.push({
      id: n.id,
      kind: n.kind,
      role: n.role || 'primary',
      label: n.label || '',
      sublabel: n.sublabel || '',
      box: { x: round2(n.x), y: round2(n.y), w: round2(n.w), h: round2(n.h) },
      isPlainBox: Boolean(rendered.isPlainBox),
      commands: rendered.commands,
    });
  }

  const edges = [];
  for (let i = 0; i < spec.edges.length; i += 1) {
    const e = spec.edges[i];
    const edgeId = e.id || `edge-${i + 1}`;
    const routed = routeEdgeGeometry(e, nodeMap, theme);

    // Calm neutral slate default for edges; chromatic accent only when explicitly semantic
    const stroke = e.role
      ? theme.resolveRoleColor(e.role, 'primary')
      : e.kind === 'stop-grad'
        ? theme.subtleInk
        : (theme.edgeStroke || theme.mutedInk);
    const dash = e.dash || (e.kind === 'stop-grad' || e.kind === 'feedback' || e.dashed ? '4,2.8' : undefined);
    const strokeWidth = Number(e.strokeWidth ?? (e.kind === 'main' ? 1.15 : 0.92));
    const arrowEnd = e.arrowEnd !== false;
    const arrowStart = Boolean(e.arrowStart);
    const haloGap = Boolean(e.haloGap);
    const haloColor = resolveEdgeHaloColor(routed, filledPanels, theme.canvas);

    // Label placement near midpoint of longest segment (naked academic typography by default; pill opt-in)
    let labelPos = null;
    let labelPill = null;
    if (e.label) {
      let lx;
      let ly;
      if (routed.route === 'bezier' && routed.points.length >= 3) {
        const midPt = routed.points[Math.floor(routed.points.length / 2)];
        lx = midPt[0];
        ly = midPt[1];
      } else {
        let bestIdx = 0;
        let bestLen = -1;
        for (let k = 0; k < routed.points.length - 1; k += 1) {
          const d = Math.hypot(
            routed.points[k + 1][0] - routed.points[k][0],
            routed.points[k + 1][1] - routed.points[k][1],
          );
          if (d > bestLen) {
            bestLen = d;
            bestIdx = k;
          }
        }
        const pA = routed.points[bestIdx];
        const pB = routed.points[bestIdx + 1];
        lx = (pA[0] + pB[0]) / 2;
        ly = (pA[1] + pB[1]) / 2;
      }

      const inlinePill = e.labelStyle === 'inline' || e.labelStyle === 'pill' || e.labelPill === true;
      const defaultDy = inlinePill ? 0 : -6.5;
      const cx = round2(lx + Number(e.labelDx ?? 0));
      const cy = round2(ly + Number(e.labelDy ?? defaultDy));
      const fontSize = Number(e.labelFontSize ?? 8.8);
      const pillW = Math.max(20, round2(estimateTextWidth(e.label, fontSize) + 9));
      const pillH = round2(fontSize + 4);

      labelPos = {
        x: cx,
        y: round2(cy + fontSize * 0.34),
      };
      if (inlinePill && e.labelPill !== false) {
        labelPill = {
          x: round2(cx - pillW / 2),
          y: round2(cy - pillH / 2),
          w: pillW,
          h: pillH,
          rx: round2(pillH / 2),
          fill: e.labelBg || theme.canvas,
          stroke: e.labelStyle === 'inline' ? 'none' : (e.role ? shadeHex(stroke, 0.55) : theme.hairline),
          strokeWidth: e.labelStyle === 'inline' ? 0 : 0.6,
          opacity: 0.96,
          fontSize,
          textColor: e.role ? theme.resolveRamp(e.role, 'primary').ink : theme.mutedInk,
        };
      }
    }

    edges.push({
      id: edgeId,
      from: e.from || null,
      to: e.to || null,
      fromPort: routed.fromPort,
      toPort: routed.toPort,
      route: routed.route,
      kind: e.kind || 'flow',
      points: routed.points,
      pathCmds: routed.pathCmds,
      stroke,
      strokeWidth,
      dash,
      haloGap,
      haloColor,
      arrowStart,
      arrowEnd,
      label: e.label || '',
      labelPos,
      labelPill,
    });
  }

  // Optional footer formula (e.g., total training objective)
  const footerCommands = [];
  if (spec.footerFormula) {
    const ff = typeof spec.footerFormula === 'string'
      ? { tex: spec.footerFormula, x: 24, y: spec.canvas.height - 30, w: spec.canvas.width - 48, h: 22 }
      : spec.footerFormula;
    const mathCmd = {
      type: 'math',
      id: 'footer-formula',
      x: round2(ff.x ?? 24),
      y: round2(ff.y ?? spec.canvas.height - 30),
      w: round2(ff.w ?? spec.canvas.width - 48),
      h: round2(ff.h ?? 22),
      tex: String(ff.tex),
      runs: parseTexToRuns(String(ff.tex)),
      fontSize: Number(ff.fontSize ?? 11),
      color: theme.ink,
      align: ff.align || 'center',
    };
    mathItems.push(mathCmd);
    footerCommands.push(mathCmd);
  }

  // Optional bottom legend
  const legendCommands = [];
  if (spec.legend.length > 0) {
    const startX = Number(spec.legendX ?? 24);
    const ly = Number(spec.legendY ?? (spec.canvas.height - 14));
    let cx = startX;
    for (const item of spec.legend) {
      const ramp = theme.resolveRamp(item.role || item.color, 'primary');
      const c = theme.resolveRoleColor(item.role || item.color, 'primary');
      if (item.kind === 'dashed-line' || item.kind === 'line') {
        legendCommands.push({
          type: 'line',
          x1: round2(cx),
          y1: round2(ly - 3),
          x2: round2(cx + 18),
          y2: round2(ly - 3),
          stroke: c,
          strokeWidth: 1.45,
          dash: item.kind === 'dashed-line' ? '4,3' : undefined,
          arrowEnd: Boolean(item.arrow),
        });
      } else {
        legendCommands.push({
          type: 'rect',
          x: round2(cx),
          y: round2(ly - 7.5),
          w: 11,
          h: 9,
          rx: 2.5,
          fill: ramp.fill,
          stroke: ramp.border,
          strokeWidth: 0.9,
        });
      }
      const label = String(item.label || '');
      legendCommands.push({
        type: 'text',
        x: round2(cx + 22),
        y: round2(ly),
        text: label,
        fontSize: 8.8,
        align: 'start',
        fill: theme.mutedInk,
      });
      const widthScale = theme.style.roughness > 0 ? 1.24 : 1.02;
      const gap = Number(spec.legendGap ?? 14);
      cx += 24 + estimateTextWidth(label, 8.8) * widthScale + gap;
    }
  }

  // Optional lightweight annotations
  const annotationCommands = [];
  for (const ann of spec.annotations) {
    annotationCommands.push({
      type: 'text',
      x: round2(ann.x),
      y: round2(ann.y),
      text: String(ann.text || ''),
      fontSize: Number(ann.fontSize ?? 8.8),
      fontWeight: ann.bold ? 'bold' : 'normal',
      fontStyle: ann.italic ? 'italic' : 'normal',
      align: ann.align || 'start',
      fill: ann.role ? theme.resolveRoleColor(ann.role, 'mutedInk') : theme.mutedInk,
    });
  }

  return {
    spec,
    theme,
    warnings: validation.warnings,
    canvas: spec.canvas,
    panels,
    nodes,
    edges,
    mathItems,
    proceduralItems,
    footerCommands,
    legendCommands,
    annotationCommands,
    stats: {
      panelCount: panels.length,
      nodeCount: nodes.length,
      edgeCount: edges.length,
      plainBoxCount,
      mathCount: mathItems.length,
      proceduralCount: proceduralItems.length,
    },
  };
}

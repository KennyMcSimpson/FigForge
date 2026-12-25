import { validateSpec } from './spec.mjs';
import { resolveTheme } from './themes.mjs';
import { renderNodePrimitive } from '../primitives/index.mjs';
import { parseTexToRuns } from '../primitives/formula.mjs';
import { round2, shadeHex } from './util.mjs';

function portPoint(node, side) {
  const { x, y, w, h } = node;
  if (side === 'left') return [round2(x), round2(y + h / 2)];
  if (side === 'right') return [round2(x + w), round2(y + h / 2)];
  if (side === 'top') return [round2(x + w / 2), round2(y)];
  if (side === 'bottom') return [round2(x + w / 2), round2(y + h)];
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

function routeEdgePoints(edge, nodeMap) {
  if (Array.isArray(edge.points) && edge.points.length >= 2) {
    return {
      points: edge.points.map(([px, py]) => [round2(px), round2(py)]),
      fromPort: null,
      toPort: null,
    };
  }
  const src = nodeMap.get(edge.from);
  const dst = nodeMap.get(edge.to);
  const [autoFrom, autoTo] = autoPorts(src, dst);
  const fromPort = edge.fromPort || autoFrom;
  const toPort = edge.toPort || autoTo;
  const start = portPoint(src, fromPort);
  const end = portPoint(dst, toPort);

  if (Array.isArray(edge.waypoints) && edge.waypoints.length > 0) {
    return {
      points: [start, ...edge.waypoints.map(([wx, wy]) => [round2(wx), round2(wy)]), end],
      fromPort,
      toPort,
    };
  }

  const route = edge.route || 'straight';
  if (route === 'elbow' || route === 'ortho') {
    const horizontalStart = fromPort === 'left' || fromPort === 'right';
    const horizontalEnd = toPort === 'left' || toPort === 'right';
    if (horizontalStart && horizontalEnd) {
      const midX = round2((start[0] + end[0]) / 2);
      return { points: [start, [midX, start[1]], [midX, end[1]], end], fromPort, toPort };
    }
    if (!horizontalStart && !horizontalEnd) {
      const midY = round2((start[1] + end[1]) / 2);
      return { points: [start, [start[0], midY], [end[0], midY], end], fromPort, toPort };
    }
    if (horizontalStart && !horizontalEnd) {
      return { points: [start, [end[0], start[1]], end], fromPort, toPort };
    }
    return { points: [start, [start[0], end[1]], end], fromPort, toPort };
  }

  return { points: [start, end], fromPort, toPort };
}

/**
 * Compile validated diagram.spec.json into a format-agnostic Scene IR.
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
  for (const p of spec.panels) {
    const pColor = p.role ? theme.resolveRoleColor(p.role, 'neutral') : theme.hairline;
    const mode = p.style || 'header-rule'; // 'header-rule' | 'subtle-band' | 'dashed-zone'
    const cmds = [];
    if (mode === 'subtle-band') {
      cmds.push({
        type: 'rect',
        x: round2(p.x),
        y: round2(p.y),
        w: round2(p.w),
        h: round2(p.h),
        rx: 5,
        fill: p.role ? shadeHex(pColor, 0.94) : theme.panelBg,
        stroke: p.role ? shadeHex(pColor, 0.65) : theme.panelBorder,
        strokeWidth: 0.75,
        dash: p.dashed ? '4,3' : undefined,
      });
    } else if (mode === 'dashed-zone') {
      cmds.push({
        type: 'rect',
        x: round2(p.x),
        y: round2(p.y),
        w: round2(p.w),
        h: round2(p.h),
        rx: 5,
        fill: 'none',
        stroke: p.role ? shadeHex(pColor, 0.45) : theme.hairline,
        strokeWidth: 0.9,
        dash: '4,3',
      });
    } else {
      // Minimal top hairline rule (top-venue CVPR/NeurIPS clean style, zero heavy outer boxes!)
      cmds.push({
        type: 'line',
        x1: round2(p.x),
        y1: round2(p.y + 16),
        x2: round2(p.x + p.w),
        y2: round2(p.y + 16),
        stroke: p.role ? shadeHex(pColor, 0.35) : theme.hairline,
        strokeWidth: 1.0,
      });
    }
    if (p.label) {
      cmds.push({
        type: 'text',
        x: round2(p.align === 'center' ? p.x + p.w / 2 : p.x + 2),
        y: round2(p.y + 11),
        text: p.label,
        fontSize: 10.5,
        fontWeight: 'bold',
        align: p.align === 'center' ? 'center' : 'start',
        fill: p.role ? theme.darken(pColor, -0.15) : theme.ink,
      });
    }
    if (p.sublabel) {
      cmds.push({
        type: 'text',
        x: round2(p.x + p.w - 2),
        y: round2(p.y + 11),
        text: p.sublabel,
        fontSize: 8.8,
        fontStyle: 'italic',
        align: 'end',
        fill: theme.mutedInk,
      });
    }
    panels.push({ id: p.id, box: { x: p.x, y: p.y, w: p.w, h: p.h }, style: mode, commands: cmds });
  }

  const nodes = [];
  const mathItems = [];
  let plainBoxCount = 0;

  for (const n of spec.nodes) {
    const rendered = renderNodePrimitive(n, theme);
    if (rendered.isPlainBox) plainBoxCount += 1;
    for (const cmd of rendered.commands) {
      if (cmd.type === 'math') {
        mathItems.push(cmd);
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
    const routed = routeEdgePoints(e, nodeMap);
    const stroke = e.role
      ? theme.resolveRoleColor(e.role, 'ink')
      : e.kind === 'stop-grad'
        ? theme.mutedInk
        : theme.ink;
    const dash = e.dash || (e.kind === 'stop-grad' || e.kind === 'feedback' || e.dashed ? '4,3' : undefined);
    const strokeWidth = Number(e.strokeWidth ?? (e.kind === 'main' ? 1.65 : 1.2));
    const arrowEnd = e.arrowEnd !== false;
    const arrowStart = Boolean(e.arrowStart);

    // Label placement near midpoint of longest segment
    let labelPos = null;
    if (e.label) {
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
      labelPos = {
        x: round2((pA[0] + pB[0]) / 2 + Number(e.labelDx ?? 0)),
        y: round2((pA[1] + pB[1]) / 2 - 5 + Number(e.labelDy ?? 0)),
      };
    }

    edges.push({
      id: edgeId,
      from: e.from || null,
      to: e.to || null,
      fromPort: routed.fromPort,
      toPort: routed.toPort,
      kind: e.kind || 'flow',
      points: routed.points,
      stroke,
      strokeWidth,
      dash,
      arrowStart,
      arrowEnd,
      label: e.label || '',
      labelPos,
    });
  }

  // Optional footer formula (e.g., total training objective)
  const footerCommands = [];
  if (spec.footerFormula) {
    const ff = typeof spec.footerFormula === 'string'
      ? { tex: spec.footerFormula, x: 24, y: spec.canvas.height - 28, w: spec.canvas.width - 48, h: 20 }
      : spec.footerFormula;
    const mathCmd = {
      type: 'math',
      id: 'footer-formula',
      x: round2(ff.x ?? 24),
      y: round2(ff.y ?? spec.canvas.height - 28),
      w: round2(ff.w ?? spec.canvas.width - 48),
      h: round2(ff.h ?? 22),
      tex: String(ff.tex),
      runs: parseTexToRuns(String(ff.tex)),
      fontSize: Number(ff.fontSize ?? 10.5),
      color: theme.ink,
      align: ff.align || 'center',
    };
    mathItems.push(mathCmd);
    footerCommands.push(mathCmd);
  }

  // Optional bottom legend
  const legendCommands = [];
  if (spec.legend.length > 0) {
    const startX = 24;
    const ly = spec.canvas.height - 14;
    let cx = startX;
    for (const item of spec.legend) {
      const c = theme.resolveRoleColor(item.role || item.color, 'primary');
      if (item.kind === 'dashed-line' || item.kind === 'line') {
        legendCommands.push({
          type: 'line',
          x1: round2(cx),
          y1: round2(ly - 3),
          x2: round2(cx + 18),
          y2: round2(ly - 3),
          stroke: c,
          strokeWidth: 1.4,
          dash: item.kind === 'dashed-line' ? '3.5,2.5' : undefined,
          arrowEnd: Boolean(item.arrow),
        });
      } else {
        legendCommands.push({
          type: 'rect',
          x: round2(cx),
          y: round2(ly - 7),
          w: 11,
          h: 8,
          rx: 1.5,
          fill: shadeHex(c, 0.55),
          stroke: c,
          strokeWidth: 0.9,
        });
      }
      const label = String(item.label || '');
      legendCommands.push({
        type: 'text',
        x: round2(cx + 22),
        y: round2(ly),
        text: label,
        fontSize: 8.5,
        align: 'start',
        fill: theme.mutedInk,
      });
      cx += 28 + label.length * 5.2 + 14;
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
      fontSize: Number(ann.fontSize ?? 8.5),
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
    footerCommands,
    legendCommands,
    annotationCommands,
    stats: {
      panelCount: panels.length,
      nodeCount: nodes.length,
      edgeCount: edges.length,
      plainBoxCount,
      mathCount: mathItems.length,
    },
  };
}

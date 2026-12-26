import { round2 } from '../core/util.mjs';

/**
 * Clean, modern thin-stroke 24x24 vector icons (editorial minimalist style).
 * Compiled directly into standard Scene IR commands (line / polyline / rect / ellipse / path)
 * so every icon exports natively as crisp vector geometry across SVG, PDF, PPTX, and Visio.
 */
const ICON_SPECS = Object.freeze({
  search: [
    { t: 'ellipse', cx: 11, cy: 11, rx: 6.5, ry: 6.5 },
    { t: 'line', x1: 15.8, y1: 15.8, x2: 20.5, y2: 20.5 },
  ],
  code: [
    { t: 'polyline', pts: [[8, 7], [3, 12], [8, 17]] },
    { t: 'polyline', pts: [[16, 7], [21, 12], [16, 17]] },
    { t: 'line', x1: 13.8, y1: 5.5, x2: 10.2, y2: 18.5 },
  ],
  'shield-check': [
    { t: 'path', cmds: [
      { op: 'M', x: 12, y: 2.5 },
      { op: 'L', x: 19.5, y: 5.5 },
      { op: 'L', x: 19.5, y: 11.5 },
      { op: 'C', x1: 19.5, y1: 16.5, x2: 16.2, y2: 19.8, x: 12, y: 21.5 },
      { op: 'C', x1: 7.8, y1: 19.8, x2: 4.5, y2: 16.5, x: 4.5, y: 11.5 },
      { op: 'L', x: 4.5, y: 5.5 },
      { op: 'Z' },
    ] },
    { t: 'polyline', pts: [[8.8, 12.2], [11.1, 14.5], [15.6, 9.6]] },
  ],
  check: [
    { t: 'polyline', pts: [[5, 12.5], [9.8, 17.2], [19, 7.5]] },
  ],
  'check-circle': [
    { t: 'ellipse', cx: 12, cy: 12, rx: 8.5, ry: 8.5 },
    { t: 'polyline', pts: [[8.2, 12.2], [10.8, 14.8], [16.0, 9.4]] },
  ],
  database: [
    { t: 'ellipse', cx: 12, cy: 5.5, rx: 7.5, ry: 2.8 },
    { t: 'line', x1: 4.5, y1: 5.5, x2: 4.5, y2: 18.5 },
    { t: 'line', x1: 19.5, y1: 5.5, x2: 19.5, y2: 18.5 },
    { t: 'path', cmds: [{ op: 'M', x: 4.5, y: 12 }, { op: 'Q', cx: 12, cy: 15.2, x: 19.5, y: 12 }] },
    { t: 'path', cmds: [{ op: 'M', x: 4.5, y: 18.5 }, { op: 'Q', cx: 12, cy: 21.7, x: 19.5, y: 18.5 }] },
  ],
  layers: [
    { t: 'polyline', pts: [[12, 3.5], [20.5, 8], [12, 12.5], [3.5, 8], [12, 3.5]] },
    { t: 'polyline', pts: [[3.5, 12.5], [12, 17], [20.5, 12.5]] },
    { t: 'polyline', pts: [[3.5, 16.5], [12, 21], [20.5, 16.5]] },
  ],
  cpu: [
    { t: 'rect', x: 6, y: 6, w: 12, h: 12, rx: 2 },
    { t: 'rect', x: 9.5, y: 9.5, w: 5, h: 5, rx: 1 },
    { t: 'line', x1: 9, y1: 3, x2: 9, y2: 6 },
    { t: 'line', x1: 15, y1: 3, x2: 15, y2: 6 },
    { t: 'line', x1: 9, y1: 18, x2: 9, y2: 21 },
    { t: 'line', x1: 15, y1: 18, x2: 15, y2: 21 },
    { t: 'line', x1: 3, y1: 9, x2: 6, y2: 9 },
    { t: 'line', x1: 3, y1: 15, x2: 6, y2: 15 },
    { t: 'line', x1: 18, y1: 9, x2: 21, y2: 9 },
    { t: 'line', x1: 18, y1: 15, x2: 21, y2: 15 },
  ],
  terminal: [
    { t: 'rect', x: 3.5, y: 4.5, w: 17, h: 15, rx: 2.5 },
    { t: 'polyline', pts: [[7.5, 9.5], [10.5, 12.2], [7.5, 14.9]] },
    { t: 'line', x1: 12.2, y1: 14.9, x2: 16.5, y2: 14.9 },
  ],
  wrench: [
    { t: 'line', x1: 6.5, y1: 17.5, x2: 14.8, y2: 9.2 },
    { t: 'ellipse', cx: 16.5, cy: 7.5, rx: 3.5, ry: 3.5 },
    { t: 'ellipse', cx: 6.5, cy: 17.5, rx: 2.0, ry: 2.0 },
  ],
  'git-branch': [
    { t: 'ellipse', cx: 7, cy: 6.5, rx: 2.2, ry: 2.2 },
    { t: 'ellipse', cx: 7, cy: 17.5, rx: 2.2, ry: 2.2 },
    { t: 'ellipse', cx: 17, cy: 8.5, rx: 2.2, ry: 2.2 },
    { t: 'line', x1: 7, y1: 8.7, x2: 7, y2: 15.3 },
    { t: 'path', cmds: [{ op: 'M', x: 17, y: 10.7 }, { op: 'C', x1: 17, y1: 15, x2: 11, y2: 14.5, x: 9.2, y: 17 }] },
  ],
  compass: [
    { t: 'ellipse', cx: 12, cy: 12, rx: 8.8, ry: 8.8 },
    { t: 'polyline', pts: [[9.5, 14.5], [10.8, 10.8], [14.5, 9.5], [13.2, 13.2], [9.5, 14.5]] },
  ],
  activity: [
    { t: 'polyline', pts: [[2.5, 12], [6.5, 12], [9.2, 5.5], [13.2, 18.5], [16.2, 10], [18.5, 12], [21.5, 12]] },
  ],
  sparkles: [
    { t: 'path', cmds: [
      { op: 'M', x: 12, y: 3 },
      { op: 'Q', cx: 12.8, cy: 11.2, x: 21, y: 12 },
      { op: 'Q', cx: 12.8, cy: 12.8, x: 12, y: 21 },
      { op: 'Q', cx: 11.2, cy: 12.8, x: 3, y: 12 },
      { op: 'Q', cx: 11.2, cy: 11.2, x: 12, y: 3 },
      { op: 'Z' },
    ] },
  ],
  lock: [
    { t: 'rect', x: 5.5, y: 11, w: 13, h: 9.5, rx: 2 },
    { t: 'path', cmds: [{ op: 'M', x: 8.2, y: 11 }, { op: 'L', x: 8.2, y: 8 }, { op: 'C', x1: 8.2, y1: 4.8, x2: 15.8, y2: 4.8, x: 15.8, y: 8 }, { op: 'L', x: 15.8, y: 11 }] },
  ],
  snowflake: [
    { t: 'line', x1: 12, y1: 3, x2: 12, y2: 21 },
    { t: 'line', x1: 4.2, y1: 7.5, x2: 19.8, y2: 16.5 },
    { t: 'line', x1: 19.8, y1: 7.5, x2: 4.2, y2: 16.5 },
    { t: 'ellipse', cx: 12, cy: 12, rx: 2.2, ry: 2.2 },
  ],
  flame: [
    { t: 'path', cmds: [
      { op: 'M', x: 12.5, y: 3 },
      { op: 'C', x1: 17.5, y1: 7.5, x2: 19, y2: 12.5, x: 17.5, y: 16.8 },
      { op: 'C', x1: 16.2, y1: 20, x2: 8.2, y2: 20.5, x: 6.8, y: 16.8 },
      { op: 'C', x1: 5.4, y1: 13.2, x2: 8.2, y2: 9.5, x: 9.5, y: 8.2 },
      { op: 'C', x1: 9.8, y1: 10.5, x2: 11.4, y2: 11.2, x: 12, y: 9.5 },
      { op: 'C', x1: 12.8, y1: 7.5, x2: 12.2, y2: 4.8, x: 12.5, y: 3 },
      { op: 'Z' },
    ] },
  ],
  bot: [
    { t: 'rect', x: 4.5, y: 8, w: 15, h: 11.5, rx: 3 },
    { t: 'line', x1: 12, y1: 4, x2: 12, y2: 8 },
    { t: 'ellipse', cx: 12, cy: 3.5, rx: 1.2, ry: 1.2 },
    { t: 'ellipse', cx: 9.2, cy: 13.2, rx: 1.1, ry: 1.1 },
    { t: 'ellipse', cx: 14.8, cy: 13.2, rx: 1.1, ry: 1.1 },
    { t: 'line', x1: 9.2, y1: 16.5, x2: 14.8, y2: 16.5 },
  ],
  'file-text': [
    { t: 'path', cmds: [
      { op: 'M', x: 6, y: 3.5 },
      { op: 'L', x: 14.5, y: 3.5 },
      { op: 'L', x: 18.5, y: 7.5 },
      { op: 'L', x: 18.5, y: 20.5 },
      { op: 'L', x: 6, y: 20.5 },
      { op: 'Z' },
    ] },
    { t: 'polyline', pts: [[14.5, 3.5], [14.5, 7.5], [18.5, 7.5]] },
    { t: 'line', x1: 9, y1: 12, x2: 15.5, y2: 12 },
    { t: 'line', x1: 9, y1: 15.5, x2: 14, y2: 15.5 },
  ],
  target: [
    { t: 'ellipse', cx: 12, cy: 12, rx: 8.5, ry: 8.5 },
    { t: 'ellipse', cx: 12, cy: 12, rx: 5.0, ry: 5.0 },
    { t: 'ellipse', cx: 12, cy: 12, rx: 1.8, ry: 1.8 },
  ],
  brain: [
    { t: 'path', cmds: [
      { op: 'M', x: 12, y: 5.2 },
      { op: 'C', x1: 9.2, y1: 3.5, x2: 5.2, y2: 5.2, x: 5.2, y: 9 },
      { op: 'C', x1: 3.5, y1: 10.8, x2: 3.8, y2: 14.8, x: 6.2, y: 16.2 },
      { op: 'C', x1: 6.5, y1: 19.2, x2: 10.2, y2: 20, x: 12, y: 18.2 },
    ] },
    { t: 'path', cmds: [
      { op: 'M', x: 12, y: 5.2 },
      { op: 'C', x1: 14.8, y1: 3.5, x2: 18.8, y2: 5.2, x: 18.8, y: 9 },
      { op: 'C', x1: 20.5, y1: 10.8, x2: 20.2, y2: 14.8, x: 17.8, y: 16.2 },
      { op: 'C', x1: 17.5, y1: 19.2, x2: 13.8, y2: 20, x: 12, y: 18.2 },
    ] },
    { t: 'line', x1: 12, y1: 5.5, x2: 12, y2: 18.2 },
  ],
});

export function listIcons() {
  return Object.keys(ICON_SPECS);
}

/**
 * Emit crisp Scene IR vector primitives for a named 24x24 minimalist icon placed at (x, y) with given size.
 */
export function renderIconCommands(iconName, x, y, size, color, strokeWidth = null) {
  const spec = ICON_SPECS[iconName] || ICON_SPECS.sparkles;
  const s = size / 24;
  const sw = strokeWidth !== null ? strokeWidth : Math.max(0.95, round2(1.7 * s));
  const mapX = (vx) => round2(x + vx * s);
  const mapY = (vy) => round2(y + vy * s);
  const cmds = [];

  for (const item of spec) {
    if (item.t === 'line') {
      cmds.push({
        type: 'line',
        x1: mapX(item.x1),
        y1: mapY(item.y1),
        x2: mapX(item.x2),
        y2: mapY(item.y2),
        stroke: color,
        strokeWidth: sw,
      });
    } else if (item.t === 'polyline') {
      cmds.push({
        type: 'polyline',
        points: item.pts.map(([px, py]) => [mapX(px), mapY(py)]),
        fill: 'none',
        stroke: color,
        strokeWidth: sw,
      });
    } else if (item.t === 'rect') {
      cmds.push({
        type: 'rect',
        x: mapX(item.x),
        y: mapY(item.y),
        w: round2(item.w * s),
        h: round2(item.h * s),
        rx: round2((item.rx || 0) * s),
        fill: 'none',
        stroke: color,
        strokeWidth: sw,
      });
    } else if (item.t === 'ellipse') {
      cmds.push({
        type: 'ellipse',
        cx: mapX(item.cx),
        cy: mapY(item.cy),
        rx: round2(item.rx * s),
        ry: round2(item.ry * s),
        fill: 'none',
        stroke: color,
        strokeWidth: sw,
      });
    } else if (item.t === 'path') {
      const mapped = item.cmds.map((c) => {
        if (c.op === 'M' || c.op === 'L') return { op: c.op, x: mapX(c.x), y: mapY(c.y) };
        if (c.op === 'Q') return { op: 'Q', cx: mapX(c.cx), cy: mapY(c.cy), x: mapX(c.x), y: mapY(c.y) };
        if (c.op === 'C') return { op: 'C', x1: mapX(c.x1), y1: mapY(c.y1), x2: mapX(c.x2), y2: mapY(c.y2), x: mapX(c.x), y: mapY(c.y) };
        return { op: c.op };
      });
      cmds.push({
        type: 'path',
        cmds: mapped,
        fill: 'none',
        stroke: color,
        strokeWidth: sw,
      });
    }
  }
  return cmds;
}

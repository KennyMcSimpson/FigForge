import { buildZipBuffer } from './zip.mjs';
import { blendHex, clamp, escXml, flattenPathCmds, normalizeHex, round4 } from '../core/util.mjs';
import { runsToPlainUnicode } from '../primitives/formula.mjs';

const PT_PER_IN = 72;

const FACE_NAMES = [
  { id: 1, name: 'Times New Roman', unicodeRanges: '-536859905 -1073711037 9 0', charSets: '536871423 0', panose: '2 2 6 3 5 4 5 2 3 4', flags: 325 },
  { id: 2, name: 'Arial', unicodeRanges: '-536859905 -1073711037 9 0', charSets: '536871423 0', panose: '2 11 6 4 2 2 2 2 2 4', flags: 325 },
  { id: 3, name: 'Georgia', unicodeRanges: '-536859905 -1073711037 9 0', charSets: '536871423 0', panose: '2 4 5 2 5 4 5 2 3 3', flags: 325 },
  { id: 4, name: 'Calibri', unicodeRanges: '-536859905 -1073711037 9 0', charSets: '536871423 0', panose: '2 15 5 2 2 2 4 3 2 4', flags: 325 },
  { id: 5, name: 'Cambria Math', unicodeRanges: '-536859905 -1073711037 9 0', charSets: '536871423 0', panose: '2 4 5 3 5 4 6 3 2 4', flags: 325 },
  { id: 6, name: 'Segoe UI', unicodeRanges: '-536859905 -1073711037 9 0', charSets: '536871423 0', panose: '2 11 5 2 4 2 4 2 2 3', flags: 325 },
];
const FACE_NAME_BY_LOWER = new Map(FACE_NAMES.map((f) => [f.name.toLowerCase(), f.name]));

function resolveFontName(fontFace) {
  const key = String(fontFace || '').trim().toLowerCase();
  if (FACE_NAME_BY_LOWER.has(key)) return FACE_NAME_BY_LOWER.get(key);
  if (/math|stix|cambria/i.test(key)) return 'Cambria Math';
  if (/calibri/i.test(key)) return 'Calibri';
  if (/segoe/i.test(key)) return 'Segoe UI';
  if (/georgia/i.test(key)) return 'Georgia';
  if (/arial|helvetica|sans/i.test(key)) return 'Arial';
  return 'Times New Roman';
}

function mapDashToLinePattern(dash) {
  if (!dash) return '1';
  if (dash === true) return '2';
  const raw = String(dash).trim().toLowerCase();
  if (!raw || raw === 'none' || raw === 'solid') return '1';
  if (raw === 'dot' || raw === 'dotted' || raw === '3') return '3';
  if (raw === 'dash-dot' || raw === 'dashdot' || raw === '4') return '4';
  if (raw === 'long' || raw === 'long-dash' || raw === 'longdash' || raw === 'lgdash' || raw === '10') return '10';
  if (raw === 'dash' || raw === 'dashed' || raw === '2') return '2';

  const nums = raw.split(/[\s,]+/).map(Number).filter((n) => Number.isFinite(n) && n >= 0);
  if (nums.length === 0) return '2';
  if (nums.length >= 4) return '4';
  const on = nums[0];
  if (on <= 2.2) return '3';
  if (on >= 7) return '10';
  return '2';
}

function ptToIn(pt) {
  return round4(Number(pt) / PT_PER_IN);
}

function flipY(yPt, pageHeightPt) {
  return round4((pageHeightPt - Number(yPt)) / PT_PER_IN);
}

function normColor(c, fallback = '#1C2A33') {
  if (!c || c === 'none') return null;
  return normalizeHex(c, fallback);
}

function effectiveFill(cmd) {
  if (cmd.gradFill && cmd.gradFill.from && cmd.gradFill.to) {
    return blendHex(cmd.gradFill.from, cmd.gradFill.to, 0.45);
  }
  return cmd.fill;
}

function buildLineCells(stroke, strokeWidth = 1.0, dash = null, opts = {}) {
  const c = normColor(stroke);
  if (!c) {
    return '<Cell N="LinePattern" V="0"/>';
  }
  const pat = mapDashToLinePattern(dash);
  const wt = round4(Math.max(0.5, Number(strokeWidth || 1.0)) / PT_PER_IN);
  const op = clamp(opts.opacity === undefined ? 1 : opts.opacity, 0, 1, 1);
  const trans = op < 1 ? round4(1 - op) : 0;
  const cells = [
    `<Cell N="LineColor" V="${c}"/>`,
    `<Cell N="LineWeight" V="${wt}" U="IN"/>`,
    `<Cell N="LinePattern" V="${pat}"/>`,
    '<Cell N="LineCap" V="0"/>',
  ];
  if (trans > 0) {
    cells.push(`<Cell N="LineColorTrans" V="${trans}"/>`);
  }
  if (opts.arrowEnd) {
    cells.push('<Cell N="EndArrow" V="13"/>');
    cells.push('<Cell N="EndArrowSize" V="1"/>');
  }
  if (opts.arrowStart) {
    cells.push('<Cell N="BeginArrow" V="13"/>');
    cells.push('<Cell N="BeginArrowSize" V="1"/>');
  }
  return cells.join('\n      ');
}

function buildFillCells(fill, opacity = 1) {
  const c = normColor(fill);
  if (!c) {
    return '<Cell N="FillPattern" V="0"/>';
  }
  const op = clamp(opacity === undefined ? 1 : opacity, 0, 1, 1);
  const trans = op < 1 ? round4(1 - op) : 0;
  return [
    `<Cell N="FillForegnd" V="${c}"/>`,
    `<Cell N="FillBkgnd" V="${c}"/>`,
    '<Cell N="FillPattern" V="1"/>',
    trans > 0 ? `<Cell N="FillForegndTrans" V="${trans}"/>` : '',
    trans > 0 ? `<Cell N="FillBkgndTrans" V="${trans}"/>` : '',
  ]
    .filter(Boolean)
    .join('\n      ');
}

function rectShapeXml(id, name, xPt, yPt, wPt, hPt, pageH, opts = {}) {
  const wIn = Math.max(0.02, ptToIn(wPt));
  const hIn = Math.max(0.02, ptToIn(hPt));
  const pinX = round4(ptToIn(xPt) + wIn / 2);
  const pinY = round4(flipY(yPt, pageH) - hIn / 2);
  const rawRoundIn = opts.rx ? ptToIn(opts.rx) : 0;
  const roundIn = rawRoundIn > 0 ? round4(Math.min(rawRoundIn, wIn / 2, hIn / 2)) : 0;
  const fillVal = effectiveFill(opts);

  return `    <Shape ID="${id}" Type="Shape" NameU="${escXml(name)}" Name="${escXml(name)}" LineStyle="0" FillStyle="0" TextStyle="0">
      <Cell N="PinX" V="${pinX}"/>
      <Cell N="PinY" V="${pinY}"/>
      <Cell N="Width" V="${wIn}"/>
      <Cell N="Height" V="${hIn}"/>
      <Cell N="LocPinX" V="${round4(wIn / 2)}" F="Width*0.5"/>
      <Cell N="LocPinY" V="${round4(hIn / 2)}" F="Height*0.5"/>
      <Cell N="Angle" V="0"/>
      <Cell N="FlipX" V="0"/>
      <Cell N="FlipY" V="0"/>
      <Cell N="ResizeMode" V="0"/>
      ${buildFillCells(fillVal, opts.opacity)}
      ${buildLineCells(opts.stroke, opts.strokeWidth, opts.dash, { opacity: opts.opacity })}
      ${roundIn > 0 ? `<Cell N="Rounding" V="${roundIn}" U="IN"/>` : ''}
      <Cell N="ShdwPattern" V="0"/>
      <Section N="Geometry" IX="0">
        <Cell N="NoFill" V="${normColor(fillVal) ? '0' : '1'}"/>
        <Cell N="NoLine" V="${normColor(opts.stroke) ? '0' : '1'}"/>
        <Cell N="NoShow" V="0"/>
        <Cell N="NoSnap" V="0"/>
        <Cell N="NoQuickDrag" V="0"/>
        <Row T="MoveTo" IX="1"><Cell N="X" V="0" F="Width*0"/><Cell N="Y" V="0" F="Height*0"/></Row>
        <Row T="LineTo" IX="2"><Cell N="X" V="${wIn}" F="Width*1"/><Cell N="Y" V="0" F="Height*0"/></Row>
        <Row T="LineTo" IX="3"><Cell N="X" V="${wIn}" F="Width*1"/><Cell N="Y" V="${hIn}" F="Height*1"/></Row>
        <Row T="LineTo" IX="4"><Cell N="X" V="0" F="Width*0"/><Cell N="Y" V="${hIn}" F="Height*1"/></Row>
        <Row T="LineTo" IX="5"><Cell N="X" V="0" F="Geometry1.X1"/><Cell N="Y" V="0" F="Geometry1.Y1"/></Row>
      </Section>
    </Shape>`;
}

function ellipseShapeXml(id, name, cxPt, cyPt, rxPt, ryPt, pageH, opts = {}) {
  const wIn = Math.max(0.02, ptToIn(rxPt * 2));
  const hIn = Math.max(0.02, ptToIn(ryPt * 2));
  const pinX = ptToIn(cxPt);
  const pinY = flipY(cyPt, pageH);
  const fillVal = effectiveFill(opts);

  const segs = 28;
  const rows = [];
  for (let i = 0; i <= segs; i += 1) {
    const a = (i / segs) * Math.PI * 2;
    const lx = round4(wIn / 2 + Math.cos(a) * (wIn / 2));
    const ly = round4(hIn / 2 + Math.sin(a) * (hIn / 2));
    rows.push(`        <Row T="${i === 0 ? 'MoveTo' : 'LineTo'}" IX="${i + 1}"><Cell N="X" V="${lx}"/><Cell N="Y" V="${ly}"/></Row>`);
  }

  return `    <Shape ID="${id}" Type="Shape" NameU="${escXml(name)}" Name="${escXml(name)}" LineStyle="0" FillStyle="0" TextStyle="0">
      <Cell N="PinX" V="${pinX}"/>
      <Cell N="PinY" V="${pinY}"/>
      <Cell N="Width" V="${wIn}"/>
      <Cell N="Height" V="${hIn}"/>
      <Cell N="LocPinX" V="${round4(wIn / 2)}" F="Width*0.5"/>
      <Cell N="LocPinY" V="${round4(hIn / 2)}" F="Height*0.5"/>
      <Cell N="Angle" V="0"/>
      <Cell N="FlipX" V="0"/>
      <Cell N="FlipY" V="0"/>
      <Cell N="ResizeMode" V="0"/>
      ${buildFillCells(fillVal, opts.opacity)}
      ${buildLineCells(opts.stroke, opts.strokeWidth, opts.dash, { opacity: opts.opacity })}
      <Cell N="ShdwPattern" V="0"/>
      <Section N="Geometry" IX="0">
        <Cell N="NoFill" V="${normColor(fillVal) ? '0' : '1'}"/>
        <Cell N="NoLine" V="${normColor(opts.stroke) ? '0' : '1'}"/>
        <Cell N="NoShow" V="0"/>
        <Cell N="NoSnap" V="0"/>
        <Cell N="NoQuickDrag" V="0"/>
${rows.join('\n')}
      </Section>
    </Shape>`;
}

function pathShapeXml(id, name, pointsPt, closed, pageH, opts = {}) {
  if (!pointsPt || pointsPt.length < 2) return '';
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const ptsIn = pointsPt.map(([px, py]) => {
    const ix = ptToIn(px);
    const iy = flipY(py, pageH);
    if (ix < minX) minX = ix;
    if (iy < minY) minY = iy;
    if (ix > maxX) maxX = ix;
    if (iy > maxY) maxY = iy;
    return [ix, iy];
  });
  const wIn = Math.max(0.02, round4(maxX - minX));
  const hIn = Math.max(0.02, round4(maxY - minY));
  const pinX = round4(minX + wIn / 2);
  const pinY = round4(minY + hIn / 2);
  const fillVal = effectiveFill(opts);

  const pathPts = closed ? [...ptsIn, ptsIn[0]] : ptsIn;
  const rows = pathPts.map(([ix, iy], idx) => {
    const lx = round4(ix - minX);
    const ly = round4(iy - minY);
    return `        <Row T="${idx === 0 ? 'MoveTo' : 'LineTo'}" IX="${idx + 1}"><Cell N="X" V="${lx}"/><Cell N="Y" V="${ly}"/></Row>`;
  });

  return `    <Shape ID="${id}" Type="Shape" NameU="${escXml(name)}" Name="${escXml(name)}" LineStyle="0" FillStyle="0" TextStyle="0">
      <Cell N="PinX" V="${pinX}"/>
      <Cell N="PinY" V="${pinY}"/>
      <Cell N="Width" V="${wIn}"/>
      <Cell N="Height" V="${hIn}"/>
      <Cell N="LocPinX" V="${round4(wIn / 2)}" F="Width*0.5"/>
      <Cell N="LocPinY" V="${round4(hIn / 2)}" F="Height*0.5"/>
      <Cell N="Angle" V="0"/>
      <Cell N="FlipX" V="0"/>
      <Cell N="FlipY" V="0"/>
      <Cell N="ResizeMode" V="0"/>
      ${closed ? buildFillCells(fillVal, opts.opacity) : '<Cell N="FillPattern" V="0"/>'}
      ${buildLineCells(opts.stroke, opts.strokeWidth, opts.dash, { arrowStart: opts.arrowStart, arrowEnd: opts.arrowEnd, opacity: opts.opacity })}
      <Cell N="ShdwPattern" V="0"/>
      <Section N="Geometry" IX="0">
        <Cell N="NoFill" V="${closed && normColor(fillVal) ? '0' : '1'}"/>
        <Cell N="NoLine" V="${normColor(opts.stroke) ? '0' : '1'}"/>
        <Cell N="NoShow" V="0"/>
        <Cell N="NoSnap" V="0"/>
        <Cell N="NoQuickDrag" V="0"/>
${rows.join('\n')}
      </Section>
    </Shape>`;
}

function multiPathShapeXml(id, name, subpathsSpec, pageH, opts = {}) {
  const validSubs = (subpathsSpec || [])
    .map((sp) => {
      const rawPts = Array.isArray(sp) ? sp : sp?.pts;
      const closed = Array.isArray(sp) ? false : Boolean(sp?.closed);
      const pts = (rawPts || []).filter((p) => Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]));
      return { pts, closed };
    })
    .filter((sp) => sp.pts.length >= 2)
    .slice(0, 128);
  if (validSubs.length === 0) return '';
  if (validSubs.length === 1) return pathShapeXml(id, name, validSubs[0].pts, validSubs[0].closed, pageH, opts);

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const subsIn = validSubs.map((sp) => ({
    closed: sp.closed,
    pts: sp.pts.map(([px, py]) => {
      const ix = ptToIn(px);
      const iy = flipY(py, pageH);
      if (ix < minX) minX = ix;
      if (iy < minY) minY = iy;
      if (ix > maxX) maxX = ix;
      if (iy > maxY) maxY = iy;
      return [ix, iy];
    }),
  }));
  const wIn = Math.max(0.02, round4(maxX - minX));
  const hIn = Math.max(0.02, round4(maxY - minY));
  const pinX = round4(minX + wIn / 2);
  const pinY = round4(minY + hIn / 2);
  const fillVal = effectiveFill(opts);
  const anyClosed = subsIn.some((s) => s.closed);

  const geomSections = subsIn.map((sub, secIdx) => {
    const pathPts = sub.closed ? [...sub.pts, sub.pts[0]] : sub.pts;
    const rows = pathPts.map(([ix, iy], idx) => {
      const lx = round4(ix - minX);
      const ly = round4(iy - minY);
      return `        <Row T="${idx === 0 ? 'MoveTo' : 'LineTo'}" IX="${idx + 1}"><Cell N="X" V="${lx}"/><Cell N="Y" V="${ly}"/></Row>`;
    });
    return `      <Section N="Geometry" IX="${secIdx}">
        <Cell N="NoFill" V="${sub.closed && normColor(fillVal) ? '0' : '1'}"/>
        <Cell N="NoLine" V="${normColor(opts.stroke) ? '0' : '1'}"/>
        <Cell N="NoShow" V="0"/>
        <Cell N="NoSnap" V="0"/>
        <Cell N="NoQuickDrag" V="0"/>
${rows.join('\n')}
      </Section>`;
  });

  return `    <Shape ID="${id}" Type="Shape" NameU="${escXml(name)}" Name="${escXml(name)}" LineStyle="0" FillStyle="0" TextStyle="0">
      <Cell N="PinX" V="${pinX}"/>
      <Cell N="PinY" V="${pinY}"/>
      <Cell N="Width" V="${wIn}"/>
      <Cell N="Height" V="${hIn}"/>
      <Cell N="LocPinX" V="${round4(wIn / 2)}" F="Width*0.5"/>
      <Cell N="LocPinY" V="${round4(hIn / 2)}" F="Height*0.5"/>
      <Cell N="Angle" V="0"/>
      <Cell N="FlipX" V="0"/>
      <Cell N="FlipY" V="0"/>
      <Cell N="ResizeMode" V="0"/>
      ${anyClosed ? buildFillCells(fillVal, opts.opacity) : '<Cell N="FillPattern" V="0"/>'}
      ${buildLineCells(opts.stroke, opts.strokeWidth, opts.dash, { arrowStart: opts.arrowStart, arrowEnd: opts.arrowEnd, opacity: opts.opacity })}
      <Cell N="ShdwPattern" V="0"/>
${geomSections.join('\n')}
    </Shape>`;
}

function connector1DShapeXml(id, name, pointsPt, pageH, opts = {}) {
  if (!pointsPt || pointsPt.length < 2) return '';
  const p0 = pointsPt[0];
  const pN = pointsPt[pointsPt.length - 1];
  const bx = ptToIn(p0[0]);
  const by = flipY(p0[1], pageH);
  const ex = ptToIn(pN[0]);
  const ey = flipY(pN[1], pageH);
  const dx = ex - bx;
  const dy = ey - by;
  const len = Math.max(0.04, round4(Math.hypot(dx, dy)));
  const angle = round4(Math.atan2(dy, dx));
  const pinX = round4((bx + ex) / 2);
  const pinY = round4((by + ey) / 2);

  const cosA = Math.cos(-angle);
  const sinA = Math.sin(-angle);
  const rows = pointsPt.map(([px, py], idx) => {
    const wx = ptToIn(px) - bx;
    const wy = flipY(py, pageH) - by;
    const lx = round4(wx * cosA - wy * sinA);
    const ly = round4(wx * sinA + wy * cosA + 0.005);
    return `        <Row T="${idx === 0 ? 'MoveTo' : 'LineTo'}" IX="${idx + 1}"><Cell N="X" V="${lx}"/><Cell N="Y" V="${ly}"/></Row>`;
  });

  return `    <Shape ID="${id}" Type="Shape" NameU="${escXml(name)}" Name="${escXml(name)}" LineStyle="0" FillStyle="0" TextStyle="0">
      <Cell N="PinX" V="${pinX}"/>
      <Cell N="PinY" V="${pinY}"/>
      <Cell N="Width" V="${len}"/>
      <Cell N="Height" V="0.01"/>
      <Cell N="LocPinX" V="${round4(len / 2)}" F="Width*0.5"/>
      <Cell N="LocPinY" V="0.005" F="Height*0.5"/>
      <Cell N="Angle" V="${angle}"/>
      <Cell N="FlipX" V="0"/>
      <Cell N="FlipY" V="0"/>
      <Cell N="ResizeMode" V="0"/>
      <Cell N="BeginX" V="${bx}"/>
      <Cell N="BeginY" V="${by}"/>
      <Cell N="EndX" V="${ex}"/>
      <Cell N="EndY" V="${ey}"/>
      <Cell N="ObjType" V="2"/>
      <Cell N="ShapeRouteStyle" V="${pointsPt.length > 2 ? '1' : '2'}"/>
      <Cell N="FillPattern" V="0"/>
      ${buildLineCells(opts.stroke, opts.strokeWidth, opts.dash, { arrowStart: opts.arrowStart, arrowEnd: opts.arrowEnd, opacity: opts.opacity })}
      <Cell N="ShdwPattern" V="0"/>
      <Section N="Geometry" IX="0">
        <Cell N="NoFill" V="1"/>
        <Cell N="NoLine" V="0"/>
        <Cell N="NoShow" V="0"/>
        <Cell N="NoSnap" V="0"/>
        <Cell N="NoQuickDrag" V="0"/>
${rows.join('\n')}
      </Section>
    </Shape>`;
}

function textShapeXml(id, name, xPt, yPt, wPt, hPt, pageH, text, opts = {}) {
  const wIn = Math.max(0.28, ptToIn(wPt));
  const hIn = Math.max(0.18, ptToIn(hPt));
  const pinX = round4(ptToIn(xPt) + wIn / 2);
  const pinY = round4(flipY(yPt, pageH) - hIn / 2);
  const sizeIn = round4(Number(opts.fontSize ?? 9.5) / PT_PER_IN);
  const color = normColor(opts.fill, '#1C2A33');
  const styleBits = (opts.bold ? 1 : 0) | (opts.italic ? 2 : 0);
  const horzAlign = opts.align === 'center' || opts.align === 'middle' ? 1 : (opts.align === 'end' || opts.align === 'right' ? 2 : 0);
  const fontFace = resolveFontName(opts.fontFace || (opts.sans ? 'Arial' : 'Times New Roman'));

  return `    <Shape ID="${id}" Type="Shape" NameU="${escXml(name)}" Name="${escXml(name)}" LineStyle="0" FillStyle="0" TextStyle="0">
      <Cell N="PinX" V="${pinX}"/>
      <Cell N="PinY" V="${pinY}"/>
      <Cell N="Width" V="${wIn}"/>
      <Cell N="Height" V="${hIn}"/>
      <Cell N="LocPinX" V="${round4(wIn / 2)}" F="Width*0.5"/>
      <Cell N="LocPinY" V="${round4(hIn / 2)}" F="Height*0.5"/>
      <Cell N="Angle" V="0"/>
      <Cell N="FlipX" V="0"/>
      <Cell N="FlipY" V="0"/>
      <Cell N="ResizeMode" V="0"/>
      <Cell N="FillPattern" V="0"/>
      <Cell N="LinePattern" V="0"/>
      <Cell N="ShdwPattern" V="0"/>
      <Cell N="TopMargin" V="0"/>
      <Cell N="BottomMargin" V="0"/>
      <Cell N="LeftMargin" V="0.01"/>
      <Cell N="RightMargin" V="0.01"/>
      <Section N="Character">
        <Row IX="0">
          <Cell N="Font" V="${escXml(fontFace)}"/>
          <Cell N="Color" V="${color}"/>
          <Cell N="Style" V="${styleBits}"/>
          <Cell N="Size" V="${sizeIn}" U="IN"/>
        </Row>
      </Section>
      <Section N="Paragraph">
        <Row IX="0">
          <Cell N="HorzAlign" V="${horzAlign}"/>
        </Row>
      </Section>
      <Section N="Geometry" IX="0">
        <Cell N="NoFill" V="1"/>
        <Cell N="NoLine" V="1"/>
        <Cell N="NoShow" V="0"/>
        <Cell N="NoSnap" V="0"/>
        <Cell N="NoQuickDrag" V="0"/>
        <Row T="MoveTo" IX="1"><Cell N="X" V="0" F="Width*0"/><Cell N="Y" V="0" F="Height*0"/></Row>
        <Row T="LineTo" IX="2"><Cell N="X" V="${wIn}" F="Width*1"/><Cell N="Y" V="0" F="Height*0"/></Row>
        <Row T="LineTo" IX="3"><Cell N="X" V="${wIn}" F="Width*1"/><Cell N="Y" V="${hIn}" F="Height*1"/></Row>
        <Row T="LineTo" IX="4"><Cell N="X" V="0" F="Width*0"/><Cell N="Y" V="${hIn}" F="Height*1"/></Row>
        <Row T="LineTo" IX="5"><Cell N="X" V="0" F="Geometry1.X1"/><Cell N="Y" V="0" F="Geometry1.Y1"/></Row>
      </Section>
      <Text><cp IX="0"/><pp IX="0"/>${escXml(text)}</Text>
    </Shape>`;
}

/**
 * Export Scene IR to a zero-dependency, Visio-2024-verified [MS-VSDX] native editable .vsdx Buffer (v2).
 */
export function exportVsdxBuffer(scene) {
  const { width, height } = scene.canvas;
  const pageWIn = ptToIn(width);
  const pageHIn = ptToIn(height);

  let nextId = 1;
  const shapes = [];
  const connects = [];
  const nodeAnchorShapeIds = new Map();

  function emitCmd(cmd, prefix) {
    switch (cmd.type) {
      case 'rect':
        shapes.push(rectShapeXml(nextId++, `${prefix}_rect`, cmd.x, cmd.y, cmd.w, cmd.h, height, cmd));
        break;
      case 'ellipse':
        shapes.push(ellipseShapeXml(nextId++, `${prefix}_ellipse`, cmd.cx, cmd.cy, cmd.rx, cmd.ry, height, cmd));
        break;
      case 'polygon':
        shapes.push(pathShapeXml(nextId++, `${prefix}_poly`, cmd.points, true, height, cmd));
        break;
      case 'polyline':
        shapes.push(pathShapeXml(nextId++, `${prefix}_polyline`, cmd.points, false, height, cmd));
        break;
      case 'path': {
        const subCmdGroups = [];
        let curGroup = [];
        for (const c of cmd.cmds || []) {
          if (c.op === 'M' && curGroup.length > 0) {
            subCmdGroups.push(curGroup);
            curGroup = [c];
          } else {
            curGroup.push(c);
          }
        }
        if (curGroup.length > 0) subCmdGroups.push(curGroup);
        const isGroupFinite = (g) => g.every((c) => {
          if (c.op === 'Z') return true;
          if (c.op === 'M' || c.op === 'L') return Number.isFinite(c.x) && Number.isFinite(c.y);
          if (c.op === 'Q') return [c.cx, c.cy, c.x, c.y].every(Number.isFinite);
          if (c.op === 'C') return [c.x1, c.y1, c.x2, c.y2, c.x, c.y].every(Number.isFinite);
          return false;
        });
        const subs = subCmdGroups
          .filter(isGroupFinite)
          .map((g) => ({
            pts: flattenPathCmds(g, 8).filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1])),
            closed: g.some((c) => c.op === 'Z'),
          }))
          .filter((s) => s.pts.length >= 2);
        if (subs.length > 1) {
          shapes.push(multiPathShapeXml(nextId++, `${prefix}_path`, subs, height, cmd));
        } else if (subs.length === 1) {
          shapes.push(pathShapeXml(nextId++, `${prefix}_path`, subs[0].pts, subs[0].closed, height, cmd));
        }
        break;
      }
      case 'line':
        shapes.push(
          pathShapeXml(
            nextId++,
            `${prefix}_line`,
            [[cmd.x1, cmd.y1], [cmd.x2, cmd.y2]],
            false,
            height,
            {
              stroke: cmd.stroke,
              strokeWidth: cmd.strokeWidth,
              dash: cmd.dash,
              opacity: cmd.opacity,
              arrowStart: Boolean(cmd.arrowStart),
              arrowEnd: Boolean(cmd.arrowEnd),
            },
          ),
        );
        break;
      case 'text': {
        const fs = Number(cmd.fontSize ?? 9.5);
        const displayText = Array.isArray(cmd.runs) && cmd.runs.length > 0
          ? cmd.runs.filter((r) => r && typeof r === 'object').map((r) => String(r.text ?? '')).join('')
          : String(cmd.text || '');
        const estW = Math.max(30, displayText.length * fs * 0.65 + 12);
        const boxH = Math.max(14, fs * 1.45);
        let tx = cmd.x;
        if (cmd.align === 'center' || cmd.align === 'middle') tx = cmd.x - estW / 2;
        else if (cmd.align === 'end' || cmd.align === 'right') tx = cmd.x - estW;
        const ty = cmd.y - fs * 0.95;
        const cmdFam = String(cmd.fontFamily || '');
        const forceSerif = /Times|STIX|Georgia|Serif/i.test(cmdFam);
        const forceSans = /Helvetica|Arial|Segoe|sans-serif/i.test(cmdFam);
        const useSans = forceSans ? true : (forceSerif ? false : Boolean(scene.theme.style.preferSans));
        shapes.push(
          textShapeXml(nextId++, `${prefix}_text`, tx, ty, estW, boxH, height, displayText, {
            fontSize: fs,
            bold: cmd.fontWeight === 'bold',
            italic: cmd.fontStyle === 'italic',
            align: cmd.align,
            fill: cmd.fill || scene.theme.ink,
            sans: useSans,
          }),
        );
        break;
      }
      case 'math': {
        const unicodeMath = runsToPlainUnicode(cmd.runs || []) || String(cmd.tex || '');
        shapes.push(
          textShapeXml(nextId++, `${prefix}_math`, cmd.x, cmd.y, cmd.w, cmd.h, height, unicodeMath, {
            fontSize: cmd.fontSize || 10.5,
            italic: true,
            align: cmd.align || 'left',
            fill: cmd.color || scene.theme.ink,
            sans: false,
            fontFace: 'Cambria Math',
          }),
        );
        break;
      }
      case 'procedural-image': {
        // Visio receives native editable vector fallback primitives directly
        for (const fc of cmd.fallbackCommands || []) emitCmd(fc, `${prefix}_proc`);
        break;
      }
      case 'image': {
        shapes.push(
          rectShapeXml(nextId++, `${prefix}_image_frame`, cmd.x, cmd.y, cmd.w, cmd.h, height, {
            fill: '#F1F5F9',
            stroke: '#94A3B8',
            strokeWidth: 0.9,
            dash: '3,2',
            rx: 4,
          }),
        );
        shapes.push(
          textShapeXml(nextId++, `${prefix}_image_note`, cmd.x + 2, cmd.y + cmd.h / 2 - 7, Math.max(24, cmd.w - 4), 14, height, '[Embedded Image]', {
            fontSize: 8.5,
            italic: true,
            align: 'center',
            fill: '#526575',
          }),
        );
        break;
      }
      default:
        break;
    }
  }

  for (const p of scene.panels) {
    for (const c of p.commands) emitCmd(c, `panel_${p.id}`);
  }

  for (const n of scene.nodes) {
    const anchorId = nextId++;
    nodeAnchorShapeIds.set(n.id, anchorId);
    shapes.push(
      rectShapeXml(anchorId, `node_${n.id}_anchor`, n.box.x, n.box.y, n.box.w, n.box.h, height, {
        fill: 'none',
        stroke: 'none',
      }),
    );
    for (const c of n.commands) emitCmd(c, `node_${n.id}`);
  }

  for (const e of scene.edges) {
    const connId = nextId++;
    const edgePts = e.pathCmds && e.pathCmds.length >= 2 ? flattenPathCmds(e.pathCmds, 6) : e.points;
    shapes.push(
      connector1DShapeXml(connId, `edge_${e.id}`, edgePts.length >= 2 ? edgePts : e.points, height, {
        stroke: e.stroke,
        strokeWidth: e.strokeWidth,
        dash: e.dash,
        arrowStart: e.arrowStart,
        arrowEnd: e.arrowEnd,
      }),
    );
    if (e.from && nodeAnchorShapeIds.has(e.from)) {
      connects.push(
        `    <Connect FromSheet="${connId}" FromCell="BeginX" FromPart="9" ToSheet="${nodeAnchorShapeIds.get(e.from)}" ToCell="PinX" ToPart="3"/>`,
      );
    }
    if (e.to && nodeAnchorShapeIds.has(e.to)) {
      connects.push(
        `    <Connect FromSheet="${connId}" FromCell="EndX" FromPart="12" ToSheet="${nodeAnchorShapeIds.get(e.to)}" ToCell="PinX" ToPart="3"/>`,
      );
    }
    if (e.label && e.labelPos) {
      if (e.labelPill) {
        emitCmd(
          {
            type: 'rect',
            x: e.labelPill.x,
            y: e.labelPill.y,
            w: e.labelPill.w,
            h: e.labelPill.h,
            rx: e.labelPill.rx,
            fill: e.labelPill.fill,
            stroke: e.labelPill.stroke,
            strokeWidth: e.labelPill.strokeWidth,
            opacity: e.labelPill.opacity,
          },
          `edge_pill_${e.id}`,
        );
      }
      emitCmd(
        {
          type: 'text',
          x: e.labelPos.x,
          y: e.labelPos.y,
          text: e.label,
          fontSize: e.labelPill?.fontSize || 8.5,
          align: 'center',
          fill: e.labelPill?.textColor || scene.theme.mutedInk,
        },
        `edge_lbl_${e.id}`,
      );
    }
  }

  for (const c of scene.annotationCommands) emitCmd(c, 'ann');
  for (const c of scene.footerCommands) emitCmd(c, 'footer');
  for (const c of scene.legendCommands) emitCmd(c, 'legend');

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/visio/document.xml" ContentType="application/vnd.ms-visio.drawing.main+xml"/>
  <Override PartName="/visio/pages/pages.xml" ContentType="application/vnd.ms-visio.pages+xml"/>
  <Override PartName="/visio/pages/page1.xml" ContentType="application/vnd.ms-visio.page+xml"/>
  <Override PartName="/visio/windows.xml" ContentType="application/vnd.ms-visio.windows+xml"/>
  <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
  <Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.microsoft.com/visio/2010/relationships/document" Target="visio/document.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>
</Relationships>`;

  const docRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.microsoft.com/visio/2010/relationships/pages" Target="pages/pages.xml"/>
  <Relationship Id="rId2" Type="http://schemas.microsoft.com/visio/2010/relationships/windows" Target="windows.xml"/>
</Relationships>`;

  const pagesRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.microsoft.com/visio/2010/relationships/page" Target="page1.xml"/>
</Relationships>`;

  const coreXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <dc:title>${escXml(scene.spec.title)}</dc:title>
  <dc:creator>FigForge</dc:creator>
  <dcterms:created xsi:type="dcterms:W3CDTF">2026-12-26T00:00:00Z</dcterms:created>
  <dcterms:modified xsi:type="dcterms:W3CDTF">2026-12-26T00:00:00Z</dcterms:modified>
</cp:coreProperties>`;

  const appXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">
  <Application>FigForge</Application>
</Properties>`;

  const r = scene.theme.roles;
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<VisioDocument xmlns="http://schemas.microsoft.com/office/visio/2012/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xml:space="preserve">
  <DocumentSettings TopPage="0" DefaultTextStyle="0" DefaultLineStyle="0" DefaultFillStyle="0" DefaultGuideStyle="0">
    <GlueSettings>9</GlueSettings>
    <SnapSettings>65847</SnapSettings>
    <SnapExtensions>34</SnapExtensions>
    <SnapAngles/>
    <DynamicGridEnabled>1</DynamicGridEnabled>
    <ProtectStyles>0</ProtectStyles>
    <ProtectShapes>0</ProtectShapes>
    <ProtectMasters>0</ProtectMasters>
    <ProtectBkgnds>0</ProtectBkgnds>
  </DocumentSettings>
  <Colors>
    <ColorEntry IX="0" RGB="#000000"/>
    <ColorEntry IX="1" RGB="#FFFFFF"/>
    <ColorEntry IX="2" RGB="${normColor(scene.theme.ink, '#1C2A33')}"/>
    <ColorEntry IX="3" RGB="${normColor(r.primary, '#3B74B5')}"/>
    <ColorEntry IX="4" RGB="${normColor(r.secondary, '#D96B43')}"/>
    <ColorEntry IX="5" RGB="${normColor(r.accent, '#4F9A68')}"/>
  </Colors>
  <FaceNames>
${FACE_NAMES.map((f) => `    <FaceName ID="${f.id}" NameU="${escXml(f.name)}" UnicodeRanges="${f.unicodeRanges}" CharSets="${f.charSets}" Panose="${f.panose}" Flags="${f.flags}"/>`).join('\n')}
  </FaceNames>
  <StyleSheets>
    <StyleSheet ID="0" NameU="No Style" Name="No Style">
      <Cell N="EnableLineProps" V="1"/>
      <Cell N="EnableFillProps" V="1"/>
      <Cell N="EnableTextProps" V="1"/>
      <Cell N="LineWeight" V="0.0139" U="IN"/>
      <Cell N="LineColor" V="${normColor(scene.theme.ink, '#1C2A33')}"/>
      <Cell N="LinePattern" V="1"/>
      <Cell N="FillForegnd" V="#FFFFFF"/>
      <Cell N="FillBkgnd" V="#FFFFFF"/>
      <Cell N="FillPattern" V="1"/>
      <Cell N="ShdwPattern" V="0"/>
      <Section N="Character">
        <Row IX="0">
          <Cell N="Font" V="Arial"/>
          <Cell N="Color" V="${normColor(scene.theme.ink, '#1C2A33')}"/>
          <Cell N="Style" V="0"/>
          <Cell N="Size" V="0.1319" U="IN"/>
        </Row>
      </Section>
      <Section N="Paragraph">
        <Row IX="0">
          <Cell N="HorzAlign" V="1"/>
        </Row>
      </Section>
    </StyleSheet>
  </StyleSheets>
  <DocumentSheet NameU="TheDoc" LineStyle="0" FillStyle="0" TextStyle="0">
    <Cell N="DocLangID" V="1033"/>
  </DocumentSheet>
</VisioDocument>`;

  const pagesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Pages xmlns="http://schemas.microsoft.com/office/visio/2012/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xml:space="preserve">
  <Page ID="0" NameU="Page-1" Name="Page-1">
    <PageSheet LineStyle="0" FillStyle="0" TextStyle="0">
      <Cell N="PageWidth" V="${pageWIn}" U="IN"/>
      <Cell N="PageHeight" V="${pageHIn}" U="IN"/>
      <Cell N="DrawingScale" V="1" U="IN"/>
      <Cell N="PageScale" V="1" U="IN"/>
      <Cell N="DrawingSizeType" V="4"/>
      <Cell N="DrawingScaleType" V="0"/>
    </PageSheet>
    <Rel r:id="rId1"/>
  </Page>
</Pages>`;

  const windowsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Windows ClientWidth="1600" ClientHeight="900" xmlns="http://schemas.microsoft.com/office/visio/2012/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xml:space="preserve">
  <Window ID="0" WindowType="Drawing" WindowState="1073741824" WindowLeft="0" WindowTop="0" WindowWidth="1600" WindowHeight="900" ContainerType="Page" Page="0" ViewScale="-1" ViewCenterX="${round4(pageWIn / 2)}" ViewCenterY="${round4(pageHIn / 2)}">
    <ShowRulers>1</ShowRulers>
    <ShowGrid>0</ShowGrid>
    <ShowPageBreaks>0</ShowPageBreaks>
    <ShowGuides>0</ShowGuides>
    <ShowConnectionPoints>0</ShowConnectionPoints>
    <GlueSettings>9</GlueSettings>
    <SnapSettings>65847</SnapSettings>
    <SnapExtensions>34</SnapExtensions>
    <SnapAngles/>
    <DynamicGridEnabled>1</DynamicGridEnabled>
    <TabSplitterPos>0.5</TabSplitterPos>
  </Window>
</Windows>`;

  const page1Xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<PageContents xmlns="http://schemas.microsoft.com/office/visio/2012/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xml:space="preserve">
  <Shapes>
${shapes.join('\n')}
  </Shapes>${connects.length > 0 ? `\n  <Connects>\n${connects.join('\n')}\n  </Connects>` : ''}
</PageContents>`;

  return buildZipBuffer([
    { name: '[Content_Types].xml', data: contentTypesXml },
    { name: '_rels/.rels', data: rootRelsXml },
    { name: 'docProps/core.xml', data: coreXml },
    { name: 'docProps/app.xml', data: appXml },
    { name: 'visio/document.xml', data: documentXml },
    { name: 'visio/_rels/document.xml.rels', data: docRelsXml },
    { name: 'visio/pages/pages.xml', data: pagesXml },
    { name: 'visio/pages/_rels/pages.xml.rels', data: pagesRelsXml },
    { name: 'visio/pages/page1.xml', data: page1Xml },
    { name: 'visio/windows.xml', data: windowsXml },
  ]);
}

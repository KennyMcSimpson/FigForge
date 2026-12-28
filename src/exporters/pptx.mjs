import { buildZipBuffer } from './zip.mjs';
import { hydrateMathAssets, hydrateProceduralAssets } from './svg.mjs';
import {
  assertSafeImageSrc,
  clamp,
  escXml,
  estimateTextWidth,
  normalizeHex,
  sanitizeSvgForRender,
} from '../core/util.mjs';

const EMU_PER_PT = 12700;
const MAX_EMBED_IMAGE_BYTES = 16 * 1024 * 1024; // 16 MiB

function decodeBase64Image(base64Payload, label) {
  const cleaned = String(base64Payload || '').replace(/\s+/g, '');
  if (!cleaned) {
    throw new Error(`Invalid ${label}: empty base64 image payload`);
  }
  const pad = cleaned.endsWith('==') ? 2 : (cleaned.endsWith('=') ? 1 : 0);
  const estimatedBytes = Math.floor((cleaned.length * 3) / 4) - pad;
  if (estimatedBytes > MAX_EMBED_IMAGE_BYTES) {
    throw new Error(`Blocked oversized ${label}: exceeds ${MAX_EMBED_IMAGE_BYTES} byte limit`);
  }
  const buf = Buffer.from(cleaned, 'base64');
  if (buf.length > MAX_EMBED_IMAGE_BYTES) {
    throw new Error(`Blocked oversized ${label}: exceeds ${MAX_EMBED_IMAGE_BYTES} byte limit`);
  }
  return buf;
}

function mapDashToPrstDash(dash) {
  if (!dash) return null;
  if (dash === true) return 'dash';
  const raw = String(dash).trim().toLowerCase();
  if (!raw || raw === 'none' || raw === 'solid') return null;
  if (raw === 'dot' || raw === 'dotted' || raw === 'sysdot') return 'sysDot';
  if (raw === 'long' || raw === 'long-dash' || raw === 'longdash' || raw === 'lgdash') return 'lgDash';
  if (raw === 'dash-dot' || raw === 'dashdot' || raw === 'sysdashdot') return 'dashDot';
  if (raw === 'dash' || raw === 'dashed') return 'dash';

  const nums = raw.split(/[\s,]+/).map(Number).filter((n) => Number.isFinite(n) && n >= 0);
  if (nums.length === 0) return 'dash';
  if (nums.length >= 4) return 'dashDot';
  const on = nums[0];
  if (on <= 2.2) return 'sysDot';
  if (on >= 7) return 'lgDash';
  return 'dash';
}

function ptToEmu(pt) {
  return Math.round(Number(pt) * EMU_PER_PT);
}

function hex6(color, fallback = '1C2A33') {
  if (!color || color === 'none') return null;
  return normalizeHex(color, `#${fallback}`).slice(1);
}

function solidFillXml(color, opacity = 1) {
  const h = hex6(color);
  if (!h) return '<a:noFill/>';
  const op = clamp(opacity === undefined ? 1 : opacity, 0, 1, 1);
  const alphaXml = op < 1 ? `<a:alpha val="${Math.round(op * 100000)}"/>` : '';
  return `<a:solidFill><a:srgbClr val="${h}">${alphaXml}</a:srgbClr></a:solidFill>`;
}

function fillXml(color, gradFill, opacity = 1) {
  if (gradFill && gradFill.from && gradFill.to) {
    const h1 = hex6(gradFill.from);
    const h2 = hex6(gradFill.to);
    if (h1 && h2) {
      const ang = gradFill.dir === 'h' ? 0 : gradFill.dir === 'diag' ? 2700000 : 5400000;
      const op = clamp(opacity === undefined ? 1 : opacity, 0, 1, 1);
      const alphaXml = op < 1 ? `<a:alpha val="${Math.round(op * 100000)}"/>` : '';
      return `<a:gradFill><a:gsLst><a:gs pos="0"><a:srgbClr val="${h1}">${alphaXml}</a:srgbClr></a:gs><a:gs pos="100000"><a:srgbClr val="${h2}">${alphaXml}</a:srgbClr></a:gs></a:gsLst><a:lin ang="${ang}" scaled="1"/></a:gradFill>`;
    }
  }
  return solidFillXml(color, opacity);
}

function shadowEffectXml(shadow) {
  if (!shadow) return '';
  if (shadow === 'md') {
    return '<a:effectLst><a:outerShdw blurRad="63500" dist="25400" dir="5400000" algn="ctr" rotWithShape="0"><a:srgbClr val="0F172A"><a:alpha val="9000"/></a:srgbClr></a:outerShdw></a:effectLst>';
  }
  return '<a:effectLst><a:outerShdw blurRad="38100" dist="15875" dir="5400000" algn="ctr" rotWithShape="0"><a:srgbClr val="0F172A"><a:alpha val="7000"/></a:srgbClr></a:outerShdw></a:effectLst>';
}

function lineXml(stroke, strokeWidth = 1.0, dash = null, options = {}) {
  const h = hex6(stroke);
  if (!h) return '<a:ln><a:noFill/></a:ln>';
  const wEmu = Math.max(3175, Math.round(Number(strokeWidth || 1) * EMU_PER_PT));
  const prstDash = mapDashToPrstDash(dash);
  const dashTag = prstDash ? `<a:prstDash val="${prstDash}"/>` : '';
  const headEnd = options.arrowStart ? '<a:headEnd type="stealth" w="med" len="med"/>' : '';
  const tailEnd = options.arrowEnd ? '<a:tailEnd type="stealth" w="med" len="med"/>' : '';
  return `<a:ln w="${wEmu}" cap="rnd">${solidFillXml(stroke, options.opacity)}${dashTag}<a:round/>${headEnd}${tailEnd}</a:ln>`;
}

function alignMap(align) {
  if (align === 'center' || align === 'middle') return 'ctr';
  if (align === 'end' || align === 'right') return 'r';
  return 'l';
}

function makePresetShape(id, name, prst, x, y, w, h, opts = {}) {
  const xEmu = ptToEmu(x);
  const yEmu = ptToEmu(y);
  const wEmu = Math.max(1270, ptToEmu(w));
  const hEmu = Math.max(1270, ptToEmu(h));
  let avXml = '';
  if (prst === 'roundRect' && Number(opts.rx || 0) > 0) {
    // OOXML uses fmla="val N" (0..50000 of min(w, h)) — verified zero-dialog in PowerPoint 2024
    const adj = Math.round(clamp((Number(opts.rx) / Math.max(1, Math.min(w, h))) * 100000, 0, 50000, 12000));
    avXml = `<a:gd name="adj" fmla="val ${adj}"/>`;
  }
  return `<p:sp>
  <p:nvSpPr>
    <p:cNvPr id="${id}" name="${escXml(name)}"/>
    <p:cNvSpPr/>
    <p:nvPr/>
  </p:nvSpPr>
  <p:spPr>
    <a:xfrm><a:off x="${xEmu}" y="${yEmu}"/><a:ext cx="${wEmu}" cy="${hEmu}"/></a:xfrm>
    <a:prstGeom prst="${prst}"><a:avLst>${avXml}</a:avLst></a:prstGeom>
    ${fillXml(opts.fill, opts.gradFill, opts.opacity)}
    ${lineXml(opts.stroke, opts.strokeWidth, opts.dash, { opacity: opts.opacity })}
    ${shadowEffectXml(opts.shadow)}
  </p:spPr>
</p:sp>`;
}

function makeCustomPathShape(id, name, points, closed, opts = {}, lineOpts = {}) {
  if (!points || points.length < 2) return '';
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [px, py] of points) {
    if (px < minX) minX = px;
    if (py < minY) minY = py;
    if (px > maxX) maxX = px;
    if (py > maxY) maxY = py;
  }
  const spanX = Math.max(1, maxX - minX);
  const spanY = Math.max(1, maxY - minY);
  const scale = 1000;
  const pathW = Math.max(100, Math.round(spanX * scale));
  const pathH = Math.max(100, Math.round(spanY * scale));

  const pathCmds = points
    .map(([px, py], idx) => {
      const lx = Math.round((px - minX) * scale);
      const ly = Math.round((py - minY) * scale);
      return idx === 0
        ? `<a:moveTo><a:pt x="${lx}" y="${ly}"/></a:moveTo>`
        : `<a:lnTo><a:pt x="${lx}" y="${ly}"/></a:lnTo>`;
    })
    .join('');

  const hasFill = closed && ((opts.fill && opts.fill !== 'none') || Boolean(opts.gradFill));
  return `<p:sp>
  <p:nvSpPr>
    <p:cNvPr id="${id}" name="${escXml(name)}"/>
    <p:cNvSpPr/>
    <p:nvPr/>
  </p:nvSpPr>
  <p:spPr>
    <a:xfrm><a:off x="${ptToEmu(minX)}" y="${ptToEmu(minY)}"/><a:ext cx="${Math.max(1270, ptToEmu(spanX))}" cy="${Math.max(1270, ptToEmu(spanY))}"/></a:xfrm>
    <a:custGeom>
      <a:avLst/>
      <a:gdLst/>
      <a:ahLst/>
      <a:cxnLst/>
      <a:rect l="0" t="0" r="${pathW}" b="${pathH}"/>
      <a:pathLst>
        <a:path w="${pathW}" h="${pathH}" fill="${hasFill ? 'norm' : 'none'}">
          ${pathCmds}${closed ? '<a:close/>' : ''}
        </a:path>
      </a:pathLst>
    </a:custGeom>
    ${hasFill ? fillXml(opts.fill, opts.gradFill, opts.opacity) : '<a:noFill/>'}
    ${lineXml(opts.stroke, opts.strokeWidth, opts.dash, { ...lineOpts, opacity: opts.opacity })}
    ${shadowEffectXml(opts.shadow)}
  </p:spPr>
</p:sp>`;
}

/**
 * Native DrawingML Bezier path shape supporting M/L/Q/C/Z commands.
 */
function makeBezierPathShape(id, name, cmds, opts = {}, lineOpts = {}) {
  if (!Array.isArray(cmds) || cmds.length < 2) return '';
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const track = (x, y) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };
  let closed = false;
  for (const c of cmds) {
    if (c.op === 'M' || c.op === 'L') track(c.x, c.y);
    else if (c.op === 'Q') { track(c.cx, c.cy); track(c.x, c.y); }
    else if (c.op === 'C') { track(c.x1, c.y1); track(c.x2, c.y2); track(c.x, c.y); }
    else if (c.op === 'Z') closed = true;
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY)) return '';

  const spanX = Math.max(1, maxX - minX);
  const spanY = Math.max(1, maxY - minY);
  const scale = 1000;
  const pathW = Math.max(100, Math.round(spanX * scale));
  const pathH = Math.max(100, Math.round(spanY * scale));
  const lx = (x) => (Number.isFinite(x) ? Math.round((x - minX) * scale) : 0);
  const ly = (y) => (Number.isFinite(y) ? Math.round((y - minY) * scale) : 0);

  const xmlCmds = cmds
    .map((c) => {
      if (c.op === 'M' && Number.isFinite(c.x) && Number.isFinite(c.y)) return `<a:moveTo><a:pt x="${lx(c.x)}" y="${ly(c.y)}"/></a:moveTo>`;
      if (c.op === 'L' && Number.isFinite(c.x) && Number.isFinite(c.y)) return `<a:lnTo><a:pt x="${lx(c.x)}" y="${ly(c.y)}"/></a:lnTo>`;
      if (c.op === 'Q' && [c.cx, c.cy, c.x, c.y].every(Number.isFinite)) return `<a:quadBezTo><a:pt x="${lx(c.cx)}" y="${ly(c.cy)}"/><a:pt x="${lx(c.x)}" y="${ly(c.y)}"/></a:quadBezTo>`;
      if (c.op === 'C' && [c.x1, c.y1, c.x2, c.y2, c.x, c.y].every(Number.isFinite)) return `<a:cubicBezTo><a:pt x="${lx(c.x1)}" y="${ly(c.y1)}"/><a:pt x="${lx(c.x2)}" y="${ly(c.y2)}"/><a:pt x="${lx(c.x)}" y="${ly(c.y)}"/></a:cubicBezTo>`;
      if (c.op === 'Z') return '<a:close/>';
      return '';
    })
    .filter(Boolean)
    .join('');
  if (!xmlCmds) return '';

  const hasFill = closed && ((opts.fill && opts.fill !== 'none') || Boolean(opts.gradFill));
  return `<p:sp>
  <p:nvSpPr>
    <p:cNvPr id="${id}" name="${escXml(name)}"/>
    <p:cNvSpPr/>
    <p:nvPr/>
  </p:nvSpPr>
  <p:spPr>
    <a:xfrm><a:off x="${ptToEmu(minX)}" y="${ptToEmu(minY)}"/><a:ext cx="${Math.max(1270, ptToEmu(spanX))}" cy="${Math.max(1270, ptToEmu(spanY))}"/></a:xfrm>
    <a:custGeom>
      <a:avLst/>
      <a:gdLst/>
      <a:ahLst/>
      <a:cxnLst/>
      <a:rect l="0" t="0" r="${pathW}" b="${pathH}"/>
      <a:pathLst>
        <a:path w="${pathW}" h="${pathH}" fill="${hasFill ? 'norm' : 'none'}">
          ${xmlCmds}
        </a:path>
      </a:pathLst>
    </a:custGeom>
    ${hasFill ? fillXml(opts.fill, opts.gradFill, opts.opacity) : '<a:noFill/>'}
    ${lineXml(opts.stroke, opts.strokeWidth, opts.dash, { ...lineOpts, opacity: opts.opacity })}
    ${shadowEffectXml(opts.shadow)}
  </p:spPr>
</p:sp>`;
}

function makeTextBox(id, name, x, y, w, h, runs, opts = {}) {
  const xEmu = ptToEmu(x);
  const yEmu = ptToEmu(y);
  const wEmu = Math.max(12700, ptToEmu(w));
  const hEmu = Math.max(12700, ptToEmu(h));
  const algn = alignMap(opts.align || 'start');
  const defaultSz = Math.round((opts.fontSize || 9.5) * 100);
  const defaultColor = hex6(opts.fill || '#111827');
  const fontFace = opts.sans ? 'Arial' : 'Times New Roman';

  const runXml = runs
    .map((r) => {
      const sz = Math.round(((r.sub || r.sup ? (opts.fontSize || 9.5) * 0.72 : (opts.fontSize || 9.5))) * 100);
      const bAttr = r.bold ? ' b="1"' : '';
      const iAttr = r.italic ? ' i="1"' : '';
      const baseAttr = r.sub ? ' baseline="-25000"' : r.sup ? ' baseline="30000"' : '';
      return `<a:r><a:rPr lang="en-US" sz="${sz}"${bAttr}${iAttr}${baseAttr} dirty="0"><a:solidFill><a:srgbClr val="${defaultColor}"/></a:solidFill><a:latin typeface="${fontFace}"/><a:ea typeface="${fontFace}"/></a:rPr><a:t>${escXml(r.text)}</a:t></a:r>`;
    })
    .join('');

  return `<p:sp>
  <p:nvSpPr>
    <p:cNvPr id="${id}" name="${escXml(name)}"/>
    <p:cNvSpPr txBox="1"/>
    <p:nvPr/>
  </p:nvSpPr>
  <p:spPr>
    <a:xfrm><a:off x="${xEmu}" y="${yEmu}"/><a:ext cx="${wEmu}" cy="${hEmu}"/></a:xfrm>
    <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
    <a:noFill/>
    <a:ln><a:noFill/></a:ln>
  </p:spPr>
  <p:txBody>
    <a:bodyPr wrap="none" lIns="0" tIns="0" rIns="0" bIns="0" anchor="ctr"/>
    <a:lstStyle/>
    <a:p><a:pPr algn="${algn}"/>${runXml}<a:endParaRPr lang="en-US" sz="${defaultSz}"/></a:p>
  </p:txBody>
</p:sp>`;
}

function makeSvgPicture(id, name, x, y, w, h, rIdPng, rIdSvg) {
  return `<p:pic>
  <p:nvPicPr>
    <p:cNvPr id="${id}" name="${escXml(name)}"/>
    <p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr>
    <p:nvPr/>
  </p:nvPicPr>
  <p:blipFill>
    <a:blip r:embed="${rIdPng}">
      <a:extLst>
        <a:ext uri="{28A0092B-C50C-407E-A947-70E740481C1C}">
          <a14:useLocalDpi xmlns:a14="http://schemas.microsoft.com/office/drawing/2010/main" val="0"/>
        </a:ext>
        <a:ext uri="{96DAC541-7B7A-43D3-8B79-37D633B846F1}">
          <asvg:svgBlip xmlns:asvg="http://schemas.microsoft.com/office/drawing/2016/SVG/main" r:embed="${rIdSvg}"/>
        </a:ext>
      </a:extLst>
    </a:blip>
    <a:stretch><a:fillRect/></a:stretch>
  </p:blipFill>
  <p:spPr>
    <a:xfrm><a:off x="${ptToEmu(x)}" y="${ptToEmu(y)}"/><a:ext cx="${Math.max(12700, ptToEmu(w))}" cy="${Math.max(12700, ptToEmu(h))}"/></a:xfrm>
    <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
  </p:spPr>
</p:pic>`;
}

function makeRasterPicture(id, name, x, y, w, h, rIdImg, keepAspect = true) {
  return `<p:pic>
  <p:nvPicPr>
    <p:cNvPr id="${id}" name="${escXml(name)}"/>
    <p:cNvPicPr>${keepAspect ? '<a:picLocks noChangeAspect="1"/>' : ''}</p:cNvPicPr>
    <p:nvPr/>
  </p:nvPicPr>
  <p:blipFill>
    <a:blip r:embed="${rIdImg}"/>
    <a:stretch><a:fillRect/></a:stretch>
  </p:blipFill>
  <p:spPr>
    <a:xfrm><a:off x="${ptToEmu(x)}" y="${ptToEmu(y)}"/><a:ext cx="${Math.max(12700, ptToEmu(w))}" cy="${Math.max(12700, ptToEmu(h))}"/></a:xfrm>
    <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
  </p:spPr>
</p:pic>`;
}

/**
 * Export Scene IR to a zero-dependency, PowerPoint-2024-verified, natively editable .pptx Buffer (v2).
 */
export function exportPptxBuffer(scene, options = {}) {
  const mathAssets = hydrateMathAssets(scene, { ...options, includePng: true });
  const proceduralAssets = hydrateProceduralAssets(scene, options);
  const { width, height } = scene.canvas;
  const slideW = ptToEmu(width);
  const slideH = ptToEmu(height);

  let nextShapeId = 2;
  const shapesXml = [];
  const mediaEntries = [];
  const slideRels = [
    {
      id: 'rId1',
      type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout',
      target: '../slideLayouts/slideLayout1.xml',
    },
  ];
  let nextRelNum = 2;
  let mediaCounter = 1;

  function embedDataUriImage(dataUri, x, y, w, h, name, keepAspect = true) {
    const safeSrc = assertSafeImageSrc(dataUri, `${name}.src`);
    const m = /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=\r\n]+)$/i.exec(safeSrc);
    if (!m) return;
    const rawFmt = m[1].toLowerCase();
    if (rawFmt === 'webp') {
      throw new Error(`Unsupported raw image/webp for PPTX embedding (${name}); convert to PNG or JPEG to avoid PowerPoint repair prompts`);
    }
    const ext = rawFmt === 'jpeg' ? 'jpg' : rawFmt;
    const imgBuf = decodeBase64Image(m[2], `${name}.src`);
    const idx = mediaCounter++;
    const imgName = `img${idx}.${ext}`;
    const rIdImg = `rId${nextRelNum++}`;
    mediaEntries.push({ name: `ppt/media/${imgName}`, data: imgBuf });
    slideRels.push({
      id: rIdImg,
      type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image',
      target: `../media/${imgName}`,
    });
    shapesXml.push(makeRasterPicture(nextShapeId++, name, x, y, w, h, rIdImg, keepAspect));
  }

  function emitCommand(cmd, labelPrefix) {
    switch (cmd.type) {
      case 'rect': {
        const isRound = Number(cmd.rx || 0) > 0;
        shapesXml.push(
          makePresetShape(
            nextShapeId++,
            `${labelPrefix}-rect`,
            isRound ? 'roundRect' : 'rect',
            cmd.x,
            cmd.y,
            cmd.w,
            cmd.h,
            {
              rx: cmd.rx,
              fill: cmd.fill,
              gradFill: cmd.gradFill,
              stroke: cmd.stroke,
              strokeWidth: cmd.strokeWidth,
              dash: cmd.dash,
              opacity: cmd.opacity,
              shadow: scene.theme.style.useElevation !== false ? cmd.shadow : null,
            },
          ),
        );
        break;
      }
      case 'ellipse': {
        shapesXml.push(
          makePresetShape(
            nextShapeId++,
            `${labelPrefix}-ellipse`,
            'ellipse',
            cmd.cx - cmd.rx,
            cmd.cy - cmd.ry,
            cmd.rx * 2,
            cmd.ry * 2,
            {
              fill: cmd.fill,
              gradFill: cmd.gradFill,
              stroke: cmd.stroke,
              strokeWidth: cmd.strokeWidth,
              dash: cmd.dash,
              opacity: cmd.opacity,
              shadow: scene.theme.style.useElevation !== false ? cmd.shadow : null,
            },
          ),
        );
        break;
      }
      case 'polygon': {
        shapesXml.push(
          makeCustomPathShape(
            nextShapeId++,
            `${labelPrefix}-poly`,
            cmd.points,
            true,
            {
              fill: cmd.fill,
              gradFill: cmd.gradFill,
              stroke: cmd.stroke,
              strokeWidth: cmd.strokeWidth,
              dash: cmd.dash,
              opacity: cmd.opacity,
              shadow: scene.theme.style.useElevation !== false ? cmd.shadow : null,
            },
          ),
        );
        break;
      }
      case 'polyline': {
        shapesXml.push(
          makeCustomPathShape(
            nextShapeId++,
            `${labelPrefix}-polyline`,
            cmd.points,
            false,
            {
              fill: 'none',
              stroke: cmd.stroke,
              strokeWidth: cmd.strokeWidth,
              dash: cmd.dash,
              opacity: cmd.opacity,
            },
          ),
        );
        break;
      }
      case 'path': {
        shapesXml.push(
          makeBezierPathShape(
            nextShapeId++,
            `${labelPrefix}-path`,
            cmd.cmds,
            {
              fill: cmd.fill,
              gradFill: cmd.gradFill,
              stroke: cmd.stroke,
              strokeWidth: cmd.strokeWidth,
              dash: cmd.dash,
              opacity: cmd.opacity,
              shadow: scene.theme.style.useElevation !== false ? cmd.shadow : null,
            },
          ),
        );
        break;
      }
      case 'line': {
        shapesXml.push(
          makeCustomPathShape(
            nextShapeId++,
            `${labelPrefix}-line`,
            [[cmd.x1, cmd.y1], [cmd.x2, cmd.y2]],
            false,
            {
              fill: 'none',
              stroke: cmd.stroke,
              strokeWidth: cmd.strokeWidth,
              dash: cmd.dash,
              opacity: cmd.opacity,
            },
            { arrowStart: Boolean(cmd.arrowStart), arrowEnd: Boolean(cmd.arrowEnd) },
          ),
        );
        break;
      }
      case 'text': {
        const fs = Number(cmd.fontSize ?? 9.5);
        const validRuns = Array.isArray(cmd.runs) ? cmd.runs.filter((r) => r && typeof r === 'object') : [];
        const runs = validRuns.length > 0
          ? validRuns.map((r) => ({
            text: String(r.text ?? ''),
            bold: r.bold !== undefined ? Boolean(r.bold) : cmd.fontWeight === 'bold',
            italic: r.italic !== undefined ? Boolean(r.italic) : cmd.fontStyle === 'italic',
            sub: Boolean(r.sub),
            sup: Boolean(r.sup),
          }))
          : [{ text: String(cmd.text || ''), bold: cmd.fontWeight === 'bold', italic: cmd.fontStyle === 'italic' }];
        const measuredText = runs.map((r) => r.text).join('');
        const estW = Math.max(28, estimateTextWidth(measuredText, fs) * 1.05 + 12);
        const boxH = Math.max(13, fs * 1.38);
        let tx = cmd.x;
        if (cmd.align === 'center' || cmd.align === 'middle') tx = cmd.x - estW / 2;
        else if (cmd.align === 'end' || cmd.align === 'right') tx = cmd.x - estW;
        const ty = cmd.y - fs * 0.95;
        const cmdFam = String(cmd.fontFamily || '');
        const forceSerif = /Times|STIX|Georgia|Serif/i.test(cmdFam);
        const forceSans = /Helvetica|Arial|Segoe|sans-serif/i.test(cmdFam);
        const useSans = forceSans ? true : (forceSerif ? false : Boolean(scene.theme.style.preferSans));
        shapesXml.push(
          makeTextBox(
            nextShapeId++,
            `${labelPrefix}-text`,
            tx,
            ty,
            estW,
            boxH,
            runs,
            { fontSize: fs, align: cmd.align, fill: cmd.fill || scene.theme.ink, sans: useSans },
          ),
        );
        break;
      }
      case 'math': {
        const asset = mathAssets?.[cmd.id];
        if (asset && asset.ok && asset.standaloneSvg && asset.pngBase64) {
          let pngBuf = null;
          try {
            pngBuf = decodeBase64Image(asset.pngBase64, `math[${cmd.id}].png`);
          } catch {
            pngBuf = null;
          }
          if (pngBuf) {
            const vb = asset.viewBox || [0, 0, asset.widthPt || 90, asset.heightPt || 16];
            const scale = Math.min(1.18, cmd.w / Math.max(vb[2], 1), cmd.h / Math.max(vb[3], 1));
            const dispW = vb[2] * scale;
            const dispH = vb[3] * scale;
            let mx = cmd.x;
            if (cmd.align === 'center') mx = cmd.x + (cmd.w - dispW) / 2;
            else if (cmd.align === 'right' || cmd.align === 'end') mx = cmd.x + cmd.w - dispW;
            const my = cmd.y + (cmd.h - dispH) / 2;

            const idx = mediaCounter++;
            const pngName = `math${idx}.png`;
            const svgName = `math${idx}.svg`;
            const rIdPng = `rId${nextRelNum++}`;
            const rIdSvg = `rId${nextRelNum++}`;

            mediaEntries.push({ name: `ppt/media/${pngName}`, data: pngBuf });
            mediaEntries.push({ name: `ppt/media/${svgName}`, data: Buffer.from(sanitizeSvgForRender(asset.standaloneSvg), 'utf8') });
            slideRels.push({
              id: rIdPng,
              type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image',
              target: `../media/${pngName}`,
            });
            slideRels.push({
              id: rIdSvg,
              type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image',
              target: `../media/${svgName}`,
            });
            shapesXml.push(makeSvgPicture(nextShapeId++, `math-${cmd.id}`, mx, my, dispW, dispH, rIdPng, rIdSvg));
            break;
          }
        }
        const runs = Array.isArray(cmd.runs) && cmd.runs.length > 0 ? cmd.runs : [{ text: cmd.tex }];
        shapesXml.push(
          makeTextBox(
            nextShapeId++,
            `math-${cmd.id}`,
            cmd.x,
            cmd.y,
            cmd.w,
            cmd.h,
            runs,
            { fontSize: cmd.fontSize || 10.5, align: cmd.align || 'left', fill: cmd.color || scene.theme.ink, sans: false },
          ),
        );
        break;
      }
      case 'image': {
        embedDataUriImage(cmd.src, cmd.x, cmd.y, cmd.w, cmd.h, `${labelPrefix}-image`, true);
        break;
      }
      case 'procedural-image': {
        const asset = proceduralAssets?.[cmd.id];
        if (asset && asset.ok && asset.dataUri) {
          embedDataUriImage(asset.dataUri, cmd.x, cmd.y, cmd.w, cmd.h, `${labelPrefix}-proc`, false);
        } else {
          for (const fc of cmd.fallbackCommands || []) emitCommand(fc, `${labelPrefix}-fb`);
        }
        break;
      }
      default:
        break;
    }
  }

  for (const p of scene.panels) {
    for (const c of p.commands) emitCommand(c, `panel-${p.id}`);
  }
  for (const e of scene.edges) {
    if (e.haloGap) {
      const haloStroke = e.haloColor || scene.theme.canvas;
      const haloWidth = Number(e.strokeWidth || 1) + 3.2;
      if (e.pathCmds && e.pathCmds.length >= 2) {
        shapesXml.push(
          makeBezierPathShape(
            nextShapeId++,
            `edge-halo-${e.id}`,
            e.pathCmds,
            { fill: 'none', stroke: haloStroke, strokeWidth: haloWidth, opacity: 1 },
            { arrowStart: false, arrowEnd: false },
          ),
        );
      } else {
        shapesXml.push(
          makeCustomPathShape(
            nextShapeId++,
            `edge-halo-${e.id}`,
            e.points,
            false,
            { fill: 'none', stroke: haloStroke, strokeWidth: haloWidth, opacity: 1 },
            { arrowStart: false, arrowEnd: false },
          ),
        );
      }
    }
    if (e.pathCmds && e.pathCmds.length >= 2) {
      shapesXml.push(
        makeBezierPathShape(
          nextShapeId++,
          `edge-${e.id}`,
          e.pathCmds,
          { fill: 'none', stroke: e.stroke, strokeWidth: e.strokeWidth, dash: e.dash, opacity: 1 },
          { arrowStart: e.arrowStart, arrowEnd: e.arrowEnd },
        ),
      );
    } else {
      shapesXml.push(
        makeCustomPathShape(
          nextShapeId++,
          `edge-${e.id}`,
          e.points,
          false,
          { fill: 'none', stroke: e.stroke, strokeWidth: e.strokeWidth, dash: e.dash, opacity: 1 },
          { arrowStart: e.arrowStart, arrowEnd: e.arrowEnd },
        ),
      );
    }
    if (e.label && e.labelPos) {
      if (e.labelPill) {
        emitCommand(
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
          `edge-pill-${e.id}`,
        );
      }
      emitCommand(
        {
          type: 'text',
          x: e.labelPos.x,
          y: e.labelPos.y,
          text: e.label,
          fontSize: e.labelPill?.fontSize || 8.5,
          align: 'center',
          fill: e.labelPill?.textColor || scene.theme.mutedInk,
        },
        `edge-lbl-${e.id}`,
      );
    }
  }
  for (const n of scene.nodes) {
    for (const c of n.commands) emitCommand(c, `node-${n.id}`);
  }
  for (const c of scene.annotationCommands) emitCommand(c, 'ann');
  for (const c of scene.footerCommands) emitCommand(c, 'footer');
  for (const c of scene.legendCommands) emitCommand(c, 'legend');

  const slideXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:bg><p:bgPr><a:solidFill><a:srgbClr val="${hex6(scene.theme.canvas, 'FFFFFF')}"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>
    <p:spTree>
      <p:nvGrpSpPr>
        <p:cNvPr id="1" name=""/>
        <p:cNvGrpSpPr/>
        <p:nvPr/>
      </p:nvGrpSpPr>
      <p:grpSpPr>
        <a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm>
      </p:grpSpPr>
${shapesXml.join('\n')}
    </p:spTree>
  </p:cSld>
  <p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>
</p:sld>`;

  const slideRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
${slideRels.map((r) => `  <Relationship Id="${r.id}" Type="${r.type}" Target="${r.target}"/>`).join('\n')}
</Relationships>`;

  const bodyFont = scene.theme.style.preferSans ? 'Arial' : 'Times New Roman';
  const mediaExts = new Set(mediaEntries.map((m) => m.name.split('.').pop().toLowerCase()));
  const mediaDefaults = [];
  if (mediaExts.has('png')) mediaDefaults.push('<Default Extension="png" ContentType="image/png"/>');
  if (mediaExts.has('jpg')) mediaDefaults.push('<Default Extension="jpg" ContentType="image/jpeg"/>');
  if (mediaExts.has('svg')) mediaDefaults.push('<Default Extension="svg" ContentType="image/svg+xml"/>');
  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  ${mediaDefaults.join('\n  ')}
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  <Override PartName="/ppt/slides/slide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>
  <Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>
  <Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>
  <Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>
  <Override PartName="/ppt/presProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presProps+xml"/>
  <Override PartName="/ppt/viewProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.viewProps+xml"/>
  <Override PartName="/ppt/tableStyles.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.tableStyles+xml"/>
  <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
  <Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>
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
  <Slides>1</Slides>
  <Notes>0</Notes>
  <HiddenSlides>0</HiddenSlides>
</Properties>`;

  const presentationXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" saveSubsetFonts="1" autoCompressPictures="0">
  <p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>
  <p:sldIdLst><p:sldId id="256" r:id="rId2"/></p:sldIdLst>
  <p:sldSz cx="${slideW}" cy="${slideH}"/>
  <p:notesSz cx="${slideH}" cy="${slideW}"/>
  <p:defaultTextStyle>
    <a:defPPr><a:defRPr lang="en-US"/></a:defPPr>
    <a:lvl1pPr marL="0" algn="l"><a:defRPr sz="1100"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="${bodyFont}"/><a:ea typeface="${bodyFont}"/></a:defRPr></a:lvl1pPr>
  </p:defaultTextStyle>
</p:presentation>`;

  const presRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/presProps" Target="presProps.xml"/>
  <Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/viewProps" Target="viewProps.xml"/>
  <Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/tableStyles" Target="tableStyles.xml"/>
</Relationships>`;

  const slideMasterXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg>
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>
    </p:spTree>
  </p:cSld>
  <p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>
  <p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>
  <p:txStyles>
    <p:titleStyle><a:lvl1pPr algn="ctr"><a:defRPr sz="2400"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="Segoe UI"/><a:ea typeface="Segoe UI"/></a:defRPr></a:lvl1pPr></p:titleStyle>
    <p:bodyStyle><a:lvl1pPr algn="l"><a:defRPr sz="1100"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="Segoe UI"/><a:ea typeface="Segoe UI"/></a:defRPr></a:lvl1pPr></p:bodyStyle>
    <p:otherStyle><a:defPPr><a:defRPr lang="en-US"/></a:defPPr></p:otherStyle>
  </p:txStyles>
</p:sldMaster>`;

  const slideMasterRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>
</Relationships>`;

  const slideLayoutXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="blank" preserve="1">
  <p:cSld name="Blank"><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree></p:cSld>
  <p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>
</p:sldLayout>`;

  const slideLayoutRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/>
</Relationships>`;

  const r = scene.theme.roles;
  const themeXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="FigForge Theme">
  <a:themeElements>
    <a:clrScheme name="FigForge">
      <a:dk1><a:srgbClr val="${hex6(scene.theme.ink, '1C2A33')}"/></a:dk1><a:lt1><a:srgbClr val="${hex6(scene.theme.canvas, 'FFFFFF')}"/></a:lt1>
      <a:dk2><a:srgbClr val="${hex6(scene.theme.mutedInk, '526575')}"/></a:dk2><a:lt2><a:srgbClr val="${hex6(scene.theme.panelBg, 'F4F7FB')}"/></a:lt2>
      <a:accent1><a:srgbClr val="${hex6(r.primary, '3B74B5')}"/></a:accent1><a:accent2><a:srgbClr val="${hex6(r.secondary, 'D96B43')}"/></a:accent2>
      <a:accent3><a:srgbClr val="${hex6(r.accent, '4F9A68')}"/></a:accent3><a:accent4><a:srgbClr val="${hex6(r.amber, 'D99B26')}"/></a:accent4>
      <a:accent5><a:srgbClr val="${hex6(r.violet, '7C6FB5')}"/></a:accent5><a:accent6><a:srgbClr val="${hex6(r.frozen, '94A3B8')}"/></a:accent6>
      <a:hlink><a:srgbClr val="${hex6(r.primary, '3B74B5')}"/></a:hlink><a:folHlink><a:srgbClr val="${hex6(scene.theme.mutedInk, '526575')}"/></a:folHlink>
    </a:clrScheme>
    <a:fontScheme name="FigForge">
      <a:majorFont><a:latin typeface="${bodyFont}"/><a:ea typeface="${bodyFont}"/><a:cs typeface=""/></a:majorFont>
      <a:minorFont><a:latin typeface="${bodyFont}"/><a:ea typeface="${bodyFont}"/><a:cs typeface=""/></a:minorFont>
    </a:fontScheme>
    <a:fmtScheme name="FigForge">
      <a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>
      <a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="12700"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst>
      <a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>
      <a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst>
    </a:fmtScheme>
  </a:themeElements>
</a:theme>`;

  const presPropsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:presentationPr xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"/>`;
  const viewPropsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:viewPr xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:normalViewPr><p:restoredLeft sz="15620"/><p:restoredTop sz="94660"/></p:normalViewPr><p:slideViewPr><p:cSldViewPr><p:cViewPr><p:scale><a:sx n="100" d="100"/><a:sy n="100" d="100"/></p:scale><p:origin x="0" y="0"/></p:cViewPr></p:cSldViewPr></p:slideViewPr></p:viewPr>`;
  const tableStylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><a:tblStyleLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>`;

  const entries = [
    { name: '[Content_Types].xml', data: contentTypesXml },
    { name: '_rels/.rels', data: rootRelsXml },
    { name: 'docProps/core.xml', data: coreXml },
    { name: 'docProps/app.xml', data: appXml },
    { name: 'ppt/presentation.xml', data: presentationXml },
    { name: 'ppt/_rels/presentation.xml.rels', data: presRelsXml },
    { name: 'ppt/slides/slide1.xml', data: slideXml },
    { name: 'ppt/slides/_rels/slide1.xml.rels', data: slideRelsXml },
    { name: 'ppt/slideLayouts/slideLayout1.xml', data: slideLayoutXml },
    { name: 'ppt/slideLayouts/_rels/slideLayout1.xml.rels', data: slideLayoutRelsXml },
    { name: 'ppt/slideMasters/slideMaster1.xml', data: slideMasterXml },
    { name: 'ppt/slideMasters/_rels/slideMaster1.xml.rels', data: slideMasterRelsXml },
    { name: 'ppt/theme/theme1.xml', data: themeXml },
    { name: 'ppt/presProps.xml', data: presPropsXml },
    { name: 'ppt/viewProps.xml', data: viewPropsXml },
    { name: 'ppt/tableStyles.xml', data: tableStylesXml },
    ...mediaEntries,
  ];

  return buildZipBuffer(entries);
}

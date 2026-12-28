import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const WINDOWS_RESERVED_NAME = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i;
const SAFE_DATA_IMAGE_RE = /^data:image\/(?:png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=\r\n]+$/i;

/**
 * Atomic UTF-8 (no BOM) or binary write using sibling temp file + rename.
 * Avoids any file deletion primitives in production code.
 */
export function writeFileAtomic(targetPath, data) {
  const absTarget = path.resolve(targetPath);
  const dir = path.dirname(absTarget);
  fs.mkdirSync(dir, { recursive: true });
  const stamp = `${process.pid}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  const tmpPath = path.join(dir, `.${path.basename(absTarget)}.${stamp}.tmp`);
  if (Buffer.isBuffer(data)) {
    fs.writeFileSync(tmpPath, data);
  } else {
    fs.writeFileSync(tmpPath, String(data), { encoding: 'utf8' });
  }
  fs.renameSync(tmpPath, absTarget);
  return absTarget;
}

export function readJsonFile(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const cleaned = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
  return JSON.parse(cleaned);
}

/**
 * Strip illegal XML 1.0 control characters and escape XML entities.
 */
export function escXml(str) {
  return String(str ?? '')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function decodeXmlEntities(str) {
  return String(str ?? '')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const cp = parseInt(hex, 16);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const cp = parseInt(dec, 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    })
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

export function isFiniteNumber(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

export function clamp(val, min, max, fallback = min) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function round2(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return 0;
  const r = Math.round((v + Number.EPSILON) * 100) / 100;
  return r === 0 ? 0 : r;
}

export function round4(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return 0;
  const r = Math.round((v + Number.EPSILON) * 10000) / 10000;
  return r === 0 ? 0 : r;
}

export function assertSafeImageSrc(src, label = 'image.src') {
  if (typeof src !== 'string' || !src.trim()) {
    throw new Error(`Invalid ${label}: must be a non-empty base64 data:image/(png|jpeg|webp) URI`);
  }
  const s = src.trim();
  if (!SAFE_DATA_IMAGE_RE.test(s)) {
    throw new Error(`Blocked unsafe ${label}: only base64 data:image/(png|jpeg|webp) URIs are permitted`);
  }
  return s;
}

const DANGEROUS_SVG_TAGS = '(?:[\\w.-]+:)?(?:script|style|foreignObject|iframe|object|embed|animate[a-z0-9:_-]*|set)';
const XML_PI_STYLESHEET_RE = /<\?xml-stylesheet\b[\s\S]*?\?>/gi;
const XML_DOCTYPE_RE = /<!DOCTYPE\b(?:[^>\[]|\[[\s\S]*?\])*>/gi;
const SELF_CLOSING_DANGEROUS_TAG_RE = new RegExp(`<${DANGEROUS_SVG_TAGS}(?=[\\s/>])(?:[^>"']|"[^"]*"|'[^']*')*\\/\\s*>`, 'gi');
const PAIRED_DANGEROUS_TAG_RE = new RegExp(`<(${DANGEROUS_SVG_TAGS})(?=[\\s/>])[\\s\\S]*?<\\/\\1\\s*>`, 'gi');
const LONE_DANGEROUS_TAG_RE = new RegExp(`<\\/?${DANGEROUS_SVG_TAGS}(?=[\\s/>])(?:[^>"']|"[^"]*"|'[^']*')*>`, 'gi');
const UNCLOSED_DANGEROUS_TAG_RE = new RegExp(`<${DANGEROUS_SVG_TAGS}(?=[\\s/>])[\\s\\S]*$`, 'gi');
const SVG_TAG_RE = /<(\/?)([a-zA-Z][\w:.-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)\s*>/g;
const DANGEROUS_SCHEME_RE = /(?:javascript|vbscript):|data:image\/svg\+xml|expression\(|@import/i;
const EXTERNAL_URL_FUNC_RE = /url\(\s*([^)]*)\)/gi;
const EVENT_ATTR_RE = /^on[a-z0-9_:-]*$/i;

const HTML5_NAMED_ENTITIES = Object.assign(Object.create(null), {
  lpar: '(',
  rpar: ')',
  colon: ':',
  semi: ';',
  tab: '\t',
  newline: '\n',
  sol: '/',
  bsol: '\\',
  num: '#',
});

function decodeEntitiesForSanitize(raw) {
  let s = String(raw ?? '');
  for (let i = 0; i < 4; i += 1) {
    const next = decodeXmlEntities(s)
      .replace(/&([a-zA-Z]+);/g, (full, name) => {
        const key = name.toLowerCase();
        return Object.hasOwn(HTML5_NAMED_ENTITIES, key) ? HTML5_NAMED_ENTITIES[key] : full;
      })
      .replace(/&#x([0-9a-fA-F]+);?/g, (_, hex) => {
        const cp = parseInt(hex, 16);
        return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
      })
      .replace(/&#(\d+);?/g, (_, dec) => {
        const cp = parseInt(dec, 10);
        return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
      });
    if (next === s) break;
    s = next;
  }
  return s;
}

function decodeCssEscapes(raw) {
  return String(raw ?? '')
    .replace(/\\([0-9a-fA-F]{1,6})\s?/g, (_, hex) => {
      const cp = parseInt(hex, 16);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    })
    .replace(/\\([^\r\n0-9a-fA-F])/g, '$1');
}

function collapseForSchemeCheck(raw) {
  return decodeCssEscapes(decodeEntitiesForSanitize(raw))
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/[\s\x00-\x1f\x7f]+/g, '');
}

function isSafeInternalFragment(raw) {
  const rawTrim = String(raw ?? '').trim();
  if (!rawTrim.startsWith('#')) return false;
  const decodedTrim = decodeEntitiesForSanitize(rawTrim).trim();
  if (!decodedTrim.startsWith('#')) return false;
  if (!/^#[^\s"'<>\\]+$/.test(decodedTrim)) return false;
  return !DANGEROUS_SCHEME_RE.test(collapseForSchemeCheck(rawTrim));
}

function isSafeHrefValue(raw) {
  const rawTrim = String(raw ?? '').trim();
  if (isSafeInternalFragment(rawTrim)) return true;
  const decodedTrim = decodeEntitiesForSanitize(rawTrim).trim();
  return SAFE_DATA_IMAGE_RE.test(rawTrim) && SAFE_DATA_IMAGE_RE.test(decodedTrim);
}

function parseSvgTagAttributes(attrSource) {
  const attrs = [];
  let i = 0;
  const len = attrSource.length;
  while (i < len) {
    while (i < len && (attrSource[i] === '/' || /\s/.test(attrSource[i]))) i += 1;
    if (i >= len) break;
    const nameStart = i;
    while (i < len && !/[\s=/>"']/.test(attrSource[i])) i += 1;
    const name = attrSource.slice(nameStart, i);
    if (!name) {
      i += 1;
      continue;
    }
    while (i < len && /\s/.test(attrSource[i])) i += 1;
    if (attrSource[i] !== '=') {
      attrs.push({ name, value: null, quote: '"' });
      continue;
    }
    i += 1;
    while (i < len && /\s/.test(attrSource[i])) i += 1;
    if (i >= len) {
      attrs.push({ name, value: '', quote: '"' });
      break;
    }
    const ch = attrSource[i];
    if (ch === '"' || ch === "'") {
      i += 1;
      const valStart = i;
      while (i < len && attrSource[i] !== ch) i += 1;
      const value = attrSource.slice(valStart, i);
      if (i < len) i += 1;
      attrs.push({ name, value, quote: ch });
    } else {
      const valStart = i;
      while (i < len && !/\s/.test(attrSource[i])) i += 1;
      const value = attrSource.slice(valStart, i);
      attrs.push({ name, value, quote: '"' });
    }
  }
  return attrs;
}

function sanitizeSvgAttrValue(attrNameLower, rawValue) {
  if (rawValue === null) return null;
  const localAttr = attrNameLower.includes(':') ? attrNameLower.split(':').pop() : attrNameLower;
  const collapsed = collapseForSchemeCheck(rawValue);
  if (localAttr === 'href' || localAttr === 'src' || attrNameLower === 'xml:base' || localAttr === 'base') {
    if (attrNameLower === 'xml:base' || localAttr === 'base') return '';
    return isSafeHrefValue(rawValue) ? rawValue : '';
  }
  let sanitized = rawValue.replace(EXTERNAL_URL_FUNC_RE, (full, inner) => {
    const target = String(inner ?? '').trim().replace(/^(['"])([\s\S]*)\1$/, '$2').trim();
    return isSafeInternalFragment(target) ? full : 'none';
  });
  const afterCollapsed = collapseForSchemeCheck(sanitized);
  if (DANGEROUS_SCHEME_RE.test(afterCollapsed)) {
    return '';
  }
  if (localAttr === 'style' && /url\((?!\s*['"]?#)/i.test(afterCollapsed)) {
    return '';
  }
  if (localAttr !== 'style' && DANGEROUS_SCHEME_RE.test(collapsed) && !sanitized.includes('none')) {
    return '';
  }
  return sanitized;
}

export function sanitizeSvgForRender(svgContent) {
  let s = String(svgContent ?? '');
  s = s.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g, '');

  for (let pass = 0; pass < 12; pass += 1) {
    const prev = s;
    s = s.replace(XML_PI_STYLESHEET_RE, '');
    s = s.replace(XML_DOCTYPE_RE, '');
    // Exhaust self-closing and paired dangerous elements before stripping unclosed/lone tags so
    // nested bypasses like <scr<script></script>ipt>alert(1)</scr<script></script>ipt> and unclosed <script> lose their body too.
    for (let inner = 0; inner < 12; inner += 1) {
      const innerPrev = s;
      s = s.replace(SELF_CLOSING_DANGEROUS_TAG_RE, '');
      s = s.replace(PAIRED_DANGEROUS_TAG_RE, '');
      if (s === innerPrev) break;
    }
    s = s.replace(UNCLOSED_DANGEROUS_TAG_RE, '');
    s = s.replace(LONE_DANGEROUS_TAG_RE, '');

    // Track <use> elements so external/unsafe <use> elements and their bodies are removed
    // while internal #id refs (required by matplotlib STIX math SVG) remain intact.
    const out = [];
    let lastIdx = 0;
    let skipUseDepth = 0;
    SVG_TAG_RE.lastIndex = 0;
    let match = SVG_TAG_RE.exec(s);
    while (match !== null) {
      if (skipUseDepth === 0 && match.index > lastIdx) {
        out.push(s.slice(lastIdx, match.index));
      }
      lastIdx = SVG_TAG_RE.lastIndex;

      const [full, closeSlash, tagName, attrSource, selfCloseSlash] = match;
      const lowerTag = tagName.toLowerCase();
      const localTag = lowerTag.includes(':') ? lowerTag.split(':').pop() : lowerTag;
      const isClosing = closeSlash === '/';
      const isSelfClosing = selfCloseSlash === '/';

      if (localTag === 'use') {
        if (isClosing) {
          if (skipUseDepth > 0) {
            skipUseDepth -= 1;
          } else {
            out.push(full);
          }
        } else if (skipUseDepth > 0) {
          if (!isSelfClosing) skipUseDepth += 1;
        } else {
          const attrs = parseSvgTagAttributes(attrSource);
          let safeUse = true;
          for (const attr of attrs) {
            const lowerName = attr.name.toLowerCase();
            const localName = lowerName.includes(':') ? lowerName.split(':').pop() : lowerName;
            if (localName === 'href' || localName === 'src') {
              if (attr.value === null || !isSafeInternalFragment(attr.value)) {
                safeUse = false;
                break;
              }
            }
          }
          if (!safeUse) {
            if (!isSelfClosing) skipUseDepth = 1;
          } else {
            const keptAttrs = [];
            for (const attr of attrs) {
              const lowerName = attr.name.toLowerCase();
              const localName = lowerName.includes(':') ? lowerName.split(':').pop() : lowerName;
              if (EVENT_ATTR_RE.test(lowerName) || lowerName === 'xml:base' || localName === 'base') continue;
              const cleanVal = sanitizeSvgAttrValue(lowerName, attr.value);
              keptAttrs.push(cleanVal === null ? attr.name : `${attr.name}=${attr.quote}${cleanVal}${attr.quote}`);
            }
            const attrText = keptAttrs.length ? ` ${keptAttrs.join(' ')}` : '';
            out.push(`<${tagName}${attrText}${isSelfClosing ? '/' : ''}>`);
          }
        }
      } else if (skipUseDepth === 0) {
        if (isClosing) {
          out.push(full);
        } else {
          const attrs = parseSvgTagAttributes(attrSource);
          const keptAttrs = [];
          for (const attr of attrs) {
            const lowerName = attr.name.toLowerCase();
            const localName = lowerName.includes(':') ? lowerName.split(':').pop() : lowerName;
            if (EVENT_ATTR_RE.test(lowerName) || lowerName === 'xml:base' || localName === 'base') continue;
            const cleanVal = sanitizeSvgAttrValue(lowerName, attr.value);
            keptAttrs.push(cleanVal === null ? attr.name : `${attr.name}=${attr.quote}${cleanVal}${attr.quote}`);
          }
          const attrText = keptAttrs.length ? ` ${keptAttrs.join(' ')}` : '';
          out.push(`<${tagName}${attrText}${isSelfClosing ? '/' : ''}>`);
        }
      }

      match = SVG_TAG_RE.exec(s);
    }
    if (skipUseDepth === 0 && lastIdx < s.length) {
      out.push(s.slice(lastIdx));
    }
    s = out.join('');

    if (s === prev) break;
  }

  return s;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(str) {
  let h = 2166136261 >>> 0;
  const s = String(str ?? '');
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

export function normalizeHex(hex, fallback = '#1C2A33') {
  if (typeof hex !== 'string') return fallback;
  const s = hex.trim();
  const m3 = /^#([0-9a-fA-F]{3})$/.exec(s);
  if (m3) {
    const [r, g, b] = m3[1].split('');
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  const m6 = /^#([0-9a-fA-F]{6})$/.exec(s);
  if (m6) return `#${m6[1]}`.toUpperCase();
  return fallback;
}

export function hexToRgb(hex) {
  const n = normalizeHex(hex, '#000000');
  return {
    r: parseInt(n.slice(1, 3), 16),
    g: parseInt(n.slice(3, 5), 16),
    b: parseInt(n.slice(5, 7), 16),
  };
}

export function rgbToHex(r, g, b) {
  const to2 = (v) => clamp(Math.round(v), 0, 255, 0).toString(16).padStart(2, '0').toUpperCase();
  return `#${to2(r)}${to2(g)}${to2(b)}`;
}

export function blendHex(hexA, hexB, t = 0.5) {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const k = clamp(t, 0, 1, 0.5);
  return rgbToHex(a.r + (b.r - a.r) * k, a.g + (b.g - a.g) * k, a.b + (b.b - a.b) * k);
}

export function shadeHex(hex, amount) {
  const { r, g, b } = hexToRgb(hex);
  const a = clamp(amount, -1, 1, 0);
  if (a >= 0) {
    return rgbToHex(r + (255 - r) * a, g + (255 - g) * a, b + (255 - b) * a);
  }
  const factor = 1 + a;
  return rgbToHex(r * factor, g * factor, b * factor);
}

export function hexToHsl(hex) {
  const { r: r0, g: g0, b: b0 } = hexToRgb(hex);
  const r = r0 / 255;
  const g = g0 / 255;
  const b = b0 / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return { h: (h * 60) % 360, s, l };
}

export function isNeutralHex(hex) {
  const { r, g, b } = hexToRgb(hex);
  const chroma = (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
  if (chroma < 0.068) return true;
  const { s, l } = hexToHsl(hex);
  return s < 0.14 || l > 0.96 || l < 0.08;
}

/**
 * Sample a perceptually uniform scientific colormap (viridis / batlow / rdbu / vik) in [0, 1].
 */
const COLORMAP_STOPS = {
  viridis: ['#440154', '#414487', '#2A788E', '#22A884', '#7AD151', '#FDE725'],
  batlow:  ['#011959', '#194366', '#466D69', '#818A56', '#C69D5E', '#F7B787', '#FDE8D7'],
  rdbu:    ['#2166AC', '#67A9CF', '#D1E5F0', '#F7F7F7', '#FDDBC7', '#EF8A62', '#B2182B'],
  vik:     ['#001260', '#1E619A', '#8AB7D4', '#EAE6DF', '#DCAA80', '#B85A34', '#590007'],
  softblue:['#F4F8FD', '#D6E7F9', '#A8CCF0', '#6BA3DC', '#3B74B5', '#1E4678'],
};

export function sampleColormap(name, t) {
  const stops = typeof name === 'string' && Object.hasOwn(COLORMAP_STOPS, name)
    ? COLORMAP_STOPS[name]
    : COLORMAP_STOPS.viridis;
  const u = clamp(t, 0, 1, 0.5) * (stops.length - 1);
  const idx = Math.min(stops.length - 2, Math.floor(u));
  const frac = u - idx;
  return blendHex(stops[idx], stops[idx + 1], frac);
}

export function wobbleLinePoints(x1, y1, x2, y2, seed = 1, roughness = 0.72) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.hypot(dx, dy);
  if (dist < 4 || roughness <= 0) {
    return [[round2(x1), round2(y1)], [round2(x2), round2(y2)]];
  }
  const rng = mulberry32(seed);
  const steps = clamp(Math.round(dist / 26), 2, 10, 2);
  const nx = -dy / dist;
  const ny = dx / dist;
  const pts = [[round2(x1), round2(y1)]];
  for (let i = 1; i < steps; i += 1) {
    const t = i / steps;
    const jitter = (rng() - 0.5) * 2 * roughness * Math.min(1.4, dist / 42);
    pts.push([round2(x1 + dx * t + nx * jitter), round2(y1 + dy * t + ny * jitter)]);
  }
  pts.push([round2(x2), round2(y2)]);
  return pts;
}

export function pointsToSvgPath(pts, closed = false) {
  if (!pts || pts.length === 0) return '';
  const parts = [`M ${round2(pts[0][0])} ${round2(pts[0][1])}`];
  for (let i = 1; i < pts.length; i += 1) {
    parts.push(`L ${round2(pts[i][0])} ${round2(pts[i][1])}`);
  }
  if (closed) parts.push('Z');
  return parts.join(' ');
}

/**
 * Convert an orthogonal or polygonal point sequence into smooth rounded-corner path commands
 * ({ op: 'M'|'L'|'Q'|'C'|'Z', ... }) usable by SVG, PPTX DrawingML, and Visio exporters.
 */
export function roundedOrthoPathCmds(points, cornerRadius = 10) {
  if (!Array.isArray(points) || points.length < 2) return [];
  // Merge consecutive coincident points before corner rounding so near-zero segments do not distort corners.
  const pts = [points[0]];
  for (let i = 1; i < points.length; i += 1) {
    const prev = pts[pts.length - 1];
    if (Math.hypot(points[i][0] - prev[0], points[i][1] - prev[1]) > 0.01) {
      pts.push(points[i]);
    }
  }
  if (pts.length < 2) return [];

  const cmds = [{ op: 'M', x: round2(pts[0][0]), y: round2(pts[0][1]) }];
  if (pts.length === 2 || cornerRadius <= 0) {
    for (let i = 1; i < pts.length; i += 1) {
      cmds.push({ op: 'L', x: round2(pts[i][0]), y: round2(pts[i][1]) });
    }
    return cmds;
  }

  for (let i = 1; i < pts.length - 1; i += 1) {
    const pPrev = pts[i - 1];
    const pCur = pts[i];
    const pNext = pts[i + 1];
    const v1x = pCur[0] - pPrev[0];
    const v1y = pCur[1] - pPrev[1];
    const v2x = pNext[0] - pCur[0];
    const v2y = pNext[1] - pCur[1];
    const len1 = Math.hypot(v1x, v1y);
    const len2 = Math.hypot(v2x, v2y);
    if (len1 < 1 || len2 < 1) {
      cmds.push({ op: 'L', x: round2(pCur[0]), y: round2(pCur[1]) });
      continue;
    }
    const r = Math.min(cornerRadius, len1 * 0.45, len2 * 0.45);
    const ax = pCur[0] - (v1x / len1) * r;
    const ay = pCur[1] - (v1y / len1) * r;
    const bx = pCur[0] + (v2x / len2) * r;
    const by = pCur[1] + (v2y / len2) * r;
    cmds.push({ op: 'L', x: round2(ax), y: round2(ay) });
    cmds.push({ op: 'Q', cx: round2(pCur[0]), cy: round2(pCur[1]), x: round2(bx), y: round2(by) });
  }
  const last = pts[pts.length - 1];
  cmds.push({ op: 'L', x: round2(last[0]), y: round2(last[1]) });
  return cmds;
}

/**
 * Smooth cubic Bezier S-curve between two points respecting port directions.
 */
export function bezierConnectorCmds(start, end, fromPort = 'right', toPort = 'left') {
  const [x1, y1] = start;
  const [x2, y2] = end;
  const dist = Math.hypot(x2 - x1, y2 - y1);
  const handle = clamp(dist * 0.42, 18, 95, 36);
  const dirVec = (port) => {
    if (port === 'right') return [1, 0];
    if (port === 'left') return [-1, 0];
    if (port === 'bottom') return [0, 1];
    if (port === 'top') return [0, -1];
    return [x2 >= x1 ? 1 : -1, 0];
  };
  const [d1x, d1y] = dirVec(fromPort);
  const [d2x, d2y] = dirVec(toPort);
  return [
    { op: 'M', x: round2(x1), y: round2(y1) },
    {
      op: 'C',
      x1: round2(x1 + d1x * handle),
      y1: round2(y1 + d1y * handle),
      x2: round2(x2 + d2x * handle),
      y2: round2(y2 + d2y * handle),
      x: round2(x2),
      y: round2(y2),
    },
  ];
}

/**
 * Convert sampled smooth curve points (e.g. EEG traces, Gaussian densities) into cubic Bezier commands
 * via Catmull-Rom interpolation for razor-sharp, zero-jagged SVG & PPTX curves.
 */
export function catmullRomToBezierCmds(points, closed = false, tension = 0.5) {
  if (!Array.isArray(points) || points.length < 2) return [];
  const n = points.length;
  const cmds = [{ op: 'M', x: round2(points[0][0]), y: round2(points[0][1]) }];
  if (n === 2) {
    cmds.push({ op: 'L', x: round2(points[1][0]), y: round2(points[1][1]) });
    if (closed) cmds.push({ op: 'Z' });
    return cmds;
  }
  const end = closed ? n : n - 1;
  const k = tension / 3;
  for (let i = 0; i < end; i += 1) {
    const p0 = points[(i - 1 + n) % n];
    const p1 = points[i];
    const p2 = points[(i + 1) % n];
    const p3 = points[(i + 2) % n];
    const a = closed ? p0 : (i === 0 ? p1 : p0);
    const d = closed ? p3 : (i + 2 >= n ? p2 : p3);
    const c1x = p1[0] + (p2[0] - a[0]) * k;
    const c1y = p1[1] + (p2[1] - a[1]) * k;
    const c2x = p2[0] - (d[0] - p1[0]) * k;
    const c2y = p2[1] - (d[1] - p1[1]) * k;
    cmds.push({
      op: 'C',
      x1: round2(c1x),
      y1: round2(c1y),
      x2: round2(c2x),
      y2: round2(c2y),
      x: round2(p2[0]),
      y: round2(p2[1]),
    });
  }
  if (closed) cmds.push({ op: 'Z' });
  return cmds;
}

/**
 * Convert structured path commands array into an SVG `d` string.
 */
export function pathCmdsToSvgD(cmds) {
  return (cmds || [])
    .map((c) => {
      if (c.op === 'M') return `M ${round2(c.x)} ${round2(c.y)}`;
      if (c.op === 'L') return `L ${round2(c.x)} ${round2(c.y)}`;
      if (c.op === 'Q') return `Q ${round2(c.cx)} ${round2(c.cy)} ${round2(c.x)} ${round2(c.y)}`;
      if (c.op === 'C') return `C ${round2(c.x1)} ${round2(c.y1)} ${round2(c.x2)} ${round2(c.y2)} ${round2(c.x)} ${round2(c.y)}`;
      if (c.op === 'Z') return 'Z';
      return '';
    })
    .filter(Boolean)
    .join(' ');
}

/**
 * Flatten structured path commands (M/L/Q/C/Z) to polyline points for Visio / bounding-box calculations.
 */
export function flattenPathCmds(cmds, curveSteps = 8) {
  const pts = [];
  let cx = 0;
  let cy = 0;
  for (const c of cmds || []) {
    if (c.op === 'M' || c.op === 'L') {
      cx = c.x;
      cy = c.y;
      pts.push([round2(cx), round2(cy)]);
    } else if (c.op === 'Q') {
      const sx = cx;
      const sy = cy;
      for (let s = 1; s <= curveSteps; s += 1) {
        const t = s / curveSteps;
        const mt = 1 - t;
        const px = mt * mt * sx + 2 * mt * t * c.cx + t * t * c.x;
        const py = mt * mt * sy + 2 * mt * t * c.cy + t * t * c.y;
        pts.push([round2(px), round2(py)]);
      }
      cx = c.x;
      cy = c.y;
    } else if (c.op === 'C') {
      const sx = cx;
      const sy = cy;
      for (let s = 1; s <= curveSteps; s += 1) {
        const t = s / curveSteps;
        const mt = 1 - t;
        const px = mt ** 3 * sx + 3 * mt * mt * t * c.x1 + 3 * mt * t * t * c.x2 + t ** 3 * c.x;
        const py = mt ** 3 * sy + 3 * mt * mt * t * c.y1 + 3 * mt * t * t * c.y2 + t ** 3 * c.y;
        pts.push([round2(px), round2(py)]);
      }
      cx = c.x;
      cy = c.y;
    }
  }
  return pts;
}

/**
 * Refined modern Stealth arrowhead polygon (slightly notched base, crisp academic proportion).
 * Replaces bulky fat triangles.
 */
export function arrowHeadPolygon(tipX, tipY, fromX, fromY, length = 5.8, halfWidth = 2.25) {
  const dx = tipX - fromX;
  const dy = tipY - fromY;
  const len = Math.hypot(dx, dy);
  if (len < 0.001) {
    return [
      [round2(tipX), round2(tipY)],
      [round2(tipX - length), round2(tipY - halfWidth)],
      [round2(tipX - length * 0.72), round2(tipY)],
      [round2(tipX - length), round2(tipY + halfWidth)],
    ];
  }
  const ux = dx / len;
  const uy = dy / len;
  const bx = tipX - ux * length;
  const by = tipY - uy * length;
  const nx = tipX - ux * (length * 0.72);
  const ny = tipY - uy * (length * 0.72);
  const px = -uy * halfWidth;
  const py = ux * halfWidth;
  return [
    [round2(tipX), round2(tipY)],
    [round2(bx + px), round2(by + py)],
    [round2(nx), round2(ny)],
    [round2(bx - px), round2(by - py)],
  ];
}

export function assertSafePath(rawPath, label = 'path', options = {}) {
  if (typeof rawPath !== 'string' || !rawPath.trim()) {
    throw new Error(`Invalid ${label}: must be a non-empty string`);
  }
  if (/[\x00-\x1f]/.test(rawPath)) {
    throw new Error(`Invalid ${label}: contains control characters`);
  }
  const normalizedSlash = rawPath.replace(/\\/g, '/');

  if (/^\/\/[.?]\//.test(normalizedSlash)) {
    throw new Error(`Invalid ${label}: Windows device path prefix is forbidden`);
  }
  if (/^\/\/(?:127\.\d{1,3}\.\d{1,3}\.\d{1,3}|localhost|::1|\[::1\]|\.)(?:\/|$)/i.test(normalizedSlash) || /^\/\/[^/]+\/[A-Za-z]\$(?:\/|$)/.test(normalizedSlash)) {
    throw new Error(`Invalid ${label}: loopback or administrative UNC share is forbidden`);
  }
  if (/^[A-Za-z]:(?![\\/])/.test(rawPath)) {
    throw new Error(`Invalid ${label}: drive-relative path syntax is forbidden`);
  }
  if (/^\\(?!\\)/.test(rawPath)) {
    throw new Error(`Invalid ${label}: drive-ambiguous leading backslash path is forbidden`);
  }
  const colonIdx = rawPath.indexOf(':');
  if (colonIdx !== -1 && (colonIdx !== 1 || rawPath.indexOf(':', 2) !== -1)) {
    throw new Error(`Invalid ${label}: alternate data stream or invalid colon syntax`);
  }

  const segs = normalizedSlash.split('/');
  for (let i = 0; i < segs.length; i += 1) {
    const seg = segs[i];
    if (!seg) continue;
    if (i === 0 && /^[A-Za-z]:$/.test(seg)) continue;
    if (seg === '.' || seg === '..') {
      if (options.disallowTraversal && seg === '..') {
        throw new Error(`Invalid ${label}: parent directory traversal ("..") is forbidden`);
      }
      continue;
    }
    if (/[. ]$/.test(seg)) {
      throw new Error(`Invalid ${label}: trailing dot or space in path segment "${seg}" is forbidden`);
    }
    if (WINDOWS_RESERVED_NAME.test(seg)) {
      throw new Error(`Invalid ${label}: Windows reserved device name "${seg}" is forbidden`);
    }
  }

  return path.resolve(rawPath);
}

export function sanitizeBaseName(rawName, fallback = 'figure') {
  const cleaned = String(rawName || '')
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, '-')
    .replace(/^[.]+|[. ]+$/g, '');
  if (!cleaned || cleaned === '.' || cleaned === '..' || WINDOWS_RESERVED_NAME.test(cleaned)) {
    throw new Error(`Invalid output base name "${rawName}": must be a safe non-reserved filename`);
  }
  return cleaned || fallback;
}

export function estimateTextWidth(text, fontSize = 10) {
  const s = String(text ?? '');
  let units = 0;
  for (let i = 0; i < s.length; i += 1) {
    const code = s.charCodeAt(i);
    if (code > 0x2e80) units += 1.0;
    else if (/[A-ZWM]/.test(s[i])) units += 0.66;
    else if (/[ilI.,:;!|']/.test(s[i])) units += 0.28;
    else if (s[i] === ' ') units += 0.3;
    else units += 0.53;
  }
  return units * fontSize;
}

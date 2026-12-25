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
  return Math.round((v + Number.EPSILON) * 100) / 100;
}

export function round4(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return 0;
  return Math.round((v + Number.EPSILON) * 10000) / 10000;
}

/**
 * Validate allowed image src for embedded raster slots (only base64 PNG/JPEG/WebP data URLs).
 * Rejects javascript:, file:, http:, https:, and data:image/svg+xml.
 */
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

/**
 * Strip active/external content from untrusted SVG strings before passing into headless renderers.
 * Removes <script>, <foreignObject>, inline on* event handlers, and external href/xlink:href links.
 */
export function sanitizeSvgForRender(svgContent) {
  let s = String(svgContent ?? '');
  s = s.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g, '');
  s = s.replace(/<script\b[\s\S]*?<\/script\s*>/gi, '');
  s = s.replace(/<script\b[^>]*\/?\s*>/gi, '');
  s = s.replace(/<\/script\s*>/gi, '');
  s = s.replace(/<foreignObject\b[\s\S]*?<\/foreignObject\s*>/gi, '');
  s = s.replace(/<foreignObject\b[^>]*\/?\s*>/gi, '');
  s = s.replace(/<iframe\b[\s\S]*?<\/iframe\s*>/gi, '');
  s = s.replace(/<iframe\b[^>]*\/?\s*>/gi, '');
  // Remove inline event handlers (onload=, onclick=, onerror=, etc.)
  s = s.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  // Neutralize unsafe href / xlink:href (allow only local #fragment refs and safe raster data URIs)
  s = s.replace(/\b((?:xlink:)?href)\s*=\s*("([^"]*)"|'([^']*)')/gi, (full, attr, _q, dq, sq) => {
    const val = (dq !== undefined ? dq : sq).trim();
    if (val.startsWith('#') || SAFE_DATA_IMAGE_RE.test(val)) {
      return full;
    }
    return `${attr}=""`;
  });
  // Neutralize javascript:/vbscript:/http(s): inside style attributes or url(...)
  s = s.replace(/url\(\s*["']?\s*(?:https?:|file:|javascript:|vbscript:)[^)]*\)/gi, 'none');
  return s;
}

/**
 * Deterministic pseudo-random generator (Mulberry32) for reproducible
 * hand-drawn wobble paths and decorative micro-textures.
 */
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

export function normalizeHex(hex, fallback = '#1F2937') {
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
  const { s, l } = hexToHsl(hex);
  return s < 0.14 || l > 0.96 || l < 0.08;
}

export function wobbleLinePoints(x1, y1, x2, y2, seed = 1, roughness = 0.8) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.hypot(dx, dy);
  if (dist < 4 || roughness <= 0) {
    return [[round2(x1), round2(y1)], [round2(x2), round2(y2)]];
  }
  const rng = mulberry32(seed);
  const steps = clamp(Math.round(dist / 24), 2, 10, 2);
  const nx = -dy / dist;
  const ny = dx / dist;
  const pts = [[round2(x1), round2(y1)]];
  for (let i = 1; i < steps; i += 1) {
    const t = i / steps;
    const jitter = (rng() - 0.5) * 2 * roughness * Math.min(1.6, dist / 40);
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

export function arrowHeadPolygon(tipX, tipY, fromX, fromY, length = 7.5, halfWidth = 3.2) {
  const dx = tipX - fromX;
  const dy = tipY - fromY;
  const len = Math.hypot(dx, dy);
  if (len < 0.001) {
    return [
      [round2(tipX), round2(tipY)],
      [round2(tipX - length), round2(tipY - halfWidth)],
      [round2(tipX - length), round2(tipY + halfWidth)],
    ];
  }
  const ux = dx / len;
  const uy = dy / len;
  const bx = tipX - ux * length;
  const by = tipY - uy * length;
  const px = -uy * halfWidth;
  const py = ux * halfWidth;
  return [
    [round2(tipX), round2(tipY)],
    [round2(bx + px), round2(by + py)],
    [round2(bx - px), round2(by - py)],
  ];
}

/**
 * Validate a filesystem path against Windows/POSIX bypass tricks:
 * rejects control chars, device prefixes (\\.\, \\?\, //./, //?/), loopback/admin UNC shares,
 * drive-relative paths (E:dir), root-relative backslash (\dir), NTFS ADS colons,
 * trailing dots/spaces in path segments, and Windows reserved device names (CON, NUL, COM1, ...).
 * Note: standard relative CLI paths (e.g. ./spec.json) are permitted and resolved unless disallowTraversal is true.
 */
export function assertSafePath(rawPath, label = 'path', options = {}) {
  if (typeof rawPath !== 'string' || !rawPath.trim()) {
    throw new Error(`Invalid ${label}: must be a non-empty string`);
  }
  if (/[\x00-\x1f]/.test(rawPath)) {
    throw new Error(`Invalid ${label}: contains control characters`);
  }
  const normalizedSlash = rawPath.replace(/\\/g, '/');

  // Device prefixes (\\.\, \\?\, //./, //?/)
  if (/^\/\/[.?]\//.test(normalizedSlash)) {
    throw new Error(`Invalid ${label}: Windows device path prefix is forbidden`);
  }
  // Loopback or administrative UNC shares (\\127.x.x.x\..., \\localhost\..., \\[::1]\..., \\host\c$)
  if (/^\/\/(?:127\.\d{1,3}\.\d{1,3}\.\d{1,3}|localhost|::1|\[::1\]|\.)(?:\/|$)/i.test(normalizedSlash) || /^\/\/[^/]+\/[A-Za-z]\$(?:\/|$)/.test(normalizedSlash)) {
    throw new Error(`Invalid ${label}: loopback or administrative UNC share is forbidden`);
  }
  // Drive-relative Windows path (e.g. E:foo instead of E:\foo)
  if (/^[A-Za-z]:(?![\\/])/.test(rawPath)) {
    throw new Error(`Invalid ${label}: drive-relative path syntax is forbidden`);
  }
  // Single leading backslash on Windows (root-relative across drives, e.g. \dir)
  if (/^\\(?!\\)/.test(rawPath)) {
    throw new Error(`Invalid ${label}: drive-ambiguous leading backslash path is forbidden`);
  }
  // NTFS Alternate Data Streams / stray colons (only allow single drive colon at index 1)
  const colonIdx = rawPath.indexOf(':');
  if (colonIdx !== -1 && (colonIdx !== 1 || rawPath.indexOf(':', 2) !== -1)) {
    throw new Error(`Invalid ${label}: alternate data stream or invalid colon syntax`);
  }

  // Inspect each segment for trailing dots/spaces, reserved Windows device names, or optional traversal ban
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

/**
 * Sanitize an output base filename (for --name) — rejects dot-only names and Windows reserved device names.
 */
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
    else if (/[A-ZWM]/.test(s[i])) units += 0.68;
    else if (/[ilI.,:;!|']/.test(s[i])) units += 0.28;
    else if (s[i] === ' ') units += 0.3;
    else units += 0.54;
  }
  return units * fontSize;
}

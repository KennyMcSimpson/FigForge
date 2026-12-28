import { THEMES, STYLES, VENUES } from './themes.mjs';
import { assertSafeImageSrc, isFiniteNumber, isNeutralHex, normalizeHex } from './util.mjs';

export const ALLOWED_STYLES = Object.keys(STYLES);
export const ALLOWED_THEMES = Object.keys(THEMES);
export const ALLOWED_DIRECTIONS = ['left-to-right', 'top-to-bottom', 'loop'];

const MAX_PANELS = 64;
const MAX_NODES = 256;
const MAX_EDGES = 512;
const MAX_ANNOTATIONS = 128;
const MAX_PALETTE_KEYS = 32;
const MAX_OBJECT_DEPTH = 16;

const FORBIDDEN_PROTO_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const ALLOWED_EDGE_ROUTES = new Set(['straight', 'ortho', 'rounded-ortho', 'elbow', 'bezier', 'diagonal']);
const ALLOWED_EDGE_PORTS = new Set(['left', 'right', 'top', 'bottom', 'auto']);
const ALLOWED_LABEL_STYLES = new Set(['plain', 'inline', 'pill', 'none']);

const ACADEMIC_BENCHMARK_ALLOWLIST = new Set([
  'imagenet_1k',
  'imagenet_21k',
  'resnet_18',
  'resnet_34',
  'resnet_50',
  'resnet_101',
  'resnet_152',
  'cifar_10',
  'cifar_100',
  'vit_s',
  'vit_b',
  'vit_l',
  'vit_h',
  'gpt_2',
  'gpt_3',
  'gpt_4',
  'clip_b',
  'clip_l',
  'llama_2',
  'llama_3',
  'bert_base',
  'bert_large',
  'swin_b',
  'swin_l',
  'vgg_16',
  'vgg_19',
  'ade_20k',
]);

/**
 * Patterns indicating raw code or unrendered LaTeX leaking into visible diagram labels.
 */
export const CODE_LEAK_PATTERNS = [
  { id: 'raw-latex-cmd', regex: /\\(?:mathcal|mathbb|mathbf|mathrm|operatorname|sum|prod|int|frac|sqrt|alpha|beta|gamma|delta|theta|sigma|lambda|perp|hat|tilde|cdot|times|in|forall|exists|text|begin|end|log|exp|sin|cos|nabla|partial|iff|wedge|vee|parallel|Leftrightarrow)\b/g, hint: 'Unrendered LaTeX command in label' },
  { id: 'raw-brace-subscript', regex: /[_^]\{[^}]+\}/g, hint: 'Raw underscore/caret braces (_{...} or ^{...}) exposed' },
  { id: 'raw-ascii-subscript', regex: /\b[A-Za-z][A-Za-z0-9]*_[A-Za-z0-9_]+\b/g, hint: 'Raw snake_case or ASCII subscript identifier (e.g. w_r or loss_total) exposed in label' },
  { id: 'raw-code-call', regex: /\b[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)+\s*\(/g, hint: 'Raw Python/code method call (e.g. torch.cat(), model.forward()) exposed in figure text' },
  { id: 'raw-exp-formula', regex: /\b(?:exp|log|softmax|sigmoid)\s*\([^)]*[_^][^)]*\)/g, hint: 'Raw code-style math function with ASCII subscript/superscript' },
];

export function detectCodeLeaksInText(text, fieldName = 'label') {
  const s = String(text ?? '');
  if (!s.trim()) return [];
  const findings = [];
  for (const pat of CODE_LEAK_PATTERNS) {
    const flags = pat.regex.flags.includes('g') ? pat.regex.flags : `${pat.regex.flags}g`;
    const re = new RegExp(pat.regex.source, flags);
    for (const m of s.matchAll(re)) {
      const matched = m[0];
      if (pat.id === 'raw-ascii-subscript' && ACADEMIC_BENCHMARK_ALLOWLIST.has(matched.toLowerCase())) {
        continue;
      }
      findings.push({
        rule: pat.id,
        field: fieldName,
        match: matched,
        hint: pat.hint,
      });
      if (findings.length >= 100) return findings;
    }
  }
  return findings;
}

function scanForbiddenProtoKeys(value, label, errors, depth = 0, seen = new WeakSet()) {
  if (!value || typeof value !== 'object') return;
  if (depth > MAX_OBJECT_DEPTH) {
    errors.push(`${label} exceeds maximum nesting depth (${MAX_OBJECT_DEPTH})`);
    return;
  }
  if (seen.has(value)) {
    errors.push(`${label} contains a circular object reference`);
    return;
  }
  seen.add(value);
  if (Array.isArray(value)) {
    const limit = Math.min(value.length, 600);
    for (let i = 0; i < limit; i += 1) {
      scanForbiddenProtoKeys(value[i], `${label}[${i}]`, errors, depth + 1, seen);
    }
  } else {
    for (const key of Object.getOwnPropertyNames(value)) {
      if (FORBIDDEN_PROTO_KEYS.has(key)) {
        errors.push(`${label}.${key} uses forbidden prototype-chain key "${key}"`);
        continue;
      }
      scanForbiddenProtoKeys(value[key], `${label}.${key}`, errors, depth + 1, seen);
    }
  }
  seen.delete(value);
}

const SAFE_COLOR_RE = /^(?:none|#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}))$/i;

function validateOptionalColor(val, label, errors) {
  if (val === undefined || val === null || val === '') return;
  if (typeof val !== 'string' || !SAFE_COLOR_RE.test(val.trim())) {
    errors.push(`${label} must be a valid hex color (#RGB / #RRGGBB) or "none" (got: ${String(val).slice(0, 40)})`);
  }
}

function validateOptionalFinite(val, label, errors, { min = -1e6, max = 1e6 } = {}) {
  if (val === undefined) return;
  if (!isFiniteNumber(val) || val < min || val > max) {
    errors.push(`${label} must be a finite number in [${min}, ${max}]`);
  }
}

function validatePointList(pts, label, errors) {
  if (!Array.isArray(pts) || pts.length === 0) return false;
  for (let i = 0; i < pts.length; i += 1) {
    const pt = pts[i];
    if (!Array.isArray(pt) || pt.length < 2 || !isFiniteNumber(pt[0]) || !isFiniteNumber(pt[1])) {
      errors.push(`${label}[${i}] must be a finite [x, y] coordinate pair`);
      return false;
    }
  }
  return true;
}

/**
 * Validate diagram.spec.json against the FigForge semantic schema.
 * Rejects null/string/NaN/Infinity coordinates, dangling edges, unsafe image URIs, and duplicate IDs.
 */
export function validateSpec(rawSpec) {
  const errors = [];
  const warnings = [];

  if (!rawSpec || typeof rawSpec !== 'object' || Array.isArray(rawSpec)) {
    return { ok: false, errors: ['Spec root must be a JSON object'], warnings, normalized: null };
  }

  scanForbiddenProtoKeys(rawSpec, 'spec', errors);

  const title = String(rawSpec.title || '').trim();
  if (!title) errors.push('Missing required field: "title"');

  const thesis = String(rawSpec.thesis || '').trim();
  if (!thesis) {
    warnings.push('Missing "thesis" (one-sentence takeaway the reader must grasp in 3 seconds)');
  }

  const direction = rawSpec.direction || 'left-to-right';
  if (!ALLOWED_DIRECTIONS.includes(direction)) {
    errors.push(`Invalid "direction": ${direction}. Allowed: ${ALLOWED_DIRECTIONS.join(', ')}`);
  }

  const theme = rawSpec.theme || 'academic-blue-coral';
  if (!ALLOWED_THEMES.includes(theme)) {
    errors.push(`Invalid "theme": ${theme}. Allowed: ${ALLOWED_THEMES.join(', ')}`);
  }

  const style = rawSpec.style || 'venue-clean';
  if (!ALLOWED_STYLES.includes(style)) {
    errors.push(`Invalid "style": ${style}. Allowed: ${ALLOWED_STYLES.join(', ')}`);
  }

  // Venue preset validation (resolved before canvas so printWidthMm can inherit venue default)
  const validVenues = new Set(Object.keys(VENUES));
  let venue = null;
  if (rawSpec.venue !== undefined && rawSpec.venue !== null && rawSpec.venue !== '') {
    const v = String(rawSpec.venue).trim().toLowerCase();
    if (!validVenues.has(v)) {
      errors.push(`Unknown venue "${rawSpec.venue}". Valid: ${[...validVenues].join(', ')}`);
    } else {
      venue = v;
    }
  }

  const defaultPrintWidthMm = venue && Object.hasOwn(VENUES, venue)
    ? VENUES[venue].defaultPrintWidthMm
    : 183;

  const canvas = rawSpec.canvas && typeof rawSpec.canvas === 'object' ? rawSpec.canvas : {};
  const width = canvas.width === undefined ? 1080 : canvas.width;
  const height = canvas.height === undefined ? 560 : canvas.height;
  const printWidthMm = canvas.printWidthMm === undefined ? defaultPrintWidthMm : canvas.printWidthMm;
  const margin = canvas.margin === undefined ? 18 : canvas.margin;

  if (!isFiniteNumber(width) || width < 320 || width > 4000) {
    errors.push(`Invalid canvas.width: ${canvas.width} (expected finite number 320..4000 pt)`);
  }
  if (!isFiniteNumber(height) || height < 180 || height > 3000) {
    errors.push(`Invalid canvas.height: ${canvas.height} (expected finite number 180..3000 pt)`);
  }
  if (!isFiniteNumber(printWidthMm) || printWidthMm < 40 || printWidthMm > 500) {
    errors.push(`Invalid canvas.printWidthMm: ${canvas.printWidthMm} (expected finite number 40..500 mm)`);
  }
  if (!isFiniteNumber(margin) || margin < 0 || margin > 200) {
    errors.push(`Invalid canvas.margin: ${canvas.margin} (expected finite number 0..200 pt)`);
  }

  // Palette ledger check
  const palette = rawSpec.palette && typeof rawSpec.palette === 'object' && !Array.isArray(rawSpec.palette)
    ? rawSpec.palette
    : {};
  const paletteEntries = Object.entries(palette);
  if (paletteEntries.length > MAX_PALETTE_KEYS) {
    errors.push(`Too many palette keys: ${paletteEntries.length} (max ${MAX_PALETTE_KEYS})`);
  }
  const chromaticRoles = [];
  for (const [role, entry] of paletteEntries.slice(0, MAX_PALETTE_KEYS)) {
    if (FORBIDDEN_PROTO_KEYS.has(role)) continue;
    const color = typeof entry === 'string' ? entry : (entry && typeof entry === 'object' ? entry.color : undefined);
    const meaning = entry && typeof entry === 'object' ? String(entry.meaning || '').trim() : '';
    if (typeof color !== 'string' || !/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(color.trim())) {
      errors.push(`Palette role "${role}" has invalid hex color: ${color}`);
      continue;
    }
    const normHex = normalizeHex(color);
    if (!isNeutralHex(normHex)) {
      chromaticRoles.push({ role, color: normHex, meaning });
      if (!meaning) {
        warnings.push(`Palette role "${role}" (${normHex}) has no "meaning" explanation`);
      }
    }
  }
  if (chromaticRoles.length > 3) {
    warnings.push(`Palette declares ${chromaticRoles.length} chromatic roles (>3); consider pruning to 2-3 semantic hues`);
  }

  // Panels
  const rawPanels = Array.isArray(rawSpec.panels) ? rawSpec.panels : [];
  if (rawPanels.length > MAX_PANELS) {
    errors.push(`Too many panels: ${rawPanels.length} (max ${MAX_PANELS})`);
  }
  const panels = rawPanels.slice(0, MAX_PANELS);
  const panelIds = new Set();
  for (let i = 0; i < panels.length; i += 1) {
    const p = panels[i];
    if (!p || typeof p !== 'object') {
      errors.push(`panels[${i}] must be an object`);
      continue;
    }
    const id = String(p.id || '').trim();
    if (!id) errors.push(`panels[${i}] missing "id"`);
    else if (panelIds.has(id)) errors.push(`Duplicate panel id: "${id}"`);
    else panelIds.add(id);

    for (const k of ['x', 'y', 'w', 'h']) {
      if (!isFiniteNumber(p[k])) errors.push(`panels[${i}] ("${id}") missing finite numeric "${k}"`);
    }
    if (isFiniteNumber(p.w) && p.w <= 0) errors.push(`panels[${i}] ("${id}") "w" must be > 0`);
    if (isFiniteNumber(p.h) && p.h <= 0) errors.push(`panels[${i}] ("${id}") "h" must be > 0`);
    validateOptionalColor(p.fill, `panels[${i}].fill`, errors);
    validateOptionalColor(p.borderColor, `panels[${i}].borderColor`, errors);
    validateOptionalColor(p.badgeBg, `panels[${i}].badgeBg`, errors);
    validateOptionalColor(p.labelColor, `panels[${i}].labelColor`, errors);
    validateOptionalFinite(p.rx, `panels[${i}].rx`, errors, { min: 0, max: 120 });
    validateOptionalFinite(p.fontSize, `panels[${i}].fontSize`, errors, { min: 4, max: 48 });
  }

  // Nodes
  const rawNodes = Array.isArray(rawSpec.nodes) ? rawSpec.nodes : [];
  if (rawNodes.length > MAX_NODES) {
    errors.push(`Too many nodes: ${rawNodes.length} (max ${MAX_NODES})`);
  }
  const nodes = rawNodes.slice(0, MAX_NODES);
  if (nodes.length === 0) {
    errors.push('Spec must contain at least one entry in "nodes"');
  }
  const nodeIds = new Set();
  for (let i = 0; i < nodes.length; i += 1) {
    const n = nodes[i];
    if (!n || typeof n !== 'object') {
      errors.push(`nodes[${i}] must be an object`);
      continue;
    }
    const id = String(n.id || '').trim();
    if (!id) errors.push(`nodes[${i}] missing "id"`);
    else if (nodeIds.has(id)) errors.push(`Duplicate node id: "${id}"`);
    else nodeIds.add(id);

    if (!n.kind || typeof n.kind !== 'string') {
      errors.push(`nodes[${i}] ("${id}") missing "kind"`);
    }
    for (const k of ['x', 'y', 'w', 'h']) {
      if (!isFiniteNumber(n[k])) errors.push(`nodes[${i}] ("${id}") missing finite numeric "${k}"`);
    }
    if (isFiniteNumber(n.w) && n.w <= 0) errors.push(`nodes[${i}] ("${id}") must have positive w`);
    if (isFiniteNumber(n.h) && n.h <= 0) errors.push(`nodes[${i}] ("${id}") must have positive h`);

    if (n.kind === 'image-slot' && n.props && n.props.src !== undefined && n.props.src !== null && n.props.src !== '') {
      try {
        assertSafeImageSrc(n.props.src, `nodes[${i}].props.src`);
      } catch (err) {
        errors.push(err.message);
      }
    }
    if (n.props && typeof n.props === 'object') {
      validateOptionalColor(n.props.borderColor, `nodes[${i}].props.borderColor`, errors);
      validateOptionalColor(n.props.sublabelColor, `nodes[${i}].props.sublabelColor`, errors);
      validateOptionalColor(n.props.color, `nodes[${i}].props.color`, errors);
      validateOptionalFinite(n.props.rx, `nodes[${i}].props.rx`, errors, { min: 0, max: 120 });
      validateOptionalFinite(n.props.fontSize, `nodes[${i}].props.fontSize`, errors, { min: 4, max: 48 });
      if (n.props.patchGrid !== undefined) {
        if (
          !Array.isArray(n.props.patchGrid)
          || n.props.patchGrid.length !== 2
          || !isFiniteNumber(n.props.patchGrid[0])
          || !isFiniteNumber(n.props.patchGrid[1])
          || n.props.patchGrid[0] < 1
          || n.props.patchGrid[1] < 1
          || n.props.patchGrid[0] > 32
          || n.props.patchGrid[1] > 32
        ) {
          errors.push(`nodes[${i}].props.patchGrid must be a [cols, rows] finite pair in 1..32`);
        }
      }
      for (const runsKey of ['labelRuns', 'sublabelRuns']) {
        if (n.props[runsKey] !== undefined) {
          if (!Array.isArray(n.props[runsKey])) {
            errors.push(`nodes[${i}].props.${runsKey} must be an array`);
          } else {
            for (let ri = 0; ri < n.props[runsKey].length; ri += 1) {
              const r = n.props[runsKey][ri];
              if (!r || typeof r !== 'object' || typeof r.text !== 'string') {
                errors.push(`nodes[${i}].props.${runsKey}[${ri}] must be an object with string "text"`);
              }
            }
          }
        }
      }
    }
  }

  // Edges
  const rawEdges = Array.isArray(rawSpec.edges) ? rawSpec.edges : [];
  if (rawEdges.length > MAX_EDGES) {
    errors.push(`Too many edges: ${rawEdges.length} (max ${MAX_EDGES})`);
  }
  const edges = rawEdges.slice(0, MAX_EDGES);
  const edgeIds = new Set();
  for (let i = 0; i < edges.length; i += 1) {
    const e = edges[i];
    if (!e || typeof e !== 'object') {
      errors.push(`edges[${i}] must be an object`);
      continue;
    }
    if (e.id !== undefined) {
      const eid = String(e.id).trim();
      if (!eid) errors.push(`edges[${i}] has empty "id"`);
      else if (edgeIds.has(eid)) errors.push(`Duplicate edge id: "${eid}"`);
      else edgeIds.add(eid);
    }
    if (e.route !== undefined && (typeof e.route !== 'string' || !ALLOWED_EDGE_ROUTES.has(e.route))) {
      errors.push(`edges[${i}] has invalid route "${e.route}". Allowed: ${[...ALLOWED_EDGE_ROUTES].join(', ')}`);
    }
    if (e.fromPort !== undefined && (typeof e.fromPort !== 'string' || !ALLOWED_EDGE_PORTS.has(e.fromPort))) {
      errors.push(`edges[${i}] has invalid fromPort "${e.fromPort}". Allowed: ${[...ALLOWED_EDGE_PORTS].join(', ')}`);
    }
    if (e.toPort !== undefined && (typeof e.toPort !== 'string' || !ALLOWED_EDGE_PORTS.has(e.toPort))) {
      errors.push(`edges[${i}] has invalid toPort "${e.toPort}". Allowed: ${[...ALLOWED_EDGE_PORTS].join(', ')}`);
    }
    if (e.labelStyle !== undefined && (typeof e.labelStyle !== 'string' || !ALLOWED_LABEL_STYLES.has(e.labelStyle))) {
      errors.push(`edges[${i}] has invalid labelStyle "${e.labelStyle}". Allowed: ${[...ALLOWED_LABEL_STYLES].join(', ')}`);
    }
    if (e.strokeWidth !== undefined && (!isFiniteNumber(e.strokeWidth) || e.strokeWidth <= 0 || e.strokeWidth > 12)) {
      errors.push(`edges[${i}] has invalid strokeWidth: ${e.strokeWidth}`);
    }
    validateOptionalColor(e.labelBg, `edges[${i}].labelBg`, errors);
    validateOptionalFinite(e.cornerRadius, `edges[${i}].cornerRadius`, errors, { min: 0, max: 80 });
    validateOptionalFinite(e.fromOffset, `edges[${i}].fromOffset`, errors, { min: -500, max: 500 });
    validateOptionalFinite(e.toOffset, `edges[${i}].toOffset`, errors, { min: -500, max: 500 });
    validateOptionalFinite(e.labelFontSize, `edges[${i}].labelFontSize`, errors, { min: 4, max: 32 });
    validateOptionalFinite(e.labelDx, `edges[${i}].labelDx`, errors, { min: -500, max: 500 });
    validateOptionalFinite(e.labelDy, `edges[${i}].labelDy`, errors, { min: -500, max: 500 });
    validateOptionalFinite(e.busX, `edges[${i}].busX`, errors, { min: -4000, max: 8000 });
    validateOptionalFinite(e.busY, `edges[${i}].busY`, errors, { min: -4000, max: 8000 });

    const hasPoints = Array.isArray(e.points);
    const hasWaypoints = Array.isArray(e.waypoints) && e.waypoints.length > 0;
    if (hasPoints) {
      if (e.points.length < 2) {
        errors.push(`edges[${i}].points must contain at least 2 [x, y] pairs`);
      } else {
        validatePointList(e.points, `edges[${i}].points`, errors);
      }
      if (e.from && !nodeIds.has(e.from)) errors.push(`edges[${i}] references unknown "from" node "${e.from}"`);
      if (e.to && !nodeIds.has(e.to)) errors.push(`edges[${i}] references unknown "to" node "${e.to}"`);
    } else {
      if (!e.from || !e.to) {
        errors.push(`edges[${i}] must specify both "from" and "to" (or explicit "points" with >=2 coordinates)`);
      } else {
        if (!nodeIds.has(e.from)) errors.push(`edges[${i}] references unknown "from" node "${e.from}"`);
        if (!nodeIds.has(e.to)) errors.push(`edges[${i}] references unknown "to" node "${e.to}"`);
        if (e.from === e.to && !hasWaypoints) {
          errors.push(`edges[${i}] cannot be a self-loop on "${e.from}" without explicit "waypoints" or "points"`);
        }
      }
    }
    if (e.waypoints !== undefined) {
      validatePointList(e.waypoints, `edges[${i}].waypoints`, errors);
    }
  }

  // Annotations
  const rawAnnotations = Array.isArray(rawSpec.annotations) ? rawSpec.annotations : [];
  if (rawAnnotations.length > MAX_ANNOTATIONS) {
    errors.push(`Too many annotations: ${rawAnnotations.length} (max ${MAX_ANNOTATIONS})`);
  }
  const annotations = rawAnnotations.slice(0, MAX_ANNOTATIONS);
  for (let i = 0; i < annotations.length; i += 1) {
    const ann = annotations[i];
    if (!ann || typeof ann !== 'object') {
      errors.push(`annotations[${i}] must be an object`);
      continue;
    }
    if (!isFiniteNumber(ann.x) || !isFiniteNumber(ann.y)) {
      errors.push(`annotations[${i}] must have finite numeric x and y`);
    }
    if (ann.fontSize !== undefined && (!isFiniteNumber(ann.fontSize) || ann.fontSize <= 0)) {
      errors.push(`annotations[${i}] has invalid fontSize`);
    }
  }

  // Legend validation
  validateOptionalFinite(rawSpec.legendX, 'legendX', errors, { min: 0, max: 4000 });
  validateOptionalFinite(rawSpec.legendY, 'legendY', errors, { min: 0, max: 3000 });
  validateOptionalFinite(rawSpec.legendGap, 'legendGap', errors, { min: 4, max: 80 });
  const legendItems = [];
  if (rawSpec.legend !== undefined && rawSpec.legend !== null) {
    if (!Array.isArray(rawSpec.legend)) {
      errors.push('legend must be an array');
    } else {
      if (rawSpec.legend.length > MAX_PALETTE_KEYS) {
        errors.push(`Too many legend items: ${rawSpec.legend.length} (max ${MAX_PALETTE_KEYS})`);
      }
      for (let i = 0; i < Math.min(rawSpec.legend.length, MAX_PALETTE_KEYS); i += 1) {
        const item = rawSpec.legend[i];
        if (!item || typeof item !== 'object' || Array.isArray(item)) {
          errors.push(`legend[${i}] must be a non-null object`);
          continue;
        }
        if (item.color !== undefined && (typeof item.color !== 'string' || !/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(item.color.trim()))) {
          errors.push(`legend[${i}].color has invalid hex color`);
        }
        legendItems.push(item);
      }
    }
  }

  // Footer formula validation
  let normalizedFooterFormula = null;
  if (rawSpec.footerFormula !== undefined && rawSpec.footerFormula !== null) {
    if (typeof rawSpec.footerFormula === 'string') {
      if (!rawSpec.footerFormula.trim()) {
        errors.push('footerFormula string must be non-empty');
      } else {
        normalizedFooterFormula = rawSpec.footerFormula;
      }
    } else if (typeof rawSpec.footerFormula === 'object' && !Array.isArray(rawSpec.footerFormula)) {
      const ff = rawSpec.footerFormula;
      if (typeof ff.tex !== 'string' || !ff.tex.trim()) {
        errors.push('footerFormula.tex must be a non-empty string');
      }
      for (const k of ['x', 'y', 'w', 'h', 'fontSize']) {
        if (ff[k] !== undefined && !isFiniteNumber(ff[k])) {
          errors.push(`footerFormula.${k} must be a finite number`);
        }
      }
      for (const k of ['w', 'h', 'fontSize']) {
        if (ff[k] !== undefined && isFiniteNumber(ff[k]) && ff[k] <= 0) {
          errors.push(`footerFormula.${k} must be > 0`);
        }
      }
      normalizedFooterFormula = ff;
    } else {
      errors.push('footerFormula must be a string or an object with a non-empty tex string');
    }
  }

  const normalized = {
    schemaVersion: String(rawSpec.schemaVersion || '1.0'),
    id: String(rawSpec.id || title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'figure'),
    title,
    subtitle: String(rawSpec.subtitle || '').trim(),
    thesis,
    direction,
    theme,
    style,
    venue,
    legendX: rawSpec.legendX,
    legendY: rawSpec.legendY,
    legendGap: rawSpec.legendGap,
    canvas: {
      width: isFiniteNumber(width) ? width : 1080,
      height: isFiniteNumber(height) ? height : 560,
      printWidthMm: isFiniteNumber(printWidthMm) ? printWidthMm : defaultPrintWidthMm,
      margin: isFiniteNumber(margin) ? margin : 18,
    },
    palette,
    panels,
    nodes,
    edges,
    legend: legendItems,
    annotations,
    footerFormula: normalizedFooterFormula,
  };

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    normalized,
  };
}

import { THEMES, STYLES } from './themes.mjs';
import { assertSafeImageSrc, isFiniteNumber, isNeutralHex, normalizeHex } from './util.mjs';

export const ALLOWED_STYLES = Object.keys(STYLES);
export const ALLOWED_THEMES = Object.keys(THEMES);
export const ALLOWED_DIRECTIONS = ['left-to-right', 'top-to-bottom', 'loop'];

/**
 * Patterns indicating raw code or unrendered LaTeX leaking into visible diagram labels.
 */
export const CODE_LEAK_PATTERNS = [
  { id: 'raw-latex-cmd', regex: /\\(?:mathcal|mathbb|mathbf|mathrm|operatorname|sum|prod|int|frac|sqrt|alpha|beta|gamma|delta|theta|sigma|lambda|perp|hat|tilde|cdot|times|in|forall|exists|text|begin|end|log|exp|sin|cos|nabla|partial|iff|wedge|vee|parallel|Leftrightarrow)\b/, hint: 'Unrendered LaTeX command in label' },
  { id: 'raw-brace-subscript', regex: /[_^]\{[^}]+\}/, hint: 'Raw underscore/caret braces (_{...} or ^{...}) exposed' },
  { id: 'raw-ascii-subscript', regex: /\b[A-Za-z][A-Za-z0-9]{0,12}_[A-Za-z0-9_]{1,16}\b/, hint: 'Raw snake_case or ASCII subscript identifier (e.g. w_r or loss_total) exposed in label' },
  { id: 'raw-code-call', regex: /\b[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)+\s*\(/, hint: 'Raw Python/code method call (e.g. torch.cat(), model.forward()) exposed in figure text' },
  { id: 'raw-exp-formula', regex: /\b(?:exp|log|softmax|sigmoid)\s*\([^)]*[_^][^)]*\)/, hint: 'Raw code-style math function with ASCII subscript/superscript' },
];

export function detectCodeLeaksInText(text, fieldName = 'label') {
  const s = String(text ?? '');
  if (!s.trim()) return [];
  const findings = [];
  for (const pat of CODE_LEAK_PATTERNS) {
    const m = pat.regex.exec(s);
    if (m) {
      findings.push({
        rule: pat.id,
        field: fieldName,
        match: m[0],
        hint: pat.hint,
      });
    }
  }
  return findings;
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

  const canvas = rawSpec.canvas && typeof rawSpec.canvas === 'object' ? rawSpec.canvas : {};
  const width = canvas.width === undefined ? 1080 : canvas.width;
  const height = canvas.height === undefined ? 560 : canvas.height;
  const printWidthMm = canvas.printWidthMm === undefined ? 183 : canvas.printWidthMm;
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
  const palette = rawSpec.palette && typeof rawSpec.palette === 'object' ? rawSpec.palette : {};
  const chromaticRoles = [];
  for (const [role, entry] of Object.entries(palette)) {
    const color = typeof entry === 'string' ? entry : entry?.color;
    const meaning = typeof entry === 'object' ? String(entry?.meaning || '').trim() : '';
    if (!color || !/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(color.trim())) {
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
  const panels = Array.isArray(rawSpec.panels) ? rawSpec.panels : [];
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
  const nodes = Array.isArray(rawSpec.nodes) ? rawSpec.nodes : [];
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
  const edges = Array.isArray(rawSpec.edges) ? rawSpec.edges : [];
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
      }
    }
    if (e.waypoints !== undefined) {
      validatePointList(e.waypoints, `edges[${i}].waypoints`, errors);
    }
  }

  // Annotations
  const annotations = Array.isArray(rawSpec.annotations) ? rawSpec.annotations : [];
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

  // Venue preset validation
  const validVenues = new Set(['cvpr', 'nature', 'systems', 'theory']);
  let venue = null;
  if (rawSpec.venue !== undefined && rawSpec.venue !== null && rawSpec.venue !== '') {
    const v = String(rawSpec.venue).trim().toLowerCase();
    if (!validVenues.has(v)) {
      errors.push(`Unknown venue "${rawSpec.venue}". Valid: cvpr, nature, systems, theory`);
    } else {
      venue = v;
    }
  }

  // Legend placement validation
  validateOptionalFinite(rawSpec.legendX, 'legendX', errors, { min: 0, max: 4000 });
  validateOptionalFinite(rawSpec.legendY, 'legendY', errors, { min: 0, max: 3000 });
  validateOptionalFinite(rawSpec.legendGap, 'legendGap', errors, { min: 4, max: 80 });

  // Footer formula validation
  if (rawSpec.footerFormula && typeof rawSpec.footerFormula === 'object') {
    const ff = rawSpec.footerFormula;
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
      printWidthMm: isFiniteNumber(printWidthMm) ? printWidthMm : 183,
      margin: isFiniteNumber(margin) ? margin : 18,
    },
    palette,
    panels,
    nodes,
    edges,
    legend: Array.isArray(rawSpec.legend) ? rawSpec.legend : [],
    annotations,
    footerFormula: rawSpec.footerFormula || null,
  };

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    normalized,
  };
}

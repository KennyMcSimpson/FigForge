import fs from 'node:fs';
import path from 'node:path';
import { compileScene } from '../core/layout.mjs';
import { CODE_LEAK_PATTERNS, detectCodeLeaksInText } from '../core/spec.mjs';
import { exportSvg } from '../exporters/svg.mjs';
import { readZipEntries } from '../exporters/zip.mjs';
import { runSquintTest } from './squint.mjs';
import { decodeXmlEntities, hexToHsl, isNeutralHex, normalizeHex, rgbToHex, round2 } from '../core/util.mjs';

const MAX_AUDIT_FILE_BYTES = 16 * 1024 * 1024;

const MATH_VERB_KINDS = new Set([
  'vector-projection',
  'low-rank-factor',
  'latent-contrast',
  'distribution-shift',
  'fourier-transform',
  'gradient-flow',
  'loss-landscape',
  'graph-message',
]);

const BOX_LIKE_KINDS = new Set(['plain-box', 'layer-bar']);

function clusterChromaticHues(hexList) {
  const items = [];
  const seen = new Set();
  for (const raw of hexList) {
    if (!raw || raw === 'none') continue;
    const h = normalizeHex(raw, '');
    if (!h || isNeutralHex(h) || seen.has(h)) continue;
    seen.add(h);
    const { h: hue } = hexToHsl(h);
    items.push({ hex: h, hue });
  }
  items.sort((a, b) => (a.hue - b.hue) || a.hex.localeCompare(b.hex));

  const buckets = [];
  for (const it of items) {
    let matched = false;
    for (const b of buckets) {
      const diff = Math.min(Math.abs(it.hue - b.center), 360 - Math.abs(it.hue - b.center));
      if (diff <= 28) {
        b.colors.add(it.hex);
        matched = true;
        break;
      }
    }
    if (!matched) {
      buckets.push({ center: round2(it.hue), colors: new Set([it.hex]) });
    }
  }
  return buckets.map((b) => ({ hueDeg: b.center, samples: [...b.colors].sort().slice(0, 4) }));
}

function stripSvgNonVisibleDefs(svgText) {
  let s = String(svgText ?? '');
  let prev;
  let guard = 0;
  do {
    prev = s;
    s = s.replace(/<(defs|clipPath|mask)\b[\s\S]*?<\/\1\s*>/gi, '');
    s = s.replace(/<(?:defs|clipPath|mask)\b[^>]*\/\s*>/gi, '');
    guard += 1;
  } while (s !== prev && guard < 6);
  return s;
}

function findAllCodeLeaks(text, location) {
  const s = String(text ?? '');
  if (!s.trim()) return [];
  const direct = detectCodeLeaksInText(s, location);
  const ruleCounts = new Map();
  for (const f of direct) {
    ruleCounts.set(f.rule, (ruleCounts.get(f.rule) || 0) + 1);
  }
  if ([...ruleCounts.values()].some((c) => c > 1) || CODE_LEAK_PATTERNS.some((p) => p.regex.flags.includes('g'))) {
    return direct;
  }
  const expanded = [];
  for (const pat of CODE_LEAK_PATTERNS) {
    const flags = pat.regex.flags.includes('g') ? pat.regex.flags : `${pat.regex.flags}g`;
    const gRe = new RegExp(pat.regex.source, flags);
    for (const m of s.matchAll(gRe)) {
      const hit = detectCodeLeaksInText(m[0], location).find((d) => d.rule === pat.id);
      if (hit) {
        expanded.push({ ...hit, match: m[0] });
      }
    }
  }
  return expanded;
}

function extractCssAndAttrColors(svgText) {
  const colors = [];
  // Hex colors in attributes or inline CSS / <style> blocks
  for (const m of svgText.matchAll(/(?:fill|stroke)\s*(?:=\s*["']|:\s*)(#[0-9a-fA-F]{3,6})\b/gi)) {
    colors.push(m[1]);
  }
  // rgb(r, g, b) colors
  for (const m of svgText.matchAll(/(?:fill|stroke)\s*(?:=\s*["']|:\s*)rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)/gi)) {
    colors.push(rgbToHex(Number(m[1]), Number(m[2]), Number(m[3])));
  }
  return colors;
}

function countSvgRectLikePaths(svgText) {
  let count = 0;
  for (const m of svgText.matchAll(/<path\b[^>]*\bd=["']([^"']+)["']/gi)) {
    const d = m[1];
    // Closed orthogonal/4-edge rectangle paths (M ... L/H/V ... Z with 3-5 straight edges and no curves)
    if (!/[CcSsQqTtAa]/.test(d) && /[Zz]\s*$/.test(d.trim())) {
      const segs = d.match(/[LlHhVv]/g) || [];
      if (segs.length >= 3 && segs.length <= 5) count += 1;
    }
  }
  return count;
}

function overlapArea(a, b) {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w);
  const y2 = Math.min(a.y + a.h, b.y + b.h);
  if (x2 <= x1 || y2 <= y1) return 0;
  return (x2 - x1) * (y2 - y1);
}

function checkPanelNestingDepth(panels) {
  let maxDepth = 0;
  const heavyPanels = panels.filter((p) => p.style === 'subtle-band' || p.style === 'dashed-zone');
  for (const inner of heavyPanels) {
    let depth = 1;
    for (const outer of heavyPanels) {
      if (outer.id === inner.id) continue;
      const ib = inner.box;
      const ob = outer.box;
      if (ib.x >= ob.x - 2 && ib.y >= ob.y - 2 && ib.x + ib.w <= ob.x + ob.w + 2 && ib.y + ib.h <= ob.y + ob.h + 2) {
        depth += 1;
      }
    }
    if (depth > maxDepth) maxDepth = depth;
  }
  // Also catch pathological >=3 nested soft-zones or systems-lanes (while keeping 1-level trays legal)
  const softZones = panels.filter((p) => p.style === 'soft-zone' || p.style === 'systems-lane');
  for (const inner of softZones) {
    let depth = 1;
    for (const outer of softZones) {
      if (outer.id === inner.id) continue;
      const ib = inner.box;
      const ob = outer.box;
      if (ib.x >= ob.x - 2 && ib.y >= ob.y - 2 && ib.x + ib.w <= ob.x + ob.w + 2 && ib.y + ib.h <= ob.y + ob.h + 2) {
        depth += 1;
      }
    }
    if (depth >= 3 && depth > maxDepth) maxDepth = depth;
  }
  return maxDepth;
}

/**
 * Audit a FigForge diagram.spec.json (semantic + geometric + optional real 3-second squint test).
 * Strict consistency rule: ANY check with status === 'FAIL' forces overall verdict === 'FAIL'.
 */
export function auditSpec(rawSpec, options = {}) {
  const scene = options.scene || compileScene(rawSpec);
  const checks = [];
  const actions = [];
  let totalPenalty = 0;

  // 1. BOX_ITIS: Detect plain-box & layer-bar box-itis overuse + heavy panel nesting
  const totalNodes = scene.nodes.length;
  const plainBoxes = scene.nodes.filter((n) => n.isPlainBox);
  const boxLikeNodes = scene.nodes.filter((n) => BOX_LIKE_KINDS.has(n.kind));
  const plainRatio = totalNodes > 0 ? plainBoxes.length / totalNodes : 0;
  const boxLikeRatio = totalNodes > 0 ? boxLikeNodes.length / totalNodes : 0;
  const maxNesting = checkPanelNestingDepth(scene.panels);
  const layerTextBoxes = boxLikeNodes.filter((n) => /\b(block|layer|b\d+|conv\d+|stage\s*\d+)\b/i.test(n.label));
  const enforcePlainRatio = totalNodes >= 4;

  let boxStatus = 'PASS';
  let boxPenalty = 0;
  const boxDetails = [];
  if (plainBoxes.length >= 8 || (enforcePlainRatio && plainRatio > 0.45) || (boxLikeNodes.length >= 10 && boxLikeRatio > 0.5)) {
    boxStatus = 'FAIL';
    boxPenalty = 28;
    boxDetails.push(`${boxLikeNodes.length}/${totalNodes} (${Math.round(boxLikeRatio * 100)}%) nodes are plain/capsule text boxes (box-itis).`);
    actions.push('Replace plain text boxes with domain primitives (iso-stack, tensor-3d, token-strip, trapezoid, eeg-traces, vector-projection).');
  } else if (enforcePlainRatio && plainBoxes.length > 0 && plainRatio > 0.22) {
    boxStatus = 'WARN';
    boxPenalty = 10;
    boxDetails.push(`${plainBoxes.length}/${totalNodes} nodes are plain boxes; ask "what does it look like?" for each.`);
    actions.push('Convert remaining plain boxes into visual primitives.');
  }
  if (layerTextBoxes.length >= 2) {
    boxStatus = 'FAIL';
    boxPenalty = Math.max(boxPenalty, 20);
    boxDetails.push(`${layerTextBoxes.length} network layer stacks are written as text boxes instead of 3D slabs.`);
    actions.push('Replace sequential layer boxes (e.g., B1..B12) with an "iso-stack" 3D slab primitive.');
  }
  if (maxNesting >= 2) {
    boxStatus = maxNesting >= 3 ? 'FAIL' : (boxStatus === 'FAIL' ? 'FAIL' : 'WARN');
    boxPenalty += maxNesting >= 3 ? 16 : 7;
    boxDetails.push(`Heavy panel nesting depth is ${maxNesting}; use whitespace and "header-rule" hairlines instead.`);
    actions.push('Switch nested panel boxes to "style": "header-rule" so hierarchy breathes on white canvas.');
  }
  if (boxDetails.length === 0) {
    boxDetails.push(`Clean box-free architecture: ${plainBoxes.length}/${totalNodes} plain boxes, panel nesting depth ${maxNesting}.`);
  }
  totalPenalty += boxPenalty;
  checks.push({
    id: 'BOX_ITIS',
    name: 'Box-Free Visual Primitives',
    status: boxStatus,
    penalty: boxPenalty,
    metrics: {
      totalNodes,
      plainBoxCount: plainBoxes.length,
      boxLikeCount: boxLikeNodes.length,
      plainRatio: round2(plainRatio),
      maxNesting,
    },
    details: boxDetails,
  });

  // 2. VISUAL_VERBS: Ensure stacked formulas are accompanied by real (non-degenerate) visual verb diagrams
  const formulaBlocks = scene.nodes.filter((n) => n.kind === 'formula-block');
  const totalStackedEqs = formulaBlocks.reduce((acc, n) => acc + n.commands.filter((c) => c.type === 'math').length, 0);
  const verbNodes = scene.nodes.filter((n) => MATH_VERB_KINDS.has(n.kind) && n.box.w * n.box.h >= 400);

  let verbStatus = 'PASS';
  let verbPenalty = 0;
  const verbDetails = [];
  if (totalStackedEqs >= 4 && verbNodes.length === 0) {
    verbStatus = 'FAIL';
    verbPenalty = 18;
    verbDetails.push(`${totalStackedEqs} stacked equations with 0 visible math-verb diagrams (forces reader to mentally simulate math).`);
    actions.push('Circle the verb inside your core equations and add a visual math primitive (e.g. vector-projection, low-rank-factor, latent-contrast, distribution-shift).');
  } else if (totalStackedEqs >= 3 && verbNodes.length === 0) {
    verbStatus = 'WARN';
    verbPenalty = 8;
    verbDetails.push(`${totalStackedEqs} equations present without a companion geometric verb illustration.`);
  } else {
    verbDetails.push(`${verbNodes.length} visual math-verb primitive(s) paired with ${totalStackedEqs} typeset equation(s).`);
  }
  totalPenalty += verbPenalty;
  checks.push({
    id: 'VISUAL_VERBS',
    name: 'Visualized Mathematical Verbs',
    status: verbStatus,
    penalty: verbPenalty,
    metrics: { stackedEquations: totalStackedEqs, mathVerbPrimitives: verbNodes.length },
    details: verbDetails,
  });

  // 3. SEMANTIC_PALETTE: Color restraint & mandatory semantic meaning
  const usedColors = [];
  const collectColors = (cmds) => {
    for (const c of cmds) {
      if (c.fill && c.fill !== 'none') usedColors.push(c.fill);
      if (c.stroke && c.stroke !== 'none') usedColors.push(c.stroke);
    }
  };
  for (const p of scene.panels) collectColors(p.commands);
  for (const n of scene.nodes) collectColors(n.commands);
  for (const e of scene.edges) usedColors.push(e.stroke);
  const hueClusters = clusterChromaticHues(usedColors);

  const missingMeanings = [];
  for (const [role, entry] of Object.entries(scene.theme.paletteRegistry)) {
    if (!isNeutralHex(entry.color) && !entry.meaning) {
      missingMeanings.push(`${role} (${entry.color})`);
    }
  }

  let palStatus = 'PASS';
  let palPenalty = 0;
  const palDetails = [];
  if (hueClusters.length > 4) {
    palStatus = 'FAIL';
    palPenalty = 22;
    palDetails.push(`${hueClusters.length} distinct chromatic hue families detected (limit: 2-3 semantic hues).`);
    actions.push('Prune palette to 2-3 semantic hues (e.g., cool blue = global, warm coral = local, neutral gray = frozen).');
  } else if (hueClusters.length === 4) {
    palStatus = 'WARN';
    palPenalty = 7;
    palDetails.push('4 chromatic hue families detected; verify every single hue carries an explicit semantic role.');
  }
  if (missingMeanings.length > 0) {
    if (palStatus === 'PASS') palStatus = 'WARN';
    palPenalty += 5;
    palDetails.push(`Palette roles missing semantic "meaning": ${missingMeanings.join(', ')}.`);
    actions.push('Document a concise "meaning" string for every chromatic role in spec.palette.');
  }
  if (palDetails.length === 0) {
    palDetails.push(`Disciplined palette: ${hueClusters.length} chromatic hue cluster(s), every declared color justified.`);
  }
  totalPenalty += palPenalty;
  checks.push({
    id: 'SEMANTIC_PALETTE',
    name: 'Semantic Color Restraint',
    status: palStatus,
    penalty: palPenalty,
    metrics: { hueFamilyCount: hueClusters.length, hueFamilies: hueClusters, missingMeanings },
    details: palDetails,
  });

  // 4. ZERO_CODE_LEAK: Scan ALL visible text across metadata, panels, nodes, Scene IR text commands, edges, legend, annotations
  const leaks = [];
  const checkText = (txt, location) => {
    const found = findAllCodeLeaks(decodeXmlEntities(txt), location);
    for (const f of found) {
      leaks.push({ ...f, location });
    }
  };
  checkText(scene.spec.title, 'spec.title');
  checkText(scene.spec.subtitle, 'spec.subtitle');
  checkText(scene.spec.thesis, 'spec.thesis');
  for (const p of scene.spec.panels) {
    checkText(p.label, `panel:${p.id}.label`);
    checkText(p.sublabel, `panel:${p.id}.sublabel`);
    checkText(p.badge, `panel:${p.id}.badge`);
  }
  for (const n of scene.spec.nodes) {
    checkText(n.title, `node:${n.id}.title`);
    if (n.kind !== 'formula-block') {
      checkText(n.label, `node:${n.id}.label`);
      checkText(n.sublabel, `node:${n.id}.sublabel`);
    }
    if (n.props && typeof n.props === 'object') {
      for (const propKey of ['meta', 'dimText', 'verdictText', 'innerLabel', 'metricLabel', 'groupLabel']) {
        if (typeof n.props[propKey] === 'string') {
          checkText(n.props[propKey], `node:${n.id}.props.${propKey}`);
        }
      }
      if (Array.isArray(n.props.tools)) {
        for (const t of n.props.tools) checkText(t, `node:${n.id}.props.tools`);
      }
      for (const runsKey of ['labelRuns', 'sublabelRuns']) {
        if (Array.isArray(n.props[runsKey])) {
          const validRuns = n.props[runsKey].filter((r) => r && typeof r === 'object');
          const joined = validRuns.map((r) => String(r.text ?? '')).join('');
          checkText(joined, `node:${n.id}.props.${runsKey}`);
        }
      }
    }
  }
  // Also scan rendered Scene IR text commands directly (both text & concatenated runs) so no primitive-level prose can slip past
  for (const n of scene.nodes) {
    for (const cmd of n.commands) {
      if (cmd.type === 'text') {
        checkText(cmd.text, `rendered:${n.id}`);
        if (Array.isArray(cmd.runs) && cmd.runs.length > 0) {
          const joinedRuns = cmd.runs
            .filter((r) => r && typeof r === 'object')
            .map((r) => String(r.text ?? ''))
            .join('');
          if (joinedRuns && joinedRuns !== String(cmd.text || '')) {
            checkText(joinedRuns, `rendered:${n.id}.runs`);
          }
        }
      }
    }
  }
  for (const e of scene.spec.edges) {
    checkText(e.label, `edge:${e.id || `${e.from}->${e.to}`}.label`);
  }
  for (let i = 0; i < scene.spec.legend.length; i += 1) {
    checkText(scene.spec.legend[i]?.label, `legend[${i}].label`);
  }
  for (let i = 0; i < scene.spec.annotations.length; i += 1) {
    checkText(scene.spec.annotations[i].text, `annotations[${i}].text`);
  }

  const leakStatus = leaks.length > 0 ? 'FAIL' : 'PASS';
  const leakPenalty = leaks.length > 0 ? Math.min(30, leaks.length * 10) : 0;
  if (leaks.length > 0) {
    actions.push(`Fix ${leaks.length} leaked code/LaTeX identifier(s) in prose labels (use formula-block or proper Unicode symbols instead of underscores/braces).`);
  }
  totalPenalty += leakPenalty;
  checks.push({
    id: 'ZERO_CODE_LEAK',
    name: 'Typeset Formulas / Zero Code Leak',
    status: leakStatus,
    penalty: leakPenalty,
    metrics: { leakCount: leaks.length, leaks: leaks.slice(0, 12) },
    details: leaks.length > 0
      ? leaks.slice(0, 6).map((l) => `${l.location}: "${l.match}" (${l.hint})`)
      : ['Zero raw underscores, braces, LaTeX commands, or code API calls leaked in labels.'],
  });

  // 5. PRINT_GEOMETRY: Node overlap, out-of-bounds, and real printed font size at target column width
  const overlaps = [];
  for (let i = 0; i < scene.nodes.length; i += 1) {
    for (let j = i + 1; j < scene.nodes.length; j += 1) {
      const a = scene.nodes[i];
      const b = scene.nodes[j];
      const area = overlapArea(a.box, b.box);
      const minArea = Math.min(a.box.w * a.box.h, b.box.w * b.box.h);
      if (minArea > 0 && area / minArea > 0.14) {
        overlaps.push({ a: a.id, b: b.id, ratio: round2(area / minArea) });
      }
    }
  }
  const outOfBounds = [];
  for (const n of scene.nodes) {
    if (n.box.x < 0 || n.box.y < 0 || n.box.x + n.box.w > scene.canvas.width + 1 || n.box.y + n.box.h > scene.canvas.height + 1) {
      outOfBounds.push(n.id);
    }
  }

  const printWidthPt = (scene.canvas.printWidthMm || 183) / 0.352778;
  const printScale = printWidthPt / scene.canvas.width;
  let minRawFont = Infinity;
  let minSubRawFont = Infinity;
  const scanFonts = (cmds) => {
    for (const c of cmds || []) {
      if ((c.type === 'text' || c.type === 'math') && Number.isFinite(c.fontSize)) {
        if (c.fontSize < minRawFont) minRawFont = c.fontSize;
        if (Array.isArray(c.runs) && c.runs.some((r) => r && typeof r === 'object' && (r.sub || r.sup))) {
          const subSize = c.fontSize * 0.72;
          if (subSize < minSubRawFont) minSubRawFont = subSize;
        }
      }
    }
  };
  for (const p of scene.panels) scanFonts(p.commands);
  for (const n of scene.nodes) scanFonts(n.commands);
  for (const e of scene.edges) {
    if (e.label) {
      const efs = Number.isFinite(e.labelPill?.fontSize) ? e.labelPill.fontSize : 8.8;
      if (efs < minRawFont) minRawFont = efs;
    }
  }
  scanFonts(scene.footerCommands);
  scanFonts(scene.legendCommands);
  scanFonts(scene.annotationCommands);
  const minPrintedPt = Number.isFinite(minRawFont) ? round2(minRawFont * printScale) : 8.0;
  const minSubPrintedPt = Number.isFinite(minSubRawFont) ? round2(minSubRawFont * printScale) : null;

  let geoStatus = 'PASS';
  let geoPenalty = 0;
  const geoDetails = [];
  if (overlaps.length > 0) {
    geoStatus = 'FAIL';
    geoPenalty += Math.min(20, overlaps.length * 8);
    geoDetails.push(`${overlaps.length} node overlap(s): ${overlaps.slice(0, 4).map((o) => `${o.a}↔${o.b} (${Math.round(o.ratio * 100)}%)`).join(', ')}.`);
    actions.push('Separate overlapping node bounding boxes to restore clean reading channels.');
  }
  if (outOfBounds.length > 0) {
    geoStatus = 'FAIL';
    geoPenalty += 12;
    geoDetails.push(`Out-of-bounds node(s): ${outOfBounds.join(', ')}.`);
    actions.push('Expand canvas dimensions or pull out-of-bounds nodes inside margins.');
  }
  if (minPrintedPt < 4.0) {
    if (geoStatus === 'PASS') geoStatus = 'WARN';
    geoPenalty += 8;
    geoDetails.push(`Smallest printed text scales to ${minPrintedPt} pt at ${scene.canvas.printWidthMm} mm width (aim for >= 4.5-5.0 pt).`);
    actions.push('Increase small sublabel font sizes or tighten canvas aspect ratio for crisp column print legibility.');
  }
  if (minSubPrintedPt !== null && minSubPrintedPt < 2.8) {
    if (geoStatus === 'PASS') geoStatus = 'WARN';
    geoPenalty += 5;
    geoDetails.push(`Smallest printed sub/superscript scales to ${minSubPrintedPt} pt (0.72x run) at ${scene.canvas.printWidthMm} mm width.`);
    actions.push('Increase font size of expressions containing subscripts/superscripts so 0.72x glyphs stay legible in print.');
  }
  if (geoDetails.length === 0) {
    geoDetails.push(`Zero overlaps, all nodes in bounds, minimum printed size ${minPrintedPt} pt at ${scene.canvas.printWidthMm} mm.`);
  }
  totalPenalty += geoPenalty;
  checks.push({
    id: 'PRINT_GEOMETRY',
    name: 'Geometry, Bounds & Print Legibility',
    status: geoStatus,
    penalty: geoPenalty,
    metrics: { overlapCount: overlaps.length, outOfBounds, minPrintedPt, minSubPrintedPt, printWidthMm: scene.canvas.printWidthMm },
    details: geoDetails,
  });

  // 6. SQUINT_SPINE: True 3-second Gaussian squint test
  let squintResult = null;
  if (!options.skipRasterSquint) {
    if (options.pngPath && fs.existsSync(options.pngPath)) {
      squintResult = runSquintTest({
        pngPath: options.pngPath,
        widthPt: scene.canvas.width,
        heightPt: scene.canvas.height,
        comparisonPath: options.squintComparisonPath,
      });
    } else {
      const svgStr = options.svgContent || exportSvg(scene, { disablePythonMath: options.disablePythonMath });
      squintResult = runSquintTest({
        svgContent: svgStr,
        widthPt: scene.canvas.width,
        heightPt: scene.canvas.height,
        comparisonPath: options.squintComparisonPath,
      });
    }
  }

  let squintStatus = 'PASS';
  let squintPenalty = 0;
  let squintMetrics = {};
  const squintDetails = [];

  if (squintResult && squintResult.ok) {
    squintStatus = squintResult.verdict;
    squintPenalty = squintStatus === 'FAIL' ? 20 : squintStatus === 'WARN' ? 8 : 0;
    squintMetrics = squintResult;
    if (squintResult.notes && squintResult.notes.length > 0) {
      squintDetails.push(...squintResult.notes);
      actions.push('Run the 3-second squint fix: reduce busy clusters and strengthen the single primary directional spine.');
    } else {
      squintDetails.push(`Real 3-second Gaussian squint PASS (${squintResult.score}/100): ${squintResult.salientBlobs} focal cluster(s), ${Math.round(squintResult.whitespaceRatio * 100)}% clean whitespace, ${squintResult.activeHueBands} active hue band(s).`);
    }
  } else {
    const canvasArea = scene.canvas.width * scene.canvas.height;
    const occupied = scene.nodes.reduce((acc, n) => acc + n.box.w * n.box.h, 0);
    const estWhitespace = round2(Math.max(0, 1 - occupied / Math.max(canvasArea, 1)));
    const connectedIds = new Set();
    for (const e of scene.edges) {
      if (e.from) connectedIds.add(e.from);
      if (e.to) connectedIds.add(e.to);
    }
    const connectivity = totalNodes > 0 ? round2(connectedIds.size / totalNodes) : 0;
    if (estWhitespace < 0.25) {
      squintStatus = 'WARN';
      squintPenalty = 8;
      squintDetails.push(`Geometric estimate: dense layout (${Math.round(estWhitespace * 100)}% free area).`);
    } else {
      squintDetails.push(`Geometric estimate (raster squint skipped/unavailable): ${Math.round(estWhitespace * 100)}% free canvas, ${Math.round(connectivity * 100)}% spine connectivity.`);
    }
    squintMetrics = { mode: 'geometric-estimate', estimatedWhitespace: estWhitespace, spineConnectivity: connectivity };
  }
  totalPenalty += squintPenalty;
  checks.push({
    id: 'SQUINT_SPINE',
    name: '3-Second Squint Test & Spine Clarity',
    status: squintStatus,
    penalty: squintPenalty,
    metrics: squintMetrics,
    details: squintDetails,
  });

  const score = Math.max(0, Math.min(100, Math.round(100 - totalPenalty)));
  const anyCheckFail = checks.some((c) => c.status === 'FAIL');
  const hardFail = anyCheckFail;
  const verdict = anyCheckFail || score < 65 ? 'FAIL' : score < 82 ? 'WARN' : 'PASS';

  return {
    ok: true,
    inputType: 'figforge-spec',
    title: scene.spec.title,
    score,
    verdict,
    hardFail,
    checklist: {
      squintMainSpineVisible: squintStatus === 'PASS',
      boxesReplacedWithVisuals: boxStatus === 'PASS',
      formulaVerbsVisualized: verbStatus === 'PASS',
      everyColorJustified: palStatus === 'PASS',
      formulasTypesetZeroCode: leakStatus === 'PASS',
    },
    checks,
    actions,
    warnings: scene.warnings,
  };
}

/**
 * Audit an external SVG, PPTX, VSDX, or PNG file with the Red-Pen De-AI Auditor.
 */
export function auditExternalFile(filePath, options = {}) {
  const abs = path.resolve(filePath);
  const ext = path.extname(abs).toLowerCase();
  if (!fs.existsSync(abs)) {
    throw new Error(`Audit target not found: ${abs}`);
  }
  const stat = fs.statSync(abs);
  if (!stat.isFile()) {
    throw new Error(`Audit target is not a regular file: ${abs}`);
  }
  if (stat.size > MAX_AUDIT_FILE_BYTES) {
    throw new Error(`Audit target exceeds ${MAX_AUDIT_FILE_BYTES / (1024 * 1024)} MiB limit (${stat.size} bytes): ${abs}`);
  }

  if (ext === '.json') {
    const raw = fs.readFileSync(abs, 'utf8');
    const spec = JSON.parse(raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw);
    return auditSpec(spec, options);
  }

  if (ext === '.png' || ext === '.jpg' || ext === '.jpeg') {
    const sq = runSquintTest({ pngPath: abs, comparisonPath: options.squintComparisonPath });
    if (!sq.ok) {
      throw new Error(`Raster squint audit unavailable: ${sq.reason}`);
    }
    return {
      ok: true,
      inputType: 'raster-image',
      file: abs,
      score: sq.score,
      verdict: sq.verdict,
      hardFail: sq.verdict === 'FAIL',
      checks: [
        {
          id: 'SQUINT_SPINE',
          name: '3-Second Squint Test & Color Field Analysis',
          status: sq.verdict,
          metrics: sq,
          details: sq.notes.length ? sq.notes : [`Passed 3-second squint (${sq.score}/100, ${sq.salientBlobs} blobs, ${Math.round(sq.whitespaceRatio * 100)}% whitespace).`],
        },
      ],
      actions: sq.notes.length ? sq.notes : ['Image passes raster squint and chromatic restraint checks.'],
    };
  }

  let texts = [];
  let hexColors = [];
  let rectCount = 0;
  let totalShapeCount = 0;
  let svgRaw = null;
  let vbW = 1080;
  let vbH = 560;

  if (ext === '.svg') {
    svgRaw = fs.readFileSync(abs, 'utf8');
    const vbMatch = /viewBox=["']([\d.\s-]+)["']/.exec(svgRaw);
    if (vbMatch) {
      const parts = vbMatch[1].trim().split(/\s+/).map(Number);
      if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
        vbW = parts[2];
        vbH = parts[3];
      }
    }
    texts = [...svgRaw.matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/gi)]
      .map((m) => decodeXmlEntities(m[1].replace(/<[^>]+>/g, '')).trim())
      .filter(Boolean);
    hexColors = extractCssAndAttrColors(svgRaw);
    const visibleSvg = stripSvgNonVisibleDefs(svgRaw);
    const rawRects = (visibleSvg.match(/<rect\b/gi) || []).length;
    const pathRects = countSvgRectLikePaths(visibleSvg);
    rectCount = rawRects + pathRects;
    totalShapeCount = rawRects + (visibleSvg.match(/<(?:path|polygon|polyline|ellipse|circle|line)\b/gi) || []).length;
  } else if (ext === '.pptx') {
    const entries = readZipEntries(fs.readFileSync(abs));
    for (const [name, buf] of entries.entries()) {
      if (/^ppt\/slides\/slide\d+\.xml$/.test(name)) {
        const xml = buf.toString('utf8');
        // Concatenate runs per <a:p> paragraph so split runs cannot evade leak detection
        for (const pm of xml.matchAll(/<a:p\b[^>]*>([\s\S]*?)<\/a:p>/g)) {
          const joined = [...pm[1].matchAll(/<a:t\b[^>]*>([\s\S]*?)<\/a:t>/g)]
            .map((tm) => decodeXmlEntities(tm[1]))
            .join('')
            .trim();
          if (joined) texts.push(joined);
        }
        hexColors.push(...[...xml.matchAll(/<a:srgbClr val="([0-9A-Fa-f]{6})"/g)].map((m) => `#${m[1]}`));
        for (const spm of xml.matchAll(/<p:sp\b[\s\S]*?<\/p:sp>/g)) {
          const spXml = spm[0];
          if (/txBox="1"/.test(spXml)) continue; // Exclude pure text boxes from rectangle box count
          totalShapeCount += 1;
          if (/prst="(?:rect|roundRect)"/.test(spXml)) rectCount += 1;
        }
      }
    }
  } else if (ext === '.vsdx') {
    const entries = readZipEntries(fs.readFileSync(abs));
    for (const [name, buf] of entries.entries()) {
      if (/^visio\/pages\/page\d+\.xml$/.test(name)) {
        const xml = buf.toString('utf8');
        texts.push(
          ...[...xml.matchAll(/<Text>([\s\S]*?)<\/Text>/g)]
            .map((m) => decodeXmlEntities(m[1].replace(/<[^>]+>/g, '')).trim())
            .filter(Boolean),
        );
        hexColors.push(...[...xml.matchAll(/N="(?:FillForegnd|LineColor)"[^>]*V="(#[0-9A-Fa-f]{6})"/g)].map((m) => m[1]));
        for (const sm of xml.matchAll(/<Shape\b[^>]*>[\s\S]*?<\/Shape>/g)) {
          const sh = sm[0];
          if (/_anchor"/.test(sh) || /_text"/.test(sh) || /_math"/.test(sh)) continue;
          totalShapeCount += 1;
          // Precise suffix match (avoids false positives on IDs containing "correct" or "direction")
          if (/_rect"/.test(sh) || (/FillPattern" V="1"/.test(sh) && /Row T="LineTo" IX="5"/.test(sh) && !/Row T="LineTo" IX="6"/.test(sh))) {
            rectCount += 1;
          }
        }
      }
    }
  } else {
    throw new Error(`Unsupported audit file format "${ext}". Supported: .json, .svg, .pptx, .vsdx, .png, .jpg`);
  }

  const leaks = [];
  for (let i = 0; i < texts.length; i += 1) {
    for (const f of findAllCodeLeaks(texts[i], `text[${i}]`)) {
      leaks.push(f);
    }
  }
  const hueClusters = clusterChromaticHues(hexColors);
  const boxRatio = totalShapeCount > 0 ? rectCount / totalShapeCount : 0;

  let penalty = 0;
  const checks = [];
  const actions = [];

  if (leaks.length > 0) {
    penalty += Math.min(30, leaks.length * 10);
    actions.push(`Fix ${leaks.length} leaked ASCII/LaTeX code snippet(s) inside diagram text.`);
  }
  checks.push({
    id: 'ZERO_CODE_LEAK',
    name: 'Typeset Formulas / Zero Code Leak',
    status: leaks.length > 0 ? 'FAIL' : 'PASS',
    metrics: { leakCount: leaks.length, sampleLeaks: leaks.slice(0, 8) },
    details: leaks.length > 0 ? leaks.slice(0, 5).map((l) => `"${l.match}" (${l.hint})`) : ['No raw code or LaTeX syntax leaked in visible text.'],
  });

  const palStatus = hueClusters.length > 4 ? 'FAIL' : hueClusters.length === 4 ? 'WARN' : 'PASS';
  if (palStatus === 'FAIL') {
    penalty += 22;
    actions.push(`Found ${hueClusters.length} competing chromatic hue bands; prune to 2-3 semantic colors.`);
  } else if (palStatus === 'WARN') {
    penalty += 7;
  }
  checks.push({
    id: 'SEMANTIC_PALETTE',
    name: 'Semantic Color Restraint',
    status: palStatus,
    metrics: { hueFamilyCount: hueClusters.length, hueFamilies: hueClusters },
    details: [`Detected ${hueClusters.length} chromatic hue cluster(s) across ${hexColors.length} styled element(s).`],
  });

  const boxStatus = rectCount >= 30 && boxRatio > 0.6 ? 'FAIL' : rectCount >= 18 && boxRatio > 0.55 ? 'WARN' : 'PASS';
  if (boxStatus === 'FAIL') {
    penalty += 24;
    actions.push(`High rectangle saturation (${rectCount} rectangles, ${Math.round(boxRatio * 100)}% of primitives); replace boxes with domain visuals.`);
  } else if (boxStatus === 'WARN') {
    penalty += 10;
  }
  checks.push({
    id: 'BOX_ITIS',
    name: 'Box-Free Visual Density',
    status: boxStatus,
    metrics: { rectCount, totalShapeCount, rectRatio: round2(boxRatio) },
    details: [`${rectCount} rectangle(s) out of ${totalShapeCount} geometric primitive(s) (${Math.round(boxRatio * 100)}%).`],
  });

  if (svgRaw && !options.skipRasterSquint) {
    const sq = runSquintTest({
      svgContent: svgRaw,
      widthPt: vbW,
      heightPt: vbH,
      comparisonPath: options.squintComparisonPath,
    });
    if (sq.ok) {
      if (sq.verdict === 'FAIL') penalty += 20;
      else if (sq.verdict === 'WARN') penalty += 8;
      checks.push({
        id: 'SQUINT_SPINE',
        name: '3-Second Squint Test',
        status: sq.verdict,
        metrics: sq,
        details: sq.notes.length ? sq.notes : [`Passed 3-second squint (${sq.score}/100, ${sq.salientBlobs} blobs).`],
      });
    }
  }

  const score = Math.max(0, Math.min(100, Math.round(100 - penalty)));
  const anyCheckFail = checks.some((c) => c.status === 'FAIL');
  return {
    ok: true,
    inputType: ext.slice(1),
    file: abs,
    score,
    verdict: anyCheckFail || score < 65 ? 'FAIL' : score < 82 ? 'WARN' : 'PASS',
    hardFail: anyCheckFail,
    checks,
    actions,
  };
}

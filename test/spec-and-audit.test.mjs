import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { auditSpec, auditExternalFile, validateSpec } from '../src/index.mjs';
import { writeFileAtomic } from '../src/core/util.mjs';

function makeMinimalCleanSpec() {
  return {
    title: 'Clean Minimal Architecture',
    thesis: 'Input tokens flow through frozen/adapted layers into an orthogonal projection.',
    direction: 'left-to-right',
    theme: 'academic-blue-coral',
    style: 'venue-clean',
    canvas: { width: 920, height: 420, printWidthMm: 183 },
    palette: {
      primary: { color: '#2B5B84', meaning: 'Global encoder pathway' },
      secondary: { color: '#C94A38', meaning: 'Orthogonal residual branch' },
    },
    panels: [
      { id: 'p1', label: 'Encoder & Fusion', x: 20, y: 16, w: 880, h: 360, style: 'header-rule', role: 'primary' },
    ],
    nodes: [
      { id: 'n1', kind: 'iso-stack', role: 'primary', label: 'Backbone', x: 40, y: 80, w: 220, h: 150, props: { groups: [{ count: 3, role: 'frozen' }, { count: 4, role: 'primary' }] } },
      { id: 'n2', kind: 'trapezoid', role: 'primary', label: 'Pool', x: 320, y: 110, w: 100, h: 90 },
      { id: 'n3', kind: 'vector-projection', role: 'secondary', label: 'Orthogonal Residual', x: 480, y: 60, w: 240, h: 180 },
      { id: 'n4', kind: 'formula-block', role: 'secondary', x: 480, y: 260, w: 240, h: 80, props: { equations: ['r_{\\perp} = r - (r^{\\top}\\hat{g})\\hat{g}'] } },
    ],
    edges: [
      { id: 'e1', from: 'n1', to: 'n2', kind: 'main', role: 'primary' },
      { id: 'e2', from: 'n2', to: 'n3', kind: 'main', role: 'primary' },
    ],
  };
}

test('clean diagram spec passes validateSpec and Red-Pen audit', () => {
  const spec = makeMinimalCleanSpec();
  const val = validateSpec(spec);
  assert.equal(val.ok, true);
  assert.equal(val.errors.length, 0);

  const report = auditSpec(spec, { skipRasterSquint: true, disablePythonMath: true });
  assert.equal(report.verdict, 'PASS');
  assert.equal(report.hardFail, false);
  assert.ok(report.score >= 85, `Expected score >= 85, got ${report.score}`);
});

test('negative control: box-itis (12 plain boxes + sequential layer boxes + nested panels) MUST FAIL', () => {
  const nodes = [];
  for (let i = 0; i < 12; i += 1) {
    nodes.push({
      id: `b${i}`,
      kind: 'plain-box',
      role: 'primary',
      label: i < 4 ? `Block ${i + 1}` : `Module ${i}`,
      x: 30 + (i % 4) * 200,
      y: 60 + Math.floor(i / 4) * 100,
      w: 150,
      h: 60,
    });
  }
  const spec = {
    title: 'Box-itis Anti-Pattern',
    canvas: { width: 920, height: 420 },
    panels: [
      { id: 'outer', label: 'Outer', x: 10, y: 10, w: 900, h: 400, style: 'subtle-band' },
      { id: 'mid', label: 'Middle', x: 20, y: 30, w: 860, h: 360, style: 'subtle-band' },
      { id: 'inner', label: 'Inner', x: 25, y: 45, w: 840, h: 320, style: 'dashed-zone' },
    ],
    nodes,
    edges: [],
  };
  const report = auditSpec(spec, { skipRasterSquint: true, disablePythonMath: true });
  const boxCheck = report.checks.find((c) => c.id === 'BOX_ITIS');
  assert.equal(boxCheck.status, 'FAIL');
  assert.equal(report.verdict, 'FAIL');
  assert.equal(report.hardFail, true);
});

test('negative control: leaked raw code/LaTeX identifiers in labels MUST FAIL ZERO_CODE_LEAK', () => {
  const spec = makeMinimalCleanSpec();
  spec.nodes[1].label = 'w_r = exp(a_r) / Sigma_{j}';
  spec.nodes[0].sublabel = 'torch.cat(x, dim=1) with \\mathcal{L}';
  const report = auditSpec(spec, { skipRasterSquint: true, disablePythonMath: true });
  const leakCheck = report.checks.find((c) => c.id === 'ZERO_CODE_LEAK');
  assert.equal(leakCheck.status, 'FAIL');
  assert.ok(leakCheck.metrics.leakCount >= 3);
  assert.equal(report.verdict, 'FAIL');
  assert.equal(report.hardFail, true);
});

test('negative control: 6 competing rainbow colors MUST FAIL SEMANTIC_PALETTE', () => {
  const spec = makeMinimalCleanSpec();
  spec.palette = {
    c1: { color: '#EF4444', meaning: '' },
    c2: { color: '#F59E0B', meaning: '' },
    c3: { color: '#10B981', meaning: '' },
    c4: { color: '#06B6D4', meaning: '' },
    c5: { color: '#3B82F6', meaning: '' },
    c6: { color: '#A855F7', meaning: '' },
  };
  spec.nodes = [
    { id: 'n1', kind: 'tensor-3d', role: 'c1', label: 'A', x: 40, y: 80, w: 100, h: 90 },
    { id: 'n2', kind: 'tensor-3d', role: 'c2', label: 'B', x: 180, y: 80, w: 100, h: 90 },
    { id: 'n3', kind: 'tensor-3d', role: 'c3', label: 'C', x: 320, y: 80, w: 100, h: 90 },
    { id: 'n4', kind: 'tensor-3d', role: 'c4', label: 'D', x: 460, y: 80, w: 100, h: 90 },
    { id: 'n5', kind: 'tensor-3d', role: 'c5', label: 'E', x: 600, y: 80, w: 100, h: 90 },
    { id: 'n6', kind: 'tensor-3d', role: 'c6', label: 'F', x: 740, y: 80, w: 100, h: 90 },
  ];
  spec.edges = [];
  const report = auditSpec(spec, { skipRasterSquint: true, disablePythonMath: true });
  const palCheck = report.checks.find((c) => c.id === 'SEMANTIC_PALETTE');
  assert.equal(palCheck.status, 'FAIL');
  assert.ok(palCheck.metrics.hueFamilyCount >= 5);
  assert.equal(report.verdict, 'FAIL');
});

test('negative control: wall of 5 equations without visual math verb MUST FAIL VISUAL_VERBS', () => {
  const spec = makeMinimalCleanSpec();
  spec.nodes = [
    { id: 'n1', kind: 'iso-stack', role: 'primary', label: 'Encoder', x: 40, y: 80, w: 200, h: 140 },
    {
      id: 'n2',
      kind: 'formula-block',
      x: 300,
      y: 60,
      w: 360,
      h: 220,
      props: {
        equations: ['a = b + c', 'd = e + f', 'g = h + i', 'j = k + l', 'm = n + o'],
      },
    },
  ];
  spec.edges = [{ id: 'e1', from: 'n1', to: 'n2' }];
  const report = auditSpec(spec, { skipRasterSquint: true, disablePythonMath: true });
  const verbCheck = report.checks.find((c) => c.id === 'VISUAL_VERBS');
  assert.equal(verbCheck.status, 'FAIL');
});

test('negative control: overlapping and out-of-bounds nodes MUST FAIL PRINT_GEOMETRY', () => {
  const spec = makeMinimalCleanSpec();
  spec.nodes[1].x = spec.nodes[0].x + 10;
  spec.nodes[1].y = spec.nodes[0].y + 10;
  spec.nodes[2].x = 850; // extends past 920 width
  const report = auditSpec(spec, { skipRasterSquint: true, disablePythonMath: true });
  const geoCheck = report.checks.find((c) => c.id === 'PRINT_GEOMETRY');
  assert.equal(geoCheck.status, 'FAIL');
  assert.ok(geoCheck.metrics.overlapCount >= 1);
  assert.ok(geoCheck.metrics.outOfBounds.includes('n3'));
});

test('external SVG audit catches 35 boxes and leaked code in third-party SVG', () => {
  const tmpDir = path.join(process.env.TEMP || process.env.TMP || os.tmpdir(), 'figforge-test-ext');
  const badSvgPath = path.join(tmpDir, 'bad-ai-diagram.svg');
  const rects = Array.from({ length: 35 }, (_, i) => `<rect x="${(i % 7) * 90}" y="${Math.floor(i / 7) * 60}" width="80" height="40" fill="#3B82F6"/>`).join('\n');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 700 400">${rects}<text x="20" y="30">w_r = exp(a_r) / Sigma_{j}</text></svg>`;
  writeFileAtomic(badSvgPath, svg);

  const report = auditExternalFile(badSvgPath, { skipRasterSquint: true });
  assert.equal(report.verdict, 'FAIL');
  assert.equal(report.checks.find((c) => c.id === 'ZERO_CODE_LEAK').status, 'FAIL');
  assert.equal(report.checks.find((c) => c.id === 'BOX_ITIS').status, 'FAIL');
});

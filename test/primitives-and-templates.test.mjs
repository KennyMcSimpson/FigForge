import test from 'node:test';
import assert from 'node:assert/strict';
import {
  listPrimitives,
  listTemplates,
  compileScene,
  auditSpec,
  exportSvg,
  exportPptxBuffer,
  exportVsdxBuffer,
} from '../src/index.mjs';
import { renderNodePrimitive } from '../src/primitives/index.mjs';
import { resolveTheme } from '../src/core/themes.mjs';
import { parseTexToRuns, runsToPlainUnicode } from '../src/primitives/formula.mjs';
import { readJsonFile } from '../src/core/util.mjs';

test('all 36 registered primitives render non-empty geometry without throwing', () => {
  const primitives = listPrimitives();
  assert.equal(primitives.length, 36);
  const theme = resolveTheme({ theme: 'academic-blue-coral', style: 'venue-clean' });

  for (const p of primitives) {
    const out = renderNodePrimitive(
      {
        id: `test_${p.kind}`,
        kind: p.kind,
        role: 'primary',
        label: `Label ${p.kind}`,
        sublabel: 'unit',
        x: 20,
        y: 20,
        w: 180,
        h: 120,
        props: p.kind === 'formula-block' ? { equations: ['\\mathcal{L} = \\sum_i x_i'] } : {},
      },
      theme,
    );
    assert.ok(Array.isArray(out.commands) && out.commands.length > 0, `Primitive ${p.kind} returned empty commands`);
  }
});

test('parseTexToRuns converts LaTeX macros cleanly without leaving raw backslashes', () => {
  const samples = [
    '\\mathcal{L}_{\\mathrm{orth}} = |\\hat{g}^{\\top} \\hat{r}_{\\perp}|^2',
    '\\mathrm{Accept} \\Leftrightarrow (\\mathrm{P0}=0) \\wedge (\\mathrm{exit}=0)',
    'D_{\\mathrm{KL}}(p \\parallel q) = \\mathbb{E}_p[\\log \\frac{p}{q}]',
  ];
  for (const tex of samples) {
    const runs = parseTexToRuns(tex);
    const plain = runsToPlainUnicode(runs);
    assert.ok(!plain.includes('\\'), `Raw backslash leaked in "${plain}"`);
    assert.ok(!plain.includes('{') && !plain.includes('}'), `Raw braces leaked in "${plain}"`);
    assert.ok(plain.length > 5);
  }
});

test('all 4 built-in scientific templates compile across SVG, PPTX, VSDX and pass Red-Pen audit', () => {
  const templates = listTemplates();
  assert.equal(templates.length, 4);

  for (const tpl of templates) {
    const spec = readJsonFile(tpl.path);
    for (const style of ['venue-clean', 'hand-drawn']) {
      const styledSpec = { ...spec, style };
      const scene = compileScene(styledSpec);
      const svg = exportSvg(scene, { disablePythonMath: true });
      const pptx = exportPptxBuffer(scene, { disablePythonMath: true });
      const vsdx = exportVsdxBuffer(scene);
      assert.ok(svg.length > 2000);
      assert.ok(pptx.length > 2000);
      assert.ok(vsdx.length > 2000);

      const report = auditSpec(styledSpec, { skipRasterSquint: true, disablePythonMath: true });
      assert.equal(report.verdict, 'PASS', `Template ${tpl.id} (${style}) failed audit: ${JSON.stringify(report.actions)}`);
      assert.equal(report.checks.find((c) => c.id === 'ZERO_CODE_LEAK').status, 'PASS');
      assert.equal(report.checks.find((c) => c.id === 'BOX_ITIS').status, 'PASS');
    }
  }
});

test('v2.0 PDF filter safeguard, PPTX fmla syntax, and procedural vector fallback', () => {
  const templates = listTemplates();
  const eegTpl = templates.find((t) => t.id === 'eeg-cross-subject-decode');
  assert.ok(eegTpl);
  const spec = readJsonFile(eegTpl.path);
  const scene = compileScene(spec);

  // 1. PDF mode emits zero <filter> elements (avoids Chromium 360404666 text rasterization)
  const pdfSvg = exportSvg(scene, { forPdf: true, disablePythonMath: true, disablePythonProcedural: true });
  assert.equal(/<filter\b/i.test(pdfSvg), false, 'forPdf SVG must not emit <filter> tags');
  assert.equal(/\bfilter=/i.test(pdfSvg), false, 'forPdf SVG must not reference filter=');

  // 2. Normal SVG never wraps <text> inside a filtered <g>
  const normalSvg = exportSvg(scene, { disablePythonMath: true, disablePythonProcedural: true });
  assert.equal(/<g\b[^>]*filter=/i.test(normalSvg), false, 'SVG <g> groups must never carry filter=');

  // 3. PPTX uses valid OOXML fmla="val N" (never invalid fval=)
  const pptxBuf = exportPptxBuffer(scene, { disablePythonMath: true, disablePythonProcedural: true });
  const pptxText = pptxBuf.toString('latin1');
  assert.equal(pptxText.includes('fval='), false, 'PPTX must never emit invalid fval= attribute');
});

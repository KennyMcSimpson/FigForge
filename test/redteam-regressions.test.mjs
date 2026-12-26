import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  auditSpec,
  auditExternalFile,
  buildDiagram,
  validateSpec,
  compileScene,
  exportSvg,
  exportPdf,
  exportPptxBuffer,
  exportVsdxBuffer,
  installPlugin,
} from '../src/index.mjs';
import {
  assertSafePath,
  assertSafeImageSrc,
  sanitizeSvgForRender,
  escXml,
  sanitizeBaseName,
  writeFileAtomic,
} from '../src/core/util.mjs';
import { buildZipBuffer, readZipEntries } from '../src/exporters/zip.mjs';
import { PLUGIN_ROOT, runPyHelper } from '../src/bridge/runtime.mjs';

const CLI_PATH = path.join(PLUGIN_ROOT, 'bin', 'figforge.mjs');
const TINY_PNG_DATA_URI = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a8X8AAAAASUVORK5CYII=';

test('P0-1: sanitizeSvgForRender strips scripts, foreignObject, on* handlers, and external links', () => {
  const malicious = `<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)">
    <script>document.querySelector('rect').setAttribute('fill','#FF0000');</script >
    <foreignObject><div>evil</div></foreignObject >
    <image href="javascript:alert(1)" xlink:href="file:///C:/Windows/win.ini"/>
    <image href="${TINY_PNG_DATA_URI}"/>
    <rect x="0" y="0" width="10" height="10" onclick = "evil()" fill="#FFFFFF"/>
  </svg>`;
  const clean = sanitizeSvgForRender(malicious);
  assert.ok(!/<script/i.test(clean));
  assert.ok(!/alert\(/i.test(clean));
  assert.ok(!/<foreignObject/i.test(clean));
  assert.ok(!/onload=/i.test(clean));
  assert.ok(!/onclick/i.test(clean));
  assert.ok(!/javascript:/i.test(clean));
  assert.ok(!/file:\/\//i.test(clean));
  assert.ok(clean.includes(TINY_PNG_DATA_URI), 'Safe base64 PNG data URI should remain intact');
});

test('P0-1: image-slot rejects unsafe protocols and embeds valid base64 PNG across SVG and PPTX', () => {
  for (const bad of ['javascript:alert(1)', 'file:///etc/passwd', 'https://evil.test/a.png', 'data:image/svg+xml;base64,PHN2Zz4=']) {
    assert.throws(() => assertSafeImageSrc(bad));
    const v = validateSpec({
      title: 'Unsafe Image Test',
      nodes: [{ id: 'img1', kind: 'image-slot', x: 20, y: 20, w: 80, h: 80, props: { src: bad } }],
      edges: [],
    });
    assert.equal(v.ok, false);
  }

  const goodSpec = {
    title: 'Safe Embedded Image Test',
    nodes: [{ id: 'img1', kind: 'image-slot', x: 20, y: 20, w: 80, h: 80, props: { src: TINY_PNG_DATA_URI } }],
    edges: [],
  };
  const scene = compileScene(goodSpec);
  const svg = exportSvg(scene, { disablePythonMath: true });
  assert.ok(svg.includes(TINY_PNG_DATA_URI));
  const pptxEntries = readZipEntries(exportPptxBuffer(scene, { disablePythonMath: true }));
  assert.ok(pptxEntries.has('ppt/media/img1.png'), 'PPTX must embed base64 PNG image rather than silently dropping it');
});

test('P0-2: installer blocks case-variant repo/home paths, .gemini root, and protected subtrees', () => {
  const srcSub = path.join(PLUGIN_ROOT, 'sub-bypass');
  assert.throws(() => installPlugin({ targetDir: srcSub, dryRun: true }), /Blocked unsafe install target/);

  const homeDir = os.homedir();
  assert.throws(() => installPlugin({ targetDir: homeDir, dryRun: true }), /Blocked unsafe install target/);

  if (process.platform === 'win32' || process.platform === 'darwin') {
    assert.throws(() => installPlugin({ targetDir: srcSub.toLowerCase(), dryRun: true }), /Blocked unsafe install target/);
    assert.throws(() => installPlugin({ targetDir: homeDir.toLowerCase(), dryRun: true }), /Blocked unsafe install target/);
  }

  const geminiRoot = path.join(os.homedir(), '.gemini');
  assert.throws(() => installPlugin({ targetDir: geminiRoot, dryRun: true }), /Blocked unsafe install target/);

  const tmpBase = process.env.TEMP || process.env.TMP || os.tmpdir();
  assert.throws(() => installPlugin({ targetDir: path.join(tmpBase, 'agents', 'figforge'), dryRun: true }), /protected directory segment/);
  assert.throws(() => installPlugin({ targetDir: path.join(tmpBase, 'archive', 'figforge'), dryRun: true }), /protected directory segment/);
  assert.throws(() => installPlugin({ targetDir: path.join(tmpBase, 'institutions', 'memory', 'figforge'), dryRun: true }), /institutions\/memory/);
});

test('P0-3: assertSafePath blocks Windows drive-relative, root-relative, slash device, trailing dot/space, UNC admin, and reserved names', () => {
  const blocked = [
    'E:relative-on-drive',
    '\\root-relative\\file.json',
    '//./COM1',
    '//?/C:/safe.json',
    '\\\\127.0.0.1\\c$\\Windows',
    '\\\\localhost\\admin$\\x',
    'C:\\tmp\\trailing-dot.',
    'C:\\tmp\\trailing-space ',
    'C:\\tmp\\CON',
    'C:\\tmp\\NUL.json',
    'C:\\tmp\\LPT1.svg',
  ];
  for (const p of blocked) {
    assert.throws(() => assertSafePath(p), `Expected assertSafePath to reject: ${p}`);
  }
});

test('P0-4 & P1-8: validateSpec rejects dangling edges, null/NaN/Infinity coords, duplicate edge IDs; iso-stack caps count; escXml strips control chars', () => {
  const vDangling = validateSpec({
    title: 'Dangling Edge',
    nodes: [{ id: 'a', kind: 'tensor-3d', x: 20, y: 20, w: 80, h: 80 }],
    edges: [{ from: 'a' }],
  });
  assert.equal(vDangling.ok, false);

  const vBadNums = validateSpec({
    title: 'Bad Coords',
    canvas: { width: 900, height: 400, printWidthMm: 'bad' },
    nodes: [{ id: 'a', kind: 'tensor-3d', x: null, y: '', w: 80, h: 80 }],
    edges: [{ id: 'e1', points: [[Number.NaN, 10], [Number.POSITIVE_INFINITY, 20]] }, { id: 'e1', points: [[0, 0], [10, 10]] }],
  });
  assert.equal(vBadNums.ok, false);
  assert.ok(vBadNums.errors.length >= 4);

  // iso-stack clamps excessive layer count to prevent OOM/hang
  const huge = compileScene({
    title: 'Clamped Stack',
    nodes: [{ id: 's', kind: 'iso-stack', x: 20, y: 20, w: 300, h: 120, props: { groups: [{ count: 5000, role: 'primary' }] } }],
    edges: [],
  });
  assert.ok(huge.nodes[0].commands.length < 200, `Expected clamped commands, got ${huge.nodes[0].commands.length}`);

  // XML control character stripping
  assert.equal(escXml('abc\x00\x07\x08<tag>&"'), 'abc&lt;tag&gt;&amp;&quot;');
});

test('P0-5 & P1-9: any individual FAIL forces verdict=FAIL + --strict exit 1; defeats layer-bar, metadata leak, tiny verb, SVG path-box, and VSDX substring traps', () => {
  // 1. Formula wall + degenerate 1x1 math verb MUST FAIL overall verdict
  const wallSpec = {
    title: 'Formula Wall Bypass',
    nodes: [
      { id: 'n1', kind: 'iso-stack', role: 'primary', label: 'Encoder', x: 30, y: 60, w: 180, h: 120 },
      { id: 'tiny', kind: 'vector-projection', role: 'secondary', x: 220, y: 60, w: 1, h: 1 },
      { id: 'f1', kind: 'formula-block', x: 260, y: 60, w: 320, h: 200, props: { equations: ['a=1', 'b=2', 'c=3', 'd=4', 'e=5'] } },
    ],
    edges: [{ from: 'n1', to: 'f1' }],
  };
  const rWall = auditSpec(wallSpec, { skipRasterSquint: true, disablePythonMath: true });
  assert.equal(rWall.checks.find((c) => c.id === 'VISUAL_VERBS').status, 'FAIL');
  assert.equal(rWall.verdict, 'FAIL');
  assert.equal(rWall.hardFail, true);

  // Verify CLI --strict exits 1 on this exact spec
  const tmpDir = path.join(process.env.TEMP || process.env.TMP || os.tmpdir(), 'figforge-rt-strict');
  const wallPath = path.join(tmpDir, 'wall.json');
  writeFileAtomic(wallPath, JSON.stringify(wallSpec));
  const cliStrict = spawnSync(process.execPath, [CLI_PATH, 'audit', wallPath, '--no-squint', '--strict', '--json'], {
    shell: false,
    encoding: 'utf8',
  });
  assert.equal(cliStrict.status, 1, 'CLI --strict must exit 1 whenever any check is FAIL');

  // 2. 12 layer-bar boxes mimicking Block 1..12 MUST FAIL BOX_ITIS
  const layerBarNodes = Array.from({ length: 12 }, (_, i) => ({
    id: `lb${i}`,
    kind: 'layer-bar',
    role: 'primary',
    label: `Block ${i + 1}`,
    x: 20 + (i % 4) * 200,
    y: 40 + Math.floor(i / 4) * 90,
    w: 150,
    h: 50,
  }));
  const rBars = auditSpec({ title: 'Layer Bar Bypass', nodes: layerBarNodes, edges: [] }, { skipRasterSquint: true, disablePythonMath: true });
  assert.equal(rBars.checks.find((c) => c.id === 'BOX_ITIS').status, 'FAIL');
  assert.equal(rBars.verdict, 'FAIL');

  // 3. Code leaks hidden in title, props.meta, legend, snake_case, and model.forward()
  const leakSpec = {
    title: 'Architecture with loss_total',
    nodes: [
      { id: 'a1', kind: 'agent-role', label: 'Runner', x: 40, y: 60, w: 200, h: 60, props: { meta: 'calls model.forward(x)' } },
    ],
    edges: [],
    legend: [{ role: 'primary', label: 'Uses L_contrast and \\nabla' }],
  };
  const rLeak = auditSpec(leakSpec, { skipRasterSquint: true, disablePythonMath: true });
  assert.equal(rLeak.checks.find((c) => c.id === 'ZERO_CODE_LEAK').status, 'FAIL');
  assert.ok(rLeak.checks.find((c) => c.id === 'ZERO_CODE_LEAK').metrics.leakCount >= 3);

  // 4. External SVG bypass: 35 <path> rects + inline style colors + XML entity &#95;
  const pathRects = Array.from({ length: 35 }, (_, i) => {
    const colors = ['#EF4444', '#F59E0B', '#10B981', '#06B6D4', '#3B82F6', '#A855F7'];
    return `<path d="M0 0 L40 0 L40 20 L0 20 Z" style="fill:${colors[i % 6]};"/>`;
  }).join('\n');
  const sneakySvgPath = path.join(tmpDir, 'sneaky.svg');
  writeFileAtomic(sneakySvgPath, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 400">${pathRects}<text x="10" y="20">loss&#95;total</text></svg>`);
  const rSneaky = auditExternalFile(sneakySvgPath, { skipRasterSquint: true });
  assert.equal(rSneaky.checks.find((c) => c.id === 'BOX_ITIS').status, 'FAIL');
  assert.equal(rSneaky.checks.find((c) => c.id === 'SEMANTIC_PALETTE').status, 'FAIL');
  assert.equal(rSneaky.checks.find((c) => c.id === 'ZERO_CODE_LEAK').status, 'FAIL');
  assert.equal(rSneaky.verdict, 'FAIL');

  // 5. External VSDX false-positive regression: IDs containing "correct" / "direction" must NOT count as rects
  const vsdxCleanSpec = {
    title: 'Direction Vectors',
    nodes: Array.from({ length: 6 }, (_, i) => ({
      id: `correct_direction_${i}`,
      kind: 'vector-projection',
      role: 'primary',
      label: `Vec ${i}`,
      x: 20 + (i % 3) * 280,
      y: 40 + Math.floor(i / 3) * 200,
      w: 240,
      h: 160,
    })),
    edges: [],
  };
  const vsdxPath = path.join(tmpDir, 'direction-check.vsdx');
  writeFileAtomic(vsdxPath, exportVsdxBuffer(compileScene(vsdxCleanSpec)));
  const rVsdx = auditExternalFile(vsdxPath, { skipRasterSquint: true });
  assert.equal(rVsdx.checks.find((c) => c.id === 'BOX_ITIS').metrics.rectCount, 0);
  assert.equal(rVsdx.checks.find((c) => c.id === 'BOX_ITIS').status, 'PASS');
});

test('P1-10: zip.mjs validates bounds, duplicate names, traversal, and CRC32 corruption', () => {
  assert.throws(() => buildZipBuffer([{ name: '../escape.txt', data: 'x' }]), /Unsafe ZIP entry/);
  assert.throws(() => buildZipBuffer([{ name: 'a.txt', data: '1' }, { name: 'a.txt', data: '2' }]), /Duplicate ZIP entry/);

  const valid = buildZipBuffer([
    { name: 'empty.txt', data: '' },
    { name: 'docs/caf\u00e9-\u03b1.txt', data: 'A'.repeat(70000) },
  ]);
  const map = readZipEntries(valid);
  assert.equal(map.get('empty.txt').length, 0);
  assert.equal(map.get('docs/caf\u00e9-\u03b1.txt').length, 70000);

  // Corrupt CRC32 field inside Central Directory -> CRC32 mismatch must throw
  const corrupted = Buffer.from(valid);
  const cdSigPos = corrupted.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
  assert.ok(cdSigPos > 0);
  corrupted[cdSigPos + 16] ^= 0xff;
  assert.throws(() => readZipEntries(corrupted), /CRC32 mismatch/i);

  // Forged 22-byte EOCD pointing out of bounds -> must throw clean Error (not RangeError)
  const forged = Buffer.alloc(22);
  forged.writeUInt32LE(0x06054b50, 0);
  forged.writeUInt16LE(1, 10);
  forged.writeUInt32LE(100, 12);
  forged.writeUInt32LE(50, 16);
  assert.throws(() => readZipEntries(forged), /central directory exceeds archive bounds/i);
});

test('P2: CLI rejects empty/bogus formats, swallowed value flags, and unsafe --name values', () => {
  const tpl = path.join(PLUGIN_ROOT, 'src', 'templates', 'cv-orthogonal-fusion.json');
  const tmpOut = path.join(process.env.TEMP || process.env.TMP || os.tmpdir(), 'figforge-cli-neg');

  const cases = [
    ['build', tpl, '--out', tmpOut, '--formats='],
    ['build', tpl, '--out', tmpOut, '--formats=bogus'],
    ['build', tpl, '--out', '--strict'],
    ['build', tpl, '--out', tmpOut, '--name', '..'],
    ['build', tpl, '--out', tmpOut, '--name', 'CON'],
  ];
  for (const args of cases) {
    const res = spawnSync(process.execPath, [CLI_PATH, ...args], { shell: false, encoding: 'utf8' });
    assert.equal(res.status, 1, `Expected exit 1 for args: ${args.join(' ')}`);
  }
  assert.throws(() => sanitizeBaseName('..'));
  assert.throws(() => sanitizeBaseName('NUL'));
});

test('P1 round-2 regressions: matplotlib PDF handles LA PNG + negative rect/line opacity; VSDX warns explicitly on raster image-slot', () => {
  const tmpOut = path.join(process.env.TEMP || process.env.TMP || os.tmpdir(), 'figforge-rt-r2');
  const spec = {
    title: 'Image And Opacity Regression',
    nodes: [
      { id: 'img1', kind: 'image-slot', x: 20, y: 20, w: 90, h: 90, props: { src: TINY_PNG_DATA_URI } },
      { id: 'n2', kind: 'tensor-3d', x: 160, y: 20, w: 90, h: 90 },
    ],
    edges: [{ from: 'img1', to: 'n2' }],
  };
  const built = buildDiagram(spec, {
    outDir: tmpOut,
    name: 'img-opacity-reg',
    formats: ['svg', 'pdf', 'pptx', 'vsdx'],
    preferMatplotlibPdf: true,
    skipRasterSquint: true,
    disablePythonMath: true,
  });
  assert.equal(built.outputs.vsdx.ok, true);
  assert.ok(Array.isArray(built.outputs.vsdx.warnings) && built.outputs.vsdx.warnings.length > 0, 'VSDX must explicitly warn when raster image-slot uses vector placeholder');
  const vsdxEntries = readZipEntries(fs.readFileSync(built.outputs.vsdx.path));
  assert.ok(vsdxEntries.get('visio/pages/page1.xml').toString('utf8').includes('[Embedded Image]'));

  // Test matplotlib PDF fallback directly with negative rect & line opacity
  const scene = compileScene(spec);
  scene.nodes[1].commands.push(
    { type: 'rect', x: 160, y: 20, w: 30, h: 30, fill: '#2B5B84', stroke: '#1A2433', opacity: -0.5 },
    { type: 'line', x1: 160, y1: 20, x2: 200, y2: 60, stroke: '#1A2433', opacity: 2.5 },
  );
  const pdfOut = path.join(tmpOut, 'neg-opacity.pdf');
  const pdfRes = exportPdf(scene, exportSvg(scene, { disablePythonMath: true }), pdfOut, { preferMatplotlib: true });
  if (!pdfRes.skipped) {
    assert.equal(pdfRes.ok, true, `matplotlib PDF fallback failed: ${pdfRes.error}`);
    assert.ok(pdfRes.bytes > 500);
  }
});

test('P2 hardening: </script > followed by valid SVG sibling preserves clean geometry while stripping script', () => {
  const input = '<svg><script>alert(1)</script ><g id="keep"><rect x="1" y="2" width="10" height="10" fill="#2B5B84"/></g></svg>';
  const out = sanitizeSvgForRender(input);
  assert.ok(!/script/i.test(out));
  assert.ok(!/alert/i.test(out));
  assert.ok(out.includes('<g id="keep">'));
  assert.ok(out.includes('fill="#2B5B84"'));
});

test('P2 hardening: repeated builds keep bounded fixed temp slots even when TEMP contains # character', () => {
  const origTemp = process.env.TEMP;
  const origTmp = process.env.TMP;
  const baseTmp = origTemp || origTmp || os.tmpdir();
  const hashDir = path.join(baseTmp, `figforge#slot-cap-${process.pid}`);
  fs.mkdirSync(hashDir, { recursive: true });
  try {
    process.env.TEMP = hashDir;
    process.env.TMP = hashDir;
    const spec = {
      title: 'Bounded Temp Slot Check',
      nodes: [
        { id: 'a', kind: 'iso-stack', role: 'primary', label: 'Encoder', x: 30, y: 50, w: 200, h: 120 },
        { id: 'b', kind: 'vector-projection', role: 'secondary', label: 'Project', x: 280, y: 50, w: 220, h: 140 },
      ],
      edges: [{ from: 'a', to: 'b' }],
    };
    const outDir = path.join(hashDir, 'out');
    for (let i = 0; i < 10; i += 1) {
      const res = buildDiagram(spec, {
        outDir,
        name: `run-${i}`,
        formats: ['svg', 'pptx', 'vsdx'],
        skipRasterSquint: true,
        disablePythonMath: true,
      });
      assert.equal(res.ok, true);
    }
    const slotFiles = fs.readdirSync(hashDir).filter((f) => f.startsWith('figforge-') && f.includes('-slot-'));
    assert.ok(slotFiles.length <= 24, `Expected bounded temp slots <= 24, found ${slotFiles.length}`);
  } finally {
    if (origTemp === undefined) delete process.env.TEMP;
    else process.env.TEMP = origTemp;
    if (origTmp === undefined) delete process.env.TMP;
    else process.env.TMP = origTmp;
  }
});

test('v0.2.0 red-team hardening: panel color injection, bad procedural/PDF paths, panel.badge leak, finite numeric bounds', () => {
  // 1. P1-3: Block javascript: URLs in panel.fill / borderColor / badgeBg / edge.labelBg
  const jsPanel = validateSpec({
    title: 'Color Injection Probe',
    panels: [{ id: 'p1', x: 10, y: 10, w: 200, h: 100, style: 'soft-zone', fill: 'url(javascript:alert(1))' }],
    nodes: [{ id: 'a', kind: 'iso-stack', x: 20, y: 20, w: 120, h: 80 }],
    edges: [],
  });
  assert.equal(jsPanel.ok, false);
  assert.ok(jsPanel.errors.some((e) => /panels\[0\]\.fill/i.test(e)));

  const jsEdge = validateSpec({
    title: 'Edge Label Bg Probe',
    nodes: [
      { id: 'a', kind: 'iso-stack', x: 20, y: 20, w: 100, h: 80 },
      { id: 'b', kind: 'mlp-graph', x: 200, y: 20, w: 100, h: 80 },
    ],
    edges: [{ from: 'a', to: 'b', label: 'ok', labelBg: 'url(javascript:alert(2))' }],
  });
  assert.equal(jsEdge.ok, false);

  // 2. P2-3: Non-finite optional numeric fields rejected
  const badNum = validateSpec({
    title: 'Bad Numeric Field',
    panels: [{ id: 'p1', x: 10, y: 10, w: 200, h: 100, rx: 'not-a-number' }],
    nodes: [{ id: 'a', kind: 'iso-stack', x: 20, y: 20, w: 100, h: 80 }],
    edges: [],
  });
  assert.equal(badNum.ok, false);

  // 3. P2-1: ZERO_CODE_LEAK scans panel.badge & catches 3-deep nested soft-zone
  const badgeLeak = auditSpec(
    {
      title: 'Badge Leak Probe',
      panels: [
        { id: 'z1', label: 'Outer', badge: 'w_r', x: 10, y: 10, w: 400, h: 300, style: 'soft-zone' },
        { id: 'z2', label: 'Mid', x: 20, y: 30, w: 360, h: 250, style: 'soft-zone' },
        { id: 'z3', label: 'Inner', x: 30, y: 50, w: 320, h: 200, style: 'soft-zone' },
      ],
      nodes: [{ id: 'a', kind: 'iso-stack', x: 50, y: 70, w: 180, h: 120 }],
      edges: [],
    },
    { skipRasterSquint: true, disablePythonMath: true },
  );
  assert.equal(badgeLeak.checks.find((c) => c.id === 'ZERO_CODE_LEAK').status, 'FAIL');
  assert.equal(badgeLeak.checks.find((c) => c.id === 'BOX_ITIS').status, 'FAIL');

  // 4. P1-1: cmd_procedural isolates malformed items cleanly (bad seed, null sizePx, missing id)
  const procRes = runPyHelper('procedural', {
    items: [
      { kind: 'topomap', sizePx: null, seed: 'abc' },
      { id: 'good_spec', kind: 'spectrogram', widthPx: 140, heightPx: 90, seed: 7 },
    ],
  });
  if (procRes && procRes.ok) {
    assert.equal(procRes.results.item_0.ok, true);
    assert.equal(procRes.results.good_spec.ok, true);
  }

  // 5. P1-2: cmd_pdf safely ignores leading-Z malformed path without crashing matplotlib
  const tmpDir = fs.mkdtempSync(path.join(process.env.TEMP || process.env.TMP || os.tmpdir(), 'ff-pdf-z-'));
  const pdfOut = path.join(tmpDir, 'leading-z.pdf');
  const pdfRes = runPyHelper('pdf', {
    outputPath: pdfOut,
    scene: {
      canvas: { width: 400, height: 200 },
      theme: { canvas: '#FFFFFF', mutedInk: '#526575' },
      panels: [],
      nodes: [
        {
          commands: [
            { type: 'path', cmds: [{ op: 'Z' }, { op: 'M', x: 10, y: 10 }, { op: 'L', x: 80, y: 60 }, { op: 'Z' }], stroke: '#3B74B5', fill: 'none' },
          ],
        },
      ],
      edges: [],
      footerCommands: [],
      legendCommands: [],
      annotationCommands: [],
    },
  });
  if (pdfRes && pdfRes.ok) {
    assert.equal(fs.existsSync(pdfOut), true);
  }

  // 6. P2-2: PPTX makeBezierPathShape skips NaN control points cleanly
  const nanScene = compileScene({
    title: 'NaN Control Guard',
    nodes: [{ id: 'n1', kind: 'iso-stack', x: 20, y: 20, w: 120, h: 80 }],
    edges: [],
  });
  nanScene.nodes[0].commands.push({
    type: 'path',
    cmds: [{ op: 'M', x: 10, y: 10 }, { op: 'Q', cx: Number.NaN, cy: 20, x: 50, y: 40 }],
    stroke: '#3B74B5',
    fill: 'none',
  });
  const pptxZip = readZipEntries(exportPptxBuffer(nanScene, { disablePythonMath: true, disablePythonProcedural: true }));
  const slideXml = pptxZip.get('ppt/slides/slide1.xml').toString('utf8');
  assert.equal(slideXml.includes('NaN'), false, 'PPTX slide XML must never emit NaN coordinates');
});

test('v0.3.0 craft regressions: multi-subpath Visio geometry, typographic text runs in SVG/PPTX, new primitives, and procedural figure masks', () => {
  const spec = {
    title: 'v0.3.0 Craft Check',
    panels: [
      { id: 'hdr', label: 'Section Header', sublabel: 'Pure white', x: 16, y: 10, w: 360, h: 26, style: 'paper-header' },
      { id: 'mod', x: 16, y: 44, w: 180, h: 110, style: 'compact-module', role: 'primary' },
    ],
    nodes: [
      { id: 'pg', kind: 'perspective-grid', role: 'primary', sublabel: '16 x 8', x: 24, y: 50, w: 42, h: 92 },
      { id: 'iso', kind: 'iso-stack', role: 'primary', x: 76, y: 50, w: 112, h: 92, props: { groups: [{ count: 3, role: 'primary' }] } },
      { id: 'pr', kind: 'prism-layer', role: 'primary', label: 'GeM', x: 204, y: 50, w: 32, h: 92 },
      {
        id: 'hs', kind: 'heatmap-strip', role: 'secondary', label: 'fp', x: 250, y: 66, w: 66, h: 32,
        props: { orientation: 'horizontal', labelRuns: [{ text: 'f', italic: true, bold: true }, { text: 'p', sub: true, italic: true }] },
      },
      { id: 'vp', kind: 'vector-projection', role: 'secondary', x: 326, y: 44, w: 170, h: 120 },
    ],
    edges: [{ id: 'e1', from: 'pg', to: 'iso' }],
  };
  const scene = compileScene(spec);

  // SVG must emit typographic subscript tspan runs
  const svgOut = exportSvg(scene, { disablePythonMath: true, disablePythonProcedural: true });
  assert.ok(svgOut.includes('baseline-shift="sub"'), 'SVG must render subscript tspan runs');

  // PPTX must emit baseline="-25000" subscript runs and zero NaN
  const pptxZip = readZipEntries(exportPptxBuffer(scene, { disablePythonMath: true, disablePythonProcedural: true }));
  const slideXml = pptxZip.get('ppt/slides/slide1.xml').toString('utf8');
  assert.ok(slideXml.includes('baseline="-25000"'), 'PPTX must render subscript text runs');
  assert.equal(slideXml.includes('NaN'), false);

  // VSDX must split compound grid paths into multiple Geometry sections (IX="0" and IX="1")
  const vsdxZip = readZipEntries(exportVsdxBuffer(scene));
  const pageXml = vsdxZip.get('visio/pages/page1.xml').toString('utf8');
  assert.ok(pageXml.includes('Section N="Geometry" IX="1"'), 'VSDX must emit multi-section Geometry for compound grid paths');

  // Procedural studio figure-rgb & figure-part heatmaps succeed cleanly when Python helper is available
  const figRes = runPyHelper('procedural', {
    items: [
      { id: 'rgb_test', kind: 'figure-rgb', widthPx: 100, heightPx: 180, focus: 'all' },
      { id: 'part_test', kind: 'figure-part', widthPx: 100, heightPx: 180, focus: 'torso' },
    ],
  });
  if (figRes && figRes.ok) {
    assert.equal(figRes.results.rgb_test.ok, true);
    assert.ok(figRes.results.rgb_test.dataUri.startsWith('data:image/png;base64,'));
    assert.equal(figRes.results.part_test.ok, true);
    assert.ok(figRes.results.part_test.dataUri.startsWith('data:image/png;base64,'));
  }

  // P1-1 regression: ZERO_CODE_LEAK catches code leaks inside props.labelRuns / sublabelRuns (incl. split across runs)
  const leakRunsAudit = auditSpec(
    {
      title: 'Runs Leak Check',
      nodes: [
        {
          id: 'hs', kind: 'heatmap-strip', label: 'Clean', sublabel: 'Clean', x: 20, y: 20, w: 80, h: 40,
          props: {
            labelRuns: [{ text: 'loss_total = torch.cat(x)' }],
            sublabelRuns: [{ text: 'w' }, { text: '_r', sub: true }],
          },
        },
      ],
      edges: [],
    },
    { skipRasterSquint: true, disablePythonMath: true },
  );
  assert.equal(leakRunsAudit.checks.find((c) => c.id === 'ZERO_CODE_LEAK').status, 'FAIL');
  assert.ok(leakRunsAudit.checks.find((c) => c.id === 'ZERO_CODE_LEAK').metrics.leakCount >= 2);

  // P1-2 & P1-3 regression: validateSpec rejects javascript: color injection & null runs; exporters survive null runs safely
  const badProps = validateSpec({
    title: 'Bad Props',
    nodes: [
      {
        id: 'im', kind: 'image-slot', x: 20, y: 20, w: 60, h: 100,
        props: { borderColor: 'url(javascript:alert(1))', sublabelColor: 'url(javascript:alert(2))' },
      },
      {
        id: 'hs', kind: 'heatmap-strip', label: 'A', x: 100, y: 20, w: 60, h: 40,
        props: { labelRuns: [null, { text: 123 }] },
      },
    ],
    edges: [],
  });
  assert.equal(badProps.ok, false);
  assert.ok(badProps.errors.some((e) => e.includes('borderColor')));
  assert.ok(badProps.errors.some((e) => e.includes('sublabelColor')));
  assert.ok(badProps.errors.some((e) => e.includes('labelRuns')));

  // Direct exporter survival check even if a caller mutates Scene IR bypassing validateSpec
  const rawNullRunsScene = compileScene({
    title: 'Null Run Survival',
    nodes: [
      { id: 'im', kind: 'image-slot', sublabel: 'Safe', x: 20, y: 20, w: 60, h: 100 },
      { id: 'hs', kind: 'heatmap-strip', label: 'A', x: 100, y: 20, w: 60, h: 40 },
    ],
    edges: [],
  });
  rawNullRunsScene.nodes[1].commands.push({
    type: 'text',
    x: 120,
    y: 30,
    text: 'fallback',
    runs: [null, undefined, { text: 'ok' }, { text: 123 }],
    fontSize: 9.5,
  });
  const safeSvg = exportSvg(rawNullRunsScene, { disablePythonMath: true, disablePythonProcedural: true });
  assert.equal(safeSvg.includes('javascript:'), false);
  assert.ok(safeSvg.includes('ok'));
  assert.doesNotThrow(() => exportPptxBuffer(rawNullRunsScene, { disablePythonMath: true, disablePythonProcedural: true }));
  assert.doesNotThrow(() => exportVsdxBuffer(rawNullRunsScene));

  // P2-1 regression: multiPathShapeXml respects per-subpath open vs closed and drops NaN subpaths
  const mixScene = compileScene({
    title: 'Mix MultiPath',
    nodes: [{ id: 'n1', kind: 'operator-node', x: 20, y: 20, w: 40, h: 40 }],
    edges: [],
  });
  mixScene.nodes[0].commands.push({
    type: 'path',
    cmds: [
      { op: 'M', x: 10, y: 10 }, { op: 'L', x: 40, y: 10 }, // open line
      { op: 'M', x: Number.NaN, y: 10 }, { op: 'L', x: 50, y: 50 }, // degenerate NaN subpath
      { op: 'M', x: 10, y: 20 }, { op: 'L', x: 40, y: 20 }, { op: 'L', x: 25, y: 40 }, { op: 'Z' }, // closed triangle
    ],
    fill: '#2B5B84',
    stroke: '#1C2A33',
  });
  const mixZip = readZipEntries(exportVsdxBuffer(mixScene));
  const mixXml = mixZip.get('visio/pages/page1.xml').toString('utf8');
  assert.equal(mixXml.includes('NaN'), false);
  // IX=0 is open line -> NoFill=1; IX=1 is closed triangle -> NoFill=0
  assert.ok(mixXml.includes('<Section N="Geometry" IX="0">\n        <Cell N="NoFill" V="1"/>'));
  assert.ok(mixXml.includes('<Section N="Geometry" IX="1">\n        <Cell N="NoFill" V="0"/>'));

  // v0.4.0 anti-crooked-arrow snapping & spatial-field / region-mask procedural fields
  const snapScene = compileScene({
    title: 'Zero Slant Arrows',
    nodes: [
      { id: 'a', kind: 'tensor-3d', x: 20, y: 40, w: 60, h: 80 },
      { id: 'b', kind: 'tensor-3d', x: 120, y: 48, w: 60, h: 72 }, // 4pt center offset -> must snap dead-horizontal!
      { id: 'c', kind: 'tensor-3d', x: 240, y: 180, w: 60, h: 60 }, // far lower -> must upgrade to 90-deg ortho!
    ],
    edges: [
      { id: 'e_h', from: 'a', to: 'b' },
      { id: 'e_o', from: 'b', to: 'c', fromPort: 'right', toPort: 'left' },
    ],
  });
  const eh = snapScene.edges.find((e) => e.id === 'e_h');
  assert.equal(eh.points[0][1], eh.points[1][1], 'Near-aligned horizontal edge must snap to exact y1 === y2');
  const eo = snapScene.edges.find((e) => e.id === 'e_o');
  assert.equal(eo.route, 'rounded-ortho', 'Large vertical offset must upgrade to 90-degree rounded-ortho');
  assert.ok(eo.points.length === 4, 'Upgraded orthogonal edge must have 4 points');

  const sfRes = runPyHelper('procedural', {
    items: [
      { id: 'sf', kind: 'spatial-field', widthPx: 120, heightPx: 120, colormap: 'batlow', seed: 11 },
      { id: 'rm', kind: 'region-mask', widthPx: 120, heightPx: 120, focus: 'r2', seed: 12 },
    ],
  });
  if (sfRes && sfRes.ok) {
    assert.equal(sfRes.results.sf.ok, true);
    assert.equal(sfRes.results.rm.ok, true);
  }

  // v0.4.0 P1/P2 hardening: prototype-key focus does not crash, invalid busX/patchGrid rejected by validateSpec
  assert.doesNotThrow(() => compileScene({
    title: 'Proto Focus Guard',
    nodes: [{ id: 'rm', kind: 'image-slot', x: 20, y: 20, w: 80, h: 80, props: { motif: 'region-mask', focus: 'toString' } }],
    edges: [],
  }));
  const badV4 = validateSpec({
    title: 'Bad V4 Props',
    nodes: [{ id: 'rm', kind: 'image-slot', x: 20, y: 20, w: 80, h: 80, props: { patchGrid: 'bad' } }],
    edges: [{ id: 'e1', points: [[0, 0], [10, 10]], busX: 1e20 }],
  });
  assert.equal(badV4.ok, false);
  assert.ok(badV4.errors.some((e) => e.includes('patchGrid')));
  assert.ok(badV4.errors.some((e) => e.includes('busX')));

  // v0.5.0 venue presets (cvpr/nature/systems/theory) & new panel grammars (nature-panel/dashed-capsule/systems-lane/divider-v)
  const badVenue = validateSpec({
    title: 'Bad Venue',
    venue: 'unknown-journal',
    nodes: [{ id: 'n1', kind: 'tensor-3d', x: 20, y: 20, w: 60, h: 60 }],
    edges: [],
  });
  assert.equal(badVenue.ok, false);
  assert.ok(badVenue.errors.some((e) => e.includes('Unknown venue')));

  const natureScene = compileScene({
    title: 'Nature Check',
    venue: 'nature',
    panels: [
      { id: 'pa', badge: 'a', x: 8, y: 4, w: 18, h: 16, style: 'nature-panel' },
      { id: 'dc', x: 40, y: 10, w: 100, h: 80, style: 'dashed-capsule', label: 'Core', labelPos: 'bottom' },
      { id: 'sl', badge: '1', label: 'Lane', x: 150, y: 10, w: 100, h: 80, style: 'systems-lane' },
      { id: 'dv', x: 260, y: 10, w: 4, h: 80, style: 'divider-v', dashed: true },
    ],
    nodes: [{ id: 'n1', kind: 'tensor-3d', label: 'Encoder', x: 50, y: 20, w: 70, h: 60 }],
    edges: [],
  });
  assert.equal(natureScene.theme.style.preferSans, true);
  const natPptx = readZipEntries(exportPptxBuffer(natureScene, { disablePythonMath: true, disablePythonProcedural: true }));
  assert.ok(natPptx.get('ppt/slides/slide1.xml').toString('utf8').includes('typeface="Arial"'));
  const natVsdx = readZipEntries(exportVsdxBuffer(natureScene));
  assert.ok(natVsdx.get('visio/pages/page1.xml').toString('utf8').includes('V="Arial"'));

  // P1 & P2 regressions for v0.5.0: matplotlib PDF propagates preferSans; labelColor/legendGap/proto venue & 3-deep systems-lane guarded
  const badV5 = validateSpec({
    title: 'Bad V5 Props',
    venue: 'toString',
    legendGap: 500,
    panels: [{ id: 'p1', x: 10, y: 10, w: 80, h: 40, style: 'dashed-capsule', labelColor: 'url(javascript:alert(1))' }],
    nodes: [{ id: 'n1', kind: 'tensor-3d', x: 20, y: 20, w: 60, h: 60 }],
    edges: [],
  });
  assert.equal(badV5.ok, false);
  assert.ok(badV5.errors.some((e) => e.includes('Unknown venue')));
  assert.ok(badV5.errors.some((e) => e.includes('legendGap')));
  assert.ok(badV5.errors.some((e) => e.includes('labelColor')));

  const nestedLanes = auditSpec(
    {
      title: 'Nested Lanes',
      venue: 'systems',
      panels: [
        { id: 'l1', badge: 0, label: 'Outer', x: 10, y: 10, w: 300, h: 200, style: 'systems-lane' },
        { id: 'l2', badge: '1', label: 'Mid', x: 20, y: 20, w: 260, h: 160, style: 'systems-lane' },
        { id: 'l3', badge: '2', label: 'Inner', x: 30, y: 30, w: 220, h: 120, style: 'systems-lane' },
      ],
      nodes: [{ id: 'n1', kind: 'tensor-3d', x: 50, y: 50, w: 80, h: 60 }],
      edges: [],
    },
    { skipRasterSquint: true, disablePythonMath: true },
  );
  assert.equal(nestedLanes.checks.find((c) => c.id === 'BOX_ITIS').status, 'FAIL');
  const zeroBadgeSvg = exportSvg(compileScene({
    title: 'Zero Badge',
    venue: 'systems',
    panels: [{ id: 'l0', badge: 0, label: 'Init', x: 10, y: 10, w: 120, h: 60, style: 'systems-lane' }],
    nodes: [{ id: 'n1', kind: 'tensor-3d', x: 20, y: 20, w: 50, h: 40 }],
    edges: [],
  }), { disablePythonMath: true, disablePythonProcedural: true });
  assert.ok(zeroBadgeSvg.includes('>0</text>'), 'Numeric badge: 0 must render visibly');

  const tmpPdfDir = fs.mkdtempSync(path.join(process.env.TEMP || process.env.TMP || os.tmpdir(), 'ff-v5-pdf-'));
  const cvprPdfPath = path.join(tmpPdfDir, 'cvpr-mpl.pdf');
  const cvprScene = compileScene({
    title: 'CVPR MPL Font Check',
    venue: 'cvpr',
    panels: [{ id: 'dc', x: 20, y: 10, w: 120, h: 70, style: 'dashed-capsule', label: 'Encoder' }],
    nodes: [{ id: 'n1', kind: 'tensor-3d', label: 'Cube', x: 40, y: 20, w: 60, h: 50 }],
    edges: [],
  });
  const cvprSvg = exportSvg(cvprScene, { disablePythonMath: true, disablePythonProcedural: true });
  const pdfMplRes = exportPdf(cvprScene, cvprSvg, cvprPdfPath, { preferMatplotlib: true, disablePythonProcedural: true });
  if (pdfMplRes && pdfMplRes.ok && pdfMplRes.engine === 'matplotlib-vector-pdf') {
    const pdfRaw = fs.readFileSync(cvprPdfPath).toString('latin1');
    assert.ok(pdfRaw.includes('DejaVuSans'), 'CVPR matplotlib PDF must embed sans-serif DejaVuSans');

    const theoryPdfPath = path.join(tmpPdfDir, 'theory-mpl.pdf');
    const theoryScene = compileScene({
      title: 'Theory MPL Font Check',
      venue: 'theory',
      panels: [{ id: 'dc', x: 20, y: 10, w: 120, h: 70, style: 'dashed-capsule', label: 'Theorem' }],
      nodes: [{ id: 'n1', kind: 'tensor-3d', label: 'Space', x: 40, y: 20, w: 60, h: 50 }],
      edges: [],
    });
    const theorySvg = exportSvg(theoryScene, { disablePythonMath: true, disablePythonProcedural: true });
    const theoryRes = exportPdf(theoryScene, theorySvg, theoryPdfPath, { preferMatplotlib: true, disablePythonProcedural: true });
    assert.equal(theoryRes.engine, 'matplotlib-vector-pdf');
    assert.ok(fs.readFileSync(theoryPdfPath).toString('latin1').includes('STIXGeneral'), 'Theory matplotlib PDF must embed serif STIXGeneral');
  }
});

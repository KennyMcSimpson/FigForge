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
import { PLUGIN_ROOT } from '../src/bridge/runtime.mjs';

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
  const lowerSrcSub = path.join(PLUGIN_ROOT, 'sub-bypass').toLowerCase();
  assert.throws(() => installPlugin({ targetDir: lowerSrcSub, dryRun: true }), /Blocked unsafe install target/);

  const lowerHome = os.homedir().toLowerCase();
  assert.throws(() => installPlugin({ targetDir: lowerHome, dryRun: true }), /Blocked unsafe install target/);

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

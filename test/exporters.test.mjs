import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  compileScene,
  exportSvg,
  exportPptxBuffer,
  exportVsdxBuffer,
  TEMPLATES_DIR,
} from '../src/index.mjs';
import { readJsonFile } from '../src/core/util.mjs';
import { readZipEntries } from '../src/exporters/zip.mjs';

const cvSpec = readJsonFile(path.join(TEMPLATES_DIR, 'cv-orthogonal-fusion.json'));

test('SVG exporter produces clean semantic groups, explicit polygon arrows, zero markers, zero BOM', () => {
  const scene = compileScene(cvSpec);
  const svg = exportSvg(scene, { disablePythonMath: true });
  assert.notEqual(svg.charCodeAt(0), 0xfeff, 'SVG must not have UTF-8 BOM');
  assert.ok(svg.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
  assert.ok(svg.includes('<g id="layer-nodes">'));
  assert.ok(svg.includes('<g id="node-vit_blocks" data-kind="iso-stack"'));
  assert.ok(svg.includes('<g id="node-ortho_geom" data-kind="vector-projection"'));
  assert.ok(svg.includes('<polygon points='), 'Must emit explicit polygon arrowheads and 3D faces');
  assert.ok(!svg.includes('<marker '), 'Must not rely on fragile SVG marker-end');
});

test('hand-drawn style produces deterministic wobbled paths different from venue-clean', () => {
  const cleanSvg = exportSvg(compileScene({ ...cvSpec, style: 'venue-clean' }), { disablePythonMath: true });
  const handSvg1 = exportSvg(compileScene({ ...cvSpec, style: 'hand-drawn' }), { disablePythonMath: true });
  const handSvg2 = exportSvg(compileScene({ ...cvSpec, style: 'hand-drawn' }), { disablePythonMath: true });
  assert.notEqual(cleanSvg, handSvg1);
  assert.equal(handSvg1, handSvg2, 'Hand-drawn wobble must be deterministic');
  assert.ok(handSvg1.includes('<path d="M '));
});

test('PPTX exporter builds valid zero-dep OOXML archive with docProps, txStyles, custGeom, unique IDs', () => {
  const scene = compileScene(cvSpec);
  const buf = exportPptxBuffer(scene, { disablePythonMath: true });
  assert.ok(Buffer.isBuffer(buf) && buf.length > 3000);
  const entries = readZipEntries(buf);

  const required = [
    '[Content_Types].xml',
    '_rels/.rels',
    'docProps/core.xml',
    'docProps/app.xml',
    'ppt/presentation.xml',
    'ppt/slides/slide1.xml',
    'ppt/slideMasters/slideMaster1.xml',
    'ppt/slideLayouts/slideLayout1.xml',
    'ppt/theme/theme1.xml',
  ];
  for (const name of required) {
    assert.ok(entries.has(name), `Missing required PPTX part: ${name}`);
  }

  const presXml = entries.get('ppt/presentation.xml').toString('utf8');
  assert.ok(!presXml.includes('type="custom"'), 'Custom sldSz must omit type="custom" for desktop PowerPoint');

  const masterXml = entries.get('ppt/slideMasters/slideMaster1.xml').toString('utf8');
  assert.ok(masterXml.includes('<p:txStyles>'), 'slideMaster1 must include p:txStyles');

  const slideXml = entries.get('ppt/slides/slide1.xml').toString('utf8');
  assert.ok(slideXml.includes('<a:custGeom>'), 'Must emit editable custom geometry for 3D slabs & vectors');
  assert.ok(!/val="#/.test(slideXml), 'OOXML srgbClr must never contain leading #');

  // Assert all cNvPr IDs are strictly unique
  const ids = [...slideXml.matchAll(/<p:cNvPr id="(\d+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length, 'Every PPTX shape cNvPr id must be unique');
});

test('VSDX exporter builds valid MS-VSDX 2012/main archive with DocumentSettings, Panose, Windows, and Connects', () => {
  const scene = compileScene(cvSpec);
  const buf = exportVsdxBuffer(scene);
  assert.ok(Buffer.isBuffer(buf) && buf.length > 3000);
  const entries = readZipEntries(buf);

  const required = [
    '[Content_Types].xml',
    '_rels/.rels',
    'docProps/core.xml',
    'docProps/app.xml',
    'visio/document.xml',
    'visio/_rels/document.xml.rels',
    'visio/pages/pages.xml',
    'visio/pages/_rels/pages.xml.rels',
    'visio/pages/page1.xml',
    'visio/windows.xml',
  ];
  for (const name of required) {
    assert.ok(entries.has(name), `Missing required VSDX part: ${name}`);
  }

  const docXml = entries.get('visio/document.xml').toString('utf8');
  assert.ok(docXml.includes('http://schemas.microsoft.com/office/visio/2012/main'));
  assert.ok(docXml.includes('<DocumentSettings '));
  assert.ok(docXml.includes('NameU="Arial"'));
  assert.ok(docXml.includes('Panose="'), 'FaceName must spell Panose correctly');
  assert.ok(!docXml.includes('Panos="'));

  const page1Xml = entries.get('visio/pages/page1.xml').toString('utf8');
  const shapesIdx = page1Xml.indexOf('<Shapes>');
  const connectsIdx = page1Xml.indexOf('<Connects>');
  assert.ok(shapesIdx > 0 && connectsIdx > shapesIdx, '<Shapes> must precede <Connects> per MS-VSDX xs:sequence');
  assert.ok(page1Xml.includes('<Cell N="ObjType" V="2"/>'), 'Edges must emit 1D connector ObjType=2');
  assert.ok(page1Xml.includes('FromPart="9"') && page1Xml.includes('FromPart="12"'), 'Connects must glue Begin/End parts');
});

#!/usr/bin/env node
import path from 'node:path';
import {
  buildDiagram,
  auditExternalFile,
  runSquintTest,
  listPrimitives,
  listTemplates,
  detectEnvironment,
  installPlugin,
  THEMES,
  STYLES,
} from '../src/index.mjs';
import { assertSafePath, readJsonFile } from '../src/core/util.mjs';
import { PLUGIN_ROOT } from '../src/bridge/runtime.mjs';

const PKG_VERSION = String(readJsonFile(path.join(PLUGIN_ROOT, 'package.json')).version || '0.0.0');
const VALUE_FLAGS = new Set(['out', 'formats', 'style', 'theme', 'name', 'squint-out', 'host', 'target']);
const BOOL_FLAGS = new Set([
  'strict',
  'json',
  'no-squint',
  'no-python-math',
  'no-audit',
  'dry-run',
  'prefer-matplotlib-pdf',
  'matplotlib-pdf',
  'help',
  'version',
]);

function parseArgs(argv) {
  const positionals = [];
  const flags = Object.create(null);
  for (let i = 0; i < argv.length; i += 1) {
    const tok = argv[i];
    if (tok.startsWith('--')) {
      const eq = tok.indexOf('=');
      if (eq !== -1) {
        const key = tok.slice(2, eq);
        const val = tok.slice(eq + 1);
        if (!VALUE_FLAGS.has(key) && !BOOL_FLAGS.has(key)) {
          throw new Error(`Unknown flag "--${key}". Run "figforge help" for valid options.`);
        }
        if (BOOL_FLAGS.has(key)) {
          throw new Error(`Flag "--${key}" does not accept a value.`);
        }
        if (VALUE_FLAGS.has(key) && !val.trim()) {
          throw new Error(`Flag --${key} requires a non-empty value`);
        }
        flags[key] = val;
      } else {
        const key = tok.slice(2);
        if (!VALUE_FLAGS.has(key) && !BOOL_FLAGS.has(key)) {
          throw new Error(`Unknown flag "--${key}". Run "figforge help" for valid options.`);
        }
        const next = argv[i + 1];
        if (VALUE_FLAGS.has(key)) {
          if (next === undefined || next.startsWith('--')) {
            throw new Error(`Flag --${key} requires a value`);
          }
          flags[key] = next;
          i += 1;
        } else {
          flags[key] = true;
        }
      }
    } else {
      positionals.push(tok);
    }
  }
  return { command: positionals[0] || 'help', positionals: positionals.slice(1), flags };
}

function printUsage() {
  console.log(`FigForge v${PKG_VERSION} — De-AI Academic Figure Compiler & Red-Pen Auditor

Usage:
  figforge build <spec.json> [--out <dir>] [--name <basename>] [--formats svg,pdf,pptx,vsdx,png] [--style venue-clean|hand-drawn] [--theme <id>] [--strict] [--json]
  figforge audit <spec.json|file.svg|file.pptx|file.vsdx|file.png> [--squint-out <png>] [--no-squint] [--strict] [--json]
  figforge squint <image.png> [--out <compare.png>] [--json]
  figforge primitives [--json]
  figforge templates [--json]
  figforge demo [--out <dir>] [--style venue-clean|hand-drawn] [--formats svg,pdf,pptx,vsdx,png] [--json]
  figforge doctor [--json]
  figforge install [--host antigravity] [--target <dir>] [--dry-run] [--json]
`);
}

function formatAuditSummary(report) {
  const lines = [
    `[FigForge Red-Pen Audit] ${report.title || report.file || report.inputType}`,
    `  Score   : ${report.score}/100  |  Verdict: ${report.verdict}`,
  ];
  for (const c of report.checks || []) {
    lines.push(`  - [${c.status}] ${c.id} (${c.name}): ${c.details?.[0] || ''}`);
  }
  if (report.actions && report.actions.length > 0) {
    lines.push('  Red-Pen Actions:');
    for (const a of report.actions) lines.push(`    * ${a}`);
  }
  return lines.join('\n');
}

function main() {
  let asJson = process.argv.includes('--json');
  try {
    const { command, positionals, flags } = parseArgs(process.argv.slice(2));
    asJson = Boolean(flags.json);

    if (flags.version || command === 'version' || command === '-v') {
      if (asJson) console.log(JSON.stringify({ ok: true, version: PKG_VERSION }, null, 2));
      else console.log(`FigForge v${PKG_VERSION}`);
      process.exit(0);
    }

    if (flags.help || command === 'help' || command === '-h') {
      printUsage();
      process.exit(0);
    }

    if (command === 'doctor') {
      const env = detectEnvironment();
      const templates = listTemplates();
      const primitives = listPrimitives();
      const payload = {
        ok: true,
        version: PKG_VERSION,
        pluginRoot: PLUGIN_ROOT,
        environment: env,
        primitiveCount: primitives.length,
        templateCount: templates.length,
        themes: Object.keys(THEMES),
        styles: Object.keys(STYLES),
        exporters: {
          svg: 'native-zero-dep',
          pptx: 'native-zero-dep-ooxml',
          vsdx: 'native-zero-dep-ms-vsdx',
          pdf: env.headlessBrowserAvailable ? 'headless-browser-vector-pdf' : (env.pythonAvailable ? 'matplotlib-vector-pdf' : 'unavailable'),
          mathPaths: env.pythonAvailable ? 'matplotlib-stix-path' : 'unicode-tspan-fallback',
          squintTest: env.headlessBrowserAvailable && env.pythonAvailable ? 'raster-gaussian-squint' : 'geometric-estimate',
        },
      };
      if (asJson) console.log(JSON.stringify(payload, null, 2));
      else {
        console.log(`FigForge v${payload.version} Doctor: OK`);
        console.log(`  Node       : ${env.nodeVersion} (${env.platform})`);
        console.log(`  Primitives : ${payload.primitiveCount} | Templates: ${payload.templateCount}`);
        console.log(`  Exporters  : SVG (native) | PPTX (native) | VSDX (native) | PDF (${payload.exporters.pdf})`);
        console.log(`  Math / QA  : ${payload.exporters.mathPaths} | Squint: ${payload.exporters.squintTest}`);
      }
      process.exit(0);
    }

    if (command === 'primitives') {
      const items = listPrimitives();
      if (asJson) console.log(JSON.stringify({ ok: true, count: items.length, primitives: items }, null, 2));
      else {
        console.log(`FigForge Visual Primitives (${items.length}):`);
        for (const p of items) {
          console.log(`  [${p.category.padEnd(11)}] ${p.kind.padEnd(19)} ${p.description}`);
        }
      }
      process.exit(0);
    }

    if (command === 'templates') {
      const items = listTemplates();
      if (asJson) console.log(JSON.stringify({ ok: true, count: items.length, templates: items }, null, 2));
      else {
        console.log(`FigForge Scientific Templates (${items.length}):`);
        for (const t of items) {
          console.log(`  ${t.id.padEnd(28)} (${t.nodeCount} nodes, ${t.theme}) — ${t.title}`);
        }
      }
      process.exit(0);
    }

    if (command === 'build') {
      const specArg = positionals[0];
      if (!specArg) throw new Error('Missing <spec.json> path for build');
      const specPath = assertSafePath(specArg, 'specPath');
      const spec = readJsonFile(specPath);
      const formats = flags.formats !== undefined
        ? String(flags.formats).split(',').map((s) => s.trim()).filter(Boolean)
        : undefined;
      const result = buildDiagram(spec, {
        outDir: flags.out || path.dirname(specPath),
        name: flags.name,
        formats,
        style: typeof flags.style === 'string' ? flags.style : undefined,
        theme: typeof flags.theme === 'string' ? flags.theme : undefined,
        audit: flags['no-audit'] ? false : true,
        skipRasterSquint: Boolean(flags['no-squint']),
        disablePythonMath: Boolean(flags['no-python-math']),
        preferMatplotlibPdf: Boolean(flags['prefer-matplotlib-pdf'] || flags['matplotlib-pdf']),
      });
      if (asJson) console.log(JSON.stringify(result, null, 2));
      else {
        console.log(`Built "${result.title}" (${result.style} / ${result.theme})`);
        for (const [fmt, info] of Object.entries(result.outputs)) {
          const status = info.ok ? `${info.path} (${info.bytes ?? info.score ?? ''})` : `SKIPPED/ERR (${info.error})`;
          console.log(`  ${fmt.padEnd(13)}: ${status}`);
        }
        if (result.audit) console.log('\n' + formatAuditSummary(result.audit));
      }
      if (flags.strict && result.audit && result.audit.verdict === 'FAIL') {
        process.exit(1);
      }
      process.exit(0);
    }

    if (command === 'audit') {
      const targetArg = positionals[0];
      if (!targetArg) throw new Error('Missing target file for audit');
      const targetPath = assertSafePath(targetArg, 'auditTarget');
      const report = auditExternalFile(targetPath, {
        skipRasterSquint: Boolean(flags['no-squint']),
        disablePythonMath: Boolean(flags['no-python-math']),
        squintComparisonPath: typeof flags['squint-out'] === 'string' ? assertSafePath(flags['squint-out'], 'squint-out') : undefined,
      });
      if (asJson) console.log(JSON.stringify(report, null, 2));
      else console.log(formatAuditSummary(report));
      if (flags.strict && report.verdict === 'FAIL') {
        process.exit(1);
      }
      process.exit(0);
    }

    if (command === 'squint') {
      const imgArg = positionals[0];
      if (!imgArg) throw new Error('Missing <image.png> path for squint');
      const imgPath = assertSafePath(imgArg, 'imagePath');
      const outPath = typeof flags.out === 'string' ? assertSafePath(flags.out, 'out') : undefined;
      const res = runSquintTest({ pngPath: imgPath, comparisonPath: outPath });
      if (asJson) console.log(JSON.stringify(res, null, 2));
      else if (res.ok) {
        console.log(`3-Second Squint Verdict: ${res.verdict} (${res.score}/100)`);
        console.log(`  Blobs: ${res.salientBlobs} | Whitespace: ${Math.round(res.whitespaceRatio * 100)}% | Active Hue Bands: ${res.activeHueBands}`);
        if (res.comparisonPath) console.log(`  Comparison PNG: ${res.comparisonPath}`);
      } else {
        console.error(`Squint unavailable: ${res.reason}`);
      }
      process.exit(res.ok ? 0 : 1);
    }

    if (command === 'demo') {
      const outDir = assertSafePath(flags.out || path.join(PLUGIN_ROOT, 'out', 'demo'), 'outDir');
      const templates = listTemplates();
      const formats = flags.formats !== undefined
        ? String(flags.formats).split(',').map((s) => s.trim()).filter(Boolean)
        : ['svg', 'pdf', 'pptx', 'vsdx', 'png'];
      const results = [];
      for (const tpl of templates) {
        const spec = readJsonFile(tpl.path);
        const res = buildDiagram(spec, {
          outDir,
          name: tpl.id,
          formats,
          style: typeof flags.style === 'string' ? flags.style : undefined,
          skipRasterSquint: Boolean(flags['no-squint']),
          disablePythonMath: Boolean(flags['no-python-math']),
        });
        results.push(res);
      }
      const summary = {
        ok: true,
        outDir,
        count: results.length,
        results: results.map((r) => ({
          id: r.id,
          title: r.title,
          auditScore: r.audit?.score ?? null,
          auditVerdict: r.audit?.verdict ?? null,
          outputs: r.outputs,
        })),
      };
      if (asJson) console.log(JSON.stringify(summary, null, 2));
      else {
        console.log(`FigForge Demo built ${results.length} publication templates into ${outDir}`);
        for (const r of summary.results) {
          console.log(`  - ${r.id.padEnd(28)} Red-Pen: ${r.auditScore}/100 (${r.auditVerdict})`);
        }
      }
      process.exit(0);
    }

    if (command === 'install') {
      const res = installPlugin({
        host: typeof flags.host === 'string' ? flags.host : 'antigravity',
        targetDir: typeof flags.target === 'string' ? flags.target : null,
        dryRun: Boolean(flags['dry-run']),
      });
      if (asJson) console.log(JSON.stringify(res, null, 2));
      else {
        console.log(res.dryRun
          ? `[Dry-Run] Would install FigForge into ${res.targetDir}`
          : `Installed FigForge (${res.copiedFileCount} files, zero symlinks) into ${res.targetDir}`);
      }
      process.exit(0);
    }

    throw new Error(`Unknown command "${command}". Run "figforge help" for usage.`);
  } catch (err) {
    if (asJson) console.log(JSON.stringify({ ok: false, error: err.message }, null, 2));
    else console.error(`[FigForge Error] ${err.message}`);
    process.exit(1);
  }
}

main();

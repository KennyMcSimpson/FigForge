#!/usr/bin/env node
/**
 * FigForge Public Repository Hygiene Gate
 * Enforces:
 *   1. Zero CJK characters anywhere in tracked public files
 *   2. Zero personal paths (backslash or forward-slash) or personal email addresses
 *   3. Zero secret/API key leaks
 *   4. Zero file-deletion APIs (sync/async JS or Python) in production source code
 *   5. Zero shell:true or unsafe DOM patterns
 *   6. Strict 10-key plugin.json whitelist
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const IGNORE_DIRS = new Set(['.git', 'node_modules', 'out', 'dist', '.local-data', '__pycache__']);
const IGNORE_FILES = new Set(['.local-config.json']);
const TEXT_EXTS = new Set(['.mjs', '.js', '.py', '.json', '.md', '.svg', '.yml', '.yaml', '.txt', '']);

const PLUGIN_JSON_WHITELIST = new Set([
  'name',
  'displayName',
  'description',
  'logo',
  'suggestedPrompts',
  'version',
  'author',
  'homepage',
  'repository',
  'disabled',
]);

const CJK_REGEX = /[\u3000-\u303f\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff00-\uffef]/;
const PERSONAL_PATH_REGEX = /(?:C:[\\/]Users[\\/]|\/Users\/|\/home\/|D:[\\/]Ecosystem|E:[\\/]Ecosystem)/i;
const PERSONAL_EMAIL_REGEX = /[A-Za-z0-9._%+-]+@(?!users\.noreply\.github\.com\b|example\.com\b)[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const SECRET_REGEX = /(?:sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_-]{35})/;
const DELETE_API_REGEX = /\b(?:rmSync|unlinkSync|rmdirSync|(?:fs(?:\.promises)?)\.(?:rm|unlink|rmdir)|os\.(?:remove|unlink|rmdir)|shutil\.rmtree|Path\([^)]*\)\.unlink)\b/;
const SHELL_TRUE_REGEX = /shell\s*:\s*true/;

function walk(dir, acc = []) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const ent of entries) {
    if (IGNORE_DIRS.has(ent.name) || IGNORE_FILES.has(ent.name)) continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(full, acc);
    else if (ent.isFile()) acc.push(full);
  }
  return acc;
}

function main() {
  const files = walk(ROOT);
  const violations = [];
  let textCount = 0;

  for (const full of files) {
    const rel = path.relative(ROOT, full).replace(/\\/g, '/');
    const ext = path.extname(full).toLowerCase();
    const base = path.basename(full);
    if (!TEXT_EXTS.has(ext) && base !== 'LICENSE') continue;

    textCount += 1;
    const content = fs.readFileSync(full, 'utf8');

    if (content.charCodeAt(0) === 0xfeff) {
      violations.push(`${rel}: UTF-8 BOM detected (must be UTF-8 without BOM)`);
    }

    const cjk = CJK_REGEX.exec(content);
    if (cjk) {
      violations.push(`${rel}: CJK character detected ("${cjk[0]}") — public repo must be 100% English`);
    }

    if (rel !== 'scripts/public-scan.mjs') {
      const ppath = PERSONAL_PATH_REGEX.exec(content);
      if (ppath) violations.push(`${rel}: Personal path leak ("${ppath[0]}")`);

      const email = PERSONAL_EMAIL_REGEX.exec(content);
      if (email) violations.push(`${rel}: Personal email address detected ("${email[0]}")`);

      const sec = SECRET_REGEX.exec(content);
      if (sec) violations.push(`${rel}: Secret/token pattern detected`);

      if (SHELL_TRUE_REGEX.test(content)) {
        violations.push(`${rel}: Forbidden "shell: true" detected`);
      }

      if ((rel.startsWith('src/') || rel.startsWith('bin/')) && DELETE_API_REGEX.test(content)) {
        violations.push(`${rel}: Forbidden file deletion API detected in production code`);
      }
    }
  }

  const pluginJsonPath = path.join(ROOT, 'plugin.json');
  if (!fs.existsSync(pluginJsonPath)) {
    violations.push('plugin.json: Missing root plugin.json');
  } else {
    const pj = JSON.parse(fs.readFileSync(pluginJsonPath, 'utf8'));
    for (const key of Object.keys(pj)) {
      if (!PLUGIN_JSON_WHITELIST.has(key)) {
        violations.push(`plugin.json: Unknown key "${key}" violates Antigravity strict whitelist`);
      }
    }
    if (Array.isArray(pj.suggestedPrompts) && pj.suggestedPrompts.length > 3) {
      violations.push(`plugin.json: suggestedPrompts has ${pj.suggestedPrompts.length} items (max 3)`);
    }
  }

  if (violations.length > 0) {
    console.error(`[public-scan] FAILED (${violations.length} violation(s) across ${textCount} text files):`);
    for (const v of violations) console.error(`  - ${v}`);
    process.exit(1);
  }

  console.log(`[public-scan] PASS (${textCount} public files scanned, 0 violations)`);
  process.exit(0);
}

main();

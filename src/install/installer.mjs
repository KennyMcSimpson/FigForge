import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PLUGIN_ROOT, resolvePythonBinary, resolveHeadlessBrowser } from '../bridge/runtime.mjs';
import { assertSafePath, writeFileAtomic } from '../core/util.mjs';

const EXCLUDED_NAMES = new Set([
  '.git',
  '.github',
  'dist',
  'docs',
  'out',
  'node_modules',
  'test',
  'scripts',
  '.local-config.json',
  '.local-data',
  '.DS_Store',
  'Thumbs.db',
  '__pycache__',
]);

const PROTECTED_SEGMENTS = new Set(['agents', 'archive', '_import']);

function normCmp(p) {
  const resolved = path.resolve(p);
  return process.platform === 'win32' || process.platform === 'darwin' ? resolved.toLowerCase() : resolved;
}

/**
 * Resolve nearest existing ancestor via native realpath so junctions/symlinks
 * cannot hide behind not-yet-created subdirectories.
 */
function resolveWithNearestRealAncestor(targetPath) {
  const abs = path.resolve(targetPath);
  const trailing = [];
  let cur = abs;
  while (true) {
    try {
      const real = fs.realpathSync.native(cur);
      return trailing.length ? path.join(real, ...trailing.reverse()) : real;
    } catch {
      const parent = path.dirname(cur);
      if (parent === cur) return abs;
      trailing.push(path.basename(cur));
      cur = parent;
    }
  }
}

function isInsideDir(candidate, dir) {
  const c = normCmp(candidate);
  const d = normCmp(dir);
  return c === d || c.startsWith(d + path.sep);
}

function isForbiddenTarget(resolvedDir) {
  const realTarget = resolveWithNearestRealAncestor(resolvedDir);
  const cmpTarget = normCmp(realTarget);
  const root = normCmp(path.parse(realTarget).root);

  if (cmpTarget === root) return 'Cannot install directly into filesystem root';
  const homeReal = resolveWithNearestRealAncestor(os.homedir());
  if (cmpTarget === normCmp(homeReal)) return 'Cannot install directly into user home root';

  // Never install into ~/.gemini root itself (only allowed inside ~/.gemini/config/plugins/<dir>)
  const geminiReal = resolveWithNearestRealAncestor(path.join(os.homedir(), '.gemini'));
  if (cmpTarget === normCmp(geminiReal)) {
    return 'Cannot install directly into .gemini root directory';
  }
  if (isInsideDir(realTarget, geminiReal)) {
    const allowedPluginsDir = path.join(geminiReal, 'config', 'plugins');
    if (!isInsideDir(realTarget, allowedPluginsDir) || cmpTarget === normCmp(allowedPluginsDir)) {
      return 'Inside .gemini, installation is only permitted into a dedicated subdirectory of config/plugins/';
    }
  }

  // Never install into source repo or any nested directory (handles case differences & ancestor junctions)
  const srcRoot = fs.realpathSync.native(PLUGIN_ROOT);
  if (isInsideDir(realTarget, srcRoot)) {
    return 'Cannot install inside the source repository itself';
  }

  // Protect workspace containers & read-only institution/archive/memory paths
  const segs = realTarget.replace(/\\/g, '/').split('/').filter(Boolean);
  const segsLower = segs.map((s) => s.toLowerCase());
  for (let i = 0; i < segsLower.length; i += 1) {
    if (PROTECTED_SEGMENTS.has(segsLower[i])) {
      return `Cannot install into protected directory segment "${segs[i]}"`;
    }
    if (segsLower[i] === 'institutions' && segsLower[i + 1] === 'memory') {
      return 'Cannot install into protected institutions/memory subtree';
    }
    if (i === 1 && (segsLower[i] === 'class' || segsLower[i] === 'codex')) {
      return `Cannot install into protected read-only root "${segs[i]}"`;
    }
  }

  // Block installing directly onto an existing container root holding registry/locks.json
  if (fs.existsSync(path.join(realTarget, 'registry', 'locks.json'))) {
    return 'Cannot install directly into a protected workspace root containing registry/locks.json';
  }

  return null;
}

function copyTreePureFiles(srcDir, dstDir, copied = []) {
  fs.mkdirSync(dstDir, { recursive: true });
  const entries = fs.readdirSync(srcDir, { withFileTypes: true });
  for (const ent of entries) {
    if (EXCLUDED_NAMES.has(ent.name)) continue;
    const srcPath = path.join(srcDir, ent.name);
    const dstPath = path.join(dstDir, ent.name);
    const lstat = fs.lstatSync(srcPath);
    if (lstat.isSymbolicLink()) continue;
    if (lstat.isDirectory()) {
      copyTreePureFiles(srcPath, dstPath, copied);
    } else if (lstat.isFile()) {
      const buf = fs.readFileSync(srcPath);
      writeFileAtomic(dstPath, buf);
      copied.push(path.relative(PLUGIN_ROOT, srcPath).replace(/\\/g, '/'));
    }
  }
  return copied;
}

/**
 * Pure-file-copy installer for Antigravity or custom target directories.
 * Never creates symlinks, never touches global host config.json, never invokes delete APIs.
 */
export function installPlugin({ host = 'antigravity', targetDir = null, dryRun = false } = {}) {
  let dest;
  if (targetDir) {
    dest = assertSafePath(targetDir, 'targetDir');
  } else if (host === 'antigravity') {
    const geminiDir = path.join(os.homedir(), '.gemini');
    const resolvedGemini = fs.existsSync(geminiDir) ? fs.realpathSync.native(geminiDir) : geminiDir;
    dest = path.join(resolvedGemini, 'config', 'plugins', 'figforge');
  } else {
    throw new Error(`Unsupported host "${host}". Provide --target <dir> for custom hosts.`);
  }

  const forbidden = isForbiddenTarget(dest);
  if (forbidden) {
    throw new Error(`Blocked unsafe install target (${dest}): ${forbidden}`);
  }

  if (dryRun) {
    return {
      ok: true,
      dryRun: true,
      host,
      sourceRoot: PLUGIN_ROOT,
      targetDir: dest,
      hostGlobalConfigTouched: false,
    };
  }

  const copiedFiles = copyTreePureFiles(PLUGIN_ROOT, dest);
  const py = resolvePythonBinary();
  const browser = resolveHeadlessBrowser();

  const localConfig = {
    schemaVersion: '1.0',
    host,
    mode: 'full-plugin',
    installedAt: new Date().toISOString(),
    pluginRoot: dest,
    cliPath: path.join(dest, 'bin', 'figforge.mjs'),
    dataDir: path.join(dest, '.local-data'),
    pythonPath: py || null,
    browserPath: browser || null,
    hostGlobalConfigTouched: false,
  };
  writeFileAtomic(path.join(dest, '.local-config.json'), JSON.stringify(localConfig, null, 2) + '\n');

  return {
    ok: true,
    dryRun: false,
    host,
    targetDir: dest,
    copiedFileCount: copiedFiles.length,
    cliPath: localConfig.cliPath,
    hostGlobalConfigTouched: false,
  };
}

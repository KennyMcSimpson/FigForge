import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const PLUGIN_ROOT = path.resolve(__dirname, '../..');
export const PY_HELPER_PATH = path.join(__dirname, 'py-helper.py');

function readLocalConfig() {
  const cfgPath = path.join(PLUGIN_ROOT, '.local-config.json');
  try {
    if (fs.existsSync(cfgPath)) {
      const raw = fs.readFileSync(cfgPath, 'utf8');
      return JSON.parse(raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw);
    }
  } catch {
    // Ignore malformed local config
  }
  return {};
}

function isExecutableFile(p) {
  if (!p || typeof p !== 'string') return false;
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

function buildPyEnv() {
  const env = {
    ...process.env,
    PYTHONUTF8: '1',
    PYTHONIOENCODING: 'utf-8',
    MPLBACKEND: 'Agg',
  };
  if (process.env.TMP) env.TMP = process.env.TMP;
  if (process.env.TEMP) env.TEMP = process.env.TEMP;
  if (env.TMP && !env.TEMP) env.TEMP = env.TMP;
  if (env.TEMP && !env.TMP) env.TMP = env.TEMP;
  if (process.env.MPLCONFIGDIR) env.MPLCONFIGDIR = process.env.MPLCONFIGDIR;
  return env;
}

function testPythonBinary(exePath) {
  try {
    const res = spawnSync(exePath, ['-c', 'import matplotlib, PIL, numpy; print("OK")'], {
      shell: false,
      windowsHide: true,
      encoding: 'utf8',
      timeout: 8000,
      env: buildPyEnv(),
    });
    return res.status === 0 && String(res.stdout || '').includes('OK');
  } catch {
    return false;
  }
}

let cachedPython = undefined;

/**
 * Resolve a working Python with matplotlib/PIL/numpy.
 * Never calls bare `python` on Windows (avoids WindowsApps 9009 stub).
 */
export function resolvePythonBinary() {
  if (cachedPython !== undefined) return cachedPython;
  const localCfg = readLocalConfig();
  const candidates = [];

  if (process.env.FIGFORGE_PYTHON) candidates.push(process.env.FIGFORGE_PYTHON);
  if (localCfg.pythonPath) candidates.push(localCfg.pythonPath);

  if (process.platform === 'win32') {
    const programData = process.env.ProgramData || 'C:\\ProgramData';
    const localApp = process.env.LOCALAPPDATA || '';
    candidates.push(
      path.join(programData, 'anaconda3', 'python.exe'),
      path.join(programData, 'miniconda3', 'python.exe'),
      localApp ? path.join(localApp, 'anaconda3', 'python.exe') : '',
      localApp ? path.join(localApp, 'miniconda3', 'python.exe') : '',
    );
  } else {
    candidates.push('/usr/bin/python3', '/usr/local/bin/python3', 'python3');
  }

  for (const cand of candidates) {
    if (!cand) continue;
    if (cand !== 'python3' && !isExecutableFile(cand)) continue;
    if (testPythonBinary(cand)) {
      cachedPython = cand;
      return cachedPython;
    }
  }
  cachedPython = null;
  return null;
}

let cachedBrowser = undefined;

/**
 * Resolve system Chromium / Edge / Chrome binary for headless SVG -> PNG/PDF rendering.
 */
export function resolveHeadlessBrowser() {
  if (cachedBrowser !== undefined) return cachedBrowser;
  const localCfg = readLocalConfig();
  const candidates = [];

  if (process.env.FIGFORGE_BROWSER) candidates.push(process.env.FIGFORGE_BROWSER);
  if (localCfg.browserPath) candidates.push(localCfg.browserPath);

  if (process.platform === 'win32') {
    const pf = process.env.ProgramFiles || 'C:\\Program Files';
    const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    candidates.push(
      path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    );
  } else if (process.platform === 'darwin') {
    candidates.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
    );
  } else {
    candidates.push('/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge');
  }

  for (const cand of candidates) {
    if (isExecutableFile(cand)) {
      cachedBrowser = cand;
      return cachedBrowser;
    }
  }
  cachedBrowser = null;
  return null;
}

export function runPyHelper(subcommand, payload, timeoutMs = 45000) {
  const py = resolvePythonBinary();
  if (!py) {
    return { ok: false, skipped: true, reason: 'No Python runtime with matplotlib/PIL/numpy found' };
  }
  const res = spawnSync(py, [PY_HELPER_PATH, subcommand], {
    input: JSON.stringify(payload),
    shell: false,
    windowsHide: true,
    encoding: 'utf8',
    timeout: timeoutMs,
    maxBuffer: 32 * 1024 * 1024,
    env: buildPyEnv(),
  });
  if (res.error) {
    return { ok: false, error: res.error.message };
  }
  if (res.status !== 0) {
    return { ok: false, error: (res.stderr || res.stdout || `exit ${res.status}`).trim() };
  }
  try {
    return JSON.parse(res.stdout);
  } catch (err) {
    return { ok: false, error: `Failed to parse helper JSON: ${err.message}` };
  }
}

/**
 * Execute multiple Python helper operations inside one single-shot process (exits on EOF, zero daemon).
 */
export function runPyBatch(ops, timeoutMs = 60000) {
  if (!Array.isArray(ops) || ops.length === 0) {
    return { ok: true, results: {} };
  }
  return runPyHelper('batch', { ops }, timeoutMs);
}

export function detectEnvironment() {
  const py = resolvePythonBinary();
  const browser = resolveHeadlessBrowser();
  return {
    nodeVersion: process.version,
    platform: process.platform,
    pythonAvailable: Boolean(py),
    pythonPath: py ? path.basename(py) : null,
    headlessBrowserAvailable: Boolean(browser),
    browserName: browser ? path.basename(browser) : null,
  };
}

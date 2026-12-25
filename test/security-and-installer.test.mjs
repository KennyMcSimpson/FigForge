import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { assertSafePath } from '../src/core/util.mjs';
import { installPlugin } from '../src/install/installer.mjs';
import { PLUGIN_ROOT } from '../src/bridge/runtime.mjs';

test('assertSafePath blocks control chars, ADS colons, and Windows device prefixes', () => {
  assert.throws(() => assertSafePath('foo\0bar'), /control characters/i);
  assert.throws(() => assertSafePath('\\\\.\\COM1'), /device path/i);
  assert.throws(() => assertSafePath('C:\\safe\\file.json:hidden'), /alternate data stream/i);
  assert.throws(() => assertSafePath(''), /non-empty/i);
  const ok = assertSafePath(path.join(os.tmpdir(), 'figforge-ok.json'));
  assert.ok(path.isAbsolute(ok));
});

test('installer blocks unsafe targets: filesystem root, home root, and inside source repo', () => {
  const root = path.parse(PLUGIN_ROOT).root;
  assert.throws(() => installPlugin({ targetDir: root }), /Blocked unsafe install target/);
  assert.throws(() => installPlugin({ targetDir: os.homedir() }), /Blocked unsafe install target/);
  assert.throws(() => installPlugin({ targetDir: path.join(PLUGIN_ROOT, 'sub-install') }), /Blocked unsafe install target/);
});

test('installer performs pure file copy with zero symlinks and zero global host config edits', () => {
  const tmpBase = process.env.TEMP || process.env.TMP || os.tmpdir();
  const dest = path.join(tmpBase, `figforge-install-test-${process.pid}-${crypto.randomBytes(3).toString('hex')}`);

  const dry = installPlugin({ targetDir: dest, dryRun: true });
  assert.equal(dry.ok, true);
  assert.equal(dry.dryRun, true);
  assert.equal(fs.existsSync(dest), false);

  const real = installPlugin({ targetDir: dest, dryRun: false });
  assert.equal(real.ok, true);
  assert.equal(real.hostGlobalConfigTouched, false);
  assert.ok(real.copiedFileCount >= 20);
  assert.ok(fs.existsSync(path.join(dest, 'plugin.json')));
  assert.ok(fs.existsSync(path.join(dest, 'bin', 'figforge.mjs')));
  assert.ok(fs.existsSync(path.join(dest, 'skills', 'figforge', 'SKILL.md')));
  assert.ok(fs.existsSync(path.join(dest, '.local-config.json')));
  assert.equal(fs.existsSync(path.join(dest, 'test')), false, 'test/ must be excluded from installed plugin');
  assert.equal(fs.existsSync(path.join(dest, 'scripts')), false, 'scripts/ must be excluded from installed plugin');

  // Verify zero symlinks anywhere inside installed directory
  const checkNoSymlinks = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, ent.name);
      const ls = fs.lstatSync(p);
      assert.equal(ls.isSymbolicLink(), false, `Found unexpected symlink: ${p}`);
      if (ls.isDirectory()) checkNoSymlinks(p);
    }
  };
  checkNoSymlinks(dest);
});

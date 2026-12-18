// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
const test = require('node:test');
const assert = require('node:assert');
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
/* pack-vsix.js runs zip, and these tests read its .vsix with unzip; Windows runners have neither command. */
const runs = (cmd) => !cp.spawnSync(cmd, ['-v'], { stdio: 'ignore' }).error;
const NO_PACK = !(runs('zip') && runs('unzip')) ? 'no zip and unzip commands' : false;

test('build/pack-vsix.js packs the shell\'s own files and nothing else', { skip: NO_PACK }, () => {
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'oap-shell-pack-')), 'x.vsix');
  const r = cp.spawnSync(process.execPath, [path.join(ROOT, 'build', 'pack-vsix.js'), ROOT, '--out', out], { encoding: 'utf8' });
  assert.strictEqual(r.status, 0, r.stderr);
  const list = cp.spawnSync('unzip', ['-Z1', out], { encoding: 'utf8' }).stdout.split('\n').filter((f) => f && !f.endsWith('/')).sort();
  assert.deepStrictEqual(list, ['[Content_Types].xml', 'extension.vsixmanifest', 'extension/LICENSE.txt', 'extension/README.md',
    'extension/ThirdPartyNotices.txt', 'extension/extension.js', 'extension/images/icon.png', 'extension/package.json', 'extension/src/cleanup.js']);
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const manifest = cp.spawnSync('unzip', ['-p', out, 'extension.vsixmanifest'], { encoding: 'utf8' }).stdout;
  assert.match(manifest, new RegExp(`Id="${pkg.name}" Version="${pkg.version.replace(/\./g, '\\.')}" Publisher="${pkg.publisher}"`));
  assert.match(manifest, /ExtensionDependencies" Value="xnervwang\.agent-tower"/);
  assert.match(manifest, /ExtensionKind" Value="workspace"/);
});

test('every file the extension loads is packed', () => {
  const { OWN } = require('../build/pack-vsix');
  const seen = new Set();
  const visit = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const m of fs.readFileSync(file, 'utf8').matchAll(/require\('(\.[^']+)'\)/g)) {
      const dep = require.resolve(path.resolve(path.dirname(file), m[1]));
      const rel = path.relative(ROOT, dep).split(path.sep).join('/');
      assert.ok(OWN.some((o) => rel === o || rel.startsWith(`${o}/`)), `${rel} is packed`);
      if (dep.endsWith('.js')) visit(dep);
    }
  };
  visit(path.join(ROOT, 'extension.js'));
  assert.ok(seen.size >= 2);
});

test('rebaseLinks points relative links and images at the base URLs', () => {
  const { rebaseLinks } = require('../build/pack-vsix');
  const md = '[a](docs/x.md#y) [b](#here) [c](https://example.com/) ![i](images/i.png) [d](./LICENSE)';
  assert.strictEqual(rebaseLinks(md, 'https://h/o/r/blob/s', 'https://h/o/r/raw/s/'),
    '[a](https://h/o/r/blob/s/docs/x.md#y) [b](#here) [c](https://example.com/) ![i](https://h/o/r/raw/s/images/i.png) [d](https://h/o/r/blob/s/LICENSE)');
  assert.strictEqual(rebaseLinks(md, '', ''), md);
});

test('ThirdPartyNotices.txt names both icon files with the OpenCode mark and carries its MIT notice, and is packed', () => {
  const text = fs.readFileSync(path.join(ROOT, 'ThirdPartyNotices.txt'), 'utf8');
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  for (const f of [pkg.icon, 'images/icon.svg']) assert.ok(text.includes(f), `names ${f}`);
  assert.match(text, /packages\/identity\/mark-light\.svg in OpenCode \(https:\/\/github\.com\/anomalyco\/opencode\)/);
  assert.match(text, /^MIT License\n\nCopyright \(c\) 2025 opencode\n/m);
  assert.ok(require('../build/pack-vsix').OWN.includes('ThirdPartyNotices.txt'));
});

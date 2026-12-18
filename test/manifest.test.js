// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
/* The settings as the last full release, 1.22.0, declared them. */
const last = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'v1.22.0-settings.json'), 'utf8'));
const WORDS = new Set(['description', 'markdownDescription', 'enumDescriptions']);
const shape = (spec) => Object.fromEntries(Object.entries(spec).filter(([k]) => !WORDS.has(k)));
const newer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };

test('package.json depends on Agent Tower alone, starts at startup and contributes nothing but its settings', () => {
  assert.deepStrictEqual(pkg.extensionDependencies, ['xnervwang.agent-tower']);
  assert.deepStrictEqual(pkg.activationEvents, ['onStartupFinished']);
  assert.deepStrictEqual(Object.keys(pkg.contributes), ['configuration']);
  assert.strictEqual(pkg.displayName, 'OpenCode Agent Plus', 'Agent Tower names the extension by it');
  assert.strictEqual(`${pkg.publisher}.${pkg.name}`, 'xnervwang.opencode-agent-plus');
  for (const k of ['agentTower', 'agentPlus', 'dependencies', 'devDependencies', 'extensionPack']) assert.ok(!(k in pkg), `no ${k}`);
  assert.ok(fs.existsSync(path.join(ROOT, pkg.main)), pkg.main);
  assert.ok(newer(pkg.version, last.version), `${pkg.version} above ${last.version}`);
});

test('each setting keeps the name, type, values, default and scope of 1.22.0', () => {
  const now = pkg.contributes.configuration;
  assert.strictEqual(now.title, last.configuration.title);
  assert.deepStrictEqual(Object.keys(now.properties), Object.keys(last.configuration.properties));
  for (const [key, spec] of Object.entries(last.configuration.properties)) {
    assert.deepStrictEqual(shape(now.properties[key]), shape(spec), key);
    assert.strictEqual(typeof now.properties[key].description, 'string', key);
  }
  assert.deepStrictEqual(pkg.capabilities.untrustedWorkspaces.restrictedConfigurations, last.restrictedConfigurations);
});

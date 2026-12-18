// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
const test = require('node:test');
const assert = require('node:assert');
const cp = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const cleanup = require('../src/cleanup');

const none = () => false;
const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'oap-shell-')));
function write(file, text = 'x') {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}
function emptyProc(dir) {
  const p = path.join(dir, 'proc');
  fs.mkdirSync(p, { recursive: true });
  return p;
}

/* What earlier releases copied into <root>/opencode-plugin (src/workplan/index.js of 1.22.0), with the bytecode Python
   leaves beside the scripts and the launcher the extension writes. */
function plantCopy(root) {
  const c = path.join(root, 'opencode-plugin');
  write(path.join(c, 'agent-work-plan', 'index.js'), 'module.exports = {};\n');
  for (const n of ['plan_common.py', 'plan_agent.py', 'inject-work-plan.py']) write(path.join(c, 'agent-work-plan', 'hooks', n), '# script\n');
  write(path.join(c, 'agent-work-plan', 'hooks', 'launcher.json'), '{"row":["/usr/bin/python3"]}\n');
  write(path.join(c, 'agent-work-plan', 'hooks', '__pycache__', 'plan_common.cpython-312.pyc'), 'bytecode');
  write(path.join(c, 'agent-work-plan', 'vendor', 'skillfind', 'LICENSE.txt'), 'MIT\n');
  write(path.join(c, 'agent-work-plan', 'vendor', 'skillfind', 'skillfind', 'core.py'), '# core\n');
  for (const n of ['messages', 'retitle', 'skill-search', 'supervisor']) write(path.join(c, 'skills', n, 'SKILL.md'), `# ${n}\n`);
  return c;
}

/* The user's data under <root>, and what other extensions keep beside it in the home folder. */
function plantData(home, root) {
  const files = {
    'plans/ses_0123456789ab.json': '{"rows":[]}', 'plans/ses_0123456789ab.turn': '1', 'plans/ses_0123456789ab.reply.json': '{}',
    'plans/ses_0123456789ab.title.json': '{}', 'plans/config.json': '{"enabled":true,"extensionMarkers":["/gs"]}',
    'plans/client-time-zone.json': '{"timeZone":"UTC"}', 'plans/closed/ses_0123456789ab.json': '{}',
    'plans/stewards-told/ses_0123456789ab.json': '{}', 'plans/retitle/abcdefabcdef.result.json': '{}',
    'plans/windows/999999999.json': '{"pid":999999999}', 'scratch/ses_0123456789ab/figure.png': 'png',
    'opencode/2.4.1/opencode': '#!/bin/sh\n', 'sessions/index.json': '[]', 'opencode-runs.json': '{}', 'opencode-reads.json': '{}',
    'opencode-models.json': '{}', 'opencode-sessions.json': '{}', 'opencode-choices.json': '{}',
    'locks/ses_0123456789ab/owner.json': '{"pid":1}', 'windows/abc.json': '{}',
  };
  for (const [rel, text] of Object.entries(files)) write(path.join(root, rel), text);
  fs.chmodSync(path.join(root, 'opencode', '2.4.1', 'opencode'), 0o755);
  const outside = {
    '.agent-work-plan/source-ids.json': '{"format":1,"opencode":"opencode"}', '.agent-work-plan/python/3.13.1-amd64/python.exe': 'py',
    '.agent-work-plan/asked/python-3.13.1': '', '.agent-plus/switch.json': '{"format":1,"parts":{}}',
    '.agent-tower-chat/opencode-plugin/agent-work-plan/index.js': 'tower', '.agent-tower-chat/opencode-plugin/skills/messages/SKILL.md': 'tower',
    '.claude/settings.json': '{"enabledPlugins":{}}', '.codex/config.toml': 'model = "x"\n',
    'vscode/User/globalStorage/xnervwang.opencode-agent-plus/interrupted-turns/a.json': '{}',
  };
  for (const [rel, text] of Object.entries(outside)) write(path.join(home, rel), text);
  fs.symlinkSync(path.join(root, 'scratch'), path.join(root, 'plans', 'scratch-link'));
}

/*
 * Every entry under `dir` except those under `skip`: type, mode, size, modification time, content hash, link target.
 * The folders in `listed` are compared without their modification time: removing an entry from a folder changes it.
 */
function snapshot(dir, skip = [], listed = []) {
  const out = {};
  const walk = (rel) => {
    const abs = path.join(dir, rel);
    if (skip.some((s) => abs === s || abs.startsWith(s + path.sep))) return;
    const st = fs.lstatSync(abs);
    const e = { mode: st.mode, ...(listed.includes(abs) ? {} : { mtime: st.mtimeMs }) };
    if (st.isSymbolicLink()) e.link = fs.readlinkSync(abs);
    else if (st.isDirectory()) { e.dir = true; for (const n of fs.readdirSync(abs).sort()) walk(path.join(rel, n)); }
    else { e.size = st.size; e.sha = crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex'); }
    out[rel || '.'] = e;
  };
  walk('');
  return out;
}

function setup() {
  const home = tmp();
  const root = path.join(home, '.opencode-agent-plus');
  const copy = plantCopy(root);
  plantData(home, root);
  return { home, root, copy, proc: emptyProc(path.join(home, '..', path.basename(home) + '-proc')) };
}

test('rootDir is OPENCODE_AGENT_PLUS_HOME, else .opencode-agent-plus in the home folder, as earlier releases had it', () => {
  assert.strictEqual(cleanup.rootDir({ env: {}, home: '/h' }), path.join('/h', '.opencode-agent-plus'));
  assert.strictEqual(cleanup.rootDir({ env: { OPENCODE_AGENT_PLUS_HOME: '/x/y' }, home: '/h' }), '/x/y');
});

test('a sweep removes the plugin copy and leaves every other byte in the home folder as it was', () => {
  const { home, root, copy, proc } = setup();
  const before = snapshot(home, [copy], [root]);
  const r = cleanup.sweep({ root, alive: none, platform: 'linux', proc });
  assert.strictEqual(r.state, 'removed', JSON.stringify(r));
  assert.deepStrictEqual(r.removed, ['agent-work-plan', 'skills', 'opencode-plugin']);
  assert.deepStrictEqual(r.left, []);
  assert.strictEqual(fs.existsSync(copy), false);
  assert.deepStrictEqual(snapshot(home, [], [root]), before, 'nothing outside the copy changed: data, links, modes and times');
  assert.match(cleanup.describe(r), new RegExp(`^removed ${copy.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}/agent-work-plan`));
});

test('a sweep runs again without error: a copy already gone is nothing to do, and a half-removed one is finished', () => {
  const { home, root, copy, proc } = setup();
  cleanup.sweep({ root, alive: none, platform: 'linux', proc });
  const after = snapshot(home);
  const again = cleanup.sweep({ root, alive: none, platform: 'linux', proc });
  assert.strictEqual(again.state, 'absent');
  assert.deepStrictEqual(snapshot(home), after, 'a second sweep writes nothing, not even a record that it ran');
  assert.match(cleanup.describe(again), /^nothing to remove: there is no /);

  plantCopy(root);
  fs.rmSync(path.join(copy, 'agent-work-plan'), { recursive: true });
  const half = cleanup.sweep({ root, alive: none, platform: 'linux', proc });
  assert.deepStrictEqual([half.state, half.removed], ['removed', ['skills', 'opencode-plugin']]);
  assert.strictEqual(cleanup.sweep({ root, alive: none, platform: 'linux', proc }).state, 'absent');
});

test('a sweep leaves what earlier releases did not make: other files, and links or files under their two names', () => {
  const { home, root, copy, proc } = setup();
  const elsewhere = path.join(home, 'my-skills');
  write(path.join(elsewhere, 'mine', 'SKILL.md'), 'mine');
  fs.rmSync(path.join(copy, 'skills'), { recursive: true });
  fs.symlinkSync(elsewhere, path.join(copy, 'skills'));
  write(path.join(copy, 'notes.txt'), 'kept');
  const before = snapshot(home, [path.join(copy, 'agent-work-plan')], [copy]);
  const r = cleanup.sweep({ root, alive: none, platform: 'linux', proc });
  assert.strictEqual(r.state, 'removed');
  assert.deepStrictEqual(r.removed, ['agent-work-plan']);
  assert.deepStrictEqual(r.left, ['skills', 'notes.txt']);
  assert.deepStrictEqual(snapshot(home, [], [copy]), before, 'the link, what it leads to and the other file stay');
  assert.match(cleanup.describe(r), /; left skills, notes\.txt in .*, which no earlier release made$/);

  for (const make of [(p) => fs.symlinkSync(elsewhere, p), (p) => write(p, 'a file')]) {
    const h = tmp();
    const rt = path.join(h, '.opencode-agent-plus');
    fs.mkdirSync(rt, { recursive: true });
    make(path.join(rt, 'opencode-plugin'));
    const b = snapshot(h);
    const x = cleanup.sweep({ root: rt, alive: none, platform: 'linux', proc });
    assert.deepStrictEqual([x.state, x.left], ['left', ['opencode-plugin']]);
    assert.deepStrictEqual(snapshot(h), b);
  }
  assert.ok(fs.existsSync(path.join(elsewhere, 'mine', 'SKILL.md')));
});

test('the copy waits while an earlier release still runs in another window, and goes once that window has gone', () => {
  const { home, root, copy, proc } = setup();
  const windows = path.join(root, 'plans', 'windows');
  write(path.join(windows, '4242.json'), '{"pid":4242}');
  write(path.join(windows, `${process.pid}.json`), '{}');
  write(path.join(windows, 'notes.json'), '{}');
  const stale = path.join(windows, '5151.json');
  write(stale, '{"pid":5151}');
  const old = (Date.now() - cleanup.FRESH_MS - 60000) / 1000;
  fs.utimesSync(stale, old, old);
  const before = snapshot(home);
  const live = new Set([4242, 5151, process.pid]);
  const r = cleanup.sweep({ root, alive: (pid) => live.has(pid), platform: 'linux', proc });
  assert.strictEqual(r.state, 'waiting');
  assert.deepStrictEqual(r.windows, [4242], 'only a fresh entry of a live process other than this one counts');
  assert.deepStrictEqual(snapshot(home), before, 'nothing is touched while waiting');
  assert.match(cleanup.describe(r), /stays for now: an earlier release still runs in the window of process 4242\. Looking again in 2 minutes$/);
  live.delete(4242);
  assert.strictEqual(cleanup.sweep({ root, alive: (pid) => live.has(pid), platform: 'linux', proc }).state, 'removed');
  assert.strictEqual(fs.existsSync(copy), false);
  assert.ok(fs.existsSync(path.join(windows, '4242.json')), 'the window entries are data and stay');
});

test('on Linux the copy waits while a process has a path in it in its environment', () => {
  const { home, root, copy, proc } = setup();
  const env = (pid, text) => write(path.join(proc, String(pid), 'environ'), text);
  env(100, `PATH=/usr/bin\0OPENCODE_AGENT_PLUS_HOOKS_DIR=${path.join(copy, 'agent-work-plan', 'hooks')}\0`);
  env(101, `OPENCODE_CONFIG_CONTENT={"plugins":["${path.join(copy, 'agent-work-plan')}"]}\0`);
  env(102, `OPENCODE_AGENT_PLUS_HOOKS_DIR=${path.join(home, '.agent-tower-chat', 'opencode-plugin', 'agent-work-plan', 'hooks')}\0`);
  env(103, `OPENCODE_AGENT_PLUS_HOME=${root}\0OPENCODE_BIN=${path.join(root, 'opencode', '2.4.1', 'opencode')}\0`);
  env(process.pid, `X=${copy}/agent-work-plan\0`);
  write(path.join(proc, 'self', 'environ'), `X=${copy}/\0`);
  fs.mkdirSync(path.join(proc, '104'));
  const r = cleanup.sweep({ root, alive: none, platform: 'linux', proc });
  assert.deepStrictEqual([r.state, r.processes], ['waiting', [100, 101]]);
  assert.match(cleanup.describe(r), /process 100, 101 has it in its environment/);
  assert.strictEqual(cleanup.sweep({ root, alive: none, platform: 'darwin', proc }).state, 'removed', 'other systems cannot tell');
  assert.strictEqual(fs.existsSync(copy), false);
});

test('on Linux a real process started with the copy in its environment holds it back, under its real path too',
  { skip: process.platform !== 'linux' || !fs.existsSync('/proc/self/environ') }, async () => {
    const { home, root, copy } = setup();
    const linked = path.join(home, 'linked-home');
    fs.symlinkSync(home, linked);
    const child = cp.spawn('sleep', ['30'], { env: { PATH: process.env.PATH, OPENCODE_AGENT_PLUS_HOOKS_DIR: path.join(copy, 'agent-work-plan', 'hooks') }, stdio: 'ignore' });
    try {
      await new Promise((resolve) => child.once('spawn', resolve));
      for (const r of [root, path.join(linked, '.opencode-agent-plus')]) {
        const x = cleanup.sweep({ root: r, alive: none });
        assert.strictEqual(x.state, 'waiting', r);
        assert.ok(x.processes.includes(child.pid), r);
      }
    } finally { child.kill(); }
    await new Promise((resolve) => child.once('exit', resolve));
    assert.strictEqual(cleanup.sweep({ root, alive: none }).state, 'removed');
  });

test('start sweeps at once, again every two minutes while it waits or fails, logs each change once and stops when done', () => {
  const { root, copy, proc } = setup();
  const live = new Set();
  const alive = (pid) => live.has(pid);
  const timers = [];
  const fake = { setInterval: (fn, ms) => { const t = { fn, ms, cleared: false }; timers.push(t); return t; }, clearInterval: (t) => { t.cleared = true; } };
  const lines = [];
  const s = cleanup.start({ root, alive, platform: 'linux', proc, timers: fake, log: (l) => lines.push(l) });
  assert.strictEqual(s.first.state, 'removed', 'nothing runs from it');
  assert.deepStrictEqual(timers, [], 'no timer once it is done');

  plantCopy(root);
  write(path.join(root, 'plans', 'windows', '4242.json'), '{}');
  live.add(4242);
  const w = cleanup.start({ root, alive, platform: 'linux', proc, timers: fake, log: (l) => lines.push(l) });
  assert.strictEqual(w.first.state, 'waiting');
  assert.strictEqual(timers.length, 1);
  assert.strictEqual(timers[0].ms, cleanup.RETRY_MS);
  timers[0].fn();
  timers[0].fn();
  assert.strictEqual(lines.filter((l) => /stays for now/.test(l)).length, 1, 'the same outcome is logged once');
  live.delete(4242);
  timers[0].fn();
  assert.strictEqual(timers[0].cleared, true);
  assert.strictEqual(fs.existsSync(copy), false);
  assert.match(lines[lines.length - 1], /^removed /);
  w.dispose();
  s.dispose();
});

test('a removal that fails is tried again and said in the log', { skip: process.platform === 'win32' || (process.getuid && process.getuid() === 0) }, () => {
  const { root, copy, proc } = setup();
  fs.chmodSync(copy, 0o500);
  const timers = [];
  const fake = { setInterval: (fn, ms) => { const t = { fn, ms, cleared: false }; timers.push(t); return t; }, clearInterval: (t) => { t.cleared = true; } };
  const lines = [];
  const s = cleanup.start({ root, alive: none, platform: 'linux', proc, timers: fake, log: (l) => lines.push(l) });
  try {
    assert.strictEqual(s.first.state, 'failed');
    assert.match(lines[0], /^removing .* failed: .*\. Trying again in 2 minutes$/);
    assert.strictEqual(timers.length, 1);
  } finally { fs.chmodSync(copy, 0o700); }
  timers[0].fn();
  assert.strictEqual(timers[0].cleared, true);
  assert.strictEqual(fs.existsSync(copy), false);
  s.dispose();
});

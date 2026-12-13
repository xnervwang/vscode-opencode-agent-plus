// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/* Tests for src/host/source-id.js: the id picked at activation, the source-ids.json it writes, and the modules and the
   supervisors' table that read the id. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const fake = require('./fake-vscode');

fake.install(fake.create().vscode);
const ownId = require('../../src/host/source-id');
const ids = require('../../src/shared/source-ids');
const { supervisorsIn } = require('../../src/host/supervisor-marks');
const workplan = require('../../src/workplan');

const declared = (n) => ({ packageJSON: { agentPlus: { protocol: 1, sourceIds: n } } });
const extensions = (have) => ({ getExtension: (id) => have[id] || undefined });
const ALL = { 'xnervwang.agent-plus': declared(2), 'xnervwang.claude-code-plus': declared(2), 'xnervwang.codex-plus': declared(2) };

function withHome(fn) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'oap-source-id-'));
  const before = process.env.AGENT_WORK_PLAN_HOME;
  process.env.AGENT_WORK_PLAN_HOME = home;
  ownId.reset();
  try { return fn(home); } finally {
    ownId.reset();
    if (before === undefined) delete process.env.AGENT_WORK_PLAN_HOME; else process.env.AGENT_WORK_PLAN_HOME = before;
    fs.rmSync(home, { recursive: true, force: true });
  }
}
const file = (home) => path.join(home, ids.FILE);

test('before decide() runs, current() gives the earlier id', () => withHome(() => {
  assert.equal(ownId.current(), 'opencode-plus');
}));

test('with every reader declaring sourceIds 2, the new id is picked and source-ids.json written', () => withHome((home) => {
  const got = ownId.decide(extensions(ALL), { now: () => 1234 });
  assert.deepEqual(got, { id: 'opencode', waitsOn: [] });
  assert.equal(ownId.current(), 'opencode');
  assert.deepEqual(JSON.parse(fs.readFileSync(file(home), 'utf8')), { format: 1, opencode: 'opencode', at: 1234 });
  assert.deepEqual(workplan.pluginEnv({ hooksDir: '/h', home: '/o' }).AGENT_PLUS_OPENCODE_ID, 'opencode',
    'the processes the extension starts are told the id its window registered');
}));

test('a reader that is not installed does not hold the move back; Agent Plus must be there', () => withHome((home) => {
  assert.deepEqual(ownId.decide(extensions({ 'xnervwang.agent-plus': declared(2) })), { id: 'opencode', waitsOn: [] });
  ownId.reset();
  fs.rmSync(file(home));
  assert.deepEqual(ownId.decide(extensions({})), { id: 'opencode-plus', waitsOn: ['xnervwang.agent-plus'] });
  assert.equal(fs.existsSync(file(home)), false);
}));

test('a reader without the declaration, or with a smaller one, keeps the earlier id and leaves the file alone', () => withHome((home) => {
  const older = { ...ALL, 'xnervwang.codex-plus': { packageJSON: { agentPlus: { protocol: 1 } } }, 'xnervwang.claude-code-plus': declared(1) };
  assert.deepEqual(ownId.decide(extensions(older)), { id: 'opencode-plus', waitsOn: ['xnervwang.claude-code-plus', 'xnervwang.codex-plus'] });
  assert.equal(ownId.current(), 'opencode-plus');
  assert.equal(fs.existsSync(file(home)), false);
  assert.equal(workplan.pluginEnv({ hooksDir: '/h', home: '/o' }).AGENT_PLUS_OPENCODE_ID, 'opencode-plus');
}));

test('a later window that keeps the earlier id leaves source-ids.json naming the new one', () => withHome((home) => {
  ownId.decide(extensions(ALL), { now: () => 5 });
  ownId.reset();
  const got = ownId.decide(extensions({ ...ALL, 'xnervwang.codex-plus': declared(0) }));
  assert.equal(got.id, 'opencode-plus');
  assert.equal(JSON.parse(fs.readFileSync(file(home), 'utf8')).opencode, 'opencode');
}));

test('a key names this extension\'s conversation with either id', () => {
  assert.deepEqual(['opencode:ses_a', 'opencode-plus:ses_a', 'codex:ses_a', 'opencode:', 'ses_a', null].map(ownId.sessionOfKey), ['ses_a', 'ses_a', '', '', '', '']);
});

test('the supervisors\' table names a supervisor under either id', () => {
  const table = { version: 5, stewards: {
    'opencode-plus:ses_old00000000000000000': { manages: ['codex:t1'], at: 1 },
    'opencode:ses_new00000000000000000': { all: true, at: 2 },
  } };
  assert.deepEqual([...supervisorsIn(table)].sort(), ['ses_new00000000000000000', 'ses_old00000000000000000']);
});

test('each module that exports the id gives the one decide() picked', () => withHome(() => {
  const planBar = require('../../src/host/plan-bar');
  const links = require('../../src/host/conversation-links');
  const model = require('../../src/host/model-file');
  const steward = require('../../src/host/steward');
  const ap = require('../../src/host/agentplus-source');
  assert.deepEqual([planBar.SOURCE, links.SOURCE, model.AGENT, steward.SOURCE_ID, ap.ID], Array(5).fill('opencode-plus'));
  ownId.decide(extensions(ALL));
  assert.deepEqual([planBar.SOURCE, links.SOURCE, model.AGENT, steward.SOURCE_ID, ap.ID], Array(5).fill('opencode'));
}));

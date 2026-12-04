// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The shared inject-work-plan.py as this extension ships it, run on an OpenCode conversation's plan: it reminds a
 * conversation without a lead supervisor to keep its title up to date after a compaction and when a new top-level row comes a
 * day after the title record, and says nothing of it while the steward file this extension keeps beside the plan names
 * a lead.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const HOOKS = path.join(__dirname, '..', '..', 'opencode-plugin', 'agent-work-plan', 'hooks');
const SID = 'ses_titlehint00000000000a';
const HINT = /Rename this conversation with the retitle skill when its title is still a placeholder/;
const DAY = 24 * 60 * 60 * 1000;
const python = ['python3', 'python'].find((p) => cp.spawnSync(p, ['-c', 'import sys; assert sys.version_info >= (3, 7)']).status === 0);
/* The hooks read Claude Code Plus's supervisors' table from here too; an empty one keeps this machine's own out. */
const CLAUDE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'na-title-hint-claude-'));

function setup() {
  const plans = fs.mkdtempSync(path.join(os.tmpdir(), 'na-title-hint-'));
  const plan = path.join(plans, `${SID}.json`);
  const env = { ...process.env, OPENCODE_AGENT_PLUS_PLAN_TOOLS: 'tools', PYTHONDONTWRITEBYTECODE: '1', CLAUDE_CONFIG_DIR: CLAUDE_DIR };
  let turn = 0;
  const add = (title) => {
    const r = cp.spawnSync(python, [path.join(HOOKS, 'plan-row.py'), plan, 'add', '--', 'todo', title], { encoding: 'utf8', env });
    assert.equal(r.status, 0, r.stderr);
  };
  /* The text this turn injects. */
  const inject = () => {
    const payload = { hook_event_name: 'UserPromptSubmit', session_id: SID, turn_id: `t${++turn}`, prompt: 'go on', cwd: plans, in_panel: true };
    const r = cp.spawnSync(python, [path.join(HOOKS, 'inject-work-plan.py'), plans], { input: JSON.stringify(payload), encoding: 'utf8', env });
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout).hookSpecificOutput.additionalContext;
  };
  const side = (suffix, body) => fs.writeFileSync(path.join(plans, `${SID}${suffix}`), typeof body === 'string' ? body : JSON.stringify(body));
  return { plans, add, inject, side };
}

test('with no supervisor, a compaction or a new top-level row brings the title reminder', { skip: !python && 'no Python 3.7 or later here' }, () => {
  const t = setup();
  t.add('First');
  assert.doesNotMatch(t.inject(), HINT, 'the first injection only shows the plan');
  t.add('Second');
  assert.match(t.inject(), HINT, 'a new top-level row and no title record');
  assert.doesNotMatch(t.inject(), HINT, 'the same plan again');
  t.side('.compacted', 'after-compaction-1');
  assert.match(t.inject(), HINT, 'the first injection after a compaction');
  assert.doesNotMatch(t.inject(), HINT, 'and only the first');
});

test('a new top-level row reminds only once the title record is a day old', { skip: !python && 'no Python 3.7 or later here' }, () => {
  const t = setup();
  t.add('First');
  t.inject();
  t.side('.title.json', { format: 1, title: 'Parser rewrite', by: 'self', at: Date.now() - 2 * 60 * 60 * 1000, steward: '' });
  t.add('Second');
  assert.doesNotMatch(t.inject(), HINT, 'renamed two hours ago');
  t.side('.title.json', { format: 1, title: 'Parser rewrite', by: 'self', at: Date.now() - DAY - 60000, steward: '' });
  t.add('Third');
  assert.match(t.inject(), HINT, 'renamed more than a day ago');
});

/* The plugin's prompt hook: what it keeps in the message's metadata for the model. */
async function pluginTurns() {
  const plugin = require('../../opencode-plugin/agent-work-plan/index.js');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'na-title-hint-plugin-'));
  const hooks = path.join(root, 'hooks');
  const home = path.join(root, 'home');
  fs.mkdirSync(hooks);
  fs.mkdirSync(path.join(home, 'plans'), { recursive: true });
  for (const n of fs.readdirSync(HOOKS)) if (n.endsWith('.py')) fs.copyFileSync(path.join(HOOKS, n), path.join(hooks, n));
  const exe = cp.spawnSync(python, ['-c', 'import sys; print(sys.executable)'], { encoding: 'utf8' }).stdout.trim();
  fs.writeFileSync(path.join(hooks, 'launcher.json'), JSON.stringify({ row: [exe] }));
  const saved = { hooks: process.env.OPENCODE_AGENT_PLUS_HOOKS_DIR, home: process.env.OPENCODE_AGENT_PLUS_HOME, claude: process.env.CLAUDE_CONFIG_DIR };
  process.env.OPENCODE_AGENT_PLUS_HOOKS_DIR = hooks;
  process.env.OPENCODE_AGENT_PLUS_HOME = home;
  process.env.CLAUDE_CONFIG_DIR = CLAUDE_DIR;
  const hooked = {};
  const ctx = {
    app: { version: '2.4.1' },
    location: { directory: root },
    session: { async hook(name, cb) { hooked[name] = cb; return { dispose: async () => {} }; }, async context() { return []; }, async synthetic() { return {}; } },
    tool: { async transform(cb) { cb({ add: () => {} }); return { dispose: async () => {} }; } },
    event: { subscribe: ({ signal }) => (async function* idle() { await new Promise((r) => signal.addEventListener('abort', r)); })() },
  };
  const stop = await plugin.setup(ctx);
  const plans = path.join(home, 'plans');
  let n = 0;
  return {
    plans,
    add: (title) => cp.spawnSync(exe, [path.join(hooks, 'plan-row.py'), path.join(plans, `${SID}.json`), 'add', '--', 'todo', title],
      { env: { ...process.env, OPENCODE_AGENT_PLUS_PLAN_TOOLS: 'tools' } }).status,
    side: (suffix, body) => fs.writeFileSync(path.join(plans, `${SID}${suffix}`), typeof body === 'string' ? body : JSON.stringify(body)),
    async turn() {
      const ev = { sessionID: SID, messageID: `msg_${++n}`, prompt: { text: 'go on', files: [] }, metadata: {} };
      await hooked.prompt(ev);
      return String((ev.metadata || {}).agentWorkPlan || '');
    },
    async stop() {
      await stop();
      for (const [k, v] of [['OPENCODE_AGENT_PLUS_HOOKS_DIR', saved.hooks], ['OPENCODE_AGENT_PLUS_HOME', saved.home], ['CLAUDE_CONFIG_DIR', saved.claude]]) {
        if (v === undefined) delete process.env[k]; else process.env[k] = v;
      }
    },
  };
}

test('through the plugin, a turn carries the title reminder after a compaction, unless the conversation has a lead supervisor', { skip: !python && 'no Python 3.7 or later here' }, async () => {
  const p = await pluginTurns();
  try {
    assert.equal(p.add('First'), 0);
    assert.doesNotMatch(await p.turn(), HINT);
    p.side('.compacted', 'after-compaction-1');
    const after = await p.turn();
    assert.match(after, /^<system-update>\n/);
    assert.match(after, HINT, 'the first turn after a compaction');
    const lead = { sourceId: 'claude-code-plus', sessionId: 'aaaaaaaa-1111-4222-8333-444444444444', title: 'Lead', open: true };
    p.side('.steward.json', { format: 1, sourceId: lead.sourceId, sessionId: lead.sessionId, stewards: [lead], lead });
    p.side('.compacted', 'after-compaction-2');
    const led = await p.turn();
    assert.match(led, /Your lead supervisor is "Lead"/, 'the turn names the lead');
    assert.doesNotMatch(led, HINT, 'and has no title reminder');
  } finally { await p.stop(); }
});

test('while the steward file names a lead supervisor there is no title reminder; one that only observes does not stop it', { skip: !python && 'no Python 3.7 or later here' }, () => {
  const t = setup();
  const lead = { sourceId: 'claude-code-plus', sessionId: 'aaaaaaaa-1111-4222-8333-444444444444', title: 'Lead', open: true };
  t.side('.steward.json', { format: 1, sourceId: lead.sourceId, sessionId: lead.sessionId, stewards: [lead], lead });
  t.add('First');
  t.inject();
  t.add('Second');
  assert.doesNotMatch(t.inject(), HINT, 'a new top-level row');
  t.side('.compacted', 'after-compaction-1');
  assert.doesNotMatch(t.inject(), HINT, 'after a compaction');
  t.side('.steward.json', { format: 1, stewards: [], lead: null });
  t.side('.compacted', 'after-compaction-2');
  assert.match(t.inject(), HINT, 'observed by supervisors but led by none');
});

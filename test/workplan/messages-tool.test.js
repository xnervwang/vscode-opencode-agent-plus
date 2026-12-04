// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The plugin's list_conversations and message_conversation tools. First against a fake OpenCode 2 context with a
 * stand-in message-tool.py written in JavaScript (as test/workplan/plugin.test.js does): when the tools are in the set,
 * what each passes the script, and what it returns. Then the real message-tool.py and the shared messaging.py with this
 * machine's Python, the test taking each request as an Agent Plus window would: the request's fields for a message to a
 * Claude Code, a Codex and another OpenCode conversation, and what the model is told of each answer. Those are skipped
 * where no Python 3 is found.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { PYTHONS } = require('../../src/shared/python-runtime');

const plugin = require('../../opencode-plugin/agent-work-plan/index.js');

const HOOKS = path.join(__dirname, '..', '..', 'opencode-plugin', 'agent-work-plan', 'hooks');
const SID = 'ses_df3c28ab2ffe0TYFbXAnoBpqy6';
const CC = '3f2b6c1e-0000-4000-8000-0000000000cc';
const CX = '0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a61';
const OC2 = 'ses_0000000000BBBBBBBBBBBBBB';
const TARGETS = [
  ['a Claude Code conversation', `claude-code:${CC}`, 'Release work'],
  ['a Codex conversation', `codex:${CX}`, 'Docs pass'],
  ['another OpenCode conversation', `opencode-plus:${OC2}`, 'Parser fix'],
];

const STAND_IN = `
let input = '';
process.stdin.on('data', (d) => { input += d; });
process.stdin.on('end', () => {
  require('fs').appendFileSync(process.env.FAKE_LOG, input + '\\n');
  const asked = JSON.parse(input);
  if (asked.text === 'slow') { setTimeout(() => {}, 60000); return; }
  console.log('ANSWER ' + asked.kind + ' ' + (asked.to || ''));
});
`;

function makeEnv({ messages = true, script = true } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oap-msgtool-'));
  const hooks = path.join(root, 'hooks');
  const home = path.join(root, 'home');
  const agentPlus = path.join(root, 'agent-plus');
  fs.mkdirSync(hooks);
  fs.mkdirSync(path.join(home, 'plans'), { recursive: true });
  if (messages) fs.mkdirSync(path.join(agentPlus, 'messages'), { recursive: true });
  if (script) fs.writeFileSync(path.join(hooks, 'message-tool.py'), STAND_IN);
  fs.writeFileSync(path.join(hooks, 'launcher.json'), JSON.stringify({ row: [process.execPath] }));
  const log = path.join(root, 'asked.jsonl');
  process.env.OPENCODE_AGENT_PLUS_HOOKS_DIR = hooks;
  process.env.OPENCODE_AGENT_PLUS_HOME = home;
  process.env.AGENT_WORK_PLAN_HOME = agentPlus;
  process.env.FAKE_LOG = log;
  return { root, hooks, agentPlus, asked: () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []) };
}

function fakeCtx() {
  const hooks = {};
  const toolRegs = [];
  const ctx = {
    app: { version: '2.4.1' },
    location: { directory: '/work/repo' },
    session: {
      async hook(name, cb) { hooks[name] = cb; return { dispose: async () => { delete hooks[name]; } }; },
      async context() { return []; },
      async synthetic() { return { id: 'x' }; },
    },
    tool: {
      async transform(cb) {
        const added = [];
        cb({ add: (t) => added.push(t) });
        const reg = { added, disposed: false, dispose: async () => { reg.disposed = true; } };
        toolRegs.push(reg);
        return reg;
      },
    },
    model: { async list() { return []; } },
    event: { subscribe({ signal }) { return (async function* () { await new Promise((r) => signal.addEventListener('abort', r)); })(); } },
  };
  const tool = (name) => toolRegs.filter((r) => !r.disposed).flatMap((r) => r.added).find((t) => t.name === name);
  return { ctx, hooks, tool };
}

test("the two tools are in the set while Agent Plus takes messages on this machine, and message_conversation's description is the messages skill", async () => {
  makeEnv();
  const f = fakeCtx();
  const stop = await plugin.setup(f.ctx);
  try {
    assert.ok(f.tool('list_conversations') && f.tool('message_conversation') && f.tool('set_title'));
    assert.deepEqual(f.tool('list_conversations').input, { type: 'object', additionalProperties: false, properties: {} });
    assert.deepEqual(f.tool('message_conversation').input.required, ['to', 'text']);
    const skill = fs.readFileSync(path.join(__dirname, '..', '..', 'opencode-plugin', 'skills', 'messages', 'SKILL.md'), 'utf8');
    const said = f.tool('message_conversation').description;
    assert.match(said, /^Send a message to another conversation on this machine through Agent Plus\./);
    assert.ok(said.includes('# Message another conversation') && said.includes('Call `message_conversation` with `to` set to the conversation key'));
    assert.ok(!said.includes('---\nname: messages') && !said.includes('<!-- Source:'), 'without the skill\'s frontmatter and source line');
    assert.ok(skill.includes('## Handle a message you receive') && said.includes('## Handle a message you receive'));
  } finally { await stop(); }
});

test("without Agent Plus's messages folder, or without the script, the two tools are left out", async () => {
  for (const env of [{ messages: false }, { script: false }]) {
    makeEnv(env);
    const f = fakeCtx();
    const stop = await plugin.setup(f.ctx);
    try {
      assert.equal(f.tool('list_conversations'), undefined, JSON.stringify(env));
      assert.equal(f.tool('message_conversation'), undefined);
      assert.ok(f.tool('set_title'));
    } finally { await stop(); }
  }
});

test('each tool passes message-tool.py the session that runs it, the key and the text as they are, and returns what it says', async () => {
  const env = makeEnv();
  const f = fakeCtx();
  const stop = await plugin.setup(f.ctx);
  try {
    const list = await f.tool('list_conversations').execute({}, { sessionID: SID });
    assert.deepEqual(list, { content: 'ANSWER list' });
    const text = '  Please rebase onto main.\n\nThanks.  ';
    for (const [, key] of TARGETS) {
      assert.deepEqual(await f.tool('message_conversation').execute({ to: key, text }, { sessionID: SID }), { content: `ANSWER send ${key}` });
    }
    assert.deepEqual(env.asked(), [{ kind: 'list', session: SID }, ...TARGETS.map(([, key]) => ({ kind: 'send', session: SID, to: key, text }))]);
    assert.match((await f.tool('message_conversation').execute({ to: 'x:y', text: 'hi' }, { sessionID: 'not-a-session' })).content, /^Not sent: this conversation's id/);
  } finally { await stop(); }
});

test('stopping the turn ends the wait, and the tool says when Python is missing', async () => {
  makeEnv();
  const f = fakeCtx();
  const stop = await plugin.setup(f.ctx);
  try {
    const abort = new AbortController();
    const going = f.tool('message_conversation').execute({ to: `codex:${CX}`, text: 'slow' }, { sessionID: SID, abort: abort.signal });
    setTimeout(() => abort.abort(), 300);
    assert.match((await going).content, /^The turn was stopped while the tool waited/);
  } finally { await stop(); }
  const env = makeEnv();
  fs.writeFileSync(path.join(env.hooks, 'launcher.json'), JSON.stringify({ row: [path.join(env.root, 'no-such-python')] }));
  const g = fakeCtx();
  const stop2 = await plugin.setup(g.ctx);
  try {
    assert.equal((await g.tool('list_conversations').execute({}, { sessionID: SID })).content, 'Not listed: messages need Python 3, which was not found on this machine.');
  } finally { await stop2(); }
});

/* ---------- the real script ---------- */

const python = PYTHONS.find(([cmd, ...pre]) => {
  const r = cp.spawnSync(cmd, [...pre, '-c', 'import sys; print(sys.version_info[0])'], { encoding: 'utf8', windowsHide: true });
  return r.status === 0 && String(r.stdout).trim() === '3';
}) || null;

/* Runs message-tool.py on `asked`, taking its request as an Agent Plus window would with `answer(request)`; resolves
   to { said, request }. */
function realTool(asked, answer) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'oap-msgtool-real-'));
  const dir = path.join(home, 'messages');
  let request = null;
  const timer = setInterval(() => {
    let names = [];
    try { names = fs.readdirSync(dir); } catch (_) { return; }
    for (const n of names) {
      if (!/^[0-9a-z]{12,40}\.json$/.test(n)) continue;
      const file = path.join(dir, n);
      try { request = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { continue; }
      fs.renameSync(file, file.replace(/\.json$/, '.claimed'));
      const key = n.slice(0, -5);
      fs.writeFileSync(path.join(dir, `${key}.result.json`), JSON.stringify({ format: 1, key, at: Date.now(), ...answer(request) }));
      fs.unlinkSync(path.join(dir, `${key}.claimed`));
    }
  }, 50);
  return new Promise((resolve) => {
    const child = cp.spawn(python[0], [...python.slice(1), path.join(HOOKS, 'message-tool.py')],
      { env: { ...process.env, AGENT_WORK_PLAN_HOME: home, PYTHONDONTWRITEBYTECODE: '1', PYTHONIOENCODING: 'utf-8' }, windowsHide: true });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.on('close', () => { clearInterval(timer); resolve({ said: out.trim(), request }); });
    child.stdin.end(JSON.stringify(asked));
  });
}

for (const [who, key, title] of TARGETS) {
  test(`message_conversation to ${who}: the request names this conversation as the sender and holds the text as typed, and the model is told it was sent`,
    { skip: !python && 'no Python 3' }, async () => {
      const text = 'Please rebase onto main.\n\nThanks.';
      const { said, request } = await realTool({ kind: 'send', session: SID, to: key, text },
        () => ({ outcome: 'submitted', reason: '', to: key, title, count: 1, max: 5 }));
      assert.deepEqual({ ...request, key: 'k', at: 0 }, { format: 1, kind: 'send', from: { sourceId: 'opencode-plus', sessionId: SID }, via: 'tool', to: key, text, key: 'k', at: 0 });
      assert.equal(said, `Sent: "${title}" (${key}) has the message. That is 1 of the 5 messages in a row the two of you may send before the user writes in either.`);
    });
}

test('what the model is told when the message waits in a box or is refused at the limit, of a list, and of a request the script cannot read',
  { skip: !python && 'no Python 3' }, async () => {
    const [, key, title] = TARGETS[0];
    const drafted = await realTool({ kind: 'send', session: SID, to: key, text: 'x' }, () => ({ outcome: 'drafted', to: key, title, count: 2, max: 5 }));
    assert.match(drafted.said, /^Not sent yet: the message is in the input box of "Release work" \(claude-code:[^)]+\), and its user sends it from there or not at all\./);
    const limit = await realTool({ kind: 'send', session: SID, to: key, text: 'x' }, () => ({ outcome: 'refused', reason: 'this conversation and "Release work" have sent each other 5 messages in a row', to: key, title, count: 5, max: 5 }));
    assert.equal(limit.said, 'Not sent: this conversation and "Release work" have sent each other 5 messages in a row.');
    const listed = await realTool({ kind: 'list', session: SID }, () => ({ outcome: 'listed', max: 5,
      conversations: [{ key, title, agent: 'Claude Code Plus', open: true, running: true, channel: 'agent-plus' }] }));
    assert.equal(listed.said, ['Conversations this one can message (1):',
      `- "Release work" (${key}), Claude Code Plus, open in a VS Code window: send with message_conversation to ${key}`,
      'Two conversations may send each other at most 5 messages in a row; the count starts again when the user writes in either.'].join('\n'));
    const bad = cp.spawnSync(python[0], [...python.slice(1), path.join(HOOKS, 'message-tool.py')], { input: 'not json', encoding: 'utf8' });
    assert.deepEqual([bad.status, bad.stdout.trim()], [2, "Not done: the tool's request could not be read."]);
  });

// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * An OpenCode conversation as a supervisor, through the plugin against a fake OpenCode 2 context, with the real
 * supervise-tool.py, the shared supervising.py, peeking.py and steward.py, and this machine's Python. Claude Code
 * Plus's table is written in the form its Supervisor panel uses, and the test stands in for its window: it takes each
 * request from the relay folder, has the extension's checks (src/host/supervise.js) confirm it from the call the
 * request carries, and answers. The tests cover which tools are in the set, what each passes and returns, and what each
 * turn of a supervisor carries: its list, and the supervisor skill when it has not had it since its last compaction.
 * Skipped where no Python 3 is found.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { PYTHONS } = require('../../src/shared/python-runtime');
const { createSuperviseChecks } = require('../../src/host/supervise');

const plugin = require('../../opencode-plugin/agent-work-plan/index.js');

const ROOT = path.join(__dirname, '..', '..');
const HOOKS = path.join(ROOT, 'opencode-plugin', 'agent-work-plan', 'hooks');
const SKILL = path.join(ROOT, 'opencode-plugin', 'skills', 'supervisor', 'SKILL.md');
const SUP = 'ses_0000000000SUPERVISOR001';
const OTHER = 'ses_0000000000NOTASUPERVSR';
const LOOKED = 'ses_0000000000LOOKEDAFTER1';
const OC = `opencode-plus:${LOOKED}`;
const CX = 'codex:0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a61';
const CC = '3f2b6c1e-0000-4000-8000-0000000000cc';
const CC_LEAD = 'aaaaaaaa-1111-4222-8333-444444444444';
const CX_LEAD = 'codex:0199ffff-1111-7222-8333-444455556666';
const SEVEN = ['supervise_list', 'supervise_peek', 'supervise_relay', 'supervise_manage', 'supervise_take_lead', 'supervise_hand_over', 'supervise_model'];
const python = PYTHONS.find(([cmd, ...pre]) => {
  const r = cp.spawnSync(cmd, [...pre, '-c', 'import sys; assert sys.version_info >= (3, 7); print(sys.executable)'], { encoding: 'utf8', windowsHide: true });
  return r.status === 0;
}) || null;
const NO_PYTHON = !python && 'no Python 3.7 or later here';
const exe = python ? cp.spawnSync(python[0], [...python.slice(1), '-c', 'import sys; print(sys.executable)'], { encoding: 'utf8' }).stdout.trim() : '';

/* The plugin as the extension installs it, beside its skills, and Claude Code Plus's data folder with the table that
   makes SUP a supervisor: it leads an OpenCode and a Codex conversation and observes a Claude Code one. */
function makeEnv(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oap-suptool-'));
  const hooks = path.join(root, 'opencode-plugin', 'agent-work-plan', 'hooks');
  fs.mkdirSync(hooks, { recursive: true });
  for (const n of fs.readdirSync(HOOKS)) if (n.endsWith('.py')) fs.copyFileSync(path.join(HOOKS, n), path.join(hooks, n));
  fs.writeFileSync(path.join(hooks, 'launcher.json'), JSON.stringify({ row: [exe] }));
  fs.mkdirSync(path.join(root, 'opencode-plugin', 'skills', 'supervisor'), { recursive: true });
  fs.copyFileSync(SKILL, path.join(root, 'opencode-plugin', 'skills', 'supervisor', 'SKILL.md'));
  const home = path.join(root, 'home');
  const plans = path.join(home, 'plans');
  fs.mkdirSync(plans, { recursive: true });
  const claude = path.join(root, 'claude');
  const data = path.join(claude, 'plugins', 'data', 'agent-work-plan-claude-code-extras');
  fs.mkdirSync(data, { recursive: true });
  const codexPlans = path.join(root, 'codex-plans');
  fs.mkdirSync(codexPlans);
  const log = path.join(root, 'plugin.jsonl');
  const saved = {};
  const env = { OPENCODE_AGENT_PLUS_HOOKS_DIR: hooks, OPENCODE_AGENT_PLUS_HOME: home, CLAUDE_CONFIG_DIR: claude,
    AGENT_WORK_PLAN_HOME: path.join(root, 'agent-plus'), OPENCODE_AGENT_PLUS_PLAN_LOG: log };
  for (const [k, v] of Object.entries(env)) { saved[k] = process.env[k]; process.env[k] = v; }
  t.after(() => { for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } });
  const cxPlan = path.join(codexPlans, `${CX.slice(6)}.json`);
  const table = (stewards) => fs.writeFileSync(path.join(data, 'stewards.json'), JSON.stringify({ version: 5, stewards,
    leads: { [OC]: { lead: `opencode-plus:${SUP}`, term: 1, at: 1, why: 'first' }, [CX]: { lead: `opencode-plus:${SUP}`, term: 1, at: 1, why: 'first' },
      [CC]: { lead: CC_LEAD, term: 1, at: 1, why: 'first' } }, tickets: {} }));
  const supervising = {
    [`opencode-plus:${SUP}`]: { manages: [OC, CX, CC], at: 2, title: 'OpenCode lead', names: { [OC]: 'Docs pass', [CX]: 'Port the parser', [CC]: 'Release work' },
      paths: { [OC]: path.join(plans, `${LOOKED}.json`), [CX]: cxPlan } },
    [CC_LEAD]: { manages: [CC], at: 1, title: 'Release lead', names: { [CC]: 'Release work' } },
  };
  table(supervising);
  fs.writeFileSync(path.join(plans, `${LOOKED}.reply.json`), JSON.stringify({ format: 1, at: Date.now(), lastUserAt: Date.UTC(2026, 11, 1, 10),
    said: [{ text: 'Write the docs for the flag.', at: Date.UTC(2026, 11, 1, 10) }], reply: 'The docs pass is done.' }));
  fs.writeFileSync(cxPlan.replace(/\.json$/, '.reply.json'), JSON.stringify({ format: 1, at: Date.now(), lastUserAt: 1, said: [], reply: 'The parser is ported.' }));
  return { root, hooks, home, plans, data, relay: path.join(data, 'relay'), table, supervising,
    config: (value) => fs.writeFileSync(path.join(plans, 'config.json'), JSON.stringify(value)),
    logged: () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []) };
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
    event: { subscribe: ({ signal }) => (async function* idle() { await new Promise((r) => signal.addEventListener('abort', r)); })() },
  };
  const live = () => toolRegs.filter((r) => !r.disposed).flatMap((r) => r.added);
  return { ctx, hooks, live, tool: (name) => live().find((x) => x.name === name) };
}

let turns = 0;
/* One user message in `sessionID`; returns what the plugin added to it. */
async function turn(f, sessionID, text = 'How are they doing?') {
  const ev = { sessionID, messageID: `msg_${++turns}`, prompt: { text, files: [] }, metadata: {} };
  await f.hooks.prompt(ev);
  return String((ev.metadata || {}).agentWorkPlan || '');
}

/*
 * Stands in for Claude Code Plus's window: it takes each request by renaming it, asks `checks` (the extension's,
 * through madeRequest as Agent Plus's confirmRequest() would) with the fields of the request's call other than tool and
 * text, together with the request's at and via, and answers with `answer(request)` when confirmed.
 */
function window(env, checks, answer) {
  const seen = [];
  let busy = false;
  const KIND = { send: 'relay', rename: 'relay', take: 'manage', drop: 'manage', all: 'manage', new: 'manage', 'take-lead': 'take-lead', 'hand-over': 'hand-over', model: 'model' };
  const pump = async () => {
    if (busy) return;
    busy = true;
    try {
      let names = [];
      try { names = fs.readdirSync(env.relay); } catch (_) { return; }
      for (const n of names) {
        const m = /^([0-9a-f-]{36})\.v4\.json$/.exec(n);
        if (!m) continue;
        const held = path.join(env.relay, `${m[1]}.taken-${process.pid}`);
        try { fs.renameSync(path.join(env.relay, n), held); } catch (_) { continue; }
        const r = JSON.parse(fs.readFileSync(held, 'utf8'));
        const { tool, text, ...rest } = r.call || {};
        const [sourceId, sessionId] = [r.caller.slice(0, r.caller.indexOf(':')), r.caller.slice(r.caller.indexOf(':') + 1)];
        const yes = sourceId === 'opencode-plus' && await checks.madeRequest(sessionId, KIND[r.action], text, { ...rest, at: r.at, via: r.via });
        seen.push({ request: r, tool, confirmed: yes });
        const out = path.join(env.relay, `${m[1]}.result.json`);
        fs.writeFileSync(`${out}.tmp`, JSON.stringify(yes ? answer(r) : { outcome: 'refused', reason: 'OpenCode Agent Plus has no record of that call.' }));
        fs.renameSync(`${out}.tmp`, out);
        fs.unlinkSync(held);
      }
    } finally { busy = false; }
  };
  const timer = setInterval(() => { pump().catch(() => {}); }, 30);
  return { seen, stop: () => clearInterval(timer) };
}

function conversation() {
  const listeners = new Set();
  let n = 0;
  return { on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    call(name, input) { for (const fn of [...listeners]) fn({ type: 'toolCall', id: `c${++n}`, name, input }); } };
}

test('the seven tools are registered only while a session seen here supervises, whether plans are on or off, and a session that does not supervise is refused', { skip: NO_PYTHON }, async (t) => {
  const env = makeEnv(t);
  env.table({});
  const f = fakeCtx();
  const stop = await plugin.setup(f.ctx);
  t.after(stop);
  await turn(f, OTHER);
  await turn(f, SUP);
  assert.deepEqual(f.live().map((x) => x.name).filter((n) => n.startsWith('supervise_')), [], 'nobody supervises yet');
  env.table(env.supervising);
  await turn(f, SUP);
  assert.deepEqual(f.live().map((x) => x.name).filter((n) => n.startsWith('supervise_')), SEVEN);
  const props = Object.fromEntries(SEVEN.map((n) => [n, Object.keys(f.tool(n).input.properties)]));
  assert.deepEqual(props, { supervise_list: [], supervise_peek: ['key', 'said'], supervise_relay: ['to', 'text', 'action', 'asked'],
    supervise_manage: ['op', 'key', 'value'], supervise_take_lead: ['key', 'ask'], supervise_hand_over: ['key', 'text'], supervise_model: ['key', 'model', 'effort'] });
  for (const n of SEVEN) {
    const out = await f.tool(n).execute({ key: OC, to: OC, text: 'x', op: 'take' }, { sessionID: OTHER });
    assert.match(out.content, /^Not done: this conversation is not a supervisor now\. To make it one, the user picks it as the supervisor in Claude Code Plus's Supervisor panel/, n);
  }
  assert.equal(fs.existsSync(env.relay), false, 'a session that does not supervise writes no request');
  env.config({ enabled: false });
  await turn(f, SUP);
  assert.deepEqual(f.live().map((x) => x.name), ['set_title', ...SEVEN], 'plans off: the plan tools go, the supervisor tools stay');
  env.table({});
  await turn(f, SUP);
  assert.deepEqual(f.live().map((x) => x.name), ['set_title'], 'no longer a supervisor');
});

test('supervise_list and supervise_peek run the shared Python, and supervise_list does not change what the next turn\'s list is compared with', { skip: NO_PYTHON }, async (t) => {
  const env = makeEnv(t);
  const f = fakeCtx();
  const stop = await plugin.setup(f.ctx);
  t.after(stop);
  await turn(f, SUP);
  const ctx = { sessionID: SUP };
  const seenFile = path.join(env.data, `opencode-plus__${SUP}.steward-seen`);
  fs.rmSync(seenFile, { force: true });
  const list = (await f.tool('supervise_list').execute({}, ctx)).content;
  assert.match(list, /^You are the supervisor of 3 conversations the user picked for you in the Supervisor panel \(1 Claude Code, 1 Codex Plus, 1 OpenCode Agent Plus\)/);
  assert.match(list, /supervise_relay/);
  for (const line of [`- "Docs pass" (${OC}, OpenCode Agent Plus): lead;`, `- "Port the parser" (${CX}, Codex Plus): lead;`, `- "Release work" (${CC}): observer (lead: "Release lead");`]) {
    assert.ok(list.includes(line), line);
  }
  assert.equal(fs.existsSync(seenFile), false, 'supervise_list records nothing');
  const peek = (await f.tool('supervise_peek').execute({ key: OC }, ctx)).content.split('\n');
  assert.deepEqual([peek[0], peek[1], peek.slice(peek.indexOf('latest reply:') + 1).join('\n')],
    ['source: OpenCode Agent Plus', 'title: "Docs pass"; who set it is not recorded.', 'The docs pass is done.']);
  assert.equal((await f.tool('supervise_peek').execute({ key: CX }, ctx)).content.split('\n').pop(), 'The parser is ported.');
  assert.deepEqual((await f.tool('supervise_peek').execute({ key: OC, said: true }, ctx)).content.split('\n'), ['2026-12-01 10:00:00 UTC:', '  Write the docs for the flag.']);
  assert.match((await f.tool('supervise_peek').execute({ key: 'not a key' }, ctx)).content, /^Not done: not a key is neither a Claude Code session id nor a key/);
});

test('each request tool writes the shared functions\' request with the caller\'s key, via tool and the call as given, and the extension confirms it', { skip: NO_PYTHON }, async (t) => {
  const env = makeEnv(t);
  const f = fakeCtx();
  const stop = await plugin.setup(f.ctx);
  t.after(stop);
  await turn(f, SUP);
  const checks = createSuperviseChecks({ confirmMs: 2000, pollMs: 20 });
  const conv = conversation();
  checks.track(SUP, conv);
  t.after(() => checks.dispose());
  const w = window(env, checks, (r) => ({
    send: { outcome: 'submitted', reason: '' },
    rename: { outcome: 'submitted', reason: '' },
    take: { outcome: 'submitted', reason: 'Ticked.' },
    'take-lead': { outcome: 'ask', reason: '', question: 'Shall OpenCode lead take over "Release work" from "Release lead"?' },
    'hand-over': { outcome: 'submitted', reason: '', lead: CX_LEAD, leadTitle: 'Codex lead' },
    model: { outcome: 'set', reason: '', model: 'amazon-bedrock/model-b', effort: 'high', label: 'Model B', from: { model: 'amazon-bedrock/model-a', effort: 'low' } },
  })[r.action]);
  t.after(() => w.stop());
  const ctx = { sessionID: SUP };
  /* The model's call: OpenCode reports it to the extension as the tool starts. */
  const run = async (name, input) => { conv.call(name, input); return (await f.tool(name).execute(input, ctx)).content; };
  const CALLS = [
    ['supervise_relay', { to: OC, text: 'Run the docs build.' }, { action: 'send', to: OC, text: 'Run the docs build.' },
      { tool: 'supervise_relay', text: 'Run the docs build.', to: OC, action: 'send', asked: false }, "Sent: it reached the conversation as the user's message."],
    ['supervise_relay', { to: CX, text: 'Parser port', action: 'rename', asked: true }, { action: 'rename', to: CX, text: 'Parser port', asked: true, source: 'codex' },
      { tool: 'supervise_relay', text: 'Parser port', to: CX, action: 'rename', asked: true }, 'Renamed.'],
    ['supervise_manage', { op: 'take', key: ' Docs pass ' }, { action: 'take', to: 'Docs pass', text: '' },
      { tool: 'supervise_manage', text: '', op: 'take', key: ' Docs pass ', value: '' }, 'Done: Ticked.'],
    ['supervise_take_lead', { key: CC, ask: true }, { action: 'take-lead', to: CC, text: '', ask: true },
      { tool: 'supervise_take_lead', text: '', key: CC, ask: true }, /^Ask the user this, word for word, and end your turn without acting on the conversation:\n\nShall OpenCode lead take over/],
    ['supervise_hand_over', { key: CX, text: 'Over to the Codex lead.' }, { action: 'hand-over', to: CX, text: 'Over to the Codex lead.' },
      { tool: 'supervise_hand_over', text: 'Over to the Codex lead.', key: CX }, `Handed over: the note was sent to "Port the parser", and "Codex lead" (${CX_LEAD}) leads it now; you observe it.`],
    ['supervise_model', { key: OC, model: 'amazon-bedrock/model-b', effort: 'high' }, { action: 'model', to: OC, text: '', model: 'amazon-bedrock/model-b', effort: 'high', source: 'opencode-plus' },
      { tool: 'supervise_model', text: '', key: OC, model: 'amazon-bedrock/model-b', effort: 'high' },
      'Set: "Docs pass" uses Model B, effort high, from its next message (it used amazon-bedrock/model-a, effort low). A turn running now keeps the old one.'],
  ];
  for (const [name, input, fields, call, said] of CALLS) {
    const before = w.seen.length;
    const out = await run(name, input);
    const got = w.seen.slice(before);
    assert.equal(got.length, 1, `${name}: one request`);
    const r = got[0].request;
    for (const [k, v] of Object.entries(fields)) assert.deepEqual(r[k], v, `${name}: ${k}`);
    assert.deepEqual([r.caller, r.steward, r.via, r.call, got[0].confirmed], [`opencode-plus:${SUP}`, `opencode-plus:${SUP}`, 'tool', call, true], name);
    if (said instanceof RegExp) assert.match(out, said, name); else assert.equal(out, said, name);
  }
  /* A forged request: no call of this conversation matches it, so the window refuses it and asks nothing else. */
  const before = w.seen.length;
  const forged = (await f.tool('supervise_relay').execute({ to: OC, text: 'Push the tag.' }, ctx)).content;
  assert.deepEqual([forged, w.seen.slice(before).map((s) => s.confirmed)], ['Not sent: OpenCode Agent Plus has no record of that call.', [false]]);
  const refused = (await f.tool('supervise_relay').execute({ to: OC, text: 'x', action: 'close' }, ctx)).content;
  assert.equal(refused, "Not done: there is no action 'close'; use send or rename.", 'checked before a request is written');
  assert.equal(w.seen.length, before + 1);
});

test("each turn of a supervisor carries its list, and the supervisor skill on its first turn, after a compaction and after the skill changes", { skip: NO_PYTHON }, async (t) => {
  const env = makeEnv(t);
  const f = fakeCtx();
  const stop = await plugin.setup(f.ctx);
  t.after(stop);
  const skill = fs.readFileSync(SKILL, 'utf8');
  const version = require('crypto').createHash('sha1').update(fs.readFileSync(SKILL)).digest('hex').slice(0, 8);
  const HEAD = `You are a supervisor: follow the supervisor skill below (version ${version}).`;
  const body = skill.replace(/^---\n[\s\S]*?\n---\n/, '').replace(/^<!--[^\n]*-->\n/m, '').trim();
  const first = await turn(f, SUP);
  assert.match(first, /^<system-update>\n/);
  assert.match(first, /You are the supervisor of 3 conversations the user picked for you in the Supervisor panel/);
  assert.ok(first.includes(`${HEAD}\n\n${body}\n</system-update>`), 'the skill, whole, last');
  assert.ok(body.startsWith('# Acting as the user\'s supervisor') && !first.includes('name: supervisor'), 'without its frontmatter');
  const second = await turn(f, SUP);
  assert.match(second, /You are the supervisor of 3 conversations .* Nothing has changed since your previous turn\./);
  assert.ok(!second.includes(HEAD), 'not again on the next turn');
  fs.writeFileSync(path.join(env.plans, `${SUP}.compacted`), 'after-compaction-1');
  const after = await turn(f, SUP);
  assert.ok(after.includes(HEAD) && after.includes('Where they stand now:'), 'after a compaction: the skill and the whole list');
  assert.ok(!(await turn(f, SUP)).includes(HEAD));
  fs.writeFileSync(path.join(env.plans, 'stewards-told', `${SUP}.supervisor.json`), JSON.stringify({ skill: '00000000', compacted: 'after-compaction-1' }));
  assert.ok((await turn(f, SUP)).includes(HEAD), 'a version it was not given');
  const other = await turn(f, OTHER);
  assert.ok(!/supervisor/i.test(other), 'a session that does not supervise gets neither');
  env.config({ enabled: false });
  assert.match(await turn(f, SUP), /You are the supervisor of 3 conversations/, 'plans off, the list still comes');
  const ran = env.logged().filter((l) => l.kind === 'hook' && l.script === 'steward.py');
  assert.ok(ran.length >= 5 && ran.every((l) => l.via === 'run-hooks.py'), 'in the one Python run of the turn');
});

test('without run-hooks.py the list comes from steward.py run on its own', { skip: NO_PYTHON }, async (t) => {
  const env = makeEnv(t);
  fs.unlinkSync(path.join(env.hooks, 'run-hooks.py'));
  const f = fakeCtx();
  const stop = await plugin.setup(f.ctx);
  t.after(stop);
  assert.match(await turn(f, SUP), /You are the supervisor of 3 conversations/);
  assert.ok(env.logged().some((l) => l.kind === 'hook' && l.script === 'steward.py' && l.code === 0 && !l.via));
});

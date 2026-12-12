// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The OpenCode plugin against a fake OpenCode 2 context and a fake OpenCode 1 input. The shared scripts are stand-ins
 * written in JavaScript and started with this Node through launcher.json, so the plugin's own process handling runs
 * as it does with Python; each stand-in records its arguments, its input and, for the reminder, the turn record it was
 * handed. One test runs the real shared scripts instead, with the Python the extension would find.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const plugin = require('../../opencode-plugin/agent-work-plan/index.js');
const { PYTHONS } = require('../../src/shared/python-runtime');
const claudeData = require('../../src/host/claude-data');
const { claudeFolder } = require('../claude-folder');

const REAL_HOOKS = path.join(__dirname, '..', '..', 'opencode-plugin', 'agent-work-plan', 'hooks');
const PYTHON = PYTHONS.find(([cmd, ...pre]) => {
  const r = cp.spawnSync(cmd, [...pre, '-c', 'import sys; print(sys.version_info[0])'], { encoding: 'utf8', windowsHide: true });
  return r.status === 0 && String(r.stdout).trim() === '3';
}) || null;

const SID = 'ses_df3c28ab2ffe0TYFbXAnoBpqy6';
const OTHER = 'ses_aaaaaaaaaaaaaaaaaaaaaaaaaa';

const RECORDER = `
const fs = require('fs');
let input = '';
process.stdin.on('data', (d) => { input += d; });
process.stdin.on('end', () => {
  let payload = null;
  try { payload = JSON.parse(input); } catch (_) {}
  const name = require('path').basename(__filename);
  const entry = { name, args: process.argv.slice(2), payload, tools: process.env.OPENCODE_AGENT_PLUS_PLAN_TOOLS };
  if (payload && payload.transcript_path) entry.record = fs.readFileSync(payload.transcript_path, 'utf8');
  fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify(entry) + '\\n');
  main(payload, process.argv.slice(2));
});
`;
const SCRIPTS = {
  'inject-work-plan.py': `${RECORDER}
function main(p) { console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: 'PLAN ' + p.session_id + ' ' + p.turn_id } })); }`,
  'resume-work-plan.py': `${RECORDER}
function main(p) { console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: 'RESUME ' + p.session_id } })); }`,
  'nudge-work-plan.py': `${RECORDER}
function main(p) { if (process.env.FAKE_QUIET) return; console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'Stop', additionalContext: 'NUDGE ' + p.turn_id } })); }`,
  'plan-row.py': `${RECORDER}
function main(p, args) {
  if (args.includes('refuse')) { process.stderr.write('Refused: no.\\n'); process.exit(1); }
  if (args.includes('slow')) { setTimeout(() => {}, 60000); return; }
  console.log('row 1 added: doing');
}`,
};

function makeEnv({ python = process.execPath } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'na-plugin-'));
  const hooks = path.join(root, 'hooks');
  const home = path.join(root, 'home');
  fs.mkdirSync(hooks);
  fs.mkdirSync(path.join(home, 'plans'), { recursive: true });
  for (const [name, text] of Object.entries(SCRIPTS)) fs.writeFileSync(path.join(hooks, name), text);
  fs.writeFileSync(path.join(hooks, 'launcher.json'), JSON.stringify({ row: [python] }));
  const log = path.join(root, 'scripts.jsonl');
  process.env.OPENCODE_AGENT_PLUS_HOOKS_DIR = hooks;
  process.env.OPENCODE_AGENT_PLUS_HOME = home;
  /* This test's own Agent Plus folder, so that a messages folder on this machine does not add the message tools. */
  process.env.AGENT_WORK_PLAN_HOME = path.join(root, 'agent-plus');
  process.env.FAKE_LOG = log;
  delete process.env.OPENCODE_AGENT_PLUS_PLAN_NUDGE;
  delete process.env.FAKE_QUIET;
  return {
    root, hooks, home, plans: path.join(home, 'plans'),
    runs: () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []),
    config: (value) => fs.writeFileSync(path.join(home, 'plans', 'config.json'), JSON.stringify(value)),
  };
}

function channel() {
  const items = [];
  let wake = null;
  let closed = false;
  const poke = () => { if (wake) { const w = wake; wake = null; w(); } };
  return {
    push(v) { items.push(v); poke(); },
    close() { closed = true; poke(); },
    async *iterate() {
      for (;;) {
        if (items.length) { yield items.shift(); continue; }
        if (closed) return;
        await new Promise((r) => { wake = r; });
      }
    },
  };
}

/* `skills`, when given, is what ctx.skill.list() returns; without it the context has no ctx.skill, as OpenCode 1's. */
function fakeCtx({ context = [], skills = null } = {}) {
  const hooks = {};
  const skillRegs = [];
  const disposedHooks = [];
  const toolRegs = [];
  const synthetics = [];
  const events = channel();
  const subscriptions = [];
  const ctx = {
    app: { version: '2.4.1' },
    location: { directory: '/work/repo' },
    session: {
      async hook(name, cb) { hooks[name] = cb; return { dispose: async () => { disposedHooks.push(name); delete hooks[name]; } }; },
      async context({ sessionID }) { ctx.contextAsked = sessionID; return context; },
      async synthetic(input) { synthetics.push(input); return { id: 'inbox_1' }; },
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
    model: { async list() { return [{ providerID: 'amazon-bedrock', id: 'us.xai.grok-4.7', modelID: 'us.xai.grok-4.7', limit: { context: 256000, output: 8192 } }]; } },
    ...(skills ? { skill: {
      async list() { ctx.skillsListed = (ctx.skillsListed || 0) + 1; return typeof skills === 'function' ? skills() : skills; },
      async transform(cb) {
        const added = [];
        cb({ add: (sk) => added.push(sk) });
        const reg = { added, disposed: false, dispose: async () => { reg.disposed = true; } };
        skillRegs.push(reg);
        return reg;
      },
    } } : {}),
    event: {
      subscribe({ types, signal }) {
        subscriptions.push(types);
        signal.addEventListener('abort', () => events.close());
        return events.iterate();
      },
    },
  };
  const liveTools = () => toolRegs.filter((r) => !r.disposed);
  const tool = (name) => liveTools().flatMap((r) => r.added).find((t) => t.name === name);
  const liveSkills = () => skillRegs.filter((r) => !r.disposed).flatMap((r) => r.added);
  return { ctx, hooks, disposedHooks, toolRegs, liveTools, tool, synthetics, events, subscriptions, skillRegs, liveSkills };
}

async function until(check, ms = 5000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = check();
    if (v) return v;
    if (Date.now() > end) throw new Error('timed out waiting');
    await new Promise((r) => setTimeout(r, 20));
  }
}

const userMessage = (text, metadata) => ({ id: 'm1', role: 'user', content: [{ type: 'text', text }], ...(metadata ? { metadata } : {}) });
const prompt = (sessionID, messageID, text) => ({ sessionID, messageID, prompt: { text, files: [] }, metadata: { source: 'x' }, delivery: 'steer' });

test('setup with a context that has no session hooks registers nothing', async () => {
  makeEnv();
  assert.equal(await plugin.setup({ options: {}, agent: {} }), undefined);
  assert.equal(await plugin.setup(undefined), undefined);
});

test('setup registers the three session hooks, the four plan tools and set_title, and subscribes to the three events it uses', async () => {
  makeEnv();
  const f = fakeCtx();
  const stop = await plugin.setup(f.ctx);
  assert.deepEqual(Object.keys(f.hooks).sort(), ['compaction', 'context', 'prompt']);
  assert.equal(f.liveTools().length, 1);
  const added = f.liveTools()[0].added;
  assert.deepEqual(added.map((t) => t.name), ['set_row', 'add_row', 'set_summary', 'set_status', 'set_title']);
  for (const t of added) {
    assert.equal(t.input.type, 'object');
    assert.equal(t.input.additionalProperties, false);
    assert.ok(!('plan' in t.input.properties), `${t.name} takes no plan path`);
    assert.deepEqual(t.options, { codemode: false });
    assert.equal(typeof t.execute, 'function');
  }
  assert.deepEqual(added[0].input.required, ['row']);
  assert.deepEqual(added[1].input.required, ['state', 'title']);
  assert.deepEqual(added[3].input.required, ['doing', 'progress', 'next']);
  assert.deepEqual(f.subscriptions, [['session.compaction.ended', 'session.usage.updated', 'session.execution.succeeded']]);
  await stop();
});

test('prompt keeps inject-work-plan.py\'s text in the message metadata, wrapped as a harness block', async () => {
  const env = makeEnv();
  const f = fakeCtx();
  const stop = await plugin.setup(f.ctx);
  const ev = prompt(SID, 'msg_1', 'do the thing');
  await f.hooks.prompt(ev);
  assert.deepEqual(ev.metadata, { source: 'x', agentWorkPlan: `<system-update>\nPLAN ${SID} msg_1\n</system-update>` });
  assert.equal(ev.prompt.text, 'do the thing');
  const [run] = env.runs();
  assert.equal(run.name, 'inject-work-plan.py');
  assert.deepEqual(run.args, [env.plans]);
  const { transcript_path: record, ...given } = run.payload;
  assert.deepEqual(given, { hook_event_name: 'UserPromptSubmit', session_id: SID, turn_id: 'msg_1', prompt: 'do the thing', cwd: '/work/repo', in_panel: true });
  assert.ok(path.isAbsolute(record) && !fs.existsSync(record), 'a turn record made for the call, gone after it');
  assert.equal(run.record, '', 'with no usage seen yet it is empty');
  assert.equal(run.tools, 'tools');
  await stop();
});

test('prompt leaves a session without an OpenCode id alone and runs nothing', async () => {
  const env = makeEnv();
  const f = fakeCtx();
  const stop = await plugin.setup(f.ctx);
  const ev = prompt('not-a-session', 'msg_1', 'x');
  await f.hooks.prompt(ev);
  assert.deepEqual(ev.metadata, { source: 'x' });
  assert.deepEqual(env.runs(), []);
  await stop();
});

test('context puts each user message\'s kept text back after its own content, and touches nothing else', async () => {
  makeEnv();
  const f = fakeCtx();
  const stop = await plugin.setup(f.ctx);
  const ev = {
    sessionID: SID, model: { providerID: 'amazon-bedrock', id: 'us.xai.grok-4.7' }, system: [{ type: 'text', text: 'sys' }],
    messages: [
      userMessage('first', { agentWorkPlan: 'K1' }),
      { id: 'a1', role: 'assistant', content: [{ type: 'text', text: 'ok' }], metadata: { agentWorkPlan: 'not mine' } },
      userMessage('second'),
      userMessage('third', { agentWorkPlan: 'K3', other: 1 }),
    ],
  };
  f.hooks.context(ev);
  assert.deepEqual(ev.messages[0].content, [{ type: 'text', text: 'first' }, { type: 'text', text: 'K1' }]);
  assert.deepEqual(ev.messages[1].content, [{ type: 'text', text: 'ok' }]);
  assert.deepEqual(ev.messages[2].content, [{ type: 'text', text: 'second' }]);
  assert.deepEqual(ev.messages[3].content, [{ type: 'text', text: 'third' }, { type: 'text', text: 'K3' }]);
  assert.deepEqual(ev.system, [{ type: 'text', text: 'sys' }]);
  await stop();
});

test('compaction puts the kept texts back and adds the plan file, as it is, to the summary request', async () => {
  const env = makeEnv();
  const f = fakeCtx();
  const stop = await plugin.setup(f.ctx);
  const none = { sessionID: SID, system: [], messages: [userMessage('a', { agentWorkPlan: 'K' })] };
  f.hooks.compaction(none);
  assert.deepEqual(none.system, [], 'no plan file, nothing added');
  assert.equal(none.messages[0].content[1].text, 'K');
  const plan = path.join(env.plans, `${SID}.json`);
  fs.writeFileSync(plan, '{"format": 1, "nodes": [{"title": "T", "state": "doing"}]}\n');
  const ev = { sessionID: SID, system: [], messages: [] };
  f.hooks.compaction(ev);
  assert.equal(ev.system.length, 1);
  assert.ok(ev.system[0].text.includes(plan));
  assert.ok(ev.system[0].text.includes('"title": "T"'));
  assert.match(ev.system[0].text, /resumes by reading that file/);
  fs.writeFileSync(plan, JSON.stringify({ nodes: [{ title: 'x'.repeat(9000), state: 'todo' }] }));
  const big = { sessionID: SID, system: [], messages: [] };
  f.hooks.compaction(big);
  assert.ok(big.system[0].text.length < 7000);
  assert.match(big.system[0].text, /the file has the rest/);
  await stop();
});

test('the plan tools run plan-row.py on this session\'s plan with every value as --name=value before --', async () => {
  const env = makeEnv();
  const f = fakeCtx();
  const stop = await plugin.setup(f.ctx);
  const plan = path.join(env.plans, `${SID}.json`);
  const call = async (name, input) => (await f.tool(name).execute(input, { sessionID: SID })).content;
  assert.equal(await call('add_row', { state: 'doing', title: '-dash title', note: '-n', under: 2 }), 'row 1 added: doing');
  await call('set_row', { row: '1.2', state: 'waiting', waiting_on: 'user', question: 'Merge it?', detail: '' });
  await call('set_row', { row: 3, note: 'only a note' });
  await call('set_summary', { text: 'what this is for' });
  await call('set_status', { doing: 'a', progress: 'b', next: 'none' });
  const args = env.runs().map((r) => r.args);
  assert.deepEqual(args, [
    [plan, 'add', '--under=2', '--note=-n', '--', 'doing', '-dash title'],
    [plan, 'set', '--detail=', '--waiting-on=user', '--question=Merge it?', '--', '1.2', 'waiting'],
    [plan, 'set', '--note=only a note', '--', '3'],
    [plan, 'summary', '--', 'what this is for'],
    [plan, 'status', '--doing=a', '--progress=b', '--next=none'],
  ]);
  assert.ok(env.runs().every((r) => r.name === 'plan-row.py'));
  await stop();
});

test('awaits and awaits_title reach plan-row.py as --awaits and --awaits-title', async () => {
  const env = makeEnv();
  const f = fakeCtx();
  const stop = await plugin.setup(f.ctx);
  const plan = path.join(env.plans, `${SID}.json`);
  const call = async (name, input) => (await f.tool(name).execute(input, { sessionID: SID })).content;
  for (const name of ['set_row', 'add_row']) {
    const props = f.tool(name).input.properties;
    assert.equal(props.awaits.type, 'string', name);
    assert.match(props.awaits.description, /by its key .*and a row by its number; an empty string removes it/, name);
    assert.equal(props.awaits_title.type, 'string', name);
  }
  await call('add_row', { state: 'waiting', title: 'Ship', awaits: '1' });
  await call('add_row', { state: 'waiting', title: 'Merge', under: '1', awaits: `opencode-plus:${OTHER}`, awaits_title: '-Keeps a brief' });
  await call('set_row', { row: '2', awaits: 'codex:thr_1', awaits_title: 'Reviews the docs', waiting_on: 'session' });
  await call('set_row', { row: '2', awaits: '' });
  assert.deepEqual(env.runs().map((r) => r.args), [
    [plan, 'add', '--awaits=1', '--', 'waiting', 'Ship'],
    [plan, 'add', '--under=1', `--awaits=opencode-plus:${OTHER}`, '--awaits-title=-Keeps a brief', '--', 'waiting', 'Merge'],
    [plan, 'set', '--waiting-on=session', '--awaits=codex:thr_1', '--awaits-title=Reviews the docs', '--', '2'],
    [plan, 'set', '--awaits=', '--', '2'],
  ]);
  await stop();
});

test('with the shared plan-row.py, awaits set through the tools goes into the plan and into the next injection', { skip: !PYTHON && 'no Python 3' }, async (t) => {
  const env = makeEnv();
  env.config({ enabled: true, tellTimeZone: false, replyImages: false });
  for (const name of fs.readdirSync(REAL_HOOKS)) if (name.endsWith('.py')) fs.copyFileSync(path.join(REAL_HOOKS, name), path.join(env.hooks, name));
  fs.writeFileSync(path.join(env.hooks, 'launcher.json'), JSON.stringify({ row: PYTHON }));
  const saved = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = path.join(env.root, 'claude');
  t.after(() => { if (saved === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = saved; });
  const f = fakeCtx();
  const stop = await plugin.setup(f.ctx);
  const plan = path.join(env.plans, `${SID}.json`);
  const call = async (name, input) => (await f.tool(name).execute(input, { sessionID: SID })).content;
  const rows = () => JSON.parse(fs.readFileSync(plan, 'utf8')).nodes;
  fs.writeFileSync(path.join(env.plans, `${OTHER}.title.json`), JSON.stringify({ format: 1, title: 'Keeps a brief', by: 'agent', at: 1 }));

  assert.match(await call('add_row', { state: 'doing', title: 'Build' }), /^row 1 added/);
  assert.match(await call('add_row', { state: 'waiting', title: 'Ship', awaits: '1' }), /awaits row 1 "Build"/);
  assert.match(await call('add_row', { state: 'waiting', title: 'Merge', awaits: `opencode-plus:${OTHER}` }), /awaits "Keeps a brief"/,
    'the title comes from the title record beside the plan');
  assert.match(await call('set_row', { row: '3', awaits: 'codex:thr_1', awaits_title: 'Reviews the docs' }), /awaits "Reviews the docs"/);
  assert.deepEqual(rows().map((n) => [n.title, n.waitingOn || null, n.awaits || null]), [
    ['Build', null, null],
    ['Ship', 'other', { row: '1' }],
    ['Merge', 'session', { session: 'codex:thr_1', title: 'Reviews the docs' }],
  ]);
  const before = fs.readFileSync(plan, 'utf8');
  assert.match(await call('set_row', { row: '2', awaits: 'codex:thr_2' }), /could not be found.*give its title with awaits_title\./,
    'no title anywhere: refused, asking for the tool\'s parameter');
  assert.equal(fs.readFileSync(plan, 'utf8'), before, 'and the plan is as it was');

  const ev = prompt(SID, 'msg_1', 'go');
  await f.hooks.prompt(ev);
  const text = ev.metadata.agentWorkPlan;
  assert.match(text, /awaits row 1 "Build"/);
  assert.match(text, /awaits "Reviews the docs" \(codex:thr_1\)/);
  assert.match(text, /call the set_row tool \(row, and any of state, note, detail, waiting_on, question, awaits and awaits_title\)/,
    'the injection names the tools\' parameters, not the shell command\'s');
  await call('set_row', { row: '1', state: 'done' });
  const next = prompt(SID, 'msg_2', 'go on');
  await f.hooks.prompt(next);
  assert.match(next.metadata.agentWorkPlan, /Row 2 waits for row 1, which is done now/);

  assert.match(await call('set_row', { row: '2', awaits: '' }), /^row 2/);
  assert.deepEqual(rows()[1].awaits, undefined, 'an empty awaits removes it');
  await stop();
});

test("a refused change returns plan-row.py's message; a session id not in OpenCode's shape is refused before anything runs", async () => {
  const env = makeEnv();
  const f = fakeCtx();
  const stop = await plugin.setup(f.ctx);
  assert.equal((await f.tool('set_row').execute({ row: 'refuse' }, { sessionID: SID })).content, 'Refused: no.');
  assert.match((await f.tool('set_row').execute({ row: '1' }, { sessionID: 'x' })).content, /is not an OpenCode session id/);
  assert.equal(env.runs().length, 1);
  await stop();
});

test('without Python, or without the scripts folder, nothing is injected and the tools say why', async () => {
  makeEnv({ python: '/nonexistent/python3' });
  const f = fakeCtx();
  const stop = await plugin.setup(f.ctx);
  const ev = prompt(SID, 'msg_1', 'x');
  await f.hooks.prompt(ev);
  assert.deepEqual(ev.metadata, { source: 'x' });
  assert.match((await f.tool('add_row').execute({ state: 'todo', title: 't' }, { sessionID: SID })).content, /needs Python 3/);
  process.env.OPENCODE_AGENT_PLUS_HOOKS_DIR = '';
  const ev2 = prompt(SID, 'msg_2', 'x');
  await f.hooks.prompt(ev2);
  assert.deepEqual(ev2.metadata, { source: 'x' });
  assert.match((await f.tool('add_row').execute({ state: 'todo', title: 't' }, { sessionID: SID })).content, /scripts folder is missing/);
  await stop();
});

test('a plan command that hangs is stopped and the model is told', { timeout: 30000 }, async () => {
  makeEnv();
  const f = fakeCtx();
  const stop = await plugin.setup(f.ctx);
  const text = (await f.tool('set_row').execute({ row: 'slow' }, { sessionID: SID })).content;
  assert.match(text, /did not finish within 15 seconds/);
  await stop();
});

test('plans switched off in config.json: nothing injected, the plan tools withdrawn and set_title kept; switched on again: registered again', async () => {
  const env = makeEnv();
  env.config({ enabled: false });
  const f = fakeCtx();
  const stop = await plugin.setup(f.ctx);
  const names = () => f.liveTools().flatMap((r) => r.added).map((t) => t.name);
  assert.deepEqual(names(), ['set_title']);
  const ev = prompt(SID, 'msg_1', 'x');
  await f.hooks.prompt(ev);
  assert.deepEqual(ev.metadata, { source: 'x' });
  assert.deepEqual(env.runs(), []);
  env.config({ enabled: true });
  await f.hooks.prompt(prompt(SID, 'msg_2', 'x'));
  assert.deepEqual(names(), ['set_row', 'add_row', 'set_summary', 'set_status', 'set_title']);
  env.config({ enabled: false });
  await f.hooks.prompt(prompt(SID, 'msg_3', 'x'));
  assert.deepEqual(names(), ['set_title']);
  assert.equal(f.liveTools().length, 1);
  assert.equal(f.toolRegs.length, 3);
  env.config({ enabled: true, extensionMarkers: [path.join(env.root, 'gone')] });
  await f.hooks.prompt(prompt(SID, 'msg_4', 'x'));
  assert.deepEqual(names(), ['set_title'], 'an uninstalled extension counts as off');
  await stop();
});

test('turning the brief off in config.json removes only set_summary and set_status, and turning it on restores them', async () => {
  const env = makeEnv();
  env.config({ enabled: true, brief: false });
  const f = fakeCtx();
  const stop = await plugin.setup(f.ctx);
  const names = () => f.liveTools().flatMap((r) => r.added).map((t) => t.name);
  assert.deepEqual(names(), ['set_row', 'add_row', 'set_title']);
  env.config({ enabled: true, brief: true });
  await f.hooks.prompt(prompt(SID, 'msg_1', 'x'));
  assert.deepEqual(names(), ['set_row', 'add_row', 'set_summary', 'set_status', 'set_title']);
  env.config({ enabled: true });
  await f.hooks.prompt(prompt(SID, 'msg_2', 'x'));
  assert.equal(f.liveTools().length, 1, 'a config.json without brief keeps it on, as plan_common.py does');
  assert.equal(f.toolRegs.length, 2);
  await stop();
});

test('after session.compaction.ended, resume-work-plan.py runs and the next prompt carries its text before the plan', async () => {
  const env = makeEnv();
  const f = fakeCtx();
  const stop = await plugin.setup(f.ctx);
  f.events.push({ type: 'session.compaction.ended', data: { sessionID: SID } });
  await until(() => env.runs().some((r) => r.name === 'resume-work-plan.py'));
  const run = env.runs().find((r) => r.name === 'resume-work-plan.py');
  const { transcript_path: record, ...given } = run.payload;
  assert.deepEqual(given, { hook_event_name: 'SessionStart', source: 'compact', session_id: SID, in_panel: true });
  assert.ok(path.isAbsolute(record));
  assert.deepEqual(run.args, [env.plans]);
  await new Promise((r) => setTimeout(r, 50));
  const ev = prompt(SID, 'msg_9', 'next');
  await f.hooks.prompt(ev);
  assert.equal(ev.metadata.agentWorkPlan, `<system-update>\nRESUME ${SID}\n\nPLAN ${SID} msg_9\n</system-update>`);
  const later = prompt(SID, 'msg_10', 'again');
  await f.hooks.prompt(later);
  assert.equal(later.metadata.agentWorkPlan, `<system-update>\nPLAN ${SID} msg_10\n</system-update>`, 'said once');
  await stop();
});

test('session.usage.updated is recorded and handed on as the context in use and the model\'s window', async () => {
  const env = makeEnv();
  const f = fakeCtx();
  const stop = await plugin.setup(f.ctx);
  await f.hooks.prompt(prompt(SID, 'msg_1', 'x'));
  f.hooks.context({ sessionID: SID, model: { providerID: 'amazon-bedrock', id: 'us.xai.grok-4.7' }, messages: [] });
  f.events.push({ type: 'session.usage.updated', data: { sessionID: SID, cost: 0.01, tokens: { input: 1000, output: 50, reasoning: 0, cache: { read: 8000, write: 200 } } } });
  await new Promise((r) => setTimeout(r, 100));
  await f.hooks.prompt(prompt(SID, 'msg_2', 'y'));
  const inject = env.runs().filter((r) => r.name === 'inject-work-plan.py');
  assert.equal(inject[1].payload.context_tokens, 9200);
  assert.equal(inject[1].payload.context_window, 256000);
  assert.ok(!('context_tokens' in inject[0].payload));
  await stop();
});

test('at the end of a turn nudge-work-plan.py reads a turn record, and what it says is kept as one synthetic message', async () => {
  const env = makeEnv();
  const t0 = Date.parse('2026-11-24T06:00:00.250Z');
  const context = [
    { id: 'u0', type: 'user', time: { created: t0 - 60000 }, text: 'earlier' },
    { id: 'c0', type: 'compaction', time: { created: t0 - 30000 }, summary: 'S' },
    { id: 's0', type: 'synthetic', time: { created: t0 - 20000 }, text: 'a reminder' },
    { id: 'msg_1', type: 'user', time: { created: t0 }, text: 'merge it' },
    { id: 'a1', type: 'assistant', time: { created: t0 + 100, completed: t0 + 900 }, content: [
      { type: 'reasoning', text: 'hm' },
      { type: 'tool', id: 't1', name: 'bash', time: { created: t0 + 400 }, state: { status: 'completed', input: { command: 'git merge x' } } },
      { type: 'tool', id: 't2', name: 'set_row', time: { created: t0 + 500 }, state: { status: 'completed', input: { row: '1', state: 'done' } } },
      { type: 'tool', id: 't3', name: 'write', time: { created: t0 + 600 }, state: { status: 'completed', input: { filePath: '/x', content: 'y'.repeat(9000) } } },
    ] },
    { id: 'a2', type: 'assistant', time: { created: t0 + 1000, completed: t0 + 1500 }, content: [{ type: 'text', text: 'Merged. Should I push?' }] },
  ];
  const f = fakeCtx({ context });
  const stop = await plugin.setup(f.ctx);
  await f.hooks.prompt(prompt(SID, 'msg_1', 'merge it'));
  f.hooks.context({ sessionID: SID, model: { providerID: 'amazon-bedrock', id: 'us.xai.grok-4.7' }, messages: [] });
  f.events.push({ type: 'session.usage.updated', data: { sessionID: SID, tokens: { input: 10, output: 1, cache: { read: 90, write: 0 } } } });
  f.events.push({ type: 'session.execution.succeeded', data: { sessionID: SID } });
  await until(() => f.synthetics.length === 1);
  assert.deepEqual(f.synthetics[0], { sessionID: SID, text: '<system-update>\nNUDGE msg_1\n</system-update>', description: 'Work plan reminder',
    metadata: { agentWorkPlan: 'reminder' }, resume: false });
  const run = env.runs().find((r) => r.name === 'nudge-work-plan.py');
  assert.equal(f.ctx.contextAsked, SID);
  assert.deepEqual(run.args, [env.plans]);
  assert.equal(run.payload.hook_event_name, 'Stop');
  assert.equal(run.payload.session_id, SID);
  assert.equal(run.payload.turn_id, 'msg_1');
  assert.equal(run.payload.last_assistant_message, 'Merged. Should I push?');
  assert.equal(run.payload.stop_hook_active, false);
  assert.equal(run.payload.context_tokens, 100);
  assert.ok(!fs.existsSync(run.payload.transcript_path), 'the turn record is removed afterwards');
  const lines = run.record.trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(lines.map((l) => l.type), ['user_message', 'user_message', 'tool_call', 'tool_call', 'tool_call', 'assistant_text', 'usage']);
  assert.deepEqual(lines[1], { type: 'user_message', timestamp: '2026-11-24T06:00:00.250Z', text: 'merge it' });
  assert.deepEqual(lines[2], { type: 'tool_call', timestamp: '2026-11-24T06:00:01.000Z', name: 'bash', input: { command: 'git merge x' } });
  assert.equal(lines[3].plan, path.join(env.plans, `${SID}.json`), 'a plan tool call names the plan');
  assert.ok(JSON.stringify(lines[4].input).length < 4100, 'a long input is cut');
  assert.equal(lines[5].text, 'Merged. Should I push?');
  assert.equal(lines[6].tokens, 100);
  assert.equal(lines[6].window, 256000);
  f.events.push({ type: 'session.execution.succeeded', data: { sessionID: SID } });
  f.events.push({ type: 'session.execution.succeeded', data: { sessionID: OTHER } });
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(env.runs().filter((r) => r.name === 'nudge-work-plan.py').length, 1, 'once per turn, and only for a turn this plugin saw begin');
  assert.equal(f.synthetics.length, 1);
  await stop();
});

test('the turn record keeps every user message but only the tool calls and replies of the turn that ended', async () => {
  const env = makeEnv();
  const t0 = Date.parse('2026-11-24T06:00:00.000Z');
  const tool = (id, name, at) => ({ type: 'tool', id, name, time: { created: at }, state: { status: 'completed', input: { command: id } } });
  const context = [
    { id: 'msg_1', type: 'user', time: { created: t0 }, text: 'first' },
    { id: 'a1', type: 'assistant', time: { created: t0 + 100, completed: t0 + 900 }, content: [tool('old1', 'bash', t0 + 200), { type: 'text', text: 'Done first.' }] },
    { id: 'msg_2', type: 'user', time: { created: t0 + 60000 }, text: 'second' },
    { id: 'a2', type: 'assistant', time: { created: t0 + 60100, completed: t0 + 60900 }, content: [tool('new1', 'bash', t0 + 60200), { type: 'text', text: 'Done second.' }] },
  ];
  const f = fakeCtx({ context });
  const stop = await plugin.setup(f.ctx);
  await f.hooks.prompt(prompt(SID, 'msg_1', 'first'));
  f.events.push({ type: 'session.execution.succeeded', data: { sessionID: SID } });
  await until(() => f.synthetics.length === 1);
  await f.hooks.prompt(prompt(SID, 'msg_2', 'second'));
  f.events.push({ type: 'session.execution.succeeded', data: { sessionID: SID } });
  await until(() => f.synthetics.length === 2);
  const record = (run) => run.record.trim().split('\n').map((l) => JSON.parse(l));
  const [one, two] = env.runs().filter((r) => r.name === 'nudge-work-plan.py').map(record);
  assert.deepEqual(one.map((l) => l.input ? l.input.command : l.text), ['first', 'old1', 'Done first.', 'second', 'new1', 'Done second.'],
    'the first turn began with the oldest message here');
  assert.deepEqual(two.map((l) => [l.type, l.input ? l.input.command : l.text]),
    [['user_message', 'first'], ['user_message', 'second'], ['tool_call', 'new1'], ['assistant_text', 'Done second.']]);
  await stop();
});

test('a message typed while the turn runs joins it: the turn record still has the calls made before it', async () => {
  const env = makeEnv();
  const t0 = Date.parse('2026-11-24T06:00:00.000Z');
  const context = [
    { id: 'msg_0', type: 'user', time: { created: t0 - 60000 }, text: 'before' },
    { id: 'a0', type: 'assistant', time: { created: t0 - 59000, completed: t0 - 58000 }, content: [{ type: 'tool', id: 'old', name: 'bash', time: { created: t0 - 58500 }, state: { input: { command: 'old' } } }] },
    { id: 'msg_1', type: 'user', time: { created: t0 }, text: 'start' },
    { id: 'a1', type: 'assistant', time: { created: t0 + 100 }, content: [{ type: 'tool', id: 'early', name: 'bash', time: { created: t0 + 200 }, state: { input: { command: 'early' } } }] },
    { id: 'msg_1b', type: 'user', time: { created: t0 + 300 }, text: 'also this' },
    { id: 'a2', type: 'assistant', time: { created: t0 + 400, completed: t0 + 900 }, content: [{ type: 'tool', id: 'late', name: 'bash', time: { created: t0 + 500 }, state: { input: { command: 'late' } } }, { type: 'text', text: 'Both done.' }] },
  ];
  const f = fakeCtx({ context });
  const stop = await plugin.setup(f.ctx);
  await f.hooks.prompt(prompt(SID, 'msg_1', 'start'));
  await f.hooks.prompt(prompt(SID, 'msg_1b', 'also this'));
  f.events.push({ type: 'session.execution.succeeded', data: { sessionID: SID } });
  await until(() => env.runs().some((r) => r.name === 'nudge-work-plan.py'));
  const run = env.runs().find((r) => r.name === 'nudge-work-plan.py');
  const lines = run.record.trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(lines.filter((l) => l.type === 'tool_call').map((l) => l.input.command), ['early', 'late']);
  assert.deepEqual(lines.filter((l) => l.type === 'user_message').map((l) => l.text), ['before', 'start', 'also this']);
  assert.equal(run.payload.turn_id, 'msg_1b');
  await stop();
});

test('nothing said at the end of a turn means no message; OPENCODE_AGENT_PLUS_PLAN_NUDGE picks resume or off', async () => {
  const env = makeEnv();
  const f = fakeCtx();
  const stop = await plugin.setup(f.ctx);
  process.env.FAKE_QUIET = '1';
  await f.hooks.prompt(prompt(SID, 'msg_1', 'x'));
  f.events.push({ type: 'session.execution.succeeded', data: { sessionID: SID } });
  await until(() => env.runs().some((r) => r.name === 'nudge-work-plan.py'));
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(f.synthetics.length, 0);
  delete process.env.FAKE_QUIET;
  process.env.OPENCODE_AGENT_PLUS_PLAN_NUDGE = 'resume';
  await f.hooks.prompt(prompt(SID, 'msg_2', 'x'));
  f.events.push({ type: 'session.execution.succeeded', data: { sessionID: SID } });
  await until(() => f.synthetics.length === 1);
  assert.equal(f.synthetics[0].resume, true);
  process.env.OPENCODE_AGENT_PLUS_PLAN_NUDGE = 'off';
  await f.hooks.prompt(prompt(SID, 'msg_3', 'x'));
  f.events.push({ type: 'session.execution.succeeded', data: { sessionID: SID } });
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(env.runs().filter((r) => r.name === 'nudge-work-plan.py').length, 2);
  delete process.env.OPENCODE_AGENT_PLUS_PLAN_NUDGE;
  await stop();
});

test('the cleanup setup returns disposes every hook and the tools, and ends the event subscription', async () => {
  const env = makeEnv();
  const f = fakeCtx();
  const stop = await plugin.setup(f.ctx);
  await f.hooks.prompt(prompt(SID, 'msg_1', 'x'));
  await stop();
  assert.deepEqual(f.disposedHooks.sort(), ['compaction', 'context', 'prompt']);
  assert.equal(f.liveTools().length, 0);
  f.events.push({ type: 'session.execution.succeeded', data: { sessionID: SID } });
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(env.runs().filter((r) => r.name === 'nudge-work-plan.py').length, 0);
});

test('OpenCode 1: server() returns no hooks and logs one line saying the plan needs OpenCode 2', async () => {
  makeEnv();
  const logged = [];
  const hooks = await plugin.server({ client: { app: { log: async (x) => { logged.push(x); } } }, directory: '/w' });
  assert.deepEqual(hooks, {});
  assert.equal(logged.length, 1);
  assert.equal(logged[0].body.service, 'agent-work-plan');
  assert.match(logged[0].body.message, /needs OpenCode 2/);
  assert.deepEqual(await plugin.server({}), {});
});

test('the plugin is one CommonJS file that requires only Node\'s own modules', () => {
  const text = fs.readFileSync(require.resolve('../../opencode-plugin/agent-work-plan/index.js'), 'utf8');
  const required = [...text.matchAll(/require\('([^']+)'\)/g)].map((m) => m[1]);
  assert.deepEqual(required.sort(), ['child_process', 'crypto', 'fs', 'os', 'path']);
  assert.equal(plugin.id, 'agent-work-plan');
});

/* Stand-ins for the time-zone and reply-image notes. */
const NOTE_SCRIPTS = {
  'tell-time-zone.py': `${RECORDER}
function main(p) { console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: p.hook_event_name, additionalContext: 'ZONE ' + p.hook_event_name } })); }`,
  'tell-reply-images.py': `${RECORDER}
function main(p) { if (!p.in_panel) return; console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: p.hook_event_name, additionalContext: 'IMAGES' } })); }`,
};
/* run-hooks.py's stand-in: one process answers for every script named on its command line, in run-hooks.py's { texts } shape. */
const RUNNER_STANDIN = `${RECORDER}
function main(p, args) {
  const texts = {};
  for (const n of args.slice(1)) texts[n] = n === 'inject-work-plan.py' ? 'PLAN ' + p.turn_id : n === 'tell-time-zone.py' ? 'ZONE' : n === 'resume-work-plan.py' ? 'RESUME' : '';
  console.log(JSON.stringify({ texts }));
}`;

test('the notes go with every user message, with the plan or without it, and read the last usage from a turn record', async () => {
  const env = makeEnv();
  for (const [name, text] of Object.entries(NOTE_SCRIPTS)) fs.writeFileSync(path.join(env.hooks, name), text);
  env.config({ enabled: true, tellTimeZone: true, replyImages: true });
  const f = fakeCtx();
  const stop = await plugin.setup(f.ctx);
  const first = prompt(SID, 'msg_0', 'warm up');
  await f.hooks.prompt(first);
  await until(() => env.runs().length >= 3);
  /* Usage is kept for a conversation once it has had a message. */
  f.events.push({ type: 'session.usage.updated', data: { sessionID: SID, tokens: { input: 1200, cache: { read: 300, write: 0 } } } });
  await new Promise((r) => setTimeout(r, 80));
  const ev = prompt(SID, 'msg_1', 'go');
  await f.hooks.prompt(ev);
  assert.equal(ev.metadata.agentWorkPlan, `<system-update>\nPLAN ${SID} msg_1\n\nZONE UserPromptSubmit\n\nIMAGES\n</system-update>`);
  const zone = env.runs().filter((r) => r.name === 'tell-time-zone.py').pop();
  assert.equal(zone.payload.in_panel, true);
  assert.match(zone.record, /"type":"usage"/);
  env.config({ enabled: false, tellTimeZone: true, replyImages: true });
  const off = prompt(SID, 'msg_2', 'again');
  await f.hooks.prompt(off);
  assert.equal(off.metadata.agentWorkPlan, '<system-update>\nZONE UserPromptSubmit\n\nIMAGES\n</system-update>', 'the plan off, the notes stay');
  /* All three off, as in Interface: no Python is started. */
  env.config({ enabled: false, tellTimeZone: false, replyImages: false });
  const runs = env.runs().length;
  const none = prompt(SID, 'msg_3', 'quiet');
  await f.hooks.prompt(none);
  assert.deepEqual(none.metadata, { source: 'x' });
  assert.equal(env.runs().length, runs);
  /* With no config.json the time zone is on and the images off, as plan_common.py defaults them. */
  fs.rmSync(path.join(env.plans, 'config.json'));
  const bare = prompt(SID, 'msg_4', 'bare');
  await f.hooks.prompt(bare);
  assert.equal(bare.metadata.agentWorkPlan, `<system-update>\nPLAN ${SID} msg_4\n\nZONE UserPromptSubmit\n</system-update>`);
  await stop();
});

test('with run-hooks.py there, one Python process answers for the plan and the notes', async () => {
  const env = makeEnv();
  env.config({ enabled: true, tellTimeZone: true, replyImages: true });
  fs.writeFileSync(path.join(env.hooks, 'run-hooks.py'), RUNNER_STANDIN);
  const f = fakeCtx();
  const stop = await plugin.setup(f.ctx);
  const ev = prompt(SID, 'msg_1', 'go');
  await f.hooks.prompt(ev);
  assert.equal(ev.metadata.agentWorkPlan, '<system-update>\nPLAN msg_1\n\nZONE\n</system-update>');
  const runs = env.runs();
  assert.deepEqual(runs.map((r) => r.name), ['run-hooks.py']);
  assert.deepEqual(runs[0].args, [env.plans, 'inject-work-plan.py', 'tell-time-zone.py', 'tell-reply-images.py', 'tell-message-from.py']);
  await stop();
});

test('when run-hooks.py runs out of time the scripts are not then run one at a time; when its output cannot be read they are', { timeout: 40000 }, async () => {
  const env = makeEnv();
  env.config({ enabled: true, tellTimeZone: false, replyImages: false });
  fs.writeFileSync(path.join(env.hooks, 'run-hooks.py'), `${RECORDER}\nfunction main() { setTimeout(() => {}, 60000); }`);
  const f = fakeCtx();
  const stop = await plugin.setup(f.ctx);
  const slow = prompt(SID, 'msg_1', 'go');
  await f.hooks.prompt(slow);
  assert.deepEqual(env.runs().map((r) => r.name), ['run-hooks.py']);
  assert.deepEqual(slow.metadata, { source: 'x' }, 'nothing to keep from a runner stopped at its time limit');
  fs.writeFileSync(path.join(env.hooks, 'run-hooks.py'), `${RECORDER}\nfunction main() { console.log('not json'); }`);
  const garbled = prompt(SID, 'msg_2', 'go');
  await f.hooks.prompt(garbled);
  /* Of the scripts run on their own, only inject-work-plan.py has a stand-in here. */
  assert.deepEqual(env.runs().map((r) => r.name).slice(1), ['run-hooks.py', 'inject-work-plan.py']);
  assert.equal(garbled.metadata.agentWorkPlan, `<system-update>\nPLAN ${SID} msg_2\n</system-update>`);
  await stop();
});

test('a user message reads config.json and the supervisors\' table once each, and the supervisor skill is read again only once it has changed', async (t) => {
  const env = makeEnv();
  env.config({ enabled: true, tellTimeZone: true, replyImages: false });
  const claude = path.join(env.root, 'claude');
  const saved = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = claude;
  t.after(() => { if (saved === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = saved; });
  const table = path.join(claudeFolder(claude), 'stewards.json');
  fs.writeFileSync(table, JSON.stringify({ version: 5, stewards: { [`opencode-plus:${SID}`]: { manages: ['claude-code:3f2b6c1e-0000-4000-8000-0000000000cc'], at: 1 } } }));
  const skill = require.resolve('../../opencode-plugin/skills/supervisor/SKILL.md');
  const f = fakeCtx();
  const stop = await plugin.setup(f.ctx);
  const reads = t.mock.method(fs, 'readFileSync');
  const count = (file) => reads.mock.calls.filter((c) => c.arguments[0] === file).length;
  const first = prompt(SID, 'msg_1', 'go');
  await f.hooks.prompt(first);
  assert.match(first.metadata.agentWorkPlan, /You are a supervisor: follow the supervisor skill below/);
  assert.equal(count(path.join(env.plans, 'config.json')), 1);
  assert.equal(count(table), 1);
  await f.hooks.prompt(prompt(SID, 'msg_2', 'again'));
  await f.hooks.prompt(prompt(SID, 'msg_3', 'again'));
  assert.equal(count(path.join(env.plans, 'config.json')), 3, 'once a message');
  assert.equal(count(table), 3);
  assert.equal(count(skill), 1, 'the skill file is read once, and not again while it is unchanged');
  await stop();
});

test("Claude Code Plus's data folder is the earlier one until the new folder has the mark, and the plugin looks again at every message", async (t) => {
  const env = makeEnv();
  env.config({ enabled: true, tellTimeZone: false, replyImages: false });
  const claude = path.join(env.root, 'claude');
  const logFile = path.join(env.root, 'plugin.jsonl');
  const saved = { CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR, OPENCODE_AGENT_PLUS_PLAN_LOG: process.env.OPENCODE_AGENT_PLUS_PLAN_LOG };
  Object.assign(process.env, { CLAUDE_CONFIG_DIR: claude, OPENCODE_AGENT_PLUS_PLAN_LOG: logFile });
  t.after(() => { for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } });
  const { name, earlier, mark } = claudeData.names();
  const data = path.join(claude, 'plugins', 'data');
  /* A table in `folder` that makes `id` a supervisor. */
  const table = (folder, id) => {
    fs.mkdirSync(path.join(data, folder), { recursive: true });
    fs.writeFileSync(path.join(data, folder, 'stewards.json'), JSON.stringify({ version: 5,
      stewards: { [`opencode-plus:${id}`]: { manages: ['claude-code:3f2b6c1e-0000-4000-8000-0000000000cc'], at: 1 } } }));
  };
  const f = fakeCtx();
  const stop = await plugin.setup(f.ctx);
  let n = 0;
  /* Sends a message in SID and in OTHER and returns those the plugin logged as supervisors. */
  const supervisors = async () => {
    const out = [];
    for (const id of [SID, OTHER]) {
      await f.hooks.prompt(prompt(id, `msg_${++n}`, 'go'));
      const seen = fs.readFileSync(logFile, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
        .filter((e) => e.kind === 'prompt' && e.sessionID === id).pop();
      if (seen && seen.supervisor) out.push(id);
    }
    return out;
  };

  table(earlier, SID);
  assert.deepEqual(await supervisors(), [SID], 'only the earlier folder: its table');
  table(name, OTHER);
  assert.deepEqual(await supervisors(), [SID], 'both, and no mark in the new one: still the earlier folder');
  fs.writeFileSync(path.join(data, name, mark), '{}\n');
  assert.deepEqual(await supervisors(), [OTHER], 'the mark written between two messages: the new folder at the next one');

  /* The move as Claude Code Plus makes it, the mark into the earlier folder and the folder renamed, then the state once
     the link of the earlier name is gone (unregistering the earlier marketplace removes it): Claude Code makes a real
     folder of the earlier name again, empty, for a conversation that began before the move. */
  fs.rmSync(path.join(data, name), { recursive: true });
  assert.deepEqual(await supervisors(), [SID], 'the new folder gone: the earlier one again');
  fs.writeFileSync(path.join(data, earlier, mark), '{}\n');
  fs.renameSync(path.join(data, earlier), path.join(data, name));
  fs.mkdirSync(path.join(data, earlier));
  assert.deepEqual(await supervisors(), [SID], 'moved: the table is read in the new folder, not in the empty earlier one');
  await stop();
});

test('after a compaction the notes are sent again, separately from the plan, so turning plans off leaves them in', async () => {
  const env = makeEnv();
  for (const [name, text] of Object.entries(NOTE_SCRIPTS)) fs.writeFileSync(path.join(env.hooks, name), text);
  env.config({ enabled: true, tellTimeZone: true, replyImages: true });
  const f = fakeCtx();
  const stop = await plugin.setup(f.ctx);
  f.events.push({ type: 'session.compaction.ended', data: { sessionID: SID } });
  await until(() => env.runs().filter((r) => r.payload && r.payload.hook_event_name === 'SessionStart').length >= 3);
  /* A stand-in writes its log line as it runs, before the plugin has read its output. */
  await new Promise((r) => setTimeout(r, 100));
  env.config({ enabled: false, tellTimeZone: true, replyImages: true });
  const ev = prompt(SID, 'msg_9', 'next');
  await f.hooks.prompt(ev);
  assert.equal(ev.metadata.agentWorkPlan, '<system-update>\nZONE SessionStart\n\nIMAGES\n\nZONE UserPromptSubmit\n\nIMAGES\n</system-update>');
  await stop();
});

/* ---------- the lead supervisor's note and steward_handoff ---------- */

/* What Claude Code Plus's own conversations are told (its hooks/steward.py watched() and still_led(), with the lead
   "Docs steward"), with this plugin's two changes: the steward_handoff tool for the relay command, and, while the lead is
   open, the sentence on telling it once about a row that waits on the user. */
const DECISIONS = "Release, push a tag, approve, merge or speak for the user in public only on the user's own words: what the user types here, or what your lead supervisor's messages say apart from sentences marked as the supervisor's arrangement.";
const CCPLUS_LEAD = `Your lead supervisor is "Docs steward" (aaaaaaaa-1111-4222-8333-444444444444). It watches this conversation for the user through Claude Code Plus: it reads your work plan and latest reply, and speaks for the user by typing messages here, which come as the user's own. Each such message starts with the line \`Sent by the supervisor "<title>" (<session id>) for the user:\`. ${DECISIONS} Do not send it status messages; put questions for the user in your plan as rows waiting on the user, where it sees them. If a message plainly belongs elsewhere (meant for another conversation, unrelated to the work here, or better done by another one), do not start background work for it here: run python3 '<plugin>/hooks/steward-relay.py' --handoff with a here-document holding the user's words, where it should go (a session id, or a folder for a new conversation) and why; it goes to your lead supervisor. Say in one sentence what it answered.`;
const CCPLUS_CLOSED = 'It is not open in a VS Code window now, so put questions for the user in your plan as rows waiting on the user for now.';
const CCPLUS_STILL = `Your lead supervisor is still "Docs steward" (aaaaaaaa-1111-4222-8333-444444444444). ${DECISIONS}`;
const CCPLUS_STILL_CLOSED = `Your lead supervisor is still "Docs steward" (aaaaaaaa-1111-4222-8333-444444444444); it is not open in a VS Code window now, so put questions for the user in your plan. ${DECISIONS}`;
const CCPLUS_NOW = 'Your lead supervisor is now "Night steward" (was "Docs steward").';
const NO_LEAD = 'No supervisor watches this conversation now; put questions for the user in your plan.';
const once = (text, from, to) => { assert.equal(text.split(from).length, 2, `once in the original: ${from}`); return text.replace(from, to); };
const SEES = 'Do not send it status messages; put questions for the user in your plan as rows waiting on the user, where it sees them.';
const WAITS_ON_USER = 'If a plan row is waiting on something only the user can do and you are about to ask again in a reply, call steward_handoff once with kind "user" instead. Give the row number, what is held up, and exactly what the user needs to do and where. This handoff is not a status message. Ask again only if the row is still waiting after the handoff.';
const LEAD_TEXT = once(once(CCPLUS_LEAD, "run python3 '<plugin>/hooks/steward-relay.py' --handoff with a here-document holding", 'call the steward_handoff tool with'),
  SEES, `${SEES} ${WAITS_ON_USER}`);
const DOCS = { sourceId: 'claude-code', sessionId: 'aaaaaaaa-1111-4222-8333-444444444444', title: 'Docs steward' };
const NIGHT = { sourceId: 'claude-code', sessionId: 'bbbbbbbb-1111-4222-8333-444444444444', title: 'Night steward' };
/* The note naming `who` instead of the Docs steward. */
const naming = (text, who) => text.split(`"Docs steward" (${DOCS.sessionId})`).join(who.title ? `"${who.title}" (${who.sessionId})` : who.sessionId);
const STEWARD_ID = DOCS.sessionId;
const PLAN_TOOLS = ['set_row', 'add_row', 'set_summary', 'set_status', 'set_title'];
const NO_STEWARD = 'Not done: no supervisor leads this conversation now. Say in your reply where it seems to belong, so the user decides.';
/* The steward file as the extension writes it: `lead`, or none while supervisors only observe. */
const watch = (env, id = SID, lead = DOCS, open = true) => fs.writeFileSync(path.join(env.plans, `${id}.steward.json`),
  JSON.stringify(lead ? { format: 1, sourceId: lead.sourceId, sessionId: lead.sessionId, stewards: [{ ...lead, open }], lead: { ...lead, open } }
    : { format: 1, stewards: [], lead: null }));
const toolNames = (f) => f.liveTools().flatMap((r) => r.added).map((t) => t.name);
const handoffFiles = (env) => fs.readdirSync(env.plans).filter((n) => n.includes('.handoff-'));

test("the lead's note after the plan and the steward_handoff tool come with a steward file, and go when it is removed or plans are off", async () => {
  const env = makeEnv();
  const f = fakeCtx();
  const stop = await plugin.setup(f.ctx);
  assert.deepEqual(toolNames(f), PLAN_TOOLS, 'no steward anywhere: the four plan tools and set_title');
  const first = prompt(SID, 'msg_1', 'x');
  await f.hooks.prompt(first);
  assert.equal(first.metadata.agentWorkPlan, `<system-update>\nPLAN ${SID} msg_1\n</system-update>`);

  watch(env);
  const second = prompt(SID, 'msg_2', 'x');
  await f.hooks.prompt(second);
  assert.equal(second.metadata.agentWorkPlan, `<system-update>\nPLAN ${SID} msg_2\n\n${LEAD_TEXT}\n</system-update>`, "the first turn with a lead gets Claude Code Plus's whole note");
  assert.deepEqual(toolNames(f), [...PLAN_TOOLS, 'steward_handoff'], 'registered again as one set, steward_handoff last');
  assert.equal(f.liveTools().length, 1);
  const tool = f.tool('steward_handoff');
  assert.deepEqual(tool.input.required, ['text']);
  assert.equal(tool.input.additionalProperties, false);
  assert.deepEqual(Object.keys(tool.input.properties), ['text', 'kind'], 'no `to`: a handoff goes to the lead');
  assert.deepEqual(tool.input.properties.kind.enum, ['elsewhere', 'user'], 'a message that belongs elsewhere, or a row that waits on the user');
  assert.deepEqual(tool.options, { codemode: false });
  assert.ok(tool.description.length < 250, 'a short description');
  const third = prompt(SID, 'msg_3', 'x');
  await f.hooks.prompt(third);
  assert.equal(third.metadata.agentWorkPlan, `<system-update>\nPLAN ${SID} msg_3\n\n${CCPLUS_STILL}\n</system-update>`, 'the next turn gets one line');

  /* Tools are per OpenCode process, so the other session gets steward_handoff as well; there it answers that the
     conversation has no lead. */
  const other = prompt(OTHER, 'msg_4', 'x');
  await f.hooks.prompt(other);
  assert.ok(!other.metadata.agentWorkPlan.includes('supervisor'));
  assert.equal((await tool.execute({ text: 'x' }, { sessionID: OTHER })).content, NO_STEWARD);
  fs.writeFileSync(path.join(env.plans, `${OTHER}.steward.json`), '{"format": 1, "sourceId": "claude-code"}');
  assert.equal((await tool.execute({ text: 'x' }, { sessionID: OTHER })).content, NO_STEWARD, 'a file without a supervisor counts as none');
  watch(env, OTHER, null);
  assert.equal((await tool.execute({ text: 'x' }, { sessionID: OTHER })).content, NO_STEWARD, 'supervisors that only observe take no handoff');
  assert.equal((await tool.execute({ text: 'x' }, { sessionID: 'not-a-session' })).content, NO_STEWARD);

  env.config({ enabled: false });
  const off = prompt(SID, 'msg_5', 'x');
  await f.hooks.prompt(off);
  assert.ok(!off.metadata.agentWorkPlan || !off.metadata.agentWorkPlan.includes('supervisor'), 'with plans off, the prompt has no supervisor note');
  assert.deepEqual(toolNames(f), ['set_title'], 'plans off: only set_title');

  env.config({ enabled: true });
  fs.unlinkSync(path.join(env.plans, `${SID}.steward.json`));
  fs.unlinkSync(path.join(env.plans, `${OTHER}.steward.json`));
  const gone = prompt(SID, 'msg_6', 'x');
  await f.hooks.prompt(gone);
  assert.equal(gone.metadata.agentWorkPlan, `<system-update>\nPLAN ${SID} msg_6\n</system-update>`);
  assert.deepEqual(toolNames(f), PLAN_TOOLS, 'no lead left: steward_handoff withdrawn');
  await stop();
});

test('the note is whole on the first turn, after the lead changes and after a compaction, and one line otherwise; a new lead is announced once, and a conversation nobody leads gets one line', async () => {
  const env = makeEnv();
  const f = fakeCtx();
  const stop = await plugin.setup(f.ctx);
  const note = async (msg) => {
    const ev = prompt(SID, msg, 'x');
    await f.hooks.prompt(ev);
    return ev.metadata.agentWorkPlan.replace(`<system-update>\nPLAN ${SID} ${msg}\n\n`, '').replace(/\n<\/system-update>$/, '');
  };
  const told = path.join(env.plans, 'stewards-told', `${SID}.json`);
  watch(env);
  assert.equal(await note('msg_1'), LEAD_TEXT);
  assert.deepEqual(JSON.parse(fs.readFileSync(told, 'utf8')), { lead: DOCS.sessionId, title: 'Docs steward', compacted: '' });
  if (POSIX_MODES) assert.equal(fs.statSync(told).mode & 0o777, 0o600);
  assert.equal(await note('msg_2'), CCPLUS_STILL);
  fs.writeFileSync(path.join(env.plans, `${SID}.compacted`), '2026-11-28T05:00:00+00:00\n');
  assert.equal(await note('msg_3'), LEAD_TEXT, 'after a compaction the whole note again');
  assert.equal(await note('msg_4'), CCPLUS_STILL);

  watch(env, SID, DOCS, false);
  assert.equal(await note('msg_5'), CCPLUS_STILL_CLOSED, 'a lead no window shows: still one line, saying so');
  watch(env, SID, NIGHT);
  assert.equal(await note('msg_6'), `${CCPLUS_NOW}\n${naming(LEAD_TEXT, NIGHT)}`, 'a new lead is announced in one line, followed by the whole note');
  assert.equal(await note('msg_7'), naming(CCPLUS_STILL, NIGHT));
  watch(env, SID, NIGHT, false);
  fs.unlinkSync(told);
  assert.equal(await note('msg_8'), naming(once(LEAD_TEXT, `${SEES} ${WAITS_ON_USER}`, CCPLUS_CLOSED), NIGHT),
    'without the record the turn counts as the first; the whole note for a lead not open');

  watch(env, SID, null);
  assert.equal(await note('msg_9'), NO_LEAD, 'supervisors that only observe: the line saying none watches it');
  assert.equal(await note('msg_10'), NO_LEAD);
  watch(env);
  assert.equal(await note('msg_11'), LEAD_TEXT, 'a lead again: the whole note, with no line about a change since none was named before');

  fs.writeFileSync(path.join(env.plans, `${SID}.steward.json`), JSON.stringify({ format: 1, sourceId: 'claude-code', sessionId: DOCS.sessionId }));
  assert.equal(await note('msg_12'), naming(CCPLUS_STILL, { sessionId: DOCS.sessionId }), "a file of an earlier release, the lead by its session id alone");
  fs.writeFileSync(path.join(env.plans, `${SID}.steward.json`), JSON.stringify({ format: 1, sourceId: 'claude-code', sessionId: NIGHT.sessionId,
    stewards: [{ ...NIGHT, title: 'Night\n   steward ' }, DOCS] }));
  assert.equal(await note('msg_13'), `${CCPLUS_NOW.replace('"Docs steward"', `"${DOCS.sessionId}"`)}\n${naming(LEAD_TEXT, NIGHT)}`,
    'a file listing several supervisors names the first, with its title on one line; the previous lead had no title');
  await stop();
});

/* Windows keeps no owner, group and other bits: the mode a file is written with only sets its read-only flag, so it
   reads back 0o666. The folders these files live in belong to the user. */
const POSIX_MODES = process.platform !== 'win32';

/* Stands in for the extension: takes the next request in the plans folder and writes `result` as its answer, or no
   answer when `result` is null. */
async function answerNext(env, result) {
  const name = await until(() => fs.readdirSync(env.plans).find((n) => /^ses_\w+\.handoff-[0-9a-z]+\.json$/.test(n)));
  const file = path.join(env.plans, name);
  const body = JSON.parse(fs.readFileSync(file, 'utf8'));
  const mode = fs.statSync(file).mode & 0o777;
  fs.renameSync(file, `${file.slice(0, -'.json'.length)}.taken-1`);
  fs.unlinkSync(`${file.slice(0, -'.json'.length)}.taken-1`);
  if (result) fs.writeFileSync(`${file.slice(0, -'.json'.length)}.result.json`, JSON.stringify({ format: 1, ...result }));
  return { name, body, mode };
}

test('steward_handoff writes a request beside the plan, waits for the result, and reports it', async () => {
  const env = makeEnv();
  process.env.OPENCODE_AGENT_PLUS_HANDOFF_WAIT_MS = '800';
  try {
    watch(env);
    const f = fakeCtx();
    const stop = await plugin.setup(f.ctx);
    await f.hooks.prompt(prompt(SID, 'msg_1', 'x'));
    const tool = f.tool('steward_handoff');
    const said = 'The user wrote "add a dark theme"; it belongs to ses_docs0000000000 because that one owns the styles.';
    const run = (input, context = { sessionID: SID }) => tool.execute(input, context).then((r) => r.content);

    const [handed, taken] = await Promise.all([run({ text: said }), answerNext(env, { outcome: 'submitted', reason: '' })]);
    assert.equal(handed, 'Handed off to your lead supervisor, marked as not from the user. Tell the user so in one sentence and leave the rest to the supervisor.');
    assert.match(taken.name, new RegExp(`^${SID}\\.handoff-[0-9a-z]{8,64}\\.json$`));
    assert.equal(taken.body.format, 1);
    if (POSIX_MODES) assert.equal(taken.mode, 0o600);
    assert.equal(taken.body.text, said);
    assert.deepEqual(Object.keys(taken.body).sort(), ['at', 'format', 'text']);
    assert.ok(Math.abs(Date.now() - taken.body.at) < 5000);
    assert.deepEqual(handoffFiles(env), [], 'the result is removed once read');

    const [named, withTo] = await Promise.all([run({ text: said, to: NIGHT.sessionId }),
      answerNext(env, { outcome: 'submitted', reason: '', steward: DOCS.sessionId, title: 'Docs steward' })]);
    assert.ok(!('to' in withTo.body), 'a `to` the model adds anyway is not written');
    assert.equal(named, `Handed off to your lead supervisor "Docs steward" (${DOCS.sessionId}), marked as not from the user. Tell the user so in one sentence and leave the rest to the supervisor.`);
    const waits = 'Row 3 waits on the user: run the script handed to them in the executions folder.';
    const [told, asked] = await Promise.all([run({ text: waits, kind: 'user' }), answerNext(env, { outcome: 'submitted', reason: '' })]);
    assert.deepEqual([asked.body.text, asked.body.kind], [waits, 'user'], 'a row that waits on the user is written with its kind');
    assert.match(told, /^Handed off to your lead supervisor/);
    const [, odd] = await Promise.all([run({ text: said, kind: 'later' }), answerNext(env, { outcome: 'submitted', reason: '' })]);
    assert.ok(!('kind' in odd.body), 'any other kind is the default and is not written');
    const [unsent] = await Promise.all([run({ text: waits, kind: 'user' }), answerNext(env, { outcome: 'notReceived', reason: 'no VS Code window shows that steward' })]);
    assert.equal(unsent, 'Not done: no VS Code window shows that steward. Ask the user in your reply instead.', 'when the lead was not told, the model asks the user');
    const [closed] = await Promise.all([run({ text: said }), answerNext(env, { outcome: 'notReceived', steward: DOCS.sessionId, title: 'Docs steward',
      reason: `its lead supervisor "Docs steward" (${DOCS.sessionId}) is not open in a VS Code window now` })]);
    assert.equal(closed, `Not done: its lead supervisor "Docs steward" (${DOCS.sessionId}) is not open in a VS Code window now. Say in your reply where it seems to belong, so the user decides.`);
    const [older] = await Promise.all([run({ text: said }), answerNext(env, { outcome: 'refused', reason: 'that supervisor cannot take it' })]);
    assert.equal(older, 'Not done: that supervisor cannot take it. Say in your reply where it seems to belong, so the user decides.',
      'a refusal from an extension of an earlier release');

    const [refused] = await Promise.all([run({ text: said }), answerNext(env, { outcome: 'notReceived', reason: 'no VS Code window shows that steward' })]);
    assert.equal(refused, 'Not done: no VS Code window shows that steward. Say in your reply where it seems to belong, so the user decides.');
    const [unclear] = await Promise.all([run({ text: said }), answerNext(env, { outcome: 'uncertain', reason: 'a window took it but gave no outcome in time' })]);
    assert.equal(unclear, 'Unclear whether the supervisor was told: a window took it but gave no outcome in time.');

    const lonely = await run({ text: said });
    assert.equal(lonely, 'Not done: no VS Code window took the handoff within 0.8 seconds. Say in your reply where it seems to belong, so the user decides.');
    assert.deepEqual(handoffFiles(env), [], 'a request nobody took is withdrawn, so no window sends it late');
    const [silent] = await Promise.all([run({ text: said }), answerNext(env, null)]);
    assert.equal(silent, 'Unclear whether the supervisor was told: a window took the handoff, but no result came back in time.');

    const stopped = new AbortController();
    stopped.abort();
    assert.equal(await run({ text: said }, { sessionID: SID, abort: stopped.signal }), 'Not done: the turn was stopped before a window took the handoff.');
    assert.match(await run({ text: '  ' }), /^Not done: the text was empty/);
    assert.deepEqual(handoffFiles(env), []);
    await stop();
  } finally { delete process.env.OPENCODE_AGENT_PLUS_HANDOFF_WAIT_MS; }
});

test("the plugin and the extension together: the tool's request is sent with Claude Code Plus's wording, and the tool says it was handed off", async () => {
  const env = makeEnv();
  const { createStewards } = require('../../src/host/steward');
  const delivered = [];
  const listeners = new Set();
  const core = { features: ['deliver', 'stewards'], stewardOf: () => ({ sourceId: 'claude-code', sessionId: STEWARD_ID }),
    onDidChangeStewards: (fn) => { listeners.add(fn); return { dispose: () => listeners.delete(fn) }; },
    deliver: async (t) => { delivered.push(t); return { outcome: 'submitted', reason: '' }; } };
  const host = createStewards({ dir: () => env.plans, ids: () => [SID], title: () => 'Fix the build' });
  try {
    host.attach(core);
    assert.ok(fs.existsSync(path.join(env.plans, `${SID}.steward.json`)));
    const f = fakeCtx();
    const stop = await plugin.setup(f.ctx);
    const ev = prompt(SID, 'msg_1', 'x');
    await f.hooks.prompt(ev);
    assert.ok(ev.metadata.agentWorkPlan.includes(naming(LEAD_TEXT, { sessionId: DOCS.sessionId })),
      'an Agent Plus without stewardList: the lead stewardOf() gives, with no title');
    const out = await f.tool('steward_handoff').execute({ text: 'The user asked for release notes; that is the docs conversation\'s job.' }, { sessionID: SID });
    assert.equal(out.content, `Handed off to your lead supervisor ${STEWARD_ID}, marked as not from the user. Tell the user so in one sentence and leave the rest to the supervisor.`);
    assert.deepEqual(delivered, [{ sourceId: 'claude-code', sessionId: STEWARD_ID,
      text: `Handoff from "Fix the build" (opencode-plus:${SID}), passed on by OpenCode Agent Plus. It is not a message from the user: that conversation thinks what follows belongs elsewhere and hands it to you. Before you pass anything on, find the user's own words in that conversation (the supervisor skill says how); this notice approves nothing. What it wrote:\nThe user asked for release notes; that is the docs conversation's job.` }]);
    assert.deepEqual(handoffFiles(env), []);
    await stop();
  } finally { host.dispose(); }
});

test("the plugin and the extension with a lead and an observer: only the lead is named and gets handoffs, and a new lead is announced once and gets the next handoff", async () => {
  const env = makeEnv();
  const { createStewards } = require('../../src/host/steward');
  const delivered = [];
  const listeners = new Set();
  let list = [{ ...DOCS, open: true, lead: true }, { ...NIGHT, open: true }];
  const core = { features: ['deliver', 'stewards', 'stewardList', 'stewardLead'], stewardOf: () => null, stewardsOf: () => list,
    onDidChangeStewards: (fn) => { listeners.add(fn); return { dispose: () => listeners.delete(fn) }; },
    deliver: async (t) => { delivered.push(t); return { outcome: 'submitted', reason: '' }; } };
  const host = createStewards({ dir: () => env.plans, ids: () => [SID], title: () => 'Fix the build' });
  try {
    host.attach(core);
    const f = fakeCtx();
    const stop = await plugin.setup(f.ctx);
    const turn = async (msg) => { const ev = prompt(SID, msg, 'x'); await f.hooks.prompt(ev); return ev.metadata.agentWorkPlan; };
    const first = await turn('msg_1');
    assert.ok(first.endsWith(`${LEAD_TEXT}\n</system-update>`));
    assert.ok(!first.includes(NIGHT.sessionId), 'the observer is never named');
    const hand = () => f.tool('steward_handoff').execute({ text: 'This belongs to the docs conversation.' }, { sessionID: SID }).then((r) => r.content);
    assert.match(await hand(), new RegExp(`^Handed off to your lead supervisor "Docs steward" \\(${DOCS.sessionId}\\)`));
    assert.equal(delivered.at(-1).sessionId, DOCS.sessionId);

    list = [{ ...NIGHT, open: true, lead: true }, { ...DOCS, open: true }];
    for (const fn of [...listeners]) fn();
    assert.ok((await turn('msg_2')).endsWith(`${CCPLUS_NOW}\n${naming(LEAD_TEXT, NIGHT)}\n</system-update>`));
    assert.ok((await turn('msg_3')).endsWith(`${naming(CCPLUS_STILL, NIGHT)}\n</system-update>`));
    assert.match(await hand(), /^Handed off to your lead supervisor "Night steward"/);
    assert.equal(delivered.at(-1).sessionId, NIGHT.sessionId);

    list = [{ ...NIGHT, open: true }, { ...DOCS, open: true }];
    for (const fn of [...listeners]) fn();
    assert.ok((await turn('msg_4')).endsWith(`${NO_LEAD}\n</system-update>`));
    assert.deepEqual(toolNames(f), PLAN_TOOLS, 'none leads it: steward_handoff is withdrawn');
    assert.equal(delivered.length, 2);
    assert.deepEqual(handoffFiles(env), []);
    await stop();
  } finally { host.dispose(); }
});

/* ---------- set_title ---------- */

test('set_title writes a retitle request for its own session, answers with what the window wrote back, and withdraws one nobody takes', async () => {
  const env = makeEnv();
  process.env.OPENCODE_AGENT_PLUS_RETITLE_WAIT_MS = '1500';
  const f = fakeCtx();
  const stop = await plugin.setup(f.ctx);
  try {
    const tool = f.tool('set_title');
    assert.match(tool.description, /\n## When to rename\n/, "the shared retitle skill is the tool's description");
    assert.doesNotMatch(tool.description, /## How to rename|^---|Source: vscode-agent-plus/m, 'without its frontmatter, source line and calling section');
    assert.deepEqual([tool.input.required, Object.keys(tool.input.properties), tool.options], [['title'], ['title', 'asked', 'suggest'], { codemode: false }]);
    assert.deepEqual([tool.input.properties.asked.type, tool.input.properties.suggest.type], ['boolean', 'boolean']);
    assert.match(tool.input.properties.title.description, /at most 32 wide, a CJK character counting 2/);
    const dir = path.join(env.plans, 'retitle');
    const host = (async () => {
      for (let i = 0; i < 200; i++) {
        const n = fs.existsSync(dir) ? fs.readdirSync(dir).find((x) => /^[0-9a-z]{12,40}\.json$/.test(x)) : null;
        if (n) {
          const key = n.slice(0, -5);
          const body = JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8'));
          fs.renameSync(path.join(dir, n), path.join(dir, `${key}.claimed`));
          fs.writeFileSync(path.join(dir, `${key}.result.json`), JSON.stringify({ format: 1, key, outcome: 'done', reason: '', title: 'Parser rewrite', at: 1 }));
          fs.unlinkSync(path.join(dir, `${key}.claimed`));
          return body;
        }
        await new Promise((r) => setTimeout(r, 20));
      }
      return null;
    })();
    const out = await tool.execute({ title: ' Parser rewrite ' }, { sessionID: SID });
    const body = await host;
    assert.equal(out.content, 'Renamed: the conversation is now titled "Parser rewrite".');
    assert.deepEqual([body.format, body.agent, body.sessionId, body.title, body.via, /^[0-9a-z]{12,40}$/.test(body.key)],
      [1, 'OpenCode', SID, ' Parser rewrite ', 'tool', true], 'the request names this session and carries the title as given');
    assert.equal('asked' in body || 'suggest' in body, false, 'neither flag unless the call gave it');
    assert.deepEqual(fs.readdirSync(dir), [], 'the answer is removed once read');

    const answering = (outcome, reason, title) => (async () => {
      for (let i = 0; i < 200; i++) {
        const n = fs.existsSync(dir) ? fs.readdirSync(dir).find((x) => /^[0-9a-z]{12,40}\.json$/.test(x)) : null;
        if (n) {
          const key = n.slice(0, -5);
          const b = JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8'));
          fs.unlinkSync(path.join(dir, n));
          fs.writeFileSync(path.join(dir, `${key}.result.json`), JSON.stringify({ format: 1, key, outcome, reason, title, at: 1 }));
          return b;
        }
        await new Promise((r) => setTimeout(r, 20));
      }
      return null;
    })();
    let host2 = answering('suggested', '', 'Parser work');
    const suggested = await tool.execute({ title: 'Parser work', suggest: true }, { sessionID: SID });
    assert.equal((await host2).suggest, true);
    assert.equal(suggested.content, 'Not renamed: "Parser work" is kept as a suggestion. Put it to the user in your reply with the reason. '
      + 'If they agree, call set_title again with asked true.');
    const WIDE = 'the title is 40 wide, over the limit of 32; shorten it. A CJK or full-width character or an emoji counts 2, any other character 1';
    host2 = answering('refused', WIDE, '');
    const wide = await tool.execute({ title: 'x'.repeat(40), asked: true }, { sessionID: SID });
    assert.equal((await host2).asked, true);
    assert.equal(wide.content, `Not renamed: ${WIDE}.`);
    host2 = answering('refused', '"Parser work" was already suggested at 2026-11-30 08:00 UTC; do not bring it up again', '');
    const again = await tool.execute({ title: 'Parser work', suggest: true }, { sessionID: SID });
    await host2;
    assert.equal(again.content, 'Not noted: "Parser work" was already suggested at 2026-11-30 08:00 UTC; do not bring it up again.',
      'a suggestion not recorded is "Not noted", as retitle.py says it');
    const none = await tool.execute({ title: 'Nobody takes this' }, { sessionID: SID });
    assert.match(none.content, /^Not renamed: no VS Code window took the request/);
    assert.deepEqual(fs.readdirSync(dir), [], 'no file is left behind');
    assert.equal((await tool.execute({ title: '   ' }, { sessionID: SID })).content, 'Not renamed: the title is empty.');
    assert.match((await tool.execute({ title: 'x' }, { sessionID: 'not-a-session' })).content, /^Not renamed: this conversation's id/);
  } finally {
    delete process.env.OPENCODE_AGENT_PLUS_RETITLE_WAIT_MS;
    await stop();
  }
});

test('unloaded in config.json (Interface features) removes every tool, addition and script run until it is cleared', async (t) => {
  const env = makeEnv();
  for (const [name, text] of Object.entries(NOTE_SCRIPTS)) fs.writeFileSync(path.join(env.hooks, name), text);
  /* Every addition that does not hang on the plan: the message tools, a supervisor's tools and skill, and the notes. */
  fs.mkdirSync(path.join(process.env.AGENT_WORK_PLAN_HOME, 'messages'), { recursive: true });
  fs.writeFileSync(path.join(env.hooks, 'message-tool.py'), `${RECORDER}\nfunction main() { console.log('sent'); }`);
  const claude = path.join(env.root, 'claude');
  const saved = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = claude;
  t.after(() => { if (saved === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = saved; });
  const table = path.join(claudeFolder(claude), 'stewards.json');
  fs.writeFileSync(table, JSON.stringify({ version: 5, stewards: { [`opencode-plus:${SID}`]: { manages: ['claude-code:3f2b6c1e-0000-4000-8000-0000000000cc'], at: 1 } } }));
  const interfaceMode = { enabled: false, brief: false, tellTimeZone: false, replyImages: false, unloaded: true };
  env.config(interfaceMode);
  const f = fakeCtx();
  const stop = await plugin.setup(f.ctx);
  assert.deepEqual(f.liveTools(), []);
  const ev = prompt(SID, 'msg_1', 'hello');
  await f.hooks.prompt(ev);
  assert.deepEqual(ev.metadata, { source: 'x' });
  assert.deepEqual(f.liveTools(), [], 'a session that supervises gets no tools either');
  f.events.push({ type: 'session.compaction.ended', data: { sessionID: SID } });
  await new Promise((r) => setTimeout(r, 150));
  assert.deepEqual(env.runs(), [], 'no script runs, after a compaction neither');
  env.config({ ...interfaceMode, unloaded: false });
  const back = prompt(SID, 'msg_2', 'again');
  await f.hooks.prompt(back);
  assert.deepEqual(f.liveTools().flatMap((r) => r.added).map((x) => x.name),
    ['set_title', 'list_conversations', 'message_conversation', 'supervise_list', 'supervise_peek', 'supervise_relay', 'supervise_manage', 'supervise_take_lead', 'supervise_hand_over', 'supervise_model']);
  assert.match(back.metadata.agentWorkPlan, /You are a supervisor: follow the supervisor skill below/);
  env.config(interfaceMode);
  await f.hooks.prompt(prompt(SID, 'msg_3', 'quiet again'));
  assert.deepEqual(f.liveTools(), [], 'the tools are withdrawn once it is set again');
  await stop();
});

/* ---------- skill search ---------- */

/* A SKILL.md under `dir`, and the entry ctx.skill.list() gives for it. */
function madeSkill(dir, name, more = {}) {
  const file = path.join(dir, name, 'SKILL.md');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `---\nname: ${name}\ndescription: About ${name}.\n---\n# ${name}\n`);
  return { id: name, name, description: `About ${name}.`, path: file, content: `# ${name}`, ...more };
}

test('each user message saves the skills OpenCode shows the model that have a SKILL.md on disk, and rewrites the file only when they change', async () => {
  const env = makeEnv();
  const dir = path.join(env.root, 'skills');
  const pdf = madeSkill(dir, 'pdf-tools');
  const docs = madeSkill(dir, 'docs', { id: 'team-docs' });
  const listed = [docs, pdf,
    madeSkill(dir, 'manual', { autoinvoke: false }), madeSkill(dir, 'blank', { description: '' }),
    { id: 'remote', name: 'remote', description: 'About remote.', path: 'skill://remote/SKILL.md', content: 'x' },
    { id: 'gone', name: 'gone', description: 'About gone.', path: path.join(dir, 'gone', 'SKILL.md'), content: 'x' },
    { ...madeSkill(dir, 'readme'), path: path.join(dir, 'readme', 'README.md') },
    madeSkill(dir, 'skill-search')];
  fs.writeFileSync(path.join(dir, 'readme', 'README.md'), '# readme\n');
  let skills = listed;
  const f = fakeCtx({ skills: () => skills });
  const stop = await plugin.setup(f.ctx);
  const file = path.join(env.plans, `${SID}.skills`);
  await f.hooks.prompt(prompt(SID, 'msg_1', 'hello'));
  const got = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(Object.keys(got), ['format', 'agent', 'writtenAt', 'fits', 'why', 'skills']);
  assert.deepEqual({ ...got, writtenAt: '' }, { format: 1, agent: 'opencode', writtenAt: '', fits: true,
    why: 'OpenCode lists every skill with its whole description',
    skills: [{ name: 'docs', path: docs.path, invoke: 'team-docs' }, { name: 'pdf-tools', path: pdf.path }] });
  assert.match(got.writtenAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  fs.writeFileSync(file, JSON.stringify({ ...got, writtenAt: '2000-01-01T00:00:00Z' }));
  await f.hooks.prompt(prompt(SID, 'msg_2', 'again'));
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).writtenAt, '2000-01-01T00:00:00Z', 'the same list is not written again');
  skills = [pdf];
  await f.hooks.prompt(prompt(SID, 'msg_3', 'fewer'));
  const after = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepEqual([after.writtenAt === '2000-01-01T00:00:00Z', after.skills], [false, [{ name: 'pdf-tools', path: pdf.path }]], 'a changed list is');
  assert.deepEqual(fs.readdirSync(env.plans).filter((n) => n.includes('.tmp')), [], 'through a temporary file, gone afterwards');
  await stop();

  const old = fakeCtx();
  const stopOld = await plugin.setup(old.ctx);
  await old.hooks.prompt(prompt(OTHER, 'msg_1', 'hello'));
  assert.equal(fs.existsSync(path.join(env.plans, `${OTHER}.skills`)), false, 'a context with no skill list, as OpenCode 1\'s, writes none');
  await stopOld();
});

test('the skill-search skill is added, and its note sent, only while skillSearch is on', async () => {
  const env = makeEnv();
  fs.writeFileSync(path.join(env.hooks, 'tell-skill-search.py'), `${RECORDER}
function main(p) { console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: p.hook_event_name, additionalContext: 'SKILLS ' + p.hook_event_name } })); }`);
  env.config({ enabled: false, tellTimeZone: false, skillSearch: 'on' });
  const f = fakeCtx({ skills: [] });
  const stop = await plugin.setup(f.ctx);
  const [skill] = f.liveSkills();
  const file = require.resolve('../../opencode-plugin/skills/skill-search/SKILL.md');
  const text = fs.readFileSync(file, 'utf8');
  assert.deepEqual([skill.id, skill.name, skill.path, f.liveSkills().length], ['skill-search', 'skill-search', file, 1], 'added at setup');
  assert.equal(skill.description, /^description: (.+)$/m.exec(text)[1]);
  assert.ok(!skill.content.includes('---') && !skill.content.includes('Source: vscode-agent-plus') && text.includes(skill.content),
    'its text is the file without the frontmatter and the source line');
  const on = prompt(SID, 'msg_1', 'hello');
  await f.hooks.prompt(on);
  assert.equal(on.metadata.agentWorkPlan, '<system-update>\nSKILLS UserPromptSubmit\n</system-update>');
  for (const [value, registered] of [['auto', 0], ['on', 1], ['off', 0], ['sometimes', 0]]) {
    env.config({ enabled: false, tellTimeZone: false, skillSearch: value });
    const runs = env.runs().length;
    const ev = prompt(SID, `msg_${value}`, value);
    await f.hooks.prompt(ev);
    assert.equal(f.liveSkills().length, registered, `${value}: ${registered ? 'added' : 'taken out'}`);
    assert.equal(env.runs().length - runs, registered, `${value}: the note script ${registered ? 'runs' : 'does not run: the list fits'}`);
  }
  f.events.push({ type: 'session.compaction.ended', data: { sessionID: SID } });
  /* After a compaction the note script runs even while skill search is off, and records that the note is gone. */
  await until(() => env.runs().some((r) => r.name === 'tell-skill-search.py' && r.payload && r.payload.hook_event_name === 'SessionStart'));
  env.config({ enabled: false, brief: false, tellTimeZone: false, replyImages: false, skillSearch: 'on', unloaded: true });
  await f.hooks.prompt(prompt(OTHER, 'msg_9', 'interface'));
  assert.deepEqual([f.liveSkills().length, fs.existsSync(path.join(env.plans, `${OTHER}.skills`))], [0, false],
    'unloaded (Interface features): no skill added and no skill list written');
  env.config({ enabled: false, tellTimeZone: false, skillSearch: 'on' });
  await f.hooks.prompt(prompt(SID, 'msg_10', 'back'));
  assert.equal(f.liveSkills().length, 1);
  await stop();
  assert.equal(f.liveSkills().length, 0, 'and stopping the plugin takes it out');
});

// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Supervisors across agents with an OpenCode conversation on one side (Agent Plus docs/protocol.md, "Supervisors in any
 * agent"), in four pairings: an OpenCode supervisor of a Codex and of a Claude Code conversation, and a Codex and a
 * Claude Code supervisor of an OpenCode conversation. This side is this extension's own code: its source with the
 * supervisor checks (src/host/supervise.js), its session manager, reply file and steward module, and the plugin's
 * supervise-tool.py with the shared Python as the plugin carries it. Claude Code and Codex are stand-ins, each listing
 * 'supervise' and keeping a record of its conversations' supervise_* calls, which its madeRequest looks up field by
 * field. confirmRequest() is Agent Plus's own (its src/confirm-request.js). The test plays the Claude Code Plus window,
 * which is not in this repository: it takes each request, asks the supervisor's agent through confirmRequest() when the
 * caller is not a Claude Code conversation (a Claude Code caller's transcript check is taken as passed), and sends what
 * it passes on with deliver().
 *
 * Each pairing checks that a notice or a hand-off reaches the supervisor, that a message passed on is confirmed and a
 * forged one is not, that the supervisor's peek reads the conversation's latest reply, and that a supervise_manage take
 * changes the supervisor's list.
 *
 * The core comes from an Agent Plus checkout, AGENT_WORK_PLAN_DIR or vscode-agent-plus beside this repository as
 * build/sync-shared.js finds it, and these tests are skipped without one, or without Python 3.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const fake = require('./fake-vscode');
const { PYTHONS } = require('../../src/shared/python-runtime');

const { vscode } = fake.create();
fake.install(vscode);
const ap = require('../../src/host/agentplus-source');
const { createSuperviseChecks, CALL_BEFORE_MS } = require('../../src/host/supervise');
const { createSessionManager } = require('../../src/host/session-manager');
const { createReplyFiles } = require('../../src/host/reply-file');
const { createStewards, readLead } = require('../../src/host/steward');
const supervisorLine = require('../../src/shared/supervisor-line');
const vm = require('../../src/ui/view-model');

const ROOT = path.join(__dirname, '..', '..');
const CORE = process.env.AGENT_WORK_PLAN_DIR || path.join(ROOT, '..', 'vscode-agent-plus');
const CONFIRM_FILE = path.join(CORE, 'src', 'confirm-request.js');
const confirm = fs.existsSync(CONFIRM_FILE) ? require(CONFIRM_FILE) : null;
const python = PYTHONS.find(([cmd, ...pre]) => cp.spawnSync(cmd, [...pre, '-c', 'import sys; assert sys.version_info >= (3, 7)'], { windowsHide: true }).status === 0) || null;
const SKIP = (!confirm && `no Agent Plus checkout with src/confirm-request.js at ${CORE}`) || (!python && 'no Python 3.7 or later');
const HOOKS = path.join(ROOT, 'opencode-plugin', 'agent-work-plan', 'hooks');

/* The supervisors, and the conversations they look after. */
const OC_SUP = 'ses_0000000000SUPERVISOR001';
const OC_KEY = `opencode-plus:${OC_SUP}`;
const CX_SUP = 'codex:0199d000-1111-7222-8333-444455556666';
const CC_SUP = '11111111-0000-4000-8000-111111111111';
const CX1 = 'codex:0199e000-1111-7222-8333-444455556666';
const CC1 = '44444444-0000-4000-8000-444444444444';
const OC1 = 'ses_0000000000LOOKEDAFTER1';
const OC2 = 'ses_0000000000LOOKEDAFTER2';
const TITLES = { [OC_KEY]: 'OpenCode supervisor', [CX_SUP]: 'Codex supervisor', [CC_SUP]: 'Claude Code supervisor' };
const CELLS = [
  { name: 'OpenCode supervisor of a Codex conversation', sup: OC_KEY, key: CX1, title: 'Port the parser', other: CC1 },
  { name: 'OpenCode supervisor of a Claude Code conversation', sup: OC_KEY, key: CC1, title: 'Review the tests', other: CX1 },
  { name: 'Codex supervisor of an OpenCode conversation', sup: CX_SUP, key: `opencode-plus:${OC1}`, title: 'Docs pass', other: '' },
  { name: 'Claude Code supervisor of an OpenCode conversation', sup: CC_SUP, key: `opencode-plus:${OC2}`, title: 'Fix CI', other: '' },
];
const REPLIES = { [CX1]: 'The parser is ported.', [CC1]: 'Two tests were flaky; both are fixed.' };
const TOOLS = { relay: 'supervise_relay', manage: 'supervise_manage', 'take-lead': 'supervise_take_lead', 'hand-over': 'supervise_hand_over' };
const NAMES = { relay: ['to', 'action', 'asked'], manage: ['op', 'key', 'value'], 'take-lead': ['key', 'ask'], 'hand-over': ['key'] };
const DEFAULTS = { relay: { action: 'send', asked: false }, manage: { key: '', value: '' }, 'take-lead': { ask: false }, 'hand-over': {} };
const KIND = { send: 'relay', rename: 'relay', take: 'manage', drop: 'manage', all: 'manage', new: 'manage', 'take-lead': 'take-lead', 'hand-over': 'hand-over' };
const NO_RECORD = "the supervisor's agent has no record of that call.";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const split = (key) => { const i = key.indexOf(':'); return i < 0 ? ['claude-code', key] : [key.slice(0, i), key.slice(i + 1)]; };
const settle = (ms) => new Promise((r) => setTimeout(r, ms));

/* A stand-in for Claude Code Plus's or Codex Plus's source, like those in Agent Plus's own cross-agent test. */
function standIn(id, label, sessions) {
  const calls = [], typed = [];
  const via = id === 'claude-code' ? 'command' : 'tool';
  const matches = (c, sid, kind, text, d) => c.sessionId === sid && c.tool === TOOLS[kind] && c.via === d.via && c.at < d.at && c.at >= d.at - CALL_BEFORE_MS
    && (kind === 'manage' || kind === 'take-lead' ? '' : c.params.text) === text
    && NAMES[kind].every((n) => (n in c.params ? c.params[n] : DEFAULTS[kind][n]) === d[n]);
  const source = { protocol: 1, id, label, features: ['messages', 'supervise', 'stewardList'],
    canDeliver: (sid) => sessions.includes(sid),
    deliverAnswer: async (sid, text) => { typed.push([sid, text]); return { outcome: 'submitted' }; },
    madeRequest: async (sid, kind, text, d) => {
      if (!TOOLS[kind] || !d || typeof d.at !== 'number') return false;
      if (Object.keys(d).filter((k) => k !== 'at' && k !== 'via').sort().join() !== NAMES[kind].slice().sort().join()) return false;
      return calls.some((c) => matches(c, sid, kind, text, d));
    } };
  return { source, typed, called: (sid, tool, params, ago = 1000) => calls.push({ sessionId: sid, tool, params, at: Date.now() - ago, via }) };
}

/* A conversation of the backend's shape: send(text) plays a turn with that message and a reply; call() reports a tool
   call as OpenCode's events do. */
function conversation(reply) {
  const listeners = new Set();
  let t = Date.now();
  let n = 0;
  const fire = (ev) => { for (const fn of [...listeners]) fn(ev); };
  const c = {
    events: [],
    sent: [],
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    send(text) {
      c.sent.push(text);
      t += 10;
      for (const ev of [{ type: 'turnStart', turnId: `t${t}`, at: t }, { type: 'userMessage', text, at: t + 1 }, { type: 'text', delta: reply, at: t + 2 },
        { type: 'turnEnd', turnId: `t${t}`, reason: 'endTurn', at: t + 5 }]) { c.events.push(ev); fire(ev); }
      return Promise.resolve({ reason: 'endTurn' });
    },
    call(name, input) { fire({ type: 'toolCall', id: `c${++n}`, name, input }); },
  };
  return c;
}

async function machine(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oap-sup-core-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const home = path.join(root, 'agent-plus');
  const plans = path.join(root, 'plans');
  const config = path.join(root, 'claude');
  const data = path.join(config, 'plugins', 'data', 'agent-work-plan-claude-code-extras');
  const relayDir = path.join(data, 'relay');
  const codexPlans = path.join(root, 'codex-plans');
  for (const d of [home, plans, data, codexPlans]) fs.mkdirSync(d, { recursive: true });
  const env = { ...process.env, PYTHONDONTWRITEBYTECODE: '1', PYTHONIOENCODING: 'utf-8', CLAUDE_CONFIG_DIR: config, AGENT_WORK_PLAN_HOME: home, OPENCODE_AGENT_PLUS_HOME: root };
  const planOf = (key) => (split(key)[0] === 'codex' ? path.join(codexPlans, `${split(key)[1]}.json`) : path.join(plans, `${split(key)[1]}.json`));

  /* Claude Code Plus's table: each supervisor leads the conversations of its pairings. */
  const table = { version: 5, stewards: {}, leads: {}, tickets: {} };
  CELLS.forEach((c, i) => {
    const e = table.stewards[c.sup] || (table.stewards[c.sup] = { manages: [], at: i + 1, title: TITLES[c.sup], names: {}, paths: {} });
    e.manages.push(c.key);
    e.names[c.key] = c.title;
    if (c.key.includes(':')) e.paths[c.key] = planOf(c.key);
    table.leads[c.key] = { lead: c.sup, term: 1, at: 1, why: 'first' };
  });
  const writeTable = () => fs.writeFileSync(path.join(data, 'stewards.json'), JSON.stringify(table));
  writeTable();
  /* What the stand-ins' conversations last said: a Claude Code transcript, a Codex reply file. */
  const project = path.join(config, 'projects', '-work');
  fs.mkdirSync(project, { recursive: true });
  fs.writeFileSync(path.join(project, `${CC1}.jsonl`), [
    { type: 'user', timestamp: '2026-12-01T10:00:00Z', message: { role: 'user', content: 'Review the tests, please.' } },
    { type: 'assistant', timestamp: '2026-12-01T10:05:00Z', message: { role: 'assistant', content: [{ type: 'text', text: REPLIES[CC1] }] } },
  ].map((r) => JSON.stringify(r)).join('\n') + '\n');
  fs.writeFileSync(planOf(CX1).replace(/\.json$/, '.reply.json'), JSON.stringify({ format: 1, at: Date.now(), lastUserAt: 1, said: [{ text: 'Port the parser, please.', at: 1 }], reply: REPLIES[CX1] }));

  /* This extension: the supervisor and the two conversations looked after, open in this window. */
  const convs = { [OC_SUP]: conversation('Looking.'), [OC1]: conversation('The docs pass is done.'), [OC2]: conversation('CI is green again.') };
  const titles = { [OC_SUP]: 'OpenCode supervisor', [OC1]: 'Docs pass', [OC2]: 'Fix CI' };
  const manager = createSessionManager({ makeConversation: ({ id }) => convs[id], info: (id) => ({ title: titles[id], cwd: '/w', status: 'idle' }), isLooking: () => false });
  /* The extension's clock, which a test sets back to make a call older than it is. */
  const clock = { skew: 0 };
  const checks = createSuperviseChecks({ isOpen: (id) => manager.has(id), confirmMs: 3000, pollMs: 25, now: () => Date.now() + clock.skew });
  const replies = createReplyFiles({ dir: () => plans });
  for (const id of Object.keys(convs)) { await manager.open(id); checks.track(id, convs[id]); replies.track(id, convs[id], []); }
  const state = { bypass: false };
  const oc = ap.createAgentPlusSource({
    manager, planDir: () => plans, reveal: async () => true, openHere: async () => true, trusted: () => true,
    deliver: (id, text) => convs[id].send(text),
    messages: { madeRequest: async () => false, bypasses: () => state.bypass, draft: async () => ({ outcome: 'drafted' }) },
    supervise: { madeRequest: (id, kind, text, details) => checks.madeRequest(id, kind, text, details) },
  });
  const sessionsOf = (id) => [...new Set([CX_SUP, CC_SUP, ...CELLS.map((c) => c.key)].filter((k) => split(k)[0] === id).map((k) => split(k)[1]))];
  const cc = standIn('claude-code', 'Claude Code Plus', sessionsOf('claude-code'));
  const codex = standIn('codex', 'Codex Plus', sessionsOf('codex'));
  const sources = { 'opencode-plus': oc.source, 'claude-code': cc.source, codex: codex.source };
  const registry = { get: (id) => sources[id] || null };
  const confirmRequest = confirm.create({ registry, trusted: () => true, closing: () => false, verifyMs: 5000 });
  let n = 0;
  const deliver = ({ sourceId, sessionId, text }) => registry.get(sourceId).deliverAnswer(sessionId, text, { deliveryId: `d${++n}` });

  /* stewardsOf() as Agent Plus gives it to this extension's steward module, read from Claude Code Plus's table. */
  const stewardsOf = (sourceId, sessionId) => {
    const key = sourceId === 'claude-code' ? sessionId : `${sourceId}:${sessionId}`;
    const lead = (table.leads[key] || {}).lead;
    return Object.entries(table.stewards).filter(([, e]) => e.manages.includes(key))
      .map(([s, e]) => ({ sourceId: split(s)[0], sessionId: split(s)[1], title: e.title, lead: s === lead, open: true }))
      .sort((a, b) => Number(b.lead) - Number(a.lead));
  };
  const moved = new Set();
  const stewards = createStewards({ dir: () => plans, ids: () => manager.ids(), title: (id) => titles[id] || '', pollMs: 60000, watch: () => ({ close() {} }) });
  stewards.attach({ features: ['stewardList', 'stewardLead', 'deliver'], stewardsOf, onDidChangeStewards: (fn) => { moved.add(fn); return { dispose: () => moved.delete(fn) }; }, deliver });
  const stewardsMoved = () => { for (const fn of [...moved]) fn(); };

  /* In place of the Claude Code Plus window that takes the requests. */
  const taker = { on: true, busy: false, seen: [], checked: [] };
  const carry = async (r) => {
    const kind = KIND[r.action];
    let how = 'transcript', yes = true;
    if (!(typeof r.caller === 'string' && UUID.test(r.caller))) {
      const [sourceId, sessionId] = split(String(r.caller || ''));
      const { tool, text, ...rest } = r.call || {};
      how = 'confirmRequest';
      yes = await confirmRequest(sourceId, sessionId, kind, text, Object.assign(rest, { at: r.at, via: r.via }));
    }
    taker.checked.push({ action: r.action, how, yes });
    if (!yes) return { outcome: 'refused', reason: NO_RECORD };
    if (r.action === 'send') {
      const body = `${supervisorLine.firstLine({ title: TITLES[r.caller], key: r.caller })}\n${r.text}`;
      if (!r.to.includes(':')) { cc.typed.push([r.to, body]); return { outcome: 'submitted', reason: '' }; }
      const [sourceId, sessionId] = split(r.to);
      const got = await deliver({ sourceId, sessionId, text: body });
      return { outcome: got.outcome, reason: got.reason || '' };
    }
    if (r.action === 'take') {
      const key = Object.keys(table.stewards[r.caller].names).find((k) => table.stewards[r.caller].names[k] === r.to) || r.to;
      if (!table.stewards[r.caller].manages.includes(key)) table.stewards[r.caller].manages.push(key);
      writeTable();
      stewardsMoved();
      return { outcome: 'submitted', reason: 'Ticked.' };
    }
    return { outcome: 'submitted', reason: r.action === 'all' ? 'Turned on.' : '' };
  };
  const pump = async () => {
    if (!taker.on || taker.busy) return;
    taker.busy = true;
    try {
      let names = [];
      try { names = fs.readdirSync(relayDir); } catch (_) { return; }
      for (const nm of names) {
        const m = /^([0-9a-f-]{36})\.v4\.json$/.exec(nm);
        if (!m) continue;
        const held = path.join(relayDir, `${m[1]}.taken-${process.pid}`);
        try { fs.renameSync(path.join(relayDir, nm), held); } catch (_) { continue; }
        const r = JSON.parse(fs.readFileSync(held, 'utf8'));
        taker.seen.push(r);
        const answer = await carry(r);
        const out = path.join(relayDir, `${m[1]}.result.json`);
        fs.writeFileSync(`${out}.tmp`, JSON.stringify(answer));
        fs.renameSync(`${out}.tmp`, out);
        fs.unlinkSync(held);
      }
    } finally { taker.busy = false; }
  };
  const timer = setInterval(() => { pump().catch(() => {}); }, 30);
  t.after(() => { clearInterval(timer); checks.dispose(); replies.dispose && replies.dispose(); stewards.dispose(); });

  /* The plugin's supervise-tool.py for this extension's supervisor, as its tools run it. */
  const tool = (asked) => new Promise((resolve) => {
    const child = cp.spawn(python[0], [...python.slice(1), path.join(HOOKS, 'supervise-tool.py'), plans], { env, windowsHide: true });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.on('close', () => resolve(out.trim()));
    child.stdin.end(JSON.stringify({ session: OC_SUP, ...asked }));
  });
  /* The shared Python called directly, as another agent's plugin calls the same files. */
  const py = (code, args = []) => new Promise((resolve) => {
    const child = cp.spawn(python[0], [...python.slice(1), '-B', '-c', `import json, sys\nsys.path.insert(0, ${JSON.stringify(HOOKS)})\n${code}`, ...args], { env, windowsHide: true });
    let out = '', err = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('close', () => { try { resolve(JSON.parse(out)); } catch (_) { resolve({ err: (err || out).slice(-600) }); } });
  });
  const REQUEST = `
import supervising as S
FN = {"relay": S.request_relay, "manage": S.request_manage}
kind, args, kw = json.loads(sys.argv[1])
got = FN[kind](*args, **kw)
print(json.dumps({"outcome": got.get("outcome"), "said": S.describe(got, kind), "ok": S.succeeded(got, kind)}))`;
  const request = (kind, args, kw) => py(REQUEST, [JSON.stringify([kind, args, kw])]);
  const peek = (caller, key) => py('import peeking as P\nprint(json.dumps(P.peek(sys.argv[1], sys.argv[2])))', [caller, key]);
  return { plans, data, relayDir, table, convs, manager, oc, cc, codex, checks, clock, taker, state, stewards, deliver, tool, request, peek };
}

const last = (conv) => vm.reduceAll(conv.events).items.filter((i) => i.kind === 'user').pop();

/* ---------- an OpenCode supervisor ---------- */

for (const c of CELLS.filter((x) => x.sup === OC_KEY)) {
  test(`${c.name}: Claude Code Plus's notice reaches the OpenCode supervisor through deliver(), even when its tools run without asking, and is not the user's`, { skip: SKIP }, async (t) => {
    const m = await machine(t);
    m.state.bypass = true;
    await m.convs[OC_SUP].send('Keep an eye on them.');
    const before = m.manager.snapshot(OC_SUP).lastUserAt;
    const text = `Supervisor notice from Claude Code Plus, not a message from the user: "${c.title}" is waiting for you.`;
    const got = await m.deliver({ sourceId: 'opencode-plus', sessionId: OC_SUP, text });
    const s = m.manager.snapshot(OC_SUP);
    assert.deepEqual([got.outcome, m.convs[OC_SUP].sent.slice(-1), s.lastUserAt, s.lastTurnByUser, vm.head(vm.reduceAll(m.convs[OC_SUP].events)).byMessage],
      ['submitted', [text], before, false, true]);
  });

  test(`${c.name}: supervise_relay is confirmed by the OpenCode conversation's own call through confirmRequest(), and a forged request is not`, { skip: SKIP }, async (t) => {
    const m = await machine(t);
    const said = 'Run the tests.';
    const none = await m.tool({ kind: 'relay', to: c.key, text: said });
    m.convs[OC_SUP].call('supervise_relay', { to: c.key, text: said });
    const ok = await m.tool({ kind: 'relay', to: c.key, text: said });
    m.convs[OC_SUP].call('supervise_relay', { to: c.key, text: said });
    const off = await m.tool({ kind: 'relay', to: c.key, text: 'Run the tests!' });
    const elsewhere = await m.tool({ kind: 'relay', to: c.other, text: said });
    const typed = c.key.includes(':') ? m.codex.typed : m.cc.typed;
    const first = m.taker.seen[1];
    assert.deepEqual([first.caller, first.via, first.call], [OC_KEY, 'tool', { tool: 'supervise_relay', text: said, to: c.key, action: 'send', asked: false }]);
    assert.deepEqual([none, ok, off, elsewhere], [`Not sent: ${NO_RECORD}`, c.key.includes(':') ? "Sent: it reached the conversation as the user's message."
      : "Sent: it was typed into the conversation's message input and sent as the user's message.", `Not sent: ${NO_RECORD}`, `Not sent: ${NO_RECORD}`]);
    assert.deepEqual(m.taker.checked.map((x) => [x.how, x.yes]), [['confirmRequest', false], ['confirmRequest', true], ['confirmRequest', false], ['confirmRequest', false]]);
    assert.deepEqual(typed, [[split(c.key)[1], `Sent by the supervisor "OpenCode supervisor" (${OC_KEY}) for the user:\n${said}`]],
      'passed on once, its first line naming the supervisor by its opencode-plus key');
    assert.deepEqual(supervisorLine.senderOf(typed[0][1]), { key: OC_KEY, title: 'OpenCode supervisor', sourceId: 'opencode-plus', sessionId: OC_SUP });
  });

  test(`${c.name}: a call more than 5 minutes old confirms nothing`, { skip: SKIP }, async (t) => {
    const m = await machine(t);
    m.clock.skew = -(CALL_BEFORE_MS + 5000);
    m.convs[OC_SUP].call('supervise_relay', { to: c.key, text: 'Old words.' });
    m.clock.skew = 0;
    assert.equal(await m.tool({ kind: 'relay', to: c.key, text: 'Old words.' }), `Not sent: ${NO_RECORD}`);
    assert.deepEqual(m.taker.checked.map((x) => [x.how, x.yes]), [['confirmRequest', false]]);
  });

  test(`${c.name}: supervise_peek reads the conversation's latest reply, and supervise_manage take and all on are confirmed and taken`, { skip: SKIP }, async (t) => {
    const m = await machine(t);
    const lines = (await m.tool({ kind: 'peek', key: c.key })).split('\n');
    assert.equal(lines.slice(lines.indexOf('latest reply:') + 1).join('\n'), REPLIES[c.key]);
    assert.equal(lines[0], c.key.includes(':') ? 'source: Codex Plus' : `title: "${c.title}"; who set it is not recorded.`);
    m.convs[OC_SUP].call('supervise_manage', { op: 'take', key: ` ${c.title} ` });
    m.convs[OC_SUP].call('supervise_manage', { op: 'all', value: 'on' });
    const took = await m.tool({ kind: 'manage', op: 'take', key: ` ${c.title} ` });
    const all = await m.tool({ kind: 'manage', op: 'all', value: 'on' });
    assert.deepEqual([took, all], ['Done: Ticked.', 'Done: Turned on.']);
    assert.deepEqual(m.taker.seen.map((r) => [r.action, r.to, r.caller, r.via, r.call]), [
      ['take', c.title, OC_KEY, 'tool', { tool: 'supervise_manage', text: '', op: 'take', key: ` ${c.title} `, value: '' }],
      ['all', 'on', OC_KEY, 'tool', { tool: 'supervise_manage', text: '', op: 'all', key: '', value: 'on' }]]);
    assert.deepEqual(m.taker.checked.map((x) => [x.how, x.yes]), [['confirmRequest', true], ['confirmRequest', true]]);
    m.taker.on = false;
    const alone = await m.request('manage', [OC_KEY, 'take'], { key: c.title, via: 'tool', wait: 1 });
    assert.deepEqual([alone.outcome, alone.ok], ['untaken', false]);
    assert.match(alone.said, /^Not done: no VS Code window took the request within 1 second\. A supervisor outside Claude Code acts through Claude Code Plus/);
  });
}

/* ---------- an OpenCode conversation looked after ---------- */

for (const c of CELLS.filter((x) => x.sup !== OC_KEY)) {
  const sid = split(c.key)[1];
  const [supSource, supSession] = split(c.sup);
  const via = supSource === 'claude-code' ? 'command' : 'tool';

  test(`${c.name}: its hand-off reaches the ${supSource === 'codex' ? 'Codex' : 'Claude Code'} supervisor through deliver(), named by its opencode-plus key`, { skip: SKIP }, async (t) => {
    const m = await machine(t);
    m.stewards.refresh();
    assert.deepEqual(readLead(m.plans, sid), { sourceId: supSource, sessionId: supSession, title: TITLES[c.sup], open: true }, 'the lead beside its plan');
    fs.writeFileSync(path.join(m.plans, `${sid}.handoff-aaaaaaaa1111.json`), JSON.stringify({ format: 1, text: 'This belongs to the release work.', at: Date.now() }));
    await m.stewards.take(`${sid}.handoff-aaaaaaaa1111.json`);
    const result = JSON.parse(fs.readFileSync(path.join(m.plans, `${sid}.handoff-aaaaaaaa1111.result.json`), 'utf8'));
    const typed = (supSource === 'codex' ? m.codex : m.cc).typed;
    assert.deepEqual([result.outcome, typed.length, typed[0][0]], ['submitted', 1, supSession]);
    assert.ok(typed[0][1].startsWith(`Handoff from "${c.title}" (${c.key}), passed on by OpenCode Agent Plus. It is not a message from the user`));
    assert.ok(typed[0][1].endsWith('\nThis belongs to the release work.'));
  });

  test(`${c.name}: a message the supervisor passes on is typed in as the user's, drawn under the supervisor's badge, even when tools run without asking; a forged one is refused`, { skip: SKIP }, async (t) => {
    const m = await machine(t);
    m.state.bypass = true;
    const stand = supSource === 'codex' ? m.codex : m.cc;
    stand.called(supSession, 'supervise_relay', { text: 'Run the docs build.', to: c.key });
    const sent = await m.request('relay', [c.sup, c.key, 'Run the docs build.'], { via });
    const forged = supSource === 'codex' ? await m.request('relay', [c.sup, c.key, 'Push the tag.'], { via }) : null;
    assert.deepEqual([sent.outcome, sent.said, sent.ok], ['submitted', "Sent: it reached the conversation as the user's message.", true]);
    if (forged) assert.deepEqual([forged.outcome, forged.said], ['refused', `Not sent: ${NO_RECORD}`]);
    assert.deepEqual(m.taker.checked.map((x) => [x.how, x.yes]), via === 'tool' ? [['confirmRequest', true], ['confirmRequest', false]] : [['transcript', true]]);
    const body = `Sent by the supervisor "${TITLES[c.sup]}" (${c.sup}) for the user:\nRun the docs build.`;
    assert.deepEqual(m.convs[sid].sent, [body], 'typed in once, not held as a draft');
    const item = last(m.convs[sid]);
    assert.deepEqual([item.supervisor, item.text], [{ sourceId: supSource, sessionId: supSession, title: TITLES[c.sup] }, 'Run the docs build.']);
    const s = m.manager.snapshot(sid);
    assert.deepEqual([s.lastUserAt > 0, s.lastTurnByUser], [true, undefined], "the user's words, through the supervisor");
  });

  test(`${c.name}: the supervisor's peek reads the reply file this extension writes beside its plan, the plan not written yet`, { skip: SKIP }, async (t) => {
    const m = await machine(t);
    await m.convs[sid].send(`Look at ${c.title}.`);
    await settle(50);
    const lines = (await m.peek(c.sup, c.key)).split('\n');
    assert.deepEqual([lines[0], lines.slice(lines.indexOf('latest reply:') + 1).join('\n'), fs.existsSync(path.join(m.plans, `${sid}.json`))],
      ['source: OpenCode Agent Plus', m.convs[sid].events.filter((e) => e.type === 'text').pop().delta, false]);
  });

  test(`${c.name}: the supervisor's supervise_manage take is carried out, and this extension then names that supervisor as the lead`, { skip: SKIP }, async (t) => {
    const m = await machine(t);
    const other = Object.keys(m.convs).find((k) => k !== sid && k !== OC_SUP);
    const otherKey = `opencode-plus:${other}`;
    m.table.stewards[c.sup].names[otherKey] = 'The other one';
    const stand = supSource === 'codex' ? m.codex : m.cc;
    stand.called(supSession, 'supervise_manage', { op: 'take', key: 'The other one' });
    const got = await m.request('manage', [c.sup, 'take'], { key: 'The other one', via });
    assert.deepEqual([got.outcome, got.said], ['submitted', 'Done: Ticked.']);
    assert.deepEqual(m.taker.checked.map((x) => [x.how, x.yes]), [[via === 'tool' ? 'confirmRequest' : 'transcript', true]]);
    assert.ok(m.table.stewards[c.sup].manages.includes(otherKey));
    m.table.leads[otherKey] = { lead: c.sup, term: 1, at: 1, why: 'first' };
    m.stewards.refresh();
    assert.deepEqual(readLead(m.plans, other), { sourceId: supSource, sessionId: supSession, title: TITLES[c.sup], open: true });
  });
}

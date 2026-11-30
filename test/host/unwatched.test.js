// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/* src/host/unwatched.js: the notices to a conversation's lead while a plan row waits on something outside the
   conversation and nothing of its own watches, and the record of them that outlasts a reload. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createUnwatched, noticeLine, waitingOutside, idleSince, IDLE_MS } = require('../../src/host/unwatched');

const A = 'ses_unwatchedtest0000000000a';
const B = 'ses_unwatchedtest0000000000b';
const LEAD = { sourceId: 'claude-code', sessionId: 'aaaaaaaa-1111-4222-8333-444444444444', title: 'Docs steward', open: true };
const OTHER_LEAD = { sourceId: 'claude-code', sessionId: 'bbbbbbbb-1111-4222-8333-444444444444', title: 'Night steward', open: true };
const MIN = 60000;
const H = 60 * MIN;
const T0 = Date.UTC(2026, 0, 15, 9, 0, 0);
const BUILD = { title: 'Wait for the nightly build', state: 'waiting', waitingOn: 'build', note: 'CI run on main' };
const HEAD = 'Supervisor notice from OpenCode Agent Plus, not a message from the user. Conversations you manage changed:\n';
const TAIL = '\nRead one with the supervisor skill\'s steward-peek.py only if you need its latest reply. If none of it needs the user, reply with exactly [[quiet]] or a single dash.';

const FIRST_A = `- "Two" (opencode-plus:${A}) has been idle for 31 minutes, since 09:00 UTC, and row 2 of its plan, "Wait for the nightly build", `
  + 'waits on the build: "CI run on main". Nothing of its own watches for that: no background command, subagent, opencode run or detached '
  + 'command runs in its name. If a command can tell when that has happened, ask it to start one background command that exits then, so '
  + 'that the command\'s end wakes it; if none can, ask it to check once now; if the row waits for a person to act, leave it.';
const again = (h, since = '09:00', last = false) => `- "Two" (opencode-plus:${A}) is still idle, since ${since} UTC, and row 2 "Wait for the nightly build" still waits `
  + `on the build, with nothing of its own watching for it; you were told ${h} ago. If no command can tell when this has happened, ask it to `
  + `check once now whether it has.${last ? ' This is the last notice about this row.' : ''}`;

/* A plans folder and a store, conversations shown here with their snapshots, and a core whose deliver() is recorded. */
function harness({ platform = 'linux', sees = true, outcome = 'submitted' } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'opencode-agent-plus-unwatched-'));
  const dir = path.join(root, 'plans');
  const store = path.join(root, 'store');
  fs.mkdirSync(dir, { recursive: true });
  const snaps = new Map();
  const titles = new Map();
  const sent = [];
  const core = { outcome, deliver: async (a) => { sent.push(a); return { outcome: core.outcome, reason: core.outcome === 'notReceived' ? 'not there' : '' }; } };
  const h = {
    root, dir, store, snaps, titles, sent, core,
    lead(id, lead) {
      const f = path.join(dir, `${id}.steward.json`);
      if (!lead) { try { fs.unlinkSync(f); } catch (_) { /* none */ } return; }
      fs.writeFileSync(f, JSON.stringify({ format: 1, sourceId: lead.sourceId, sessionId: lead.sessionId, stewards: [lead], lead }));
    },
    plan(id, nodes) { fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify({ format: 1, nodes })); },
    snap(id, extra = {}) { snaps.set(id, { sessionId: id, activity: 'stopped', background: [], detached: 0, lastActiveAt: T0, lastUserAt: T0 - 5 * MIN, lastReplyAt: T0, ...extra }); },
    make(opts = {}) {
      const u = createUnwatched({ dir: () => dir, store: () => store, ids: () => [...snaps.keys()], snapshot: (id) => snaps.get(id) || null,
        title: (id) => titles.get(id) || '', platform, seesDetached: () => sees, ...opts });
      u.attach(core);
      return u;
    },
    lines: (from = 0) => sent.slice(from).map((a) => a.text),
    record: (id) => { try { return JSON.parse(fs.readFileSync(path.join(store, `${id}.json`), 'utf8')); } catch (_) { return null; } },
    done: () => fs.rmSync(root, { recursive: true, force: true }),
  };
  return h;
}

/* A led conversation idle since T0 whose second row waits on the build. */
function standard(h, id = A, title = 'Two') {
  h.lead(id, LEAD);
  h.plan(id, [{ title: 'Port the reader', state: 'done' }, BUILD]);
  h.snap(id);
  h.titles.set(id, title);
}

test('the rows a plan waits on outside the conversation, depth first, and when it last had a message or reply', () => {
  const rows = waitingOutside([
    { title: 'a', state: 'waiting', waitingOn: 'user' },
    { title: 'b', state: 'doing', children: [{ title: 'c', state: 'waiting', waitingOn: 'someone', note: ' two\n lines ' }, { title: 'd', state: 'waiting', waitingOn: 'session' }] },
    { title: 'e', state: 'waiting', waitingOn: 'other' },
  ]);
  assert.deepStrictEqual(rows, [{ num: '2.1', title: 'c', waitingOn: 'someone', note: 'two lines' }, { num: '3', title: 'e', waitingOn: 'other', note: '' }]);
  assert.strictEqual(idleSince({ lastReplyAt: 5, lastUserAt: 7, lastActiveAt: 100 }), 7);
  assert.strictEqual(idleSince({ lastReplyAt: 0, lastUserAt: 0, lastActiveAt: 100 }), 100);
});

test('the first notice comes after 30 minutes idle, not before, as one message with its heading and closing line', async () => {
  const h = harness();
  try {
    standard(h);
    const u = h.make();
    assert.deepStrictEqual(await u.check(T0 + IDLE_MS - MIN), []);
    assert.strictEqual(h.sent.length, 0);
    const r = await u.check(T0 + 31 * MIN);
    assert.strictEqual(r.length, 1);
    assert.deepStrictEqual(h.sent[0], { sourceId: LEAD.sourceId, sessionId: LEAD.sessionId, text: HEAD + FIRST_A + TAIL });
    assert.deepStrictEqual(h.record(A), { format: 1, lead: `${LEAD.sourceId}:${LEAD.sessionId}`, rows: { '2\nWait for the nightly build': { first: T0 + 31 * MIN, sent: 1 } } });
    assert.strictEqual(u.timing(), true);
    u.dispose();
    assert.strictEqual(u.timing(), false);
  } finally { h.done(); }
});

test('reminders come 1, 2 and 4 hours after the first notice, and the 4-hour one says it is the last', async () => {
  const h = harness();
  try {
    standard(h);
    const u = h.make();
    const first = T0 + 31 * MIN;
    await u.check(first);
    await u.check(first + 59 * MIN);
    assert.strictEqual(h.sent.length, 1, 'nothing before the hour');
    await u.check(first + 61 * MIN);
    assert.deepStrictEqual(h.lines(1), [HEAD + again('1 hour') + TAIL]);
    await u.check(first + 90 * MIN);
    assert.strictEqual(h.sent.length, 2, 'nothing between the marks');
    await u.check(first + 2 * H + MIN);
    assert.deepStrictEqual(h.lines(2), [HEAD + again('2 hours') + TAIL]);
    await u.check(first + 4 * H + MIN);
    assert.deepStrictEqual(h.lines(3), [HEAD + again('4 hours', '09:00', true) + TAIL]);
    await u.check(first + 9 * H);
    await u.check(first + 30 * H);
    assert.strictEqual(h.sent.length, 4, 'the fourth is the last');
    assert.strictEqual(h.record(A).rows['2\nWait for the nightly build'].sent, 4, 'the record stays while the row still waits');
  } finally { h.done(); }
});

test('nothing while something of its own watches: a background command, a subagent, a detached command or run; its record goes', async () => {
  for (const extra of [
    { activity: 'background', background: [{ kind: 'command', title: 'gh run watch', pid: 9, since: T0 }] },
    { activity: 'background', background: [{ kind: 'subagent', title: 'Wait for CI', pid: 0, since: T0 }] },
    { activity: 'background', detached: 1 },
  ]) {
    const h = harness();
    try {
      standard(h);
      const u = h.make();
      await u.check(T0 + 31 * MIN);
      assert.ok(h.record(A));
      h.snap(A, extra);
      await u.check(T0 + 2 * H);
      assert.strictEqual(h.sent.length, 1, JSON.stringify(extra));
      assert.strictEqual(h.record(A), null, 'the round ends');
      h.snap(A, { lastReplyAt: T0 + 2 * H });
      await u.check(T0 + 2 * H + 31 * MIN);
      assert.deepStrictEqual(h.lines(1), [HEAD + FIRST_A.replace('since 09:00 UTC', 'since 11:00 UTC') + TAIL], 'from the first again once nothing watches');
    } finally { h.done(); }
  }
});

test('no notice while a turn runs, while the conversation asks the user, or without a lead; a reminder due meanwhile waits for a check that finds it idle 30 minutes', async () => {
  const h = harness();
  try {
    standard(h);
    const u = h.make();
    const first = T0 + 31 * MIN;
    await u.check(first);
    h.snap(A, { activity: 'working', lastUserAt: first + 50 * MIN });
    await u.check(first + 61 * MIN);
    h.snap(A, { activity: 'waiting', lastUserAt: first + 50 * MIN });
    await u.check(first + 66 * MIN);
    h.snap(A, { lastUserAt: first + 50 * MIN, lastReplyAt: first + 70 * MIN });
    await u.check(first + 75 * MIN);
    assert.strictEqual(h.sent.length, 1, 'not while it works, asks, or has been idle under 30 minutes');
    await u.check(first + 101 * MIN);
    assert.deepStrictEqual(h.lines(1), [HEAD + again('2 hours', '10:41') + TAIL], 'the turn in between did not start it again');
    assert.strictEqual(h.record(A).rows['2\nWait for the nightly build'].first, first);
    h.lead(A, null);
    await u.check(first + 5 * H);
    assert.strictEqual(h.sent.length, 2, 'no lead, no notice');
    assert.ok(h.record(A), 'and the record is kept');
  } finally { h.done(); }
});

test('the round ends when the row is done or waits on the user; waiting outside again starts from the first', async () => {
  for (const changed of [{ ...BUILD, state: 'done' }, { ...BUILD, waitingOn: 'user' }]) {
    const h = harness();
    try {
      standard(h);
      const u = h.make();
      await u.check(T0 + 31 * MIN);
      h.plan(A, [{ title: 'Port the reader', state: 'done' }, changed]);
      await u.check(T0 + 2 * H);
      assert.strictEqual(h.record(A), null, JSON.stringify(changed));
      h.plan(A, [{ title: 'Port the reader', state: 'done' }, BUILD]);
      await u.check(T0 + 2 * H + 5 * MIN);
      assert.strictEqual(h.sent.length, 2, JSON.stringify(changed));
      assert.ok(/ has been idle for 125 minutes, /.test(h.sent[1].text) && !/still idle/.test(h.sent[1].text), h.sent[1].text);
    } finally { h.done(); }
  }
});

test('a row given another title is another row: it gets a first notice of its own and the old record goes', async () => {
  const h = harness();
  try {
    standard(h);
    const u = h.make();
    await u.check(T0 + 31 * MIN);
    h.plan(A, [{ title: 'Port the reader', state: 'done' }, { ...BUILD, title: 'Wait for the release build' }]);
    await u.check(T0 + 2 * H);
    assert.strictEqual(h.sent.length, 2);
    assert.ok(h.sent[1].text.includes('has been idle for 120 minutes, since 09:00 UTC, and row 2 of its plan, "Wait for the release build", waits on the build'));
    assert.deepStrictEqual(Object.keys(h.record(A).rows), ['2\nWait for the release build']);
  } finally { h.done(); }
});

test('after a reload, a new instance on the same store carries on from the record', async () => {
  const h = harness();
  try {
    standard(h);
    const before = h.make();
    await before.check(T0 + 31 * MIN);
    before.dispose();
    const after = h.make();
    await after.check(T0 + 40 * MIN);
    assert.strictEqual(h.sent.length, 1, 'not told again after the reload');
    await after.check(T0 + 31 * MIN + 61 * MIN);
    assert.deepStrictEqual(h.lines(1), [HEAD + again('1 hour') + TAIL]);
  } finally { h.done(); }
});

test('not counted as told while the lead is not open or deliver() answers notReceived, so the next check tries again', async () => {
  const h = harness({ outcome: 'notReceived' });
  try {
    standard(h);
    const u = h.make();
    h.lead(A, { ...LEAD, open: false });
    await u.check(T0 + 31 * MIN);
    assert.strictEqual(h.sent.length, 0, 'nothing is sent to a lead that is not open');
    assert.strictEqual(h.record(A), null);
    h.lead(A, LEAD);
    const r = await u.check(T0 + 36 * MIN);
    assert.strictEqual(r[0].outcome, 'notReceived');
    assert.strictEqual(h.record(A), null, 'not received, not recorded');
    h.core.outcome = 'uncertain';
    await u.check(T0 + 41 * MIN);
    assert.strictEqual(h.sent.length, 2);
    assert.ok(/has been idle for 41 minutes/.test(h.sent[1].text));
    assert.strictEqual(h.record(A).rows['2\nWait for the nightly build'].sent, 1, 'a message that may have arrived counts');
  } finally { h.done(); }
});

test('another lead starts from the first notice; rows of several conversations of one lead go in one message', async () => {
  const h = harness();
  try {
    standard(h);
    standard(h, B, 'Three');
    h.plan(B, [{ ...BUILD, waitingOn: 'someone', note: '' }, { title: 'Ask', state: 'waiting', waitingOn: 'other' }]);
    const u = h.make();
    await u.check(T0 + 31 * MIN);
    assert.strictEqual(h.sent.length, 1);
    const lines = h.sent[0].text.slice(HEAD.length, -TAIL.length).split('\n');
    assert.strictEqual(lines.length, 3);
    assert.strictEqual(lines[0], FIRST_A);
    const three = `- "Three" (opencode-plus:${B}) has been idle for 31 minutes, since 09:00 UTC, and `;
    assert.ok(lines[1].startsWith(three + 'row 1 of its plan, "Wait for the nightly build", waits on someone else. Nothing'), lines[1]);
    assert.ok(lines[2].startsWith(three + 'row 2 of its plan, "Ask", waits on something outside the conversation. Nothing'), lines[2]);
    h.lead(A, OTHER_LEAD);
    await u.check(T0 + 40 * MIN);
    assert.deepStrictEqual(h.sent.slice(1).map((s) => s.sessionId), [OTHER_LEAD.sessionId]);
    assert.ok(/has been idle for 40 minutes/.test(h.sent[1].text));
  } finally { h.done(); }
});

test('only conversations shown here are looked at, and a title not yet given names "a conversation"', async () => {
  const h = harness();
  try {
    standard(h);
    h.titles.set(A, 'New conversation');
    standard(h, B, 'Three');
    const u = h.make({ ids: () => [A] });
    await u.check(T0 + 31 * MIN);
    assert.strictEqual(h.sent.length, 1);
    assert.ok(h.sent[0].text.includes(`- a conversation (opencode-plus:${A}) has been idle`));
    assert.ok(!h.sent[0].text.includes(B));
    assert.strictEqual(h.record(B), null);
    assert.strictEqual(u.forget(A), true, 'a deleted conversation\'s record goes');
    assert.strictEqual(h.record(A), null);
  } finally { h.done(); }
});

test('on macOS and Windows the first notice says detached commands cannot be seen there; the later ones do not', async () => {
  for (const [platform, name] of [['darwin', 'macOS'], ['win32', 'Windows']]) {
    const h = harness({ platform, sees: false });
    try {
      standard(h);
      const u = h.make();
      await u.check(T0 + 31 * MIN);
      const said = `runs in its name. OpenCode Agent Plus cannot see detached commands on ${name}, so one may still run in its name. If a command`;
      assert.ok(h.sent[0].text.includes(said), h.sent[0].text);
      await u.check(T0 + 31 * MIN + 61 * MIN);
      assert.deepStrictEqual(h.lines(1), [HEAD + again('1 hour') + TAIL]);
    } finally { h.done(); }
  }
  assert.ok(noticeLine({ id: A, title: '', row: { num: '1', title: 'x', waitingOn: 'build', note: '' }, since: T0, now: T0 + H, told: 0 }, { seesDetached: false, platform: 'freebsd' })
    .includes('cannot see detached commands on this system'));
});

test('a second check while one runs gets the same result, and a store that cannot be written is logged and tried again', async () => {
  const h = harness();
  try {
    standard(h);
    let release;
    h.core.deliver = (a) => new Promise((resolve) => { h.sent.push(a); release = () => resolve({ outcome: 'submitted', reason: '' }); });
    const logs = [];
    fs.writeFileSync(path.join(h.root, 'blocked'), '');
    const u = h.make({ store: () => path.join(h.root, 'blocked', 'store'), log: (l) => logs.push(l) });
    const one = u.check(T0 + 31 * MIN);
    const two = u.check(T0 + 31 * MIN);
    assert.strictEqual(one, two);
    await new Promise((r) => setImmediate(r));
    release();
    await one;
    assert.strictEqual(h.sent.length, 1);
    assert.ok(logs.some((l) => /saving the unwatched waits of .* failed/.test(l)), logs.join('\n'));
  } finally { h.done(); }
});

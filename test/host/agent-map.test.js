// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/* The agent map's model (src/host/agent-map.js), built from the session manager's snapshot and the last /proc scan. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { mapOf, NO_MAP, stopOf, find, STOP_BY_KIND, TYPE } = require('../../src/host/agent-map');

const T0 = 1795590000000;
const snap = (extra = {}) => ({ sessionId: 'ses_a', title: 'Fix the build', activity: 'background', background: [], detached: 0, ...extra });
const found = {
  detached: [{ pid: 777, command: 'sleep 287', startedAt: T0 + 30 }, { pid: 701, command: 'nohup ./watch.sh', startedAt: T0 + 10 }],
  runs: [{ pid: 800, command: 'opencode run summarize the logs', startedAt: T0 + 20, sessionId: 'ses_run', title: 'Summarize the logs' }],
};

test('no conversation, or nothing of it running, is NO_MAP', () => {
  assert.equal(mapOf(null, found), NO_MAP);
  assert.equal(mapOf(undefined), NO_MAP);
  assert.equal(mapOf('ses_a', found), NO_MAP, 'a snapshot is an object');
  assert.equal(mapOf(snap(), { detached: [], runs: [] }), NO_MAP);
  assert.equal(mapOf(snap(), []), NO_MAP);
  assert.equal(mapOf(snap()), NO_MAP);
  assert.equal(mapOf(snap(), { detached: [{ pid: 0, command: 'bad' }, null, 'x'] }), NO_MAP, 'entries without a pid are not listed');
  assert.deepEqual(NO_MAP, { type: TYPE, shown: false, me: null, background: [], detached: [], runs: [], subagents: [] });
  assert.equal(TYPE, 'agentMap');
  assert.ok(Object.isFrozen(NO_MAP) && Object.isFrozen(NO_MAP.detached), 'frozen, since every page is sent the same object');
});

test('the map is shown for each kind on its own', () => {
  const only = (m) => Object.fromEntries(['background', 'detached', 'runs', 'subagents'].map((k) => [k, m[k].length]));
  const cmd = mapOf(snap({ background: [{ kind: 'command', id: 'call_1', title: 'npm test', pid: 4321, since: T0 }] }), null);
  assert.equal(cmd.shown, true);
  assert.deepEqual(only(cmd), { background: 1, detached: 0, runs: 0, subagents: 0 });
  const sub = mapOf(snap({ background: [{ kind: 'subagent', id: 'ses_child', title: 'Look for the bug', pid: 0, since: T0 }] }), null);
  assert.deepEqual(only(sub), { background: 0, detached: 0, runs: 0, subagents: 1 });
  const away = mapOf(snap(), [{ pid: 777, command: 'sleep 287', startedAt: T0 }]);
  assert.deepEqual(only(away), { background: 0, detached: 1, runs: 0, subagents: 0 }, 'a scan that found no runs gives the detached list alone');
  const run = mapOf(snap(), { runs: found.runs });
  assert.deepEqual(only(run), { background: 0, detached: 0, runs: 1, subagents: 0 });
  const all = mapOf(snap({ background: [{ kind: 'command', id: 'c', title: 'x', pid: 9, since: T0 }, { kind: 'subagent', id: 's', title: 'y', since: T0 }] }), found);
  assert.deepEqual(only(all), { background: 1, detached: 2, runs: 1, subagents: 1 });
});

test('the fields of each entry', () => {
  const m = mapOf(snap({ background: [
    { kind: 'command', id: 'call_1', title: 'npm test', pid: 4321, since: T0 + 5 },
    { kind: 'subagent', id: 'ses_child', title: 'Look for the bug', pid: 0, since: T0 + 6 },
  ] }), found, { signals: true });
  assert.deepEqual(m.me, { title: 'Fix the build', dot: 'background' });
  assert.deepEqual(m.background, [{ key: 'command:4321:call_1', kind: 'command', id: 'call_1', pid: 4321, command: 'npm test', title: '', startMs: T0 + 5, stop: 'signal' }]);
  assert.deepEqual(m.subagents, [{ key: 'subagent:0:ses_child', kind: 'subagent', id: 'ses_child', pid: 0, command: '', title: 'Look for the bug', startMs: T0 + 6, stop: '' }]);
  assert.deepEqual(m.detached[0], { key: 'detached:701:', kind: 'detached', id: '', pid: 701, command: 'nohup ./watch.sh', title: '', startMs: T0 + 10, stop: 'signal' });
  assert.deepEqual(m.runs, [{ key: 'run:800:', kind: 'run', id: '', pid: 800, command: 'opencode run summarize the logs', title: 'Summarize the logs', startMs: T0 + 20,
    stop: 'signal', sessionId: 'ses_run' }]);
  assert.deepEqual(Object.keys(m), ['type', 'shown', 'me', 'background', 'detached', 'runs', 'subagents']);
  const odd = mapOf(snap({ title: 7, activity: 'nonsense', background: [{ kind: 'command', id: 3, title: null, pid: '12', since: 'soon' }] }), null);
  assert.deepEqual(odd.me, { title: '7', dot: 'stopped' });
  assert.equal(mapOf(snap({ asks: true }), found).me.dot, 'waiting', "a question in the plan makes the conversation's own card red once the turn is over, as on its tab");
  assert.equal(mapOf(snap({ asks: true, activity: 'working' }), found).me.dot, 'working', 'but not while a turn runs');
  assert.deepEqual(odd.background[0], { key: 'command:12:3', kind: 'command', id: '3', pid: 12, command: '', title: '', startMs: 0, stop: '' });
  const long = mapOf(snap(), [{ pid: 5, command: 'x'.repeat(1000), startedAt: T0 }]);
  assert.equal(long.detached[0].command.length, 300);
});

test('each list is oldest first, then by pid', () => {
  const m = mapOf(snap({ background: [
    { kind: 'subagent', id: 'b', title: 'second', since: T0 + 2 },
    { kind: 'subagent', id: 'a', title: 'first', since: T0 + 1 },
    { kind: 'command', id: 'c2', title: 'later', pid: 30, since: T0 + 9 },
    { kind: 'command', id: 'c1', title: 'earlier', pid: 40, since: T0 + 3 },
  ] }), { detached: [...found.detached, { pid: 700, command: 'same start', startedAt: T0 + 30 }], runs: [] });
  assert.deepEqual(m.subagents.map((e) => e.title), ['first', 'second']);
  assert.deepEqual(m.background.map((e) => e.command), ['earlier', 'later']);
  assert.deepEqual(m.detached.map((e) => e.pid), [701, 700, 777], 'two that started together go by pid');
});

test('the Stop button signals a detached command, a run or a background command, never a subagent', () => {
  assert.deepEqual(STOP_BY_KIND, { command: 'signal', detached: 'signal', run: 'signal', subagent: '' });
  assert.equal(stopOf('detached', 777), 'signal');
  assert.equal(stopOf('run', 800), 'signal');
  assert.equal(stopOf('command', 4321), 'signal');
  assert.equal(stopOf('subagent', 0), '');
  assert.equal(stopOf('subagent', 55), '', 'not even with a pid');
  assert.equal(stopOf('command', 0), '', 'no pid, nothing to signal');
  assert.equal(stopOf('detached', 777, false), '', 'not without /proc to check whose process it is');
  assert.equal(stopOf('other', 777), '');
  const off = mapOf(snap({ background: [{ kind: 'command', id: 'c', title: 'x', pid: 9, since: T0 }] }), found);
  assert.deepEqual([...off.background, ...off.detached, ...off.runs].map((e) => e.stop), ['', '', '', ''], 'signals are off unless asked for');
});

test('find() looks an entry up by its key in any list', () => {
  const m = mapOf(snap({ background: [{ kind: 'subagent', id: 'ses_child', title: 'y', since: T0 }] }), found, { signals: true });
  assert.equal(find(m, 'run:800:').pid, 800);
  assert.equal(find(m, 'detached:777:').command, 'sleep 287');
  assert.equal(find(m, 'subagent:0:ses_child').title, 'y');
  assert.equal(find(m, 'detached:9999:'), null);
  assert.equal(find(m, ''), null);
  assert.equal(find(null, 'run:800:'), null);
  assert.equal(find(NO_MAP, 'run:800:'), null);
});

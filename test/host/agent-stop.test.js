// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The agent map's Stop button (src/host/agent-stop.js) against a fake /proc: which processes it signals, that they are
 * only this conversation's, SIGKILL for what outlives SIGTERM, and which kind of entry takes which way to stop.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { stopEntry, stopProcess, ownedTree } = require('../../src/host/agent-stop');

const SESSION = 'ses_dedf9bb86ffeQWHYoj0gKnGLyB';
const BTIME = 1795590000;
const startOf = (ticks) => Math.round((BTIME + ticks / 100) * 1000);

/* This conversation's detached sleep 777 with what it started under it, a shell OpenCode (500) runs for it (501) with
   its children, another conversation's process, one whose environment cannot be read, and a zombie. */
function fakeProc(t) {
  const proc = fs.mkdtempSync(path.join(os.tmpdir(), 'opencode-agent-plus-stop-'));
  t.after(() => fs.rmSync(proc, { recursive: true, force: true }));
  fs.writeFileSync(path.join(proc, 'stat'), `cpu  1 2 3\nbtime ${BTIME}\nprocesses 9\n`);
  const mine = [`OPENCODE_SESSION_ID=${SESSION}`, 'HOME=/h'];
  const put = (pid, { ppid, start = 100, env = mine, state = 'S', unreadable = false }) => {
    const d = path.join(proc, String(pid));
    fs.mkdirSync(d);
    fs.writeFileSync(path.join(d, 'stat'), `${pid} (some (odd) name) ${state} ${ppid} ${pid} ${pid} 0 -1 4194560 0 0 0 0 0 0 0 0 20 0 1 0 ${start} 0 0`);
    if (!unreadable) fs.writeFileSync(path.join(d, 'environ'), `${env.join('\0')}\0`);
  };
  put(1, { ppid: 0, env: [] });
  put(500, { ppid: 1, env: ['HOME=/h'] });
  put(501, { ppid: 500, start: 200 });
  put(502, { ppid: 501, start: 201 });
  put(503, { ppid: 501, start: 202, env: ['PATH=/bin'] });
  put(504, { ppid: 503, start: 203 });
  put(777, { ppid: 1, start: 12345 });
  put(781, { ppid: 777, start: 12350 });
  put(779, { ppid: 777, start: 12351, env: ['OPENCODE_SESSION_ID=ses_other'] });
  put(780, { ppid: 777, start: 12352, unreadable: true });
  put(900, { ppid: 777, start: 12353, state: 'Z' });
  put(778, { ppid: 1, start: 99, env: ['OPENCODE_SESSION_ID=ses_other'] });
  return proc;
}

/* A process.kill stand-in: SIGTERM ends the processes not in `stubborn`, SIGKILL ends any, and a missing process
   throws ESRCH as the real one does. */
function killer(proc, { stubborn = [], forbidden = [] } = {}) {
  const calls = [];
  const kill = (pid, sig) => {
    const d = path.join(proc, String(pid));
    if (!fs.existsSync(d)) { const e = new Error('kill ESRCH'); e.code = 'ESRCH'; throw e; }
    if (forbidden.includes(pid)) { const e = new Error('kill EPERM'); e.code = 'EPERM'; throw e; }
    calls.push([pid, sig]);
    if (sig === 'SIGKILL' || !stubborn.includes(pid)) fs.rmSync(d, { recursive: true, force: true });
  };
  return { kill, calls };
}
const noWait = async () => {};

test('a Stop takes the process and those under it that carry this conversation\'s id, and nothing else', (t) => {
  const proc = fakeProc(t);
  const tree = (o) => ownedTree({ proc, sessionId: SESSION, ...o }).map((x) => x.pid);
  assert.deepEqual(tree({ pid: 777, startMs: startOf(12345) }), [777, 781],
    'not another conversation\'s process under it, one whose environment cannot be read, or a zombie');
  assert.deepEqual(tree({ pid: 501 }), [501, 502, 504], 'one that dropped the id is left, and what it started with the id is still taken');
  assert.deepEqual(tree({ pid: 778 }), [], 'another conversation\'s process');
  assert.deepEqual(tree({ pid: 500 }), [], 'OpenCode itself carries no conversation\'s id');
  assert.deepEqual(tree({ pid: 900 }), [], 'a zombie');
  assert.deepEqual(tree({ pid: 4242 }), [], 'gone');
  assert.deepEqual(tree({ pid: 1 }), []);
  assert.deepEqual(tree({ pid: 0 }), []);
  assert.deepEqual(ownedTree({ proc, sessionId: '', pid: 777 }), []);
});

test('a pid that now belongs to a process started at another time is not taken', (t) => {
  const proc = fakeProc(t);
  assert.deepEqual(ownedTree({ proc, sessionId: SESSION, pid: 777, startMs: startOf(12345) + 400 }).map((x) => x.pid), [777, 781], 'rounding');
  assert.deepEqual(ownedTree({ proc, sessionId: SESSION, pid: 777, startMs: startOf(12345) + 60000 }), []);
});

test('the extension host, its parent and the processes it is told to protect are never taken', (t) => {
  const proc = fakeProc(t);
  assert.deepEqual(ownedTree({ proc, sessionId: SESSION, pid: 501, protect: [501] }), []);
  assert.deepEqual(ownedTree({ proc, sessionId: SESSION, pid: 501, protect: [502] }).map((x) => x.pid), [501, 504]);
  assert.deepEqual(ownedTree({ proc, sessionId: SESSION, pid: process.pid }), []);
});

test('SIGTERM to each, and SIGKILL only for what is still running after the grace time', async (t) => {
  const proc = fakeProc(t);
  const quiet = killer(proc);
  const r = await stopProcess({ proc, sessionId: SESSION, pid: 777, startMs: startOf(12345), kill: quiet.kill, wait: noWait, graceMs: 300 });
  assert.deepEqual(r, { ok: true, signalled: [777, 781], killed: [], said: '' });
  assert.deepEqual(quiet.calls, [[777, 'SIGTERM'], [781, 'SIGTERM']]);
  assert.ok(fs.existsSync(path.join(proc, '779')) && fs.existsSync(path.join(proc, '778')), 'the other conversation\'s processes still run');

  let waits = 0;
  const hard = killer(proc, { stubborn: [502] });
  const r2 = await stopProcess({ proc, sessionId: SESSION, pid: 501, kill: hard.kill, wait: async () => { waits++; }, graceMs: 300 });
  assert.deepEqual(r2, { ok: true, signalled: [501, 502, 504], killed: [502], said: '' });
  assert.deepEqual(hard.calls, [[501, 'SIGTERM'], [502, 'SIGTERM'], [504, 'SIGTERM'], [502, 'SIGKILL']]);
  assert.equal(waits, 3, 'it waits out the grace time while one is left');
  assert.ok(fs.existsSync(path.join(proc, '503')), 'the one without the id is left running');
});

test('a Stop that is refused or finds nothing says so and signals nothing', async (t) => {
  const proc = fakeProc(t);
  const none = killer(proc);
  const r = await stopProcess({ proc, sessionId: SESSION, pid: 778, kill: none.kill, wait: noWait });
  assert.equal(r.ok, false);
  assert.match(r.said, /no longer a process of this conversation/);
  assert.deepEqual(none.calls, []);
  const denied = killer(proc, { forbidden: [777] });
  const r2 = await stopProcess({ proc, sessionId: SESSION, pid: 777, kill: denied.kill, wait: noWait });
  assert.equal(r2.ok, false);
  assert.match(r2.said, /Process 777 could not be stopped: kill EPERM/);
  assert.deepEqual(denied.calls, []);
});

test('each kind of entry stops its own way: by signal for processes, never for a subagent, and only this conversation\'s', async (t) => {
  const proc = fakeProc(t);
  const k = killer(proc);
  const opts = { sessionId: SESSION, proc, kill: k.kill, wait: noWait };
  const sub = await stopEntry({ kind: 'subagent', id: 'ses_child', pid: 0, startMs: 1 }, opts);
  assert.equal(sub.ok, false);
  assert.match(sub.said, /cannot stop one subagent on its own/);
  const subWithPid = await stopEntry({ kind: 'subagent', id: 'ses_child', pid: 777, startMs: startOf(12345) }, opts);
  assert.equal(subWithPid.ok, false, 'a subagent is never signalled, whatever pid it carries');
  assert.deepEqual(k.calls, []);

  const other = await stopEntry({ kind: 'detached', pid: 778, startMs: startOf(99) }, opts);
  assert.equal(other.ok, false, 'another conversation\'s process is not this one\'s to stop');
  const reused = await stopEntry({ kind: 'detached', pid: 777, startMs: startOf(500) }, opts);
  assert.equal(reused.ok, false, 'a detached command is checked against the start time the scan found');
  const off = await stopEntry({ kind: 'detached', pid: 777, startMs: startOf(12345) }, { ...opts, signals: false });
  assert.equal(off.ok, false, 'not where processes cannot be told apart');
  assert.deepEqual(k.calls, []);

  const cmd = await stopEntry({ kind: 'command', pid: 501, startMs: startOf(999999) }, opts);
  assert.deepEqual(cmd.signalled, [501, 502, 504], 'a background command\'s start is when OpenCode reported it, so only its id is checked');
  const away = await stopEntry({ kind: 'detached', pid: 777, startMs: startOf(12345) }, opts);
  assert.deepEqual(away.signalled, [777, 781]);
  assert.deepEqual(k.calls.map((c) => c[0]), [501, 502, 504, 777, 781]);
  assert.ok(fs.existsSync(path.join(proc, '778')) && fs.existsSync(path.join(proc, '779')) && fs.existsSync(path.join(proc, '503')));
});

test('an opencode run stops by signal too', async (t) => {
  const proc = fakeProc(t);
  fs.mkdirSync(path.join(proc, '800'));
  fs.writeFileSync(path.join(proc, '800', 'stat'), `800 (opencode) S 1 800 800 0 -1 4194560 0 0 0 0 0 0 0 0 20 0 1 0 400 0 0`);
  fs.writeFileSync(path.join(proc, '800', 'environ'), `OPENCODE_SESSION_ID=${SESSION}\0`);
  const k = killer(proc);
  const r = await stopEntry({ kind: 'run', pid: 800, startMs: startOf(400), sessionId: 'ses_run' }, { sessionId: SESSION, proc, kill: k.kill, wait: noWait });
  assert.equal(r.ok, true);
  assert.deepEqual(k.calls, [[800, 'SIGTERM']]);
});

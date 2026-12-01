// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Detached commands: processes a conversation's shell started that left OpenCode behind, such as `nohup job &`, and
 * still run. OpenCode 2.4.1 gives every command its shell tool runs OPENCODE_SESSION_ID=<the ACP session id>, and a
 * detached one keeps it while its parent becomes init. So on Linux, a process whose environment names the conversation
 * and that is not under the `opencode acp` this window started is one of them. /proc is read only when asked (a turn
 * starts or ends, the background list opens); a process whose environment cannot be read (another user's) is skipped.
 * Other systems have no such list.
 *
 * An `opencode run` the conversation started is listed on its own with the session it runs, wherever it sits in the
 * process tree. Neither it nor the processes above or below it count as detached commands: a wrapper such as `nohup sh
 * -c 'opencode run …'` and the servers the run starts carry the same environment.
 */
const fs = require('fs');
const path = require('path');
const { roleOf, RUN_CREATES_WITHIN_MS } = require('../opencode/elsewhere');

const MAX_LISTED = 20;
const CMDLINE_CHARS = 300;
/* OpenCode can date a session a little before the `opencode run` process that made it: the two times come from
   different clocks. */
const RUN_STARTS_BEFORE_MS = 2000;

/* The parent pid, start time (clock ticks after boot) and state letter ('Z' for one that has exited and not been
   reaped) from /proc/<pid>/stat, or null. */
function statOf(proc, pid) {
  let text;
  try { text = fs.readFileSync(path.join(proc, pid, 'stat'), 'utf8'); } catch (_) { return null; }
  const close = text.lastIndexOf(')');
  if (close < 0) return null;
  const rest = text.slice(close + 2).split(' ');
  return { ppid: Number(rest[1]) || 0, start: Number(rest[19]) || 0, state: rest[0] || '' };
}

/* The system's boot time in epoch seconds from /proc/stat, or 0. */
function bootTime(proc) {
  try {
    const m = /^btime (\d+)$/m.exec(fs.readFileSync(path.join(proc, 'stat'), 'utf8'));
    return m ? Number(m[1]) : 0;
  } catch (_) { return 0; }
}

/*
 * Processes of conversation `sessionId`: { detached, runs }. `detached` are those outside the tree of `rootPid` that
 * are not a run or above or below one, [{ pid, command, startedAt }]; `runs` its `opencode run` processes,
 * [{ pid, command, startedAt, folder, session, fork }], where `session` is the one named with -s, if any. Each oldest
 * first, at most MAX_LISTED. `proc` is the /proc folder (tests pass another) and `ticks` the clock ticks per second
 * (100 on Linux).
 */
function scanAll({ sessionId, rootPid = 0, proc = '/proc', ticks = 100, self = process.pid } = {}) {
  const none = { detached: [], runs: [] };
  if (!sessionId) return none;
  let names;
  try { names = fs.readdirSync(proc).filter((n) => /^\d+$/.test(n)); } catch (_) { return none; }
  const want = `OPENCODE_SESSION_ID=${sessionId}`;
  const stats = new Map();
  const ofPid = (pid) => {
    if (!stats.has(pid)) stats.set(pid, statOf(proc, String(pid)));
    return stats.get(pid);
  };
  /* Whether `pid` is `rootPid` or below it. */
  const under = (pid) => {
    let p = pid;
    for (let i = 0; i < 64 && p > 1; i++) {
      if (p === rootPid) return true;
      const s = ofPid(p);
      if (!s) return false;
      p = s.ppid;
    }
    return false;
  };
  const above = (pid) => {
    const chain = [];
    for (let p = pid, i = 0; i < 64 && p > 1; i++) { chain.push(p); const s = ofPid(p); if (!s) break; p = s.ppid; }
    return chain;
  };
  const boot = bootTime(proc);
  const away = [];
  const runs = [];
  for (const name of names) {
    const pid = Number(name);
    if (pid === self) continue;
    let env;
    try { env = fs.readFileSync(path.join(proc, name, 'environ'), 'utf8'); } catch (_) { continue; }
    if (!env.split('\0').includes(want)) continue;
    let argv;
    try { argv = fs.readFileSync(path.join(proc, name, 'cmdline'), 'utf8').split('\0').filter(Boolean); } catch (_) { continue; }
    if (!argv.length) continue;
    const cmd = argv.join(' ');
    const s = ofPid(pid);
    const startedAt = s && boot ? Math.round((boot + s.start / ticks) * 1000) : 0;
    const found = { pid, command: cmd.length > CMDLINE_CHARS ? `${cmd.slice(0, CMDLINE_CHARS - 1)}…` : cmd, startedAt };
    const role = roleOf(argv);
    if (role && role.role === 'run') {
      let folder = '';
      try { folder = fs.readlinkSync(path.join(proc, name, 'cwd')); } catch (_) { /* gone, or not readable */ }
      runs.push({ ...found, folder, session: role.session, fork: role.fork });
      continue;
    }
    if (rootPid && under(pid)) continue;
    away.push(found);
  }
  const runPids = new Set(runs.map((r) => r.pid));
  const nearRun = new Set();
  for (const d of away) if (above(d.pid).some((p) => runPids.has(p))) nearRun.add(d.pid);
  for (const r of runs) for (const p of above(r.pid)) nearRun.add(p);
  const order = (a, b) => a.startedAt - b.startedAt || a.pid - b.pid;
  return {
    detached: away.filter((d) => !nearRun.has(d.pid)).sort(order).slice(0, MAX_LISTED),
    runs: runs.sort(order).slice(0, MAX_LISTED),
  };
}

function scan(opts = {}) {
  return scanAll(opts).detached;
}

/*
 * Which session a run from scanAll() is running, looked up in `records`, the session index's rows ({ id, cwd,
 * createdAt, title }): { sessionId, title }, or null when it is not known yet. A run with -s continues that session
 * unless it forks it; otherwise it runs the first session created in its folder from just before it started to a
 * minute after.
 */
function runSession(run, records, conversationId = '') {
  const rows = Array.isArray(records) ? records : [];
  let r = null;
  if (run.session && !run.fork) r = rows.find((x) => x && x.id === run.session) || { id: run.session, title: '' };
  else if (run.folder && run.startedAt) {
    r = rows.filter((x) => x && x.id !== conversationId && x.id !== run.session && x.cwd === run.folder
      && x.createdAt >= run.startedAt - RUN_STARTS_BEFORE_MS && x.createdAt <= run.startedAt + RUN_CREATES_WITHIN_MS)
      .sort((a, b) => a.createdAt - b.createdAt)[0] || null;
  }
  return r ? { sessionId: r.id, title: typeof r.title === 'string' ? r.title : '' } : null;
}

/* Whether this system can list them: Linux, with a readable /proc. */
function supported(platform = process.platform, proc = '/proc') {
  if (platform !== 'linux') return false;
  try { return fs.statSync(path.join(proc, 'self')).isDirectory(); } catch (_) { return false; }
}

module.exports = { scan, scanAll, runSession, supported, statOf, bootTime, MAX_LISTED };

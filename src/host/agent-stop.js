// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The agent map's Stop button (src/host/agent-map.js) for an entry whose `stop` is 'signal': a command that left
 * OpenCode, an `opencode run`, or a shell command OpenCode moved to the background. OpenCode's own stop does not reach
 * these, since session/cancel ends a turn and they outlive it. The entry's process and the processes under it get
 * SIGTERM, and any still there GRACE_MS later get SIGKILL.
 *
 * A process is signalled only while /proc shows it carrying this conversation's OPENCODE_SESSION_ID. OpenCode sets
 * that variable on each command its shell tool runs, and the commands' children inherit it, so a process of another
 * conversation, or of anything else, is never touched. The entry's own process must also still have the start time
 * the scan found, so a pid the system has since given to another process is left alone; a background command's
 * `startMs` is when OpenCode reported it, not when its process started, so its pid is checked only for the
 * conversation's id. The extension host, its parent and the processes in `protect` (the OpenCode process) are never
 * signalled. Linux only: other systems have no /proc to check any of this in.
 */
const fs = require('fs');
const path = require('path');
const { statOf, bootTime } = require('./detached');
const { stopOf } = require('./agent-map');

const GRACE_MS = 3000;
const POLL_MS = 100;
/* The scan and the check here compute a start time the same way; the slack only covers rounding. */
const START_SLACK_MS = 1000;
const MAX_TREE = 200;

function carries(proc, pid, want) {
  try { return fs.readFileSync(path.join(proc, String(pid), 'environ'), 'utf8').split('\0').includes(want); } catch (_) { return false; }
}

/*
 * The processes that stopping `pid` signals: [{ pid, start }], `pid` first and then the processes under it that carry
 * the conversation's id, or [] when `pid` is not one of the conversation's processes now. `startMs` 0 skips the start
 * time check.
 */
function ownedTree({ pid, sessionId, startMs = 0, proc = '/proc', ticks = 100, protect = [] } = {}) {
  const root = Math.floor(Number(pid));
  if (!sessionId || !(root > 1)) return [];
  const want = `OPENCODE_SESSION_ID=${sessionId}`;
  const guarded = new Set([process.pid, process.ppid, ...(Array.isArray(protect) ? protect : [])].map(Number).filter((p) => p > 0));
  const s = statOf(proc, String(root));
  if (!s || s.state === 'Z' || guarded.has(root) || !carries(proc, root, want)) return [];
  if (Number(startMs) > 0) {
    const boot = bootTime(proc);
    const at = boot ? Math.round((boot + s.start / ticks) * 1000) : 0;
    if (at && Math.abs(at - Number(startMs)) > START_SLACK_MS) return [];
  }
  let names = [];
  try { names = fs.readdirSync(proc).filter((n) => /^\d+$/.test(n)); } catch (_) { names = []; }
  const kids = new Map();
  for (const n of names) {
    const st = statOf(proc, n);
    if (!st || st.state === 'Z') continue;
    if (!kids.has(st.ppid)) kids.set(st.ppid, []);
    kids.get(st.ppid).push({ pid: Number(n), start: st.start });
  }
  const out = [{ pid: root, start: s.start }];
  const seen = new Set([root]);
  const queue = [root];
  while (queue.length && out.length < MAX_TREE) {
    for (const k of kids.get(queue.shift()) || []) {
      if (seen.has(k.pid) || guarded.has(k.pid)) continue;
      seen.add(k.pid);
      queue.push(k.pid);
      if (carries(proc, k.pid, want)) out.push(k);
    }
  }
  return out;
}

const NOT_OURS = 'It has already ended, or it is no longer a process of this conversation.';

/*
 * Stops `pid` and the processes under it, as ownedTree() picks them: { ok, signalled, killed, said }, `said` a
 * sentence for the user when nothing was stopped. `kill` and `wait` are process.kill and a timer, which the tests
 * replace.
 */
async function stopProcess(opts = {}) {
  const proc = opts.proc || '/proc';
  const kill = typeof opts.kill === 'function' ? opts.kill : (p, sig) => process.kill(p, sig);
  const wait = typeof opts.wait === 'function' ? opts.wait : (ms) => new Promise((r) => setTimeout(r, ms));
  const graceMs = Number.isFinite(opts.graceMs) ? Math.max(0, opts.graceMs) : GRACE_MS;
  const tree = ownedTree({ ...opts, proc });
  if (!tree.length) return { ok: false, signalled: [], killed: [], said: NOT_OURS };
  const there = (t) => { const s = statOf(proc, String(t.pid)); return !!s && s.state !== 'Z' && s.start === t.start; };
  const signalled = [];
  for (const t of tree) {
    try {
      kill(t.pid, 'SIGTERM');
      signalled.push(t.pid);
    } catch (e) {
      if (t === tree[0] && !(e && e.code === 'ESRCH')) return { ok: false, signalled, killed: [], said: `Process ${t.pid} could not be stopped: ${(e && e.message) || e}` };
    }
  }
  for (let waited = 0; waited < graceMs && tree.some(there); waited += POLL_MS) await wait(POLL_MS);
  const killed = [];
  for (const t of tree) {
    if (!there(t)) continue;
    try { kill(t.pid, 'SIGKILL'); killed.push(t.pid); } catch (_) { /* it ended meanwhile */ }
  }
  return { ok: true, signalled, killed, said: '' };
}

/*
 * Stops `entry`, one of conversation `sessionId`'s agent map entries, the way its kind allows (agent-map.js stopOf),
 * with stopProcess()'s result. An entry that cannot be stopped from here is refused, whatever its `stop` says.
 */
function stopEntry(entry, { sessionId = '', signals = true, ...rest } = {}) {
  const e = entry && typeof entry === 'object' ? entry : {};
  if (stopOf(e.kind, e.pid, signals) !== 'signal') {
    const said = e.kind === 'subagent' ? 'OpenCode cannot stop one subagent on its own; stopping the turn stops its subagents.'
      : 'This cannot be stopped from here.';
    return Promise.resolve({ ok: false, signalled: [], killed: [], said });
  }
  return stopProcess({ ...rest, sessionId, pid: e.pid, startMs: e.kind === 'command' ? 0 : e.startMs });
}

module.exports = { stopEntry, stopProcess, ownedTree, GRACE_MS };

// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The agent map of one conversation: what it started that is still running, which the chat page's background pill
 * counts and the dialog it opens lists (media/chat.js), drawn as Codex Plus draws its Agent map. It holds the
 * conversation's own row (`me`), the shell commands OpenCode moved to the background (`background`) and the subagents
 * it runs (`subagents`), both from the session manager's snapshot (src/host/session-manager.js), and the commands that
 * left OpenCode (`detached`) and its `opencode run`s (`runs`), both from the last scan of /proc (src/host/detached.js).
 * Nothing here reads the disk.
 *
 * Each entry is { key, kind, id, pid, command, title, startMs, stop }, and a run's also has `sessionId`. `pid` is 0 for
 * a subagent, `command` is the command line ('' for a subagent), `title` a subagent's title or the title of the
 * session a run runs, and `startMs` when it started; the page shows how long ago that was. `stop` says how the dialog's
 * Stop button stops the entry: 'signal' (src/host/agent-stop.js), or '' when it cannot be stopped from here. Each list
 * is oldest first.
 */

const TYPE = 'agentMap';
/* OpenCode's session/cancel ends the turn of the session it names, and a subagent's session is not one this extension
   opened over ACP, so one subagent cannot be stopped on its own: stopping the turn stops its subagents. */
const STOP_BY_KIND = Object.freeze({ command: 'signal', detached: 'signal', run: 'signal', subagent: '' });
const DOTS = new Set(['working', 'waiting', 'background']);
const MAX_COMMAND = 300;
const MAX_NAME = 200;

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
};
const str = (v, max) => (typeof v === 'string' ? v : v == null ? '' : String(v)).slice(0, max);
const order = (a, b) => a.startMs - b.startMs || a.pid - b.pid || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/* How the Stop button stops an entry of `kind` whose process is `pid`: 'signal', or ''. Without `signals` (no /proc
   to tell this conversation's processes from the others) nothing is stopped by signal. */
function stopOf(kind, pid, signals = true) {
  return signals === true && num(pid) > 0 && STOP_BY_KIND[kind] === 'signal' ? 'signal' : '';
}

function entryOf(kind, x, signals) {
  const pid = num(x.pid);
  const id = str(x.id, MAX_NAME);
  const e = { key: `${kind}:${pid}:${id}`, kind, id, pid, command: str(x.command, MAX_COMMAND), title: str(x.title, MAX_NAME),
    startMs: num(x.startMs), stop: stopOf(kind, pid, signals) };
  if (kind === 'run') e.sessionId = str(x.sessionId, MAX_NAME);
  return e;
}

const objects = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);
const withPid = (v) => objects(v).filter((x) => num(x.pid) > 0);

/*
 * `snapshot` is the session manager's snapshot of the conversation, or null when it is not open; `found` the last
 * scan, { detached: [{ pid, command, startedAt }], runs: [{ pid, command, startedAt, sessionId, title }] }, or the
 * detached list alone. `signals` is whether processes can be stopped by signal on this system. NO_MAP when there is no
 * conversation or nothing of it runs.
 */
function mapOf(snapshot, found, { signals = false } = {}) {
  if (!snapshot || typeof snapshot !== 'object') return NO_MAP;
  const own = objects(snapshot.background);
  const scan = Array.isArray(found) ? { detached: found } : found && typeof found === 'object' ? found : {};
  const background = own.filter((b) => b.kind === 'command')
    .map((b) => entryOf('command', { id: b.id, pid: b.pid, command: b.title, startMs: b.since }, signals)).sort(order);
  const subagents = own.filter((b) => b.kind === 'subagent')
    .map((b) => entryOf('subagent', { id: b.id, title: b.title, startMs: b.since }, signals)).sort(order);
  const detached = withPid(scan.detached).map((d) => entryOf('detached', { pid: d.pid, command: d.command, startMs: d.startedAt }, signals)).sort(order);
  const runs = withPid(scan.runs)
    .map((r) => entryOf('run', { pid: r.pid, command: r.command, title: r.title, sessionId: r.sessionId, startMs: r.startedAt }, signals)).sort(order);
  if (!background.length && !subagents.length && !detached.length && !runs.length) return NO_MAP;
  const me = { title: str(snapshot.title, MAX_NAME), dot: DOTS.has(snapshot.activity) ? snapshot.activity : 'stopped' };
  return { type: TYPE, shown: true, me, background, detached, runs, subagents };
}

/* What a page is sent while nothing runs, or there is no conversation. */
const NO_MAP = Object.freeze({ type: TYPE, shown: false, me: null, background: Object.freeze([]), detached: Object.freeze([]),
  runs: Object.freeze([]), subagents: Object.freeze([]) });

/* The entry of `map` with `key`, or null. */
function find(map, key) {
  if (!map || typeof key !== 'string' || !key) return null;
  for (const list of [map.background, map.detached, map.runs, map.subagents]) {
    const e = Array.isArray(list) ? list.find((x) => x && x.key === key) : null;
    if (e) return e;
  }
  return null;
}

module.exports = { mapOf, NO_MAP, stopOf, find, STOP_BY_KIND, TYPE };

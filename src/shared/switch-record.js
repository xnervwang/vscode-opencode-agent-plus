// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.
// Source: vscode-agent-plus src/switch-record.js; sync-shared.js copies it, so edit it there.

'use strict';
/*
 * The machine's switch record, <home>/.agent-plus/switch.json: for each part of what the Plus extensions kept on this
 * machine, who keeps it now. The parts are claude (Claude Code's work plan plugin and its conversations' messages),
 * codex, opencode and supervisors (the supervisors' table, relays and the Supervisor panel). A part's state moves only
 * forward through legacy (the Plus extension keeps it), migrating and agent-plus.
 *
 *   { "format": 1, "parts": { "claude": { "state": "agent-plus", "since": 1797190000000, "by": "take-over" } } }
 *
 * `since` is when the part entered its state, in epoch milliseconds; `by` says who moved it (host, take-over), for
 * looking into a problem only.
 *
 * Reading: a part is legacy when the file is missing, cannot be read, is not JSON, does not name the part, or gives the
 * part the state legacy. Anything else means the Plus extension no longer keeps it, a state this build does not know
 * and a format above 1 included, since a newer Agent Plus wrote them. The Plus extensions' yielding releases, the work
 * plan plugin's Python (shared/plugin/hooks/switch_record.py) and Agent Plus all read it this way.
 *
 * Writing is Agent Plus's alone, from the conversation host or the take-over command. It takes the lock first: the
 * folder switch.lock, made with mkdir, which either succeeds or finds it there, with owner.json { pid, host, at } in it.
 * A lock taken more than STALE_MS ago is stale: it is renamed to switch.lock.stale-<random> (of two takers renaming it
 * at once, one succeeds) and removed, and the lock is made again. One part moves at a time, only forward; the file is
 * written whole to a temporary name beside it and renamed into place, so a reader sees the old record or the new one;
 * the lock is removed last. A record of a format above 1 is not rewritten.
 */
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { writeAtomic } = require('./files');

const PARTS = Object.freeze(['claude', 'codex', 'opencode', 'supervisors']);
const STATES = Object.freeze(['legacy', 'migrating', 'agent-plus']);
const FORMAT = 1;
const FILE = 'switch.json';
const LOCK = 'switch.lock';
const OWNER = 'owner.json';
const STALE_MS = 2 * 60 * 1000;
const WAIT_MS = 15 * 1000;
const RETRY_MS = 100;
/* How often a watcher reads the record again when the file system sends no event for it. */
const POLL_MS = 60 * 1000;

/** <home>/.agent-plus, or `home` when given. */
const homeDir = (home) => home || path.join(os.homedir(), '.agent-plus');
const fileOf = (home) => path.join(homeDir(home), FILE);

function readRecord(home) {
  try {
    const d = JSON.parse(fs.readFileSync(fileOf(home), 'utf8'));
    return d && typeof d === 'object' && !Array.isArray(d) ? d : null;
  } catch (_) { return null; }
}

/**
 * The state of `part`: 'legacy' when the record does not take the part from the Plus extension; otherwise its state,
 * which can be one this build does not know ('unknown' when it is not a string at all).
 */
function read(part, { home } = {}) {
  const d = readRecord(home);
  const parts = d && d.parts && typeof d.parts === 'object' && !Array.isArray(d.parts) ? d.parts : {};
  if (!Object.prototype.hasOwnProperty.call(parts, part) || parts[part] === null || parts[part] === undefined) return 'legacy';
  const entry = parts[part];
  const state = entry && typeof entry === 'object' ? entry.state : undefined;
  if (state === 'legacy') return 'legacy';
  return typeof state === 'string' && state ? state : 'unknown';
}

/** Whether the Plus extension still keeps `part`. */
const isLegacy = (part, opts) => read(part, opts) === 'legacy';

/** Every part's state, by part. */
function readAll(opts = {}) {
  const out = {};
  for (const part of PARTS) out[part] = read(part, opts);
  return out;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* When the lock at `dir` was taken: owner.json's `at`, else the folder's own time (a lock just made has no owner.json
   yet). */
function takenAt(dir, now) {
  try {
    const at = JSON.parse(fs.readFileSync(path.join(dir, OWNER), 'utf8')).at;
    const ms = typeof at === 'number' ? at : Date.parse(at);
    if (Number.isFinite(ms)) return ms;
  } catch (_) { /* not written yet */ }
  try { return fs.statSync(dir).mtimeMs; } catch (_) { return now; }
}

/* Takes the lock, or returns '' when it stays held for `waitMs`. */
async function takeLock(home, { waitMs = WAIT_MS, staleMs = STALE_MS, now = Date.now } = {}) {
  const dir = path.join(homeDir(home), LOCK);
  fs.mkdirSync(homeDir(home), { recursive: true, mode: 0o700 });
  const until = now() + waitMs;
  for (;;) {
    try {
      fs.mkdirSync(dir);
      fs.writeFileSync(path.join(dir, OWNER), JSON.stringify({ pid: process.pid, host: os.hostname(), at: now() }) + '\n');
      return dir;
    } catch (e) {
      if (!e || e.code !== 'EEXIST') throw e;
    }
    if (now() - takenAt(dir, now()) > staleMs) {
      const aside = `${dir}.stale-${crypto.randomBytes(4).toString('hex')}`;
      try { fs.renameSync(dir, aside); fs.rmSync(aside, { recursive: true, force: true }); } catch (_) { /* another taker moved it first */ }
      continue;
    }
    if (now() >= until) return '';
    await sleep(RETRY_MS);
  }
}

function dropLock(dir) {
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) { /* taken as stale by now */ }
}

/* Moves `part` to `to` while the lock is held. Refuses a part or state this build does not write, a step back, a part
   in a state it does not know, and a record of a newer format. */
function write(part, to, { home, by, now }) {
  const was = read(part, { home });
  if (!PARTS.includes(part)) return { ok: false, state: was, error: `${part} is not a part of the switch record` };
  if (!STATES.includes(to)) return { ok: false, state: was, error: `${to} is not a state of the switch record` };
  const d = readRecord(home) || {};
  if (Number.isInteger(d.format) && d.format > FORMAT) return { ok: false, state: was, error: `the switch record is of format ${d.format}, newer than this build writes` };
  if (!STATES.includes(was)) return { ok: false, state: was, error: `${part} is in the state ${was}, which this build does not know` };
  if (STATES.indexOf(to) < STATES.indexOf(was)) return { ok: false, state: was, error: `${part} is ${was} and does not go back to ${to}` };
  if (to === was) return { ok: true, state: was, changed: false };
  const parts = d.parts && typeof d.parts === 'object' && !Array.isArray(d.parts) ? { ...d.parts } : {};
  parts[part] = { state: to, since: now(), by: typeof by === 'string' && by ? by : 'host' };
  /* Fields of the record this build does not know are kept as they were. */
  writeAtomic(fileOf(home), JSON.stringify({ ...d, format: FORMAT, parts }, null, 2) + '\n', 0o600);
  return { ok: true, state: to, changed: true };
}

/**
 * Runs `fn(record)` holding the lock and resolves to what it returns. `record.advance(part, to, by)` moves a part
 * forward without taking the lock again; `record.read(part)` reads one. Resolves to { ok: false, error } without running
 * `fn` when another holds the lock for all of `waitMs`.
 */
async function withLock(fn, { home, waitMs, staleMs, now = Date.now } = {}) {
  const dir = await takeLock(home, { waitMs, staleMs, now });
  if (!dir) return { ok: false, error: 'the switch record stayed locked by another process' };
  try {
    return await fn({ advance: (part, to, by) => write(part, to, { home, by, now }), read: (part) => read(part, { home }) });
  } finally {
    dropLock(dir);
  }
}

/** Moves `part` forward to `to`, holding the lock; `by` is who moves it. Resolves to { ok, state, changed?, error? }. */
function advance(part, to, { by, ...opts } = {}) {
  return withLock((r) => r.advance(part, to, by), opts);
}

/**
 * Calls `onChange(states)` with every part's state when the record changes: on a file system event for its folder, and
 * every `pollMs` in case none comes. The folder is not made here, since a reader on a machine without Agent Plus has no
 * use for it: while it is missing, the record is read every `pollMs` only, and the folder is watched once it is there.
 * Returns { dispose }.
 */
function watch(onChange, { home, pollMs = POLL_MS } = {}) {
  let last = JSON.stringify(readAll({ home }));
  let watcher = null;
  const check = () => {
    if (!watcher) follow();
    const now = readAll({ home });
    const text = JSON.stringify(now);
    if (text === last) return;
    last = text;
    try { onChange(now); } catch (_) { /* the listener's own */ }
  };
  function follow() {
    try {
      watcher = fs.watch(homeDir(home), (_, name) => { if (!name || name === FILE) check(); });
      watcher.on('error', () => { try { watcher.close(); } catch (_) { /* closed */ } watcher = null; });
    } catch (_) { watcher = null; }
  }
  follow();
  const timer = setInterval(check, pollMs);
  if (timer.unref) timer.unref();
  return { dispose: () => { clearInterval(timer); if (watcher) { try { watcher.close(); } catch (_) { /* closed */ } watcher = null; } } };
}

module.exports = { PARTS, STATES, FORMAT, FILE, LOCK, STALE_MS, homeDir, read, isLegacy, readAll, advance, withLock, watch };

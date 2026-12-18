// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * OpenCode Agent Plus is now part of Agent Tower. This release only takes away what earlier releases put outside the
 * extension's own folder and nothing uses any more: the copy of the work plan plugin, its scripts and its skills in
 * <root>/opencode-plugin, which OpenCode loaded only when one of those releases started it. <root> is
 * OPENCODE_AGENT_PLUS_HOME, or .opencode-agent-plus in the home folder, as the earlier releases had it.
 *
 * In there, only the two folders those releases made are removed, agent-work-plan/ and skills/, and then
 * opencode-plugin/ itself once it is empty. A file or a symbolic link under either name, or anything else in
 * opencode-plugin/, was not made by them and is left.
 *
 * Everything else under <root> is the user's data: plans, scratch folders, downloads of OpenCode, the windows' records
 * and caches. So are the extension's storage folders and the shared folders of the other extensions. Agent Tower
 * copies what it needs from there, and nothing here writes, moves or removes any of it.
 *
 * The copy stays while something may still run from it, and the sweep runs again every RETRY_MS until it can go:
 *   - a window where an earlier release still runs. Such a release rewrites <root>/plans/windows/<pid>.json at least
 *     once a minute, and an OpenCode it started runs the plugin's scripts from the copy. An entry counts while its
 *     process is alive and it was written in the last FRESH_MS, which leaves out a reused process id;
 *   - on Linux, a process whose environment names a path in the copy, such as an `opencode run` that an OpenCode of an
 *     earlier release started. Other systems do not show another process's environment.
 * Every sweep looks again, so a copy already gone, or removed by another window at the same moment, is no error, and
 * nothing records that a sweep was done.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const ENV = 'OPENCODE_AGENT_PLUS_HOME';
const COPY = 'opencode-plugin';
const PARTS = Object.freeze(['agent-work-plan', 'skills']);
const WINDOWS = path.join('plans', 'windows');
const FRESH_MS = 10 * 60 * 1000;
const RETRY_MS = 2 * 60 * 1000;

const rootDir = ({ env = process.env, home = os.homedir() } = {}) => env[ENV] || path.join(home, '.opencode-agent-plus');
const copyDir = (root) => path.join(root, COPY);
const messageOf = (e) => String((e && e.message) || e);
const lstatOr = (p) => { try { return fs.lstatSync(p); } catch (_) { return null; } };

function processAlive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return !!e && e.code === 'EPERM'; }
}

/* The process ids of the windows in <root>/plans/windows/ that are alive, as described above. */
function liveWindows(root, { now = Date.now(), alive = processAlive, self = process.pid } = {}) {
  const dir = path.join(root, WINDOWS);
  let names = [];
  try { names = fs.readdirSync(dir); } catch (_) { return []; }
  const out = [];
  for (const name of names.sort()) {
    const m = /^(\d+)\.json$/.exec(name);
    if (!m) continue;
    const pid = Number(m[1]);
    if (!pid || pid === self) continue;
    const st = lstatOr(path.join(dir, name));
    if (!st || !st.isFile() || now - st.mtimeMs > FRESH_MS) continue;
    if (alive(pid)) out.push(pid);
  }
  return out;
}

/* `dir` and, when a symbolic link leads to it, its real path: a process may have been given either. */
function spellings(dir) {
  try { const real = fs.realpathSync(dir); return real === dir ? [dir] : [dir, real]; } catch (_) { return [dir]; }
}

/* On Linux, the processes whose environment names `dir` or a path in it; elsewhere none can be told. */
function processesUsing(dir, { platform = process.platform, proc = '/proc', self = process.pid } = {}) {
  if (platform !== 'linux') return [];
  let names = [];
  try { names = fs.readdirSync(proc); } catch (_) { return []; }
  const needles = spellings(dir).flatMap((d) => [`${d}${path.sep}`, `=${d}\0`]);
  const out = [];
  for (const name of names) {
    if (!/^\d+$/.test(name) || Number(name) === self) continue;
    let text = '';
    try { text = fs.readFileSync(path.join(proc, name, 'environ')).toString('utf8'); } catch (_) { continue; }
    if (needles.some((n) => text.includes(n))) out.push(Number(name));
  }
  return out.sort((a, b) => a - b);
}

/*
 * One sweep. Resolves to { state, dir, removed, left, windows, processes, said }:
 *   absent    there is no copy;
 *   waiting   windows or processes (their ids) may still run from it, so it stays;
 *   removed   `removed` names what went, and `left` what stays in opencode-plugin/ because it was not made here;
 *   left      nothing was removed, and `left` says what is there instead;
 *   failed    `said` is why, and the next sweep tries again.
 */
function sweep({ root = rootDir(), now = Date.now(), alive = processAlive, self = process.pid, platform = process.platform, proc = '/proc' } = {}) {
  const dir = copyDir(root);
  const out = { state: 'absent', dir, removed: [], left: [], windows: [], processes: [], said: '' };
  const st = lstatOr(dir);
  if (!st) return out;
  if (st.isSymbolicLink() || !st.isDirectory()) return { ...out, state: 'left', left: [COPY] };
  out.windows = liveWindows(root, { now, alive, self });
  out.processes = processesUsing(dir, { platform, proc, self });
  if (out.windows.length || out.processes.length) return { ...out, state: 'waiting' };
  try {
    for (const part of PARTS) {
      const p = path.join(dir, part);
      const at = lstatOr(p);
      if (!at) continue;
      if (at.isSymbolicLink() || !at.isDirectory()) { out.left.push(part); continue; }
      fs.rmSync(p, { recursive: true, force: true });
      out.removed.push(part);
    }
    let rest = [];
    try { rest = fs.readdirSync(dir).sort(); } catch (_) { rest = []; }
    for (const name of rest) if (!out.left.includes(name)) out.left.push(name);
    if (!rest.length) {
      try { fs.rmdirSync(dir); } catch (e) { if (!e || (e.code !== 'ENOENT' && e.code !== 'ENOTEMPTY' && e.code !== 'EEXIST')) throw e; }
      if (!lstatOr(dir)) out.removed.push(COPY);
    }
  } catch (e) {
    return { ...out, state: 'failed', said: messageOf(e) };
  }
  return { ...out, state: out.removed.length ? 'removed' : 'left' };
}

/* The output channel's line for a sweep's result. */
function describe(r) {
  const list = (a) => a.join(', ');
  switch (r.state) {
    case 'absent': return `nothing to remove: there is no ${r.dir}`;
    case 'waiting': {
      const who = [r.windows.length ? `an earlier release still runs in the window of process ${list(r.windows)}` : '',
        r.processes.length ? `process ${list(r.processes)} has it in its environment` : ''].filter(Boolean).join(', and ');
      return `${r.dir} stays for now: ${who}. Looking again in ${RETRY_MS / 60000} minutes`;
    }
    case 'removed': return `removed ${list(r.removed.map((n) => (n === COPY ? r.dir : path.join(r.dir, n))))}`
      + `${r.left.length ? `; left ${list(r.left)} in ${r.dir}, which no earlier release made` : ''}`;
    case 'left': return `left ${r.left.length === 1 && r.left[0] === COPY ? r.dir : `${list(r.left)} in ${r.dir}`}, which no earlier release made`;
    default: return `removing ${r.dir} failed: ${r.said}. Trying again in ${RETRY_MS / 60000} minutes`;
  }
}

/*
 * Sweeps now, and again every `every` milliseconds while the copy has to wait or a removal failed. A line goes to `log`
 * each time the outcome changes. Returns { first, dispose }, `first` being the first sweep's result.
 */
function start({ log = () => {}, every = RETRY_MS, timers = { setInterval, clearInterval }, ...opts } = {}) {
  let last = '';
  let timer = null;
  const once = () => {
    let r;
    try { r = sweep({ ...opts, now: Date.now() }); } catch (e) { r = { state: 'failed', dir: copyDir(opts.root || rootDir()), said: messageOf(e) }; }
    const line = describe(r);
    if (line !== last) { last = line; try { log(line); } catch (_) { /* the channel is gone */ } }
    const again = r.state === 'waiting' || r.state === 'failed';
    if (again && !timer) {
      timer = timers.setInterval(once, every);
      if (timer && typeof timer.unref === 'function') timer.unref();
    } else if (!again && timer) {
      timers.clearInterval(timer);
      timer = null;
    }
    return r;
  };
  const first = once();
  return {
    first,
    dispose() { if (timer) timers.clearInterval(timer); timer = null; },
  };
}

module.exports = { ENV, COPY, PARTS, FRESH_MS, RETRY_MS, rootDir, copyDir, liveWindows, processesUsing, sweep, describe, start };

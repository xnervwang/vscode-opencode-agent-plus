// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * This extension's part of Agent Plus's session list (its docs/protocol.md, Session list): the conversations of the
 * window's folders as rows, and the actions on them.
 *
 *   rows       OpenCode's own records (src/opencode/session-index.js), with what this window knows of the ones it has
 *              open (src/host/session-manager.js: a turn, a prompt, background work) and what the other windows of
 *              this machine report (allConversations).
 *   elsewhere  the terminal interface, `opencode run`, the background service (src/opencode/elsewhere.js), read every
 *              SCAN_MS (SLOW_SCAN_MS on macOS and Windows, where a reading starts processes) while the list asks for
 *              rows, again when the terminal interface's tabs change, and again after OpenCode's database changes,
 *              but not within RESCAN_MS of the last reading. The core finds the other VS Code windows itself.
 *   kind       'subagent' for a session with a parent, 'background' for one an `opencode run` created, 'empty' for one
 *              with no message (it never ran a turn and is no fork), else 'user'.
 *   folders    the window's folders and the folders below them, and the linked worktrees of their repositories, which
 *              OpenCode keeps under its own data folder: a session moved into one is still this project's, and opens
 *              here. A row in a linked worktree has the worktree's name, and every row has the branch checked out
 *              in its folder.
 *   lastUserAt from this window or another one when they have the conversation open, as they saw each message sent;
 *              otherwise when OpenCode last began a turn of it.
 *   processes  this window, another VS Code window holding it, and each place elsewhere: more than one is a warning.
 *   delete     only a session that no VS Code window and no terminal interface has open, and that runs no turn
 *              anywhere. The core adds its own rules (archived, not pinned) before it asks.
 *   temporary  while Agent Plus keeps temporary conversations (src/host/temporary.js), create can start one. Delete
 *              with `temporary` removes a conversation only when Agent Plus has registered it as temporary and nothing
 *              has it open, and then removes only that conversation's own files.
 *   seen       written back to OpenCode's own record of what was read (/api/session/:id/view), which the terminal
 *              interface reads.
 *   rename     the user's from the list (`by` 'user', the default) is taken as typed; a supervisor's through Agent Plus
 *              (`by` 'supervisor', its session id in `steward`) must meet the rules of src/host/title-record.js.
 *   notice     why the rows could not be read, above the list: OpenCode not found (no rows, with a button to download
 *              it where a build exists for this platform), or the error; gone once a reading succeeds.
 */

const { within } = require('../opencode/session-index');
const { descendants } = require('./temporary');
const titles = require('./title-record');

const SCAN_MS = 30000;
const SLOW_SCAN_MS = 60000;
const RESCAN_MS = 10000;
const FEATURES = Object.freeze(['sessions', 'sessionImport', 'sessionSeen', 'sessionsNotice', 'accountInfo']);
const DB_POLL_MS = 3000;
const ACCOUNT_MS = 5000;

function emitter() {
  const listeners = new Set();
  return {
    event(listener, thisArgs, disposables) {
      const fn = (v) => listener.call(thisArgs, v);
      listeners.add(fn);
      const d = { dispose: () => { listeners.delete(fn); } };
      if (Array.isArray(disposables)) disposables.push(d);
      return d;
    },
    fire(v) { for (const fn of [...listeners]) { try { fn(v); } catch (_) { /* the others still run */ } } },
    clear() { listeners.clear(); },
  };
}

const startOfDay = (now, timeZone) => {
  try {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: timeZone || undefined, hour12: false, year: 'numeric', month: '2-digit',
      day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(now)).map((p) => [p.type, p.value]));
    const since = ((Number(parts.hour) % 24) * 3600 + Number(parts.minute) * 60 + Number(parts.second)) * 1000 + (now % 1000);
    return now - since;
  } catch (_) {
    const d = new Date(now);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }
};
const money = (usd) => (usd >= 0.01 || usd === 0 ? `$${usd.toFixed(2)}` : `$${usd.toFixed(4)}`);
const count = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : String(n));

/*
 * deps:
 *   index            src/opencode/session-index.js
 *   elsewhere        src/opencode/elsewhere.js
 *   git              optional: src/host/git-info.js, for branches and worktrees
 *   manager          src/host/session-manager.js
 *   ours(id)         whether this extension created the session
 *   holder(id)       another window that holds the conversation's lock, or null
 *   locked()         optional: the ids that have a lock file (locks.js), or null; with it the rows ask holder() only for
 *                    those
 *   otherWindows()   optional: Promise of the conversations the other windows on this machine report
 *   open(id, where)  Promise<boolean>: opens it in a tab here
 *   create(where, { temporary })  Promise<string>: starts a conversation in a tab here and returns its id
 *   canRename()      whether OpenCode can rename (2.x)
 *   rename(id, t)    Promise
 *   records          optional: title-record.js createTitleRecords. With it the rename action writes who set the
 *                    title before renaming, and refuses a
 *                    supervisor's rename when the title is too wide, the user set the current one, or the last rename
 *                    by the conversation or a supervisor was less than a day ago
 *   remove(id)       Promise: deletes it and its subagents' sessions
 *   temporary        optional: src/host/temporary.js createTemporary, which conversations Agent Plus has registered as
 *                    temporary
 *   removeTemporary(id, { children, gone })  optional, needed with `temporary`: Promise, deletes a temporary conversation
 *                    and its own things (src/host/temporary.js remover); `children` its subagents' session ids, `gone`
 *                    when OpenCode no longer has it
 *   tabbed(id)       optional: whether a tab of this window shows it, its page loaded or not
 *   closeTabs(id)    optional, needed with `tabbed` for the close action: Promise<boolean>, closes the chat tabs of this
 *                    window that show it as their close buttons do; false when VS Code did not close them
 *   canFork()        whether OpenCode can fork
 *   fork(id)         Promise: opens a copy of the conversation
 *   markViewed(id, idle)  optional Promise: OpenCode's record that the turn that ended at `idle` was seen
 *   stats(from, to, timeZone)  optional Promise of OpenCode's session statistics for that span
 *   models()                 optional: { listed, count } of the model list last read
 *   providerName(id) optional: a provider id's display name
 *   timeZone()       optional: the user's IANA time zone
 *   canDownload()    optional: whether OpenCode can be downloaded for this platform
 *   commands         { download, logs }: the commands the notice's buttons run
 *   noted(records)   optional: called with OpenCode's records each time they are read for the list
 *   steward(id)      optional: true for a supervisor, whose row then has `steward: true`
 *   onPoll()         optional: called before each poll of OpenCode's database, every DB_POLL_MS once the list has
 *                    read rows
 *   now, setInterval, clearInterval, log
 */
function createSessionSource(deps) {
  const now = deps.now || (() => Date.now());
  const log = (line) => { try { if (deps.log) deps.log(line); } catch (_) {} };
  const changed = emitter();
  const accountChanged = emitter();
  const noticeChanged = emitter();
  let notice = null;
  const commands = deps.commands || {};
  function setNotice(next) {
    if (JSON.stringify(next) === JSON.stringify(notice)) return;
    notice = next;
    noticeChanged.fire();
  }
  /* The notice for an error reading the rows; true when the error means there is nothing to list (OpenCode not found,
     or too old to read from). */
  function noteFailure(e) {
    const text = String((e && e.message) || e).replace(/\s+/g, ' ').trim();
    const logs = commands.logs ? [{ label: 'Show Logs', command: commands.logs, arguments: [] }] : [];
    /* The note has room for 300 characters: the whole message, which says where else to look, is in the log. */
    if (e && e.code === 'notFound') {
      if (!missing || old) { missing = true; old = ''; retellAccount(); }
      const can = !!(commands.download && deps.canDownload && deps.canDownload());
      const download = can ? [{ label: 'Download OpenCode', command: commands.download, arguments: [] }] : [];
      /* The list draws the note as plain text. */
      setNotice({ text: `OpenCode was not found. Install OpenCode 2 with npm install -g @opencode/cli and reload the window, ${can
        ? 'or download it with the button here.' : 'or set the path of the one you have in opencodeAgentPlus.opencode.path.'}`, actions: [...download, ...logs] });
      log(text);
      return true;
    }
    if (e && e.code === 'tooOld') {
      /* The list asks again on every pass and gets the same answer until OpenCode is updated, so it is logged once. */
      if (old !== text || missing) { old = text; missing = false; log(text); retellAccount(); }
      setNotice({ text: text.slice(0, 300), actions: logs });
      return true;
    }
    setNotice({ text: `Couldn't list OpenCode's conversations: ${text}`.slice(0, 300), actions: logs });
    return false;
  }
  let reading = { at: 0, procs: [], tabs: new Map(), active: new Set() };
  let readingKey = '';
  let pages = null;
  let timers = [];
  let dbStamp = '';
  let announced = '';
  /* The terminal interface's tabs as the last poll saw them (null before the first), when what runs elsewhere was last
     read, and whether the database has changed since then. */
  let tabsSeen = null;
  let scannedAt = 0;
  let rescanDue = false;
  /* Set when this window makes a change (changed() or an action): the next reading takes in OpenCode's database at
     once, where a change made elsewhere may wait (session-index.js holding()). */
  let own = false;
  const takeOwn = () => { const v = own; own = false; return v; };
  let today = { day: 0, at: 0, stamp: '', stats: null };
  let account = { id: null, at: 0, record: null };
  let accountReading = null;
  let accountKey = '';
  /* missing: the last listing did not find OpenCode. old: the too-old message of the last listing, or ''.
     statsFailed: today's statistics could not be read last time. */
  let missing = false, old = '', statsFailed = false;
  /* Tells the core when Account & usage would read differently. */
  function retellAccount() {
    const k = JSON.stringify(accountOf(account.id));
    if (k !== accountKey) { accountKey = k; accountChanged.fire(); }
  }

  const fire = () => changed.fire();

  /* Scans only while the list reads rows: the first listSessions call starts them. */
  function startWatching() {
    if (timers.length) return;
    const every = deps.setInterval || setInterval;
    timers.push(every(() => { rescanNow(); }, platform === 'linux' ? SCAN_MS : SLOW_SCAN_MS));
    timers.push(every(() => {
      try { if (typeof deps.onPoll === 'function') deps.onPoll(); } catch (e) { log(`a poll listener failed: ${e.message}`); }
      pollDb().catch(() => {});
    }, DB_POLL_MS));
    for (const t of timers) if (t && typeof t.unref === 'function') t.unref();
  }

  async function pollDb() {
    const s = typeof deps.index.stamp === 'function' ? await deps.index.stamp() : '';
    const tabs = typeof deps.elsewhere.tabsStamp === 'function' ? await deps.elsewhere.tabsStamp().catch(() => tabsSeen) : null;
    if (s && dbStamp && s !== dbStamp) rescanDue = true;
    if ((tabsSeen !== null && tabs !== tabsSeen) || (rescanDue && now() - scannedAt >= RESCAN_MS)) rescanNow();
    tabsSeen = tabs;
    const theirs = s && dbStamp && typeof deps.index.othersReading === 'function' ? await deps.index.othersReading(s).catch(() => '') : '';
    const news = !!theirs && theirs !== announced;
    if (s && dbStamp && (s !== dbStamp || news)) {
      /* While the change waits, dbStamp stays as it is, so the first poll after the wait announces it. */
      if (!news && typeof deps.index.holding === 'function' && (await deps.index.holding()) > 0) return;
      if (theirs) announced = theirs;
      account.at = 0; fire(); accountChanged.fire();
    }
    if (s) dbStamp = s;
  }

  const keyOf = (r) => JSON.stringify([r.procs.map((p) => [p.pid, p.role, p.folder]), [...r.tabs].map(([k, v]) => [k, [...v]]), [...r.active]]);

  const rescanNow = () => { rescan().catch((e) => log(`scanning for OpenCode elsewhere failed: ${e.message}`)); };

  async function rescan() {
    scannedAt = now();
    rescanDue = false;
    const r = await deps.elsewhere.scan();
    const k = keyOf(r);
    reading = r;
    if (k !== readingKey) { readingKey = k; fire(); }
    return r;
  }

  async function others() {
    if (typeof deps.otherWindows !== 'function') return new Map();
    try { return new Map(((await deps.otherWindows()) || []).filter((c) => c && c.sessionId).map((c) => [c.sessionId, c])); } catch (_) { return new Map(); }
  }

  /* The record of the conversation in front, and today's statistics, read for accountOf(). The record comes from the
     last reading of the list; the statistics are read on a new day, or, after OpenCode's database has changed, at
     most once a minute, as session-index.js holding() allows. */
  function readAccount(sessionId) {
    if (accountReading) return;
    accountReading = (async () => {
      const all = await deps.index.all().catch(() => []);
      const record = sessionId ? all.find((x) => x.id === sessionId) || null : null;
      if (typeof deps.stats === 'function' && !old) {
        const t = now();
        const zone = deps.timeZone ? deps.timeZone() : '';
        const day = startOfDay(t, zone);
        /* Taken before the reading: a write made while it runs is then read the next time. */
        const stamp = typeof deps.index.stamp === 'function' ? await deps.index.stamp().catch(() => '') : '';
        const held = async () => typeof deps.index.holding === 'function' && (await deps.index.holding().catch(() => 0)) > 0;
        const stale = statsFailed || !stamp || stamp !== today.stamp;
        if (today.day !== day || (t - today.at > 60000 && stale && !(today.stats && !statsFailed && await held()))) {
          try { today = { day, at: t, stamp, stats: await deps.stats(day, t, zone) }; statsFailed = false; } catch (e) {
            /* A failed reading also waits a minute before the next try: each try can start a private server. */
            today = { day, at: t, stamp: '', stats: today.day === day ? today.stats : null };
            statsFailed = true;
            log(`reading OpenCode's statistics failed: ${e.message}`);
          }
        }
      }
      account = { id: sessionId, at: now(), record };
    })().catch((e) => log(`reading Account & usage failed: ${e.message}`)).finally(() => {
      accountReading = null;
      retellAccount();
    });
  }

  /* The single row Account & usage shows, with the reason, when there is nothing else to show. Leaving the part out
     would look as if this extension had no usage figures at all. */
  function stateRow() {
    const m = typeof deps.models === 'function' ? deps.models() || {} : {};
    if (missing) return { label: 'OpenCode', value: 'Not found', tooltip: 'Install OpenCode 2, or set opencodeAgentPlus.opencode.path to the one you have' };
    if (old) return { label: 'OpenCode', value: 'Too old', tooltip: old.slice(0, 300) };
    if (m.listed && !m.count) return { label: 'Provider', value: 'No provider configured', tooltip: 'Connect one from the model picker in a chat tab' };
    if (statsFailed) return { label: 'Usage', value: 'Not available', tooltip: 'OpenCode\'s statistics could not be read; Show Logs has the error' };
    return { label: 'Usage', value: account.at ? 'Nothing recorded today' : 'Reading' };
  }

  /* The OpenCode rows of Account & usage, built from the last reading. */
  function accountOf(sessionId) {
    const rows = [];
    const r = account.id === sessionId ? account.record : null;
    const here = sessionId && deps.manager.has(sessionId) ? deps.manager.snapshot(sessionId) : null;
    const model = (here && here.model) || (r && r.model) || '';
    if (model) {
      const provider = model.split('/')[0];
      rows.push({ label: 'Provider', value: (deps.providerName && deps.providerName(provider)) || provider });
      rows.push({ label: 'Model', value: model.slice(provider.length + 1) || model });
    }
    if (today.stats) rows.push({ label: 'Today, all conversations', value: money(Number(today.stats.cost) || 0), tooltip: 'What OpenCode recorded for every conversation since midnight' });
    const conversation = r ? {
      title: (here && here.title !== 'New conversation' && here.title) || r.title || 'New conversation',
      rows: [
        { label: 'Cost', value: money(r.cost) },
        { label: 'Tokens', value: `${count(r.tokens.input)} in · ${count(r.tokens.output)} out`, tooltip: `Cache read ${count(r.tokens.cacheRead)}, cache write ${count(r.tokens.cacheWrite)}, reasoning ${count(r.tokens.reasoning)}` },
      ],
    } : undefined;
    if (!rows.length && !conversation) rows.push(stateRow());
    return { rows: rows.slice(0, 12), bars: [], links: [], ...(conversation ? { conversation } : {}) };
  }

  function backgroundLines(list) {
    return (Array.isArray(list) ? list : []).slice(0, 6).map((b) => (b.kind === 'subagent'
      ? `Subagent still running: ${b.title || 'untitled'}`
      : `Command still running: ${b.title || 'a command'}${b.pid ? ` (process ${b.pid})` : ''}`).slice(0, 200));
  }

  const platform = deps.platform || process.platform;
  const same = (a, b) => within(a, b, platform) && within(b, a, platform);

  /* The window's folders, plus the linked worktrees of their repositories that are not already among them. */
  async function scope(folders) {
    let trees = [];
    if (deps.git) {
      for (const f of folders) {
        for (const t of await deps.git.worktreesOf(f).catch(() => [])) {
          if (!folders.some((x) => same(x, t.dir)) && !trees.some((x) => same(x.dir, t.dir))) trees.push(t);
        }
      }
    }
    const dirs = [...folders, ...trees.filter((t) => !folders.some((f) => within(t.dir, f, platform))).map((t) => t.dir)];
    return { dirs, trees };
  }

  /* The worktree that holds a folder; with one worktree inside another, the innermost. */
  function treeOf(cwd, trees) {
    let best = null;
    for (const t of trees) if (within(cwd, t.dir, platform) && (!best || t.dir.length > best.dir.length)) best = t;
    return best ? best.name : '';
  }

  function rowOf(r, known, far, trees, branches, locked) {
    const here = deps.manager.has(r.id) ? deps.manager.snapshot(r.id) : null;
    const away = far.get(r.id);
    const places = deps.elsewhere.placesOf(r, reading, known);
    const row = {
      sessionId: r.id,
      title: String((here && here.title !== 'New conversation' && here.title) || r.title || 'New conversation').slice(0, 500),
      cwd: r.cwd,
      createdAt: r.createdAt,
      lastActiveAt: Math.max(r.lastActiveAt, here ? here.lastUserAt || 0 : 0, here ? here.lastReplyAt || 0 : 0),
      lastReplyAt: Math.max(r.lastReplyAt, here ? here.lastReplyAt || 0 : 0),
      kind: deps.elsewhere.kindOf(r, known) === 'user' && !r.busy && !r.lastReplyAt && !r.forkOf && !(here && here.lastUserAt) ? 'empty' : deps.elsewhere.kindOf(r, known),
    };
    const sent = Math.max(here ? here.lastUserAt || 0 : 0, away ? away.lastUserAt || 0 : 0);
    if (sent || r.lastTurnAt) row.lastUserAt = sent || r.lastTurnAt;
    if (r.parentId) row.parentId = r.parentId;
    if (r.viewedAt) row.viewedAt = r.viewedAt;
    const branch = branches.get(r.cwd);
    if (branch) row.branch = branch.slice(0, 200);
    const tree = treeOf(r.cwd, trees);
    if (tree) row.worktree = tree.slice(0, 100);
    const state = here || away;
    if (state && ['working', 'waiting', 'background'].includes(state.activity)) {
      row.activity = state.activity;
      row.running = true;
      if (state.waitingFor) row.waitingFor = state.waitingFor;
    } else if (places.some((p) => p.running)) {
      row.activity = 'working';
      row.running = true;
    } else {
      row.activity = 'stopped';
      row.running = false;
    }
    if (places.length) row.elsewhere = places;
    const processes = (here ? 1 : 0) + (locked && !locked.has(r.id) ? 0 : deps.holder(r.id) ? 1 : 0) + places.length;
    if (processes > 1) row.processes = processes;
    const hover = backgroundLines(here && here.background);
    if (hover.length) row.hover = hover;
    if (deps.canFork && deps.canFork() && !r.parentId) row.actions = ['fork'];
    let steward = false;
    try { steward = typeof deps.steward === 'function' && deps.steward(r.id) === true; } catch (_) { steward = false; }
    if (steward) row.steward = true;
    return row;
  }

  async function allRows(folders) {
    startWatching();
    if (!reading.at) await rescan().catch(() => {});
    const { dirs, trees } = await scope(folders);
    let records;
    try { records = await deps.index.list({ folders: dirs, fresh: takeOwn() }); } catch (e) {
      if (noteFailure(e)) return [];
      throw e;
    }
    setNotice(null);
    /* No statistics were read while OpenCode was too old; clearing account.at makes Account & usage read them when it
       next asks. */
    if (missing || old) { if (old) account.at = 0; missing = false; old = ''; retellAccount(); }
    if (typeof deps.noted === 'function') { try { deps.noted(records); } catch (e) { log(`noting OpenCode's records failed: ${e.message}`); } }
    const known = deps.elsewhere.noteRuns(records, reading);
    const far = await others();
    const branches = new Map();
    if (deps.git) {
      for (const cwd of new Set(records.map((r) => r.cwd).filter(Boolean))) branches.set(cwd, await deps.git.branchOf(cwd).catch(() => ''));
    }
    /* The stamp of the rows just listed, which is older than the database's while a change waits. */
    if (typeof deps.index.readStamp === 'function') dbStamp = deps.index.readStamp() || dbStamp;
    else if (typeof deps.index.stamp === 'function') dbStamp = await deps.index.stamp().catch(() => dbStamp);
    let locked = null;
    try { locked = typeof deps.locked === 'function' ? deps.locked() : null; } catch (_) { locked = null; }
    return records.map((r) => rowOf(r, known, far, trees, branches, locked));
  }

  /* Why a conversation cannot be opened here or deleted now, or '' when nothing stops it. */
  async function busyReason(id) {
    if (deps.manager.has(id)) return 'it is open in this window; close its tab first';
    if (deps.holder(id)) return 'it is open in another VS Code window; close it there first';
    /* The record's id and folder do not change, and it counts as running a turn only while the background service
       says so, so the last reading serves. */
    const r = typeof deps.index.find === 'function' ? await deps.index.find(id) : (await deps.index.all({ fresh: true })).find((x) => x.id === id);
    if (!r) return '';
    const fresh = await rescan().catch(() => reading);
    const places = deps.elsewhere.placesOf(r, fresh);
    if (places.length) return `it is in use elsewhere (${places[0].label}); close it there first`;
    if (r.busy && fresh.active.has(id)) return 'it is running a turn';
    return '';
  }

  const canTemporary = () => {
    try { return !!deps.temporary && typeof deps.removeTemporary === 'function' && deps.temporary.supported() === true; } catch (_) { return false; }
  };
  const canClose = () => typeof deps.tabbed === 'function' && typeof deps.closeTabs === 'function';

  /* Agent Plus asks for this delete once a temporary conversation's grace period has run out. */
  async function removeTemporary(id) {
    if (!canTemporary()) return { sessionId: id, outcome: 'refused', reason: 'Not deleted: this window does not keep temporary conversations.' };
    if (!deps.temporary.registered(id)) return { sessionId: id, outcome: 'refused', reason: 'Not deleted: it is not a temporary conversation.' };
    const why = (await busyReason(id)) || (deps.tabbed && deps.tabbed(id) ? 'it has a tab in this window; close it first' : '');
    if (why) return { sessionId: id, outcome: 'refused', reason: `Not deleted: ${why}.` };
    const all = await deps.index.all({ fresh: true });
    await deps.removeTemporary(id, { children: descendants(all, id), gone: !all.some((r) => r.id === id) });
    deps.index.invalidate();
    return { sessionId: id, outcome: 'done' };
  }

  async function one(action, id, args) {
    switch (action) {
      case 'open': {
        const why = await busyReason(id).catch(() => '');
        if (why && !why.startsWith('it is open in this window')) return { sessionId: id, outcome: 'refused', reason: `Not opened: ${why}.` };
        return (await deps.open(id, (args && args.where) || 'tab')) ? { sessionId: id, outcome: 'done' } : { sessionId: id, outcome: 'failed', reason: 'The conversation could not be opened.' };
      }
      case 'rename': {
        const by = args && args.by != null && args.by !== '' ? args.by : 'user';
        if (by !== 'user' && by !== 'supervisor') return { sessionId: id, outcome: 'refused', reason: `Not renamed: by is user or supervisor, not ${JSON.stringify(String(by).slice(0, 40))}.` };
        const steward = args && typeof args.steward === 'string' ? args.steward.trim() : '';
        const title = deps.records ? titles.cleanTitle(args && args.title) : String((args && args.title) || '').trim();
        if (!title) return { sessionId: id, outcome: 'refused', reason: 'A title cannot be empty.' };
        if (!deps.canRename()) return { sessionId: id, outcome: 'refused', reason: 'Renaming a conversation needs OpenCode 2.' };
        if (!deps.records) {
          await deps.rename(id, title);
        } else {
          if (by === 'supervisor') {
            const r = (await deps.index.all({ fresh: true })).find((x) => x.id === id);
            if (r) deps.records.noteListed([r]);
            const why = titles.checkSource(deps.records.read(id), now()).reason || titles.checkWidth(title);
            if (why) return { sessionId: id, outcome: 'refused', reason: `Not renamed: ${why}.` };
          }
          await deps.records.rename(id, title, { by, steward }, deps.rename);
        }
        deps.index.invalidate();
        return { sessionId: id, outcome: 'done' };
      }
      case 'delete': {
        if (args && args.temporary === true) return removeTemporary(id);
        const why = await busyReason(id);
        if (why) return { sessionId: id, outcome: 'refused', reason: `Not deleted: ${why}.` };
        await deps.remove(id);
        deps.index.invalidate();
        return { sessionId: id, outcome: 'done' };
      }
      /* Agent Plus's closeConversation() sends this only for a conversation that is not working, running background
         work or waiting for an answer, or once its caller has confirmed. Closing the last tab releases the conversation
         in this window as the user's own close does, and stops a running turn; OpenCode keeps the conversation. */
      case 'close': {
        if (!canClose()) return { sessionId: id, outcome: 'refused', reason: 'Not closed: this window cannot close conversation tabs.' };
        if (!deps.tabbed(id)) return { sessionId: id, outcome: 'refused', reason: 'Not closed: it is not shown in this window.' };
        if ((await deps.closeTabs(id)) === false) return { sessionId: id, outcome: 'failed', reason: 'Its tab did not close.' };
        return { sessionId: id, outcome: 'done' };
      }
      case 'fork': {
        if (!deps.canFork || !deps.canFork()) return { sessionId: id, outcome: 'refused', reason: 'This version of OpenCode cannot fork conversations.' };
        await deps.fork(id);
        deps.index.invalidate();
        return { sessionId: id, outcome: 'done' };
      }
      default:
        return { sessionId: id, outcome: 'refused', reason: `OpenCode Agent Plus has no action named ${action}.` };
    }
  }

  const source = {
    get features() { return canTemporary() ? [...FEATURES, 'temporary'] : [...FEATURES]; },
    onDidChangeSessions: changed.event,
    onDidChangeAccountInfo: accountChanged.event,
    onDidChangeSessionsNotice: noticeChanged.event,
    sessionsNotice() { return notice ? { text: notice.text, actions: notice.actions.map((a) => ({ ...a })) } : null; },

    async listSessions({ folders = [], cursor = null, limit = 500 } = {}) {
      const max = Math.max(1, Math.min(Number(limit) || 500, 2000));
      if (!cursor || !pages) pages = await allRows((Array.isArray(folders) ? folders : []).filter((f) => typeof f === 'string' && f));
      const from = cursor ? Number(cursor) || 0 : 0;
      const sessions = pages.slice(from, from + max);
      const next = from + max < pages.length ? String(from + max) : null;
      if (!next) pages = cursor ? null : pages;
      return { sessions, cursor: next };
    },

    get sessionActions() {
      return Object.freeze({ open: ['tab'], create: ['tab'], rename: !!deps.canRename(), delete: true, close: canClose(),
        own: deps.canFork && deps.canFork() ? [{ id: 'fork', title: 'Fork Conversation' }] : [] });
    },

    async runSessionAction(action, sessionIds, args) {
      own = true;
      if (action === 'create') {
        const temporary = !!args && args.temporary === true;
        if (temporary && !canTemporary()) return { results: [{ sessionId: '', outcome: 'refused', reason: 'Not started: this window cannot start temporary conversations.' }] };
        try {
          const id = await deps.create((args && args.where) || 'tab', temporary ? { temporary: true } : {});
          if (temporary && id) deps.temporary.answered(id);
          fire();
          return { results: [{ sessionId: id || '', outcome: 'done' }] };
        } catch (e) { return { results: [{ sessionId: '', outcome: 'failed', reason: String((e && e.message) || e).slice(0, 300) }] }; }
      }
      const results = [];
      for (const id of Array.isArray(sessionIds) ? sessionIds : []) {
        try { results.push(await one(action, String(id), args || {})); } catch (e) {
          results.push({ sessionId: String(id), outcome: 'failed', reason: String((e && e.message) || e).slice(0, 300) });
        }
      }
      fire();
      return { results };
    },

    async describeDeletion(sessionIds) {
      const ids = Array.isArray(sessionIds) ? sessionIds : [];
      let all = await deps.index.all().catch(() => []);
      if (ids.some((id) => !all.some((r) => r.id === id))) all = await deps.index.all({ fresh: true }).catch(() => all);
      return ids.map((id) => {
        const children = all.filter((r) => r.parentId === id).length;
        return { sessionId: id, what: children ? `The conversation and the sessions of its ${children} subagent${children === 1 ? '' : 's'}, from OpenCode's database` : "The conversation, from OpenCode's database" };
      });
    },

    /* Every row comes with its state already read. */
    wantSessionDetail() {},

    async importSessions({ folders = [] } = {}) {
      const records = await deps.index.list({ folders: (await scope((Array.isArray(folders) ? folders : []).filter((f) => typeof f === 'string' && f))).dirs, fresh: true });
      return { archived: records.filter((r) => r.archivedAt).map((r) => ({ sessionId: r.id, at: r.archivedAt })), groups: [], pinned: [], colors: {} };
    },

    async noteSeen(sessionIds, seen) {
      if (seen !== true || typeof deps.markViewed !== 'function') return;
      const all = await deps.index.all({ fresh: true }).catch(() => []);
      for (const id of Array.isArray(sessionIds) ? sessionIds : []) {
        const r = all.find((x) => x.id === id);
        if (!r || !r.lastReplyAt || r.viewedAt >= r.lastReplyAt) continue;
        try { await deps.markViewed(id, r.lastReplyAt); } catch (e) { log(`marking ${id} viewed in OpenCode failed: ${e.message}`); }
      }
    },

    /* Agent Plus does not wait for this: it returns the last reading, and reads again (firing onDidChangeAccountInfo
       when the result changes) when that reading is of another conversation or older than ACCOUNT_MS. */
    accountInfo({ sessionId = '' } = {}) {
      if (account.id !== sessionId || now() - account.at > ACCOUNT_MS) readAccount(sessionId);
      return accountOf(sessionId);
    },

    /* Called by the extension after a change it made; the next reading takes it in from OpenCode's database at once. */
    changed() { own = true; account.at = 0; fire(); accountChanged.fire(); },
    /* Called with news of conversation `id`, such as a turn starting or ending, or its title being read again. The rows
       are built again, and OpenCode's database is read for them as for a change made elsewhere (session-index.js
       holding()), or at once when the last reading has no session `id`. */
    touched(id) {
      if (id && !(typeof deps.index.known === 'function' && deps.index.known(id))) own = true;
      account.at = 0; fire(); accountChanged.fire();
    },
    dispose() {
      const clear = deps.clearInterval || clearInterval;
      for (const t of timers) clear(t);
      timers = [];
      changed.clear();
      accountChanged.clear();
      noticeChanged.clear();
    },
  };
  return source;
}

module.exports = { createSessionSource, startOfDay, SCAN_MS, SLOW_SCAN_MS, RESCAN_MS };

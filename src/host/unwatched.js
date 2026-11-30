// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * A conversation open in this window whose plan has a row waiting on something outside it (WAITING_OUTSIDE: a build,
 * someone, other) can stop with nothing of its own watching for that. OpenCode starts a turn by itself when a background
 * command or a subagent of the conversation ends, so the conversation's lead supervisor is told: if the lead has the
 * conversation start one background command that exits when the wait is over, the command's end wakes the
 * conversation, with no timer of its own and no polling by the lead. This follows Claude Code Plus's notice of the same
 * kind.
 *
 * Every CHECK_MS, each window checks the conversations it shows. A conversation qualifies when:
 *   - <plans>/<id>.steward.json names its lead (steward.js readLead);
 *   - its plan has such a row;
 *   - no turn runs, and its last message or reply is IDLE_MS old or more;
 *   - nothing of its own watches: no background command or subagent OpenCode reports, and, where they can be seen
 *     (Linux), no detached command and no `opencode run` it started (src/host/detached.js, counted by its chat page).
 *     Elsewhere it is judged without them, and the notice says that this system does not show them.
 * The lead is told of each such row once, then again at each of the AGAIN_MS marks after that first notice. A reminder
 * that comes due while a turn runs, or before the conversation has been idle IDLE_MS, waits for the first later check
 * that finds it idle that long. The fourth notice is the last. A row's record, and its schedule with it, is dropped once
 * something watches, once the row stops waiting on something outside, or once it is no longer the same row (number and
 * title). The conversation's own turns in between do not restart the schedule. A notice that deliver() answers with
 * notReceived is not recorded, and neither is one held back because the lead is not open in a window; the next check
 * tries again.
 *
 *   <store>/<id>.json   { format: 1, lead: '<sourceId>:<sessionId>', rows: { '<num>\n<title>': { first, sent } } }
 *
 * The store is in this extension's global storage, so that a reload or another window that opens the conversation
 * carries on from it. A record kept for another lead is not used for this one.
 */
const fs = require('fs');
const path = require('path');
const brand = require('../brand');
const { readLead, SOURCE_ID, MAX_TEXT } = require('./steward');
const { validId } = require('./session-manager');
const { writeAtomic } = require('../shared/files');

const FORMAT = 1;
const CHECK_MS = 5 * 60000;
const IDLE_MS = 30 * 60000;
const AGAIN_MS = Object.freeze([60, 120, 240].map((m) => m * 60000));
const WAITING_OUTSIDE = new Set(['build', 'other', 'someone']);
const MAX_WAIT_ROWS = 5;
const MAX_NOTE = 300;
const ROW_TITLE = 120;
const NO_TITLE = 'New conversation';
/* What a row waits on, as its notice says it. */
const WAITS_ON = Object.freeze({ build: 'the build', someone: 'someone else', other: 'something outside the conversation' });
const SYSTEMS = Object.freeze({ darwin: 'macOS', win32: 'Windows' });

const clockOf = (ms) => new Date(ms).toISOString().slice(11, 16) + ' UTC';
const hoursAgo = (ms) => { const h = Math.max(1, Math.round(ms / 3600000)); return h === 1 ? '1 hour' : `${h} hours`; };
const minutes = (ms) => Math.max(1, Math.round(ms / 60000));
const clip = (t) => String(t || '').slice(0, ROW_TITLE);

/* A plan's rows waiting on something outside the conversation as { num, title, waitingOn, note }, depth first. */
function waitingOutside(nodes, prefix = '', out = []) {
  (Array.isArray(nodes) ? nodes : []).forEach((n, i) => {
    if (out.length >= MAX_WAIT_ROWS || !n || typeof n !== 'object') return;
    const num = (prefix ? prefix + '.' : '') + (i + 1);
    if (n.state === 'waiting' && WAITING_OUTSIDE.has(n.waitingOn)) {
      out.push({ num, title: String(n.title || ''), waitingOn: n.waitingOn, note: String(n.note || '').replace(/\s+/g, ' ').trim().slice(0, MAX_NOTE) });
    }
    waitingOutside(n.children, num, out);
  });
  return out;
}

/*
 * One line of the notice for `c`: { id, title, row, since, now, told, last }, where `told` is when the lead was first
 * told of the row (0 for this first notice) and `last` marks the fourth and last notice. `seesDetached` false adds, to a first
 * notice, that `platform` does not show detached commands.
 */
function noticeLine(c, { seesDetached = true, platform = process.platform } = {}) {
  const name = `${c.title ? `"${c.title}"` : 'a conversation'} (${SOURCE_ID}:${c.id})`;
  const waits = WAITS_ON[c.row.waitingOn] || WAITS_ON.other;
  if (c.told) {
    return `- ${name} is still idle, since ${clockOf(c.since)}, and row ${c.row.num} "${clip(c.row.title)}" still waits on ${waits}, `
      + `with nothing of its own watching for it; you were told ${hoursAgo(c.now - c.told)} ago. If no command can tell when this has `
      + 'happened, ask it to check once now whether it has.' + (c.last ? ' This is the last notice about this row.' : '');
  }
  const unseen = seesDetached ? ''
    : ` ${brand.displayName} cannot see detached commands on ${SYSTEMS[platform] || 'this system'}, so one may still run in its name.`;
  return `- ${name} has been idle for ${minutes(c.now - c.since)} minutes, since ${clockOf(c.since)}, and row ${c.row.num} of its plan, `
    + `"${clip(c.row.title)}", waits on ${waits}${c.row.note ? `: "${c.row.note}"` : ''}. Nothing of its own watches for that: no background `
    + `command, subagent, opencode run or detached command runs in its name.${unseen} If a command can tell when that has happened, ask it `
    + 'to start one background command that exits then, so that the command\'s end wakes it; if none can, ask it to check once now; if '
    + 'the row waits for a person to act, leave it.';
}

const HEAD = `Supervisor notice from ${brand.displayName}, not a message from the user. Conversations you manage changed:\n`;
const TAIL = '\nRead one with the supervisor skill\'s steward-peek.py only if you need its latest reply. If none of it needs the'
  + ' user, reply with exactly [[quiet]] or a single dash.';
const noticeText = (lines) => HEAD + lines.join('\n') + TAIL;

/* When the conversation of snapshot `s` last had a message or a reply. The window's own lastActiveAt starts when the
   conversation opens here, so it stands in only when neither is known. */
const idleSince = (s) => Math.max(Number(s.lastReplyAt) || 0, Number(s.lastUserAt) || 0) || Number(s.lastActiveAt) || 0;
/* Background work OpenCode reports, or, where they are looked for, a detached command or an `opencode run`. */
const watchedOf = (s) => s.activity === 'background' || (Array.isArray(s.background) && s.background.length > 0) || Number(s.detached) > 0;

/*
 * deps:
 *   dir()           the plans folder
 *   store()         the folder of the records, in this extension's global storage
 *   ids()           the conversations this window shows
 *   snapshot(id)    session-manager's snapshot, or null
 *   title(id)       its title without marks, or ''
 *   seesDetached()  optional: whether detached commands and runs are looked for here (detached.js supported())
 *   platform, now(), log(line), checkMs   optional
 */
function createUnwatched(deps) {
  const log = (line) => { try { if (deps.log) deps.log(line); } catch (_) { /* not logged */ } };
  const now = deps.now || Date.now;
  const platform = deps.platform || process.platform;
  const sees = () => { try { return deps.seesDetached ? deps.seesDetached() === true : platform === 'linux'; } catch (_) { return false; } };
  let core = null;
  let timer = null;
  let gone = false;
  let running = null;

  const recordFile = (id) => (validId(id) ? path.join(deps.store(), `${id}.json`) : '');
  function load(id, leadKey) {
    try {
      const d = JSON.parse(fs.readFileSync(recordFile(id), 'utf8'));
      if (!d || d.format !== FORMAT || d.lead !== leadKey || !d.rows || typeof d.rows !== 'object') return {};
      const rows = {};
      for (const [k, v] of Object.entries(d.rows)) {
        if (v && Number(v.first) > 0 && Number(v.sent) >= 1) rows[k] = { first: Number(v.first), sent: Math.floor(Number(v.sent)) };
      }
      return rows;
    } catch (_) { return {}; }
  }
  function forget(id) {
    const file = recordFile(id);
    if (!file) return false;
    try { fs.unlinkSync(file); return true; } catch (_) { return false; }
  }
  function save(id, leadKey, rows, before) {
    if (!Object.keys(rows).length) { if (Object.keys(before).length) forget(id); return; }
    if (JSON.stringify(rows) === JSON.stringify(before)) return;
    try {
      fs.mkdirSync(deps.store(), { recursive: true });
      writeAtomic(recordFile(id), JSON.stringify({ format: FORMAT, lead: leadKey, rows }));
    } catch (e) { log(`saving the unwatched waits of ${id} failed: ${(e && e.message) || e}`); }
  }
  const readPlan = (id) => {
    try { const p = JSON.parse(fs.readFileSync(path.join(deps.dir(), `${id}.json`), 'utf8')); return p && typeof p === 'object' ? p : null; } catch (_) { return null; }
  };

  /*
   * One check of every conversation shown here, as if the time were `at`. Resolves with the notices delivered, as
   * [{ lead, text, outcome, rows: [{ id, key, sent }] }], including those deliver() did not take.
   */
  async function pass(at) {
    const t = Number.isFinite(at) ? at : now();
    let ids = [];
    try { ids = [...new Set(deps.ids())]; } catch (_) { ids = []; }
    const byLead = new Map();
    const pending = [];
    for (const id of ids) {
      if (!validId(id)) continue;
      let s = null;
      try { s = deps.snapshot(id); } catch (_) { s = null; }
      if (!s) continue;
      const lead = readLead(deps.dir(), id);
      if (!lead) continue;
      const leadKey = `${lead.sourceId}:${lead.sessionId}`;
      const plan = readPlan(id);
      const waits = plan ? waitingOutside(plan.nodes) : [];
      if (!waits.length || watchedOf(s)) { forget(id); continue; }
      const since = idleSince(s);
      const ready = s.activity === 'stopped' && since > 0 && t - since >= IDLE_MS;
      const before = load(id, leadKey);
      const rows = {};
      const due = [];
      for (const r of waits) {
        const key = r.num + '\n' + r.title, w = before[key];
        if (w) rows[key] = w;
        if (!ready) continue;
        if (!w) due.push({ key, row: r, told: 0, last: false, next: { first: t, sent: 1 } });
        else if (w.sent <= AGAIN_MS.length && t - w.first >= AGAIN_MS[w.sent - 1]) {
          due.push({ key, row: r, told: w.first, last: w.sent === AGAIN_MS.length, next: { first: w.first, sent: w.sent + 1 } });
        }
      }
      const rec = { id, leadKey, rows, before };
      pending.push(rec);
      if (!due.length) continue;
      if (!lead.open) { log(`not telling ${leadKey} of ${id}'s unwatched wait: it is not open in a VS Code window`); continue; }
      let title = '';
      try { title = String(deps.title(id) || ''); } catch (_) { /* none */ }
      if (title === NO_TITLE) title = '';
      if (!byLead.has(leadKey)) byLead.set(leadKey, { lead, items: [] });
      for (const d of due) byLead.get(leadKey).items.push({ rec, d, line: noticeLine({ id, title, row: d.row, since, now: t, told: d.told, last: d.last }, { seesDetached: sees(), platform }) });
    }
    const out = [];
    for (const [leadKey, { lead, items }] of byLead) {
      const lines = [];
      const taken = [];
      for (const it of items) {
        if (lines.length && noticeText(lines.concat(it.line)).length > MAX_TEXT) break;
        lines.push(it.line);
        taken.push(it);
      }
      const text = noticeText(lines);
      let outcome = 'notReceived';
      let reason = '';
      if (!core || typeof core.deliver !== 'function') reason = 'Agent Plus cannot send messages in this window';
      else {
        try {
          const r = await core.deliver({ sourceId: lead.sourceId, sessionId: lead.sessionId, text });
          outcome = r && typeof r.outcome === 'string' ? r.outcome : 'notReceived';
          reason = r && typeof r.reason === 'string' ? r.reason : '';
        } catch (e) { reason = String((e && e.message) || e); }
      }
      const told = outcome !== 'notReceived';
      if (told) for (const it of taken) it.rec.rows[it.d.key] = it.d.next;
      log(`unwatched waits to ${leadKey}: ${taken.length} row(s), ${outcome}${reason ? ` (${reason})` : ''}`);
      out.push({ lead: leadKey, text, outcome, rows: taken.map((it) => ({ id: it.rec.id, key: it.d.key, sent: it.d.next.sent })) });
    }
    for (const rec of pending) save(rec.id, rec.leadKey, rec.rows, rec.before);
    return out;
  }

  /* While a check runs, another call returns that check's promise. */
  function check(at) {
    if (gone) return Promise.resolve([]);
    if (!running) running = pass(at).catch((e) => { log(`looking for unwatched waits failed: ${(e && e.stack) || e}`); return []; }).finally(() => { running = null; });
    return running;
  }

  return {
    /* Starts the timer once Agent Plus can deliver messages; false otherwise. */
    attach(agentPlus) {
      if (gone || core || !agentPlus || typeof agentPlus.deliver !== 'function') return false;
      core = agentPlus;
      timer = setInterval(() => { check(); }, deps.checkMs || CHECK_MS);
      if (timer.unref) timer.unref();
      return true;
    },
    check,
    /* For a deleted conversation. */
    forget,
    recordFile,
    timing: () => !!timer,
    dispose() {
      gone = true;
      if (timer) clearInterval(timer);
      timer = null;
      core = null;
    },
  };
}

module.exports = { createUnwatched, noticeLine, noticeText, waitingOutside, idleSince, watchedOf, CHECK_MS, IDLE_MS, AGAIN_MS, WAITING_OUTSIDE, FORMAT };

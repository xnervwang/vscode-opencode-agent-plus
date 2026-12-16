// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * A conversation open in this window asks for a title of its own with the plugin's set_title tool, which writes a
 * request in <plans>/retitle/ and waits for the answer beside it (Agent Plus docs/protocol.md "Retitle requests"):
 *
 *   <key>.json          { format: 1, key, agent, sessionId, title, at, via, asked?, suggest? }, written by the plugin
 *   <key>.claimed       the request once a window has taken it, by renaming it
 *   <key>.result.json   { format: 1, key, outcome, reason, title, at }, what came of it
 *
 * The window that has the conversation open takes its request, and acts on it only after seeing, among the
 * conversation's events, its own set_title call with the same title, `asked` and `suggest`; a request any other process
 * wrote is refused. The title is cleaned of the marks this extension draws and of extra white space, but never
 * shortened; then title-record.js's rules apply:
 *
 *   asked     the user asked for this rename: the latest message here before the call that speaks for the user is one
 *             the user typed, at most ASKED_MS old, else it is refused. One a supervisor passed on for the user speaks
 *             for the user but is not the user asking, so it refuses the rename too; one a plugin added or another
 *             conversation sent is passed over. Only the width is checked, and the rename is recorded as the user's.
 *   suggest   nothing is renamed: a title that passes the width and stale-word checks goes into the conversation's
 *             suggestions (outcome `suggested`), and one already there is refused.
 *   neither   the record of who set the current title (not the user's, and not renamed by the conversation or a
 *             supervisor in the last day), then the width and stale-word checks, in plan_common.check_title's order.
 *             The rename is recorded as `self`.
 *
 * The record is first brought up to date from OpenCode's stored title, as reading the list does. The folder, which
 * the plugin makes, is read every second while a conversation is open here; files older than ten minutes are removed.
 */
const fs = require('fs');
const path = require('path');
const { supervisorOf } = require('../ui/view-model');
const { notTyped } = require('../notices');
const titles = require('./title-record');

const FORMAT = 1;
const DIR = 'retitle';
const REQUEST = /^([0-9a-z]{12,40})\.json$/;
const LEFTOVER = /^[0-9a-z]{12,40}\.(?:result\.json|claimed|withdrawn|json\.\d+\.tmp)$/;
const SESSION = /^ses_[0-9A-Za-z]{8,64}$/;
/* The tool's name as the conversation reports the call; OpenCode may put a prefix before a plugin's tool. */
const TOOL = /(?:^|[_.:/-])set_title$/;
const POLL_MS = 1000;
/* A call seen confirms a request for SEEN_MS; a request waits up to CONFIRM_MS for its call. OpenCode reports the call
   to this window at about the time the tool starts. */
const SEEN_MS = 5 * 60 * 1000;
const CONFIRM_MS = 5000;
const CONFIRM_POLL_MS = 250;
const LEFTOVER_MS = 10 * 60 * 1000;
const CALLS_KEPT = 8;
/* NOT_ASKED is worded as the shared scripts and the other extensions word it. */
const ASKED_MS = 30 * 60 * 1000;
const NOT_ASKED = 'the user typed nothing in this conversation in the 30 minutes before this rename, so it is not one the user asked for; '
  + 'rename it without asked, or suggest the title in your reply';

function writeJson(file, body) {
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(body), { mode: 0o600 });
    fs.renameSync(tmp, file);
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch (_) { /* never written */ }
    throw e;
  }
}

function cleanTitle(title, strip) {
  let t = String(title == null ? '' : title);
  try { t = String(strip ? strip(t) : t); } catch (_) { /* as it is */ }
  return titles.cleanTitle(t);
}

/* `synthetic` marks a message a plugin added. */
const typed = (ev) => !!ev && ev.type === 'userMessage' && ev.synthetic !== true && !supervisorOf(ev.text) && !notTyped(ev.text);
/* A message a supervisor passed on for the user, which speaks for the user without being the user's own words. */
const relayed = (ev) => !!ev && ev.type === 'userMessage' && ev.synthetic !== true && !!supervisorOf(ev.text);

/*
 * deps:
 *   dir()               the plans folder; requests are in its retitle/ folder
 *   ids()               the conversations open in this window
 *   rename(id, title)   Promise: renames the conversation, in OpenCode and in this window
 *   records             title-record.js createTitleRecords over the same plans folder
 *   storedTitle(id)     optional: Promise of OpenCode's stored title of the conversation, or null
 *   strip(title)        optional: takes the extension's marks off a title
 *   log(line)           optional
 *   now(), pollMs, confirmMs   optional, for tests
 */
function createRetitles(deps) {
  const log = (line) => { try { if (deps.log) deps.log(line); } catch (_) { /* not logged */ } };
  const now = deps.now || Date.now;
  const pollMs = deps.pollMs || POLL_MS;
  const confirmMs = deps.confirmMs == null ? CONFIRM_MS : deps.confirmMs;
  const folder = () => path.join(deps.dir(), DIR);
  /* id -> the set_title calls seen in it lately: [{ title, asked, suggest, at, typedAt }], newest last, typedAt as
     typedNow() gave it when the call was seen. */
  const calls = new Map();
  /* id -> when the user last typed a message in it, and when a supervisor last passed one on in it for the user, from
     its history and its events. */
  const lastTyped = new Map();
  const lastRelayed = new Map();
  const busy = new Set();
  let timer = null;
  let gone = false;

  const openIds = () => { try { return new Set(deps.ids()); } catch (_) { return new Set(); } };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const same = (c, w) => c.title === w.title && c.asked === w.asked && c.suggest === w.suggest;

  /* When the user typed the latest message in conversation `id` that speaks for the user, or 0 when that is one a
     supervisor passed on or there is none. */
  const typedNow = (id) => { const t = lastTyped.get(id) || 0; return t > (lastRelayed.get(id) || 0) ? t : 0; };
  function saw(id, call) {
    const list = (calls.get(id) || []).filter((c) => now() - c.at < SEEN_MS);
    list.push({ ...call, at: now(), typedAt: typedNow(id) });
    calls.set(id, list.slice(-CALLS_KEPT));
  }
  /* The newest call that asked for `want` in the last SEEN_MS, or null. */
  const matched = (id, want) => (calls.get(id) || []).filter((c) => same(c, want) && now() - c.at < SEEN_MS).pop() || null;
  const noteTyped = (id, at, into = lastTyped) => { if (at > (into.get(id) || 0)) into.set(id, at); };

  /* Watches `conversation` for set_title calls and the user's messages, until the returned function is called.
     `history`, the stored events, gives the times of the user's last message and of a supervisor's; set_title calls in
     it belong to earlier requests, which have had their answers. */
  function track(id, conversation, history) {
    for (const ev of Array.isArray(history) ? history : []) {
      if (typed(ev)) noteTyped(id, Number(ev.at) || 0);
      else if (relayed(ev)) noteTyped(id, Number(ev.at) || 0, lastRelayed);
    }
    const take = (ev) => {
      if (!ev || typeof ev !== 'object') return;
      if (typed(ev)) { noteTyped(id, Number(ev.at) || now()); return; }
      if (relayed(ev)) { noteTyped(id, Number(ev.at) || now(), lastRelayed); return; }
      if (ev.type !== 'toolCall' || !TOOL.test(String(ev.name || ''))) return;
      const input = ev.input && typeof ev.input === 'object' ? ev.input : {};
      if (typeof input.title === 'string') saw(id, { title: input.title, asked: input.asked === true, suggest: input.suggest === true });
    };
    let off = null;
    try { off = conversation && typeof conversation.on === 'function' ? conversation.on(take) : null; } catch (_) { /* nothing to follow */ }
    return () => { try { if (typeof off === 'function') off(); else if (off && off.dispose) off.dispose(); } catch (_) { /* gone */ } };
  }

  const refused = (reason) => ({ outcome: 'refused', reason, title: '' });

  /* OpenCode's stored title, once compared with the record; '' when it could not be read. */
  async function stored(id) {
    if (typeof deps.storedTitle !== 'function') return '';
    let t = null;
    try { t = await deps.storedTitle(id); } catch (e) { log(`reading the title of ${id} failed: ${(e && e.message) || e}`); }
    if (typeof t !== 'string') return '';
    deps.records.noteListed([{ id, title: t }]);
    return titles.cleanTitle(t);
  }

  async function renamed(id, title, by) {
    try {
      await deps.records.rename(id, title, { by }, deps.rename);
    } catch (e) {
      return { outcome: 'failed', reason: String((e && e.message) || e).replace(/\.$/, ''), title: '' };
    }
    return { outcome: 'done', reason: '', title };
  }

  async function answer(body) {
    const id = body && typeof body.sessionId === 'string' ? body.sessionId : '';
    const want = {
      title: body && typeof body.title === 'string' ? body.title : '',
      asked: !!body && body.asked === true,
      suggest: !!body && body.suggest === true,
    };
    if (!SESSION.test(id)) return refused('the request names no OpenCode conversation');
    for (let waited = 0; !matched(id, want) && waited < confirmMs && !gone; waited += CONFIRM_POLL_MS) await sleep(CONFIRM_POLL_MS);
    const seen = matched(id, want);
    if (!seen) return refused('this window did not see the conversation ask for that title itself');
    calls.set(id, (calls.get(id) || []).filter((c) => !same(c, want)));
    const title = cleanTitle(want.title, deps.strip);
    if (!title) return refused('the title is empty once its marks are taken off');
    if (want.asked && want.suggest) return refused('asked and suggest cannot be used together');

    if (want.asked) {
      const tooWide = titles.checkWidth(title);
      if (tooWide) return refused(tooWide);
      const at = seen.typedAt;
      if (!at || now() - at > ASKED_MS) return refused(NOT_ASKED);
      if ((await stored(id)) === title) return { outcome: 'done', reason: '', title };
      return renamed(id, title, 'user');
    }

    const current = await stored(id);
    const record = deps.records.read(id);
    const existing = current || (record ? record.title : '');

    if (want.suggest) {
      const fault = titles.checkTitle(title);
      if (fault) return refused(fault);
      if (existing === title) return refused(`${JSON.stringify(title)} is the title already`);
      let r;
      try { r = deps.records.suggest(id, { from: existing, to: title }); } catch (e) {
        return { outcome: 'failed', reason: `the titling record could not be written (${String((e && e.message) || e).replace(/\.$/, '')})`, title: '' };
      }
      if (!r.added) return refused(`${JSON.stringify(title)} was already suggested at ${titles.stamp(r.at)}; do not bring it up again`);
      return { outcome: 'suggested', reason: '', title };
    }

    if (existing === title) return { outcome: 'done', reason: '', title };
    const source = titles.checkSource(record, now());
    if (source.why === 'user') return refused(`${source.reason}. Record the suggestion first with set_title and suggest set to true`);
    if (source.why) return refused(source.reason);
    const fault = titles.checkTitle(title);
    if (fault) return refused(fault);
    return renamed(id, title, 'self');
  }

  async function take(name) {
    const m = REQUEST.exec(name);
    if (!m || busy.has(name) || gone) return;
    const dir = folder();
    let body = null;
    try { body = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')); } catch (_) { return; }
    if (!body || body.format !== FORMAT || body.agent !== 'OpenCode' || !openIds().has(body.sessionId)) return;
    const claimed = path.join(dir, `${m[1]}.claimed`);
    busy.add(name);
    try {
      try { fs.renameSync(path.join(dir, name), claimed); } catch (_) { return; }
      const r = await answer(body);
      log(`retitle of ${body.sessionId}: ${r.outcome}${r.reason ? ` (${r.reason})` : ''}`);
      try { writeJson(path.join(dir, `${m[1]}.result.json`), { format: FORMAT, key: m[1], ...r, at: now() }); } catch (e) { log(`writing the retitle answer failed: ${(e && e.message) || e}`); }
      try { fs.unlinkSync(claimed); } catch (_) { /* gone */ }
    } finally {
      busy.delete(name);
    }
  }

  function scan() {
    const dir = folder();
    let names = [];
    try { names = fs.readdirSync(dir); } catch (_) { return; }
    for (const name of names) {
      if (REQUEST.test(name)) take(name).catch((e) => log(`retitle ${name}: ${(e && e.message) || e}`));
      else if (LEFTOVER.test(name)) {
        const file = path.join(dir, name);
        try { if (now() - fs.statSync(file).mtimeMs > LEFTOVER_MS) fs.unlinkSync(file); } catch (_) { /* gone */ }
      }
    }
  }

  /* Starts or stops reading the folder, which happens only while a conversation is open here; call it when that changes. */
  function opened() {
    const want = !gone && openIds().size > 0;
    if (want && !timer) {
      timer = setInterval(scan, pollMs);
      if (timer.unref) timer.unref();
      scan();
    } else if (!want && timer) {
      clearInterval(timer);
      timer = null;
    }
    const open = openIds();
    for (const id of [...calls.keys()]) if (!open.has(id)) calls.delete(id);
    for (const id of [...lastTyped.keys()]) if (!open.has(id)) lastTyped.delete(id);
    for (const id of [...lastRelayed.keys()]) if (!open.has(id)) lastRelayed.delete(id);
  }

  return {
    track,
    opened,
    scan,
    take,
    watching: () => !!timer,
    dispose() {
      gone = true;
      opened();
    },
  };
}

module.exports = { createRetitles, cleanTitle, DIR, ASKED_MS };

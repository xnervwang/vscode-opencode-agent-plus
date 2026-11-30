// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Who set each conversation's title, in two files beside its plan in the plans folder (Agent Plus docs/protocol.md):
 *
 *   <session id>.title.json    { format: 1, title, by, at, steward }: the title this extension last set or saw, without
 *                              the marks it draws, and who set it: `user`; `self`, the conversation's own set_title;
 *                              `supervisor`, with that supervisor's session id in `steward`; or `extension`, OpenCode's
 *                              default title and the one OpenCode gives in its place. `at` is when that title was set or
 *                              first seen, in epoch milliseconds. Only this extension writes it.
 *   <session id>.titling.json  { format: 1, suggested: [{ key, from, to, why, at }] }: the titles the conversation
 *                              recorded with set_title's `suggest` to propose to the user, `key` being its own session id.
 *                              Other fields found there are kept.
 *
 * Both are rewritten whole through a temporary file. For a rename here, title.json is written before OpenCode renames
 * the conversation, so a window that reads the list in between already finds the new title recorded; when the rename
 * fails, the file is put back as it was.
 *
 * Reading the list (noteListed) compares OpenCode's stored title with the record:
 *
 *   the same title          nothing to do
 *   a placeholder replaced  `extension`: OpenCode named the conversation. A placeholder is OpenCode's
 *                           "New session - <time>", or the one this extension records when it starts or forks one.
 *   any other change        `user`: made outside this extension
 *   no record yet           `extension` while the title is a placeholder, else `user`
 *
 * A record younger than SETTLE_MS is left alone, since the list can lag a rename made a moment ago.
 *
 * A new title must meet the rules the shared scripts check: at most MAX_WIDTH wide (text-width.js: a CJK character
 * counts 2, any other 1); no date, percentage or progress word of STALE; not replacing a title the user set; and not
 * within DAY_MS of the last rename by the conversation or its supervisor. A rename the user asked for is held to the
 * width alone.
 */
const fs = require('fs');
const path = require('path');
const { writeAtomic } = require('../shared/files');
const { width } = require('../shared/text-width');
const marks = require('../shared/title-marks');

const FORMAT = 1;
const TITLE_SUFFIX = '.title.json';
const TITLING_SUFFIX = '.titling.json';
const BY = Object.freeze(['user', 'self', 'supervisor', 'extension']);
const MAX_WIDTH = 32;
const DAY_MS = 24 * 60 * 60 * 1000;
/* The list can be half a minute behind OpenCode's database (session-index.js HOLD_MS), plus the time a rename takes. */
const SETTLE_MS = 2 * 60 * 1000;
const SUGGESTED_KEPT = 50;
const MAX_STEWARD = 200;
const SESSION = /^ses_[0-9A-Za-z]{8,64}$/;
/* Shown for a conversation OpenCode has not named yet, and recorded for one this extension started or forked. */
const PLACEHOLDER = 'New conversation';
/* OpenCode's default title, as src/opencode/mapper.js DEFAULT_TITLE matches it; that module is not loaded here, since
   Restricted Mode loads nothing of src/opencode/. */
const OPENCODE_DEFAULT = /^(New session|Child session) - \d{4}-\d\d-\d\dT[\d:.]+Z$/;

/*
 * The parts of a title that go stale: Agent Plus's plan_common.STALE, pattern for pattern, so this extension refuses
 * what the shared scripts refuse. `D` is any decimal digit, as \d is in Python's patterns.
 *   a date: 2026-11-30 or 2026/11/30, 2026年11月, 11月30日, or a month's name, capitalised, with a day (Nov 30, 3 March);
 *   a percentage: a number before % or ％, or 百分之;
 *   a progress word: WIP anywhere, and the other PROGRESS_WORDS only in brackets or set off at the start or end by a
 *     colon, a dash or a bar, since a title such as "Show done rows" names work about progress;
 *   a progress count: a fraction in brackets, (3/5), or "step 3 of 5";
 *   a check mark.
 */
const D = '\\p{Nd}';
const MONTH = '(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)';
const DAY = `${D}{1,2}(?:st|nd|rd|th)?`;
const PROGRESS_WORDS = Object.freeze(['done', 'finished', 'unfinished', 'completed', 'in progress', 'in-progress',
  '已完成', '未完成', '完成了', '进行中', '处理中', '已解决', '已搞定', '搞定了', '已结束', '已合入']);
const WORD = `(?:${[...PROGRESS_WORDS].sort((a, b) => b.length - a.length).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`;
const SEP_AFTER = '(?:-\\s|[–—:：|｜·])';
const SEP_BEFORE = '(?:\\s-|[–—:：|｜·])';
const STALE = Object.freeze([
  { what: 'a date', re: new RegExp(`(?<!${D})(?:19|20)${D}${D}[-/]${D}{1,2}[-/]${D}{1,2}(?!${D})`, 'u') },
  { what: 'a date', re: new RegExp(`(?<!${D})${D}{4}\\s*年\\s*${D}{1,2}\\s*月|(?<!${D})${D}{1,2}\\s*月\\s*${D}{1,2}\\s*[日号]`, 'u') },
  { what: 'a date', re: new RegExp(`(?<![A-Za-z])${MONTH}\\.? ${DAY}(?![0-9A-Za-z])|(?<![0-9A-Za-z])${DAY} ${MONTH}(?![A-Za-z])`, 'u') },
  { what: 'a percentage', re: new RegExp(`${D}+(?:\\.${D}+)?\\s*[%％]|百分之`, 'u') },
  { what: 'a progress word', re: /(?<![a-z])wip(?![a-z])/iu },
  { what: 'a progress word', re: new RegExp(`[\\[(（【]\\s*${WORD}\\s*[\\])）】]`, 'iu') },
  { what: 'a progress word', re: new RegExp(`^\\s*${WORD}\\s*${SEP_AFTER}|${SEP_BEFORE}\\s*${WORD}\\s*[.!。！]?\\s*$`, 'iu') },
  { what: 'a progress count', re: new RegExp(`[\\[(（【]\\s*${D}+\\s*/\\s*${D}+\\s*[\\])）】]|(?<![a-z])step ${D}+ of ${D}+(?![0-9a-z])`, 'iu') },
  { what: 'a progress mark', re: /[✅✔☑✓]/u },
]);

const q = (t) => JSON.stringify(String(t));
/* A time in the answers, in UTC: "2026-11-30 08:00 UTC". */
const stamp = (ms) => `${new Date(ms).toISOString().slice(0, 16).replace('T', ' ')} UTC`;

/* `title` without the marks the extensions draw, its white space collapsed. Width is checked, never cut to fit. */
function cleanTitle(title) {
  let t = String(title == null ? '' : title);
  try { t = marks.withoutMarks(t); } catch (_) { /* as it is */ }
  return t.replace(/\s+/g, ' ').trim();
}

/* Whether `title` only stands in until OpenCode names the conversation: OpenCode's default, or PLACEHOLDER. */
const placeholder = (title) => { const t = String(title || '').trim(); return !t || t === PLACEHOLDER || OPENCODE_DEFAULT.test(t); };

/* The refusal of a title wider than MAX_WIDTH, or ''. This and the other refusals below are word for word the shared
   scripts' (plan_common.title_fault and title_rule). */
function checkWidth(title) {
  const w = width(title);
  return w > MAX_WIDTH
    ? `the title is ${w} wide and the limit is ${MAX_WIDTH}, where a Chinese, Japanese or Korean character counts 2; shorten it to ${MAX_WIDTH} or less`
    : '';
}

/* The refusal quoting the first part of `title` that goes stale, or ''. */
function checkWords(title) {
  const text = String(title == null ? '' : title).replace(/\s+/g, ' ').trim();
  for (const s of STALE) {
    const m = s.re.exec(text);
    if (m) return `the title has ${q(m[0].trim())}, ${s.what}, which goes stale; name the work instead`;
  }
  return '';
}

/* checkWidth, then checkWords unless the user asked for this title. */
function checkTitle(title, { asked = false } = {}) {
  return checkWidth(title) || (asked ? '' : checkWords(title));
}

/*
 * Why a rename by the conversation or its supervisor cannot replace the title `record` holds: { why, reason }, `why`
 * being 'user' (the user set it), 'recent' (renamed by the conversation or a supervisor less than a day ago) or ''.
 */
function checkSource(record, now = Date.now()) {
  if (!record) return { why: '', reason: '' };
  if (record.by === 'user') {
    return { why: 'user', reason: 'the user named this conversation, so it is renamed only when the user asks for it; suggest the new title in your reply instead' };
  }
  if ((record.by === 'self' || record.by === 'supervisor') && record.at && now - record.at < DAY_MS) {
    const who = record.by === 'self' ? 'itself' : 'a supervisor';
    return { why: 'recent', reason: `it was renamed by ${who} at ${stamp(record.at)}, and is renamed at most once a day; the next rename can come after ${stamp(record.at + DAY_MS)}` };
  }
  return { why: '', reason: '' };
}

/* A title.json body parsed as plan_common.read_title parses it: a `by` outside BY counts as the user's, since nobody can
   place that change. null when it is not a record. */
function recordOf(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v) || !Number.isInteger(v.format) || v.format < 1) return null;
  const at = typeof v.at === 'number' && Number.isFinite(v.at) && v.at > 0 ? v.at : 0;
  return { format: v.format, title: typeof v.title === 'string' ? v.title : '', by: BY.includes(v.by) ? v.by : 'user', at,
    steward: typeof v.steward === 'string' ? v.steward.toLowerCase() : '' };
}

/*
 * deps:
 *   dir()       the plans folder
 *   now()       optional
 *   log(line)   optional
 */
function createTitleRecords(deps) {
  const now = deps.now || Date.now;
  const say = (line) => { try { if (deps.log) deps.log(line); } catch (_) { /* not logged */ } };
  const fileOf = (id, suffix) => path.join(deps.dir(), `${id}${suffix}`);
  /* id -> the title its record holds, as this window last read or wrote it, so an unchanged list reads no file. */
  const known = new Map();

  const valid = (id) => SESSION.test(String(id || ''));
  const raw = (id) => { try { return fs.readFileSync(fileOf(id, TITLE_SUFFIX), 'utf8'); } catch (_) { return null; } };

  function read(id) {
    if (!valid(id)) return null;
    const text = raw(id);
    if (text === null) return null;
    try { return recordOf(JSON.parse(text)); } catch (_) { return null; }
  }

  function write(id, { title, by, at = now(), steward = '' }) {
    if (!valid(id)) throw new Error(`not an OpenCode session id: ${String(id).slice(0, 80)}`);
    if (!BY.includes(by)) throw new Error(`a title is set by user, self, supervisor or extension, not ${String(by).slice(0, 40)}`);
    /* A supervisor's id is kept only for its own rename; one it passed on for the user is the user's. */
    const body = { format: FORMAT, title: String(title), by, at, steward: by === 'supervisor' ? String(steward || '').slice(0, MAX_STEWARD) : '' };
    fs.mkdirSync(deps.dir(), { recursive: true });
    writeAtomic(fileOf(id, TITLE_SUFFIX), JSON.stringify(body), 0o600);
    known.set(id, body.title);
    return body;
  }

  /*
   * Records `title` as set by `by` (and `steward`), then runs `rename(id, title)`; when that throws, puts the record
   * back as it was and throws the same error. A record that cannot be written stops a rename by the conversation or a
   * supervisor, whose limits rest on it; the user's own rename goes ahead, and the list records it as the user's.
   */
  async function rename(id, title, { by, steward = '' }, doRename) {
    const before = valid(id) ? raw(id) : null;
    let wrote = false;
    try {
      write(id, { title, by, steward });
      wrote = true;
    } catch (e) {
      if (by !== 'user') throw new Error(`the record of who set the title could not be written (${(e && e.message) || e})`);
      say(`recording the title of ${id} failed: ${(e && e.message) || e}`);
    }
    try {
      await doRename(id, title);
    } catch (e) {
      if (wrote) {
        known.delete(id);
        try {
          if (before === null) fs.unlinkSync(fileOf(id, TITLE_SUFFIX));
          else writeAtomic(fileOf(id, TITLE_SUFFIX), before, 0o600);
        } catch (err) { say(`putting back the title record of ${id} failed: ${(err && err.message) || err}`); }
      }
      throw e;
    }
  }

  /* A conversation this extension just started or forked: OpenCode names it, so until then it has the placeholder. */
  function noteCreated(id) {
    if (!valid(id) || raw(id) !== null) return;
    try { write(id, { title: PLACEHOLDER, by: 'extension' }); } catch (e) { say(`recording the title of ${id} failed: ${(e && e.message) || e}`); }
  }

  /* OpenCode's records [{ id, title, parentId }], as read for the list: records what changed (see the top). */
  function noteListed(records) {
    for (const r of Array.isArray(records) ? records : []) {
      if (!r || !valid(r.id) || r.parentId || typeof r.title !== 'string') continue;
      const title = cleanTitle(r.title);
      if (!title || known.get(r.id) === title) continue;
      try {
        const rec = read(r.id);
        if (rec && rec.title === title) { known.set(r.id, title); continue; }
        if (rec && now() - rec.at < SETTLE_MS) continue;
        const by = placeholder(title) || (rec && placeholder(rec.title)) ? 'extension' : 'user';
        write(r.id, { title, by });
        if (rec) say(`title of ${r.id} is now ${q(title)}, recorded as set by ${by === 'user' ? 'the user' : 'OpenCode'}`);
      } catch (e) { say(`recording the title of ${r.id} failed: ${(e && e.message) || e}`); }
    }
  }

  /* Adds `to` to the conversation's suggestions unless it is there already. Returns { added, at }, where `at` is when
     `to` was first suggested. */
  function suggest(id, { from = '', to, why = '' }) {
    if (!valid(id)) throw new Error(`not an OpenCode session id: ${String(id).slice(0, 80)}`);
    const file = fileOf(id, TITLING_SUFFIX);
    let body = {};
    try {
      const v = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (v && typeof v === 'object' && !Array.isArray(v) && v.format === FORMAT) body = v;
    } catch (_) { /* none yet */ }
    const list = (Array.isArray(body.suggested) ? body.suggested : []).filter((s) => s && typeof s === 'object' && typeof s.to === 'string');
    const earlier = list.find((s) => s.key === id && s.to === to);
    if (earlier) return { added: false, at: Number(earlier.at) || 0 };
    const at = now();
    list.push({ key: id, from: String(from), to: String(to), why: String(why), at });
    fs.mkdirSync(deps.dir(), { recursive: true });
    writeAtomic(file, JSON.stringify({ ...body, format: FORMAT, suggested: list.slice(-SUGGESTED_KEPT) }), 0o600);
    return { added: true, at };
  }

  return { read, write, rename, noteCreated, noteListed, suggest };
}

module.exports = {
  createTitleRecords, cleanTitle, checkWidth, checkWords, checkTitle, checkSource, placeholder, stamp,
  TITLE_SUFFIX, TITLING_SUFFIX, BY, MAX_WIDTH, DAY_MS, SETTLE_MS, PLACEHOLDER, STALE,
};

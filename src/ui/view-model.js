// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Turns a conversation's AgentEvents (src/contracts.js), and the records of a saved session, into what the chat page
 * draws. Pure: no vscode, no clock. Events without a time of their own (text, reasoning, permission, retry) take the
 * `now` the caller passes.
 *
 * Items are never removed or reordered: they are appended, or replaced in place by a new object when a change touches
 * them, so changedItems() finds what to post to the page by identity. Item `i<n>` sits at index n-1. reduceAll() and
 * fromRecords() build one list in place for the whole batch, and the state they return holds it; the state passed in
 * keeps its own.
 *
 * The reducer also takes two actions of the panel:
 *   { type: 'ui.model', model }   the model now in use (ModelInfo, or { id, contextWindow } when not in the list)
 *   { type: 'ui.queued', text, images?, selections? }   a message sent while a turn runs (the counts say what went with
 *                     one without text); it leaves the queue when its userMessage arrives
 *
 * A subagent's progress is drawn on the tool card of the call that started it (`child` of that item), or on a card
 * of its own (kind 'subagent') when no such call is known. Only its last CHILD_ENTRIES steps are kept. A question
 * item carries `fields` from formFields(), which the page draws as a form; formContent() turns the filled-in form back
 * into the answer's content. A question from a `question` tool call takes that call's `toolId`, `summary` and, once the
 * call ends, its `doneAt`; the page draws the question in the call's place. A call that starts a subagent carries its
 * `prompt`.
 *
 * What still runs in the background goes to the page in head().background, each with the item it is drawn on:
 * subagents not done yet, and shell commands the agent moved to the background (`background` events).
 *
 * A tool item may also carry `change` (changeOf: the rows of what an edit, write or patch changes, replaced by the whole
 * file's change once a permission request brings it), `todos` (todowrite's list), `file` (the file it reads or
 * writes, which the page links once the extension has found it) and `permissionItem` (the permission request it
 * waits on, while that request is open; the request's `toolItem` names the call back).
 *
 * A message that a supervisor conversation sent for the user starts with a line naming the supervisor by its key
 * (supervisorOf, by src/shared/supervisor-line.js): a Claude Code session id, or `<sourceId>:<sessionId>` for a Codex
 * or OpenCode supervisor. The model reads that line. A user item for such a message carries
 * `supervisor: { sourceId, sessionId, title }`, with the words after the line as its `text`; its entry in the queue
 * carries the same.
 *
 * A message another conversation sent through Agent Plus starts with the whole line that src/shared/message-line.js
 * parses; it is not the user's. Its user item and its entry in the queue carry `sender: { sourceId, sessionId,
 * title }`, with the words after the line as `text`. head().byMessage is true while the latest turn has such a
 * message or a supervisor's notice or hand-off (src/notices.js) and nothing the user typed; the page then plays no
 * chime when the turn ends.
 */
const messageLine = require('../shared/message-line');
const supervisorLine = require('../shared/supervisor-line');
const { isNotice } = require('../notices');

const MAX_SHOWN = 20000;
/* OpenCode's tools that start a subagent. */
const SUBAGENT_CALLS = new Set(['task', 'subagent']);
const CHILD_ENTRIES = 60;
const CHILD_TEXT = 4000;
/* Shown on a turn OpenCode starts by itself: after a background task finishes, or when a background subagent asks for
   permission. */
const UNSOLICITED_NOTE = 'OpenCode started this turn on its own, for a background subagent or command.';
/* The geographies of Bedrock's cross-Region model ids, with the names OpenCode's model list uses. */
const REGIONS = { us: 'US', eu: 'EU', apac: 'APAC', jp: 'JP', au: 'AU', in: 'India', ca: 'Canada', 'us-gov': 'GovCloud', global: 'Global' };
const REGION_PREFIX = /^(us-gov|us|eu|apac|jp|au|in|ca|global)\./;

function initialState() {
  return {
    seq: 0,
    items: [],
    status: 'idle',
    turn: null,
    title: '',
    model: null,
    contextUsed: 0,
    costUsd: 0,
    costKnown: false,
    pending: {},
    diffs: {},
    diffOrder: [],
    queued: [],
    qseq: 0,
    retry: null,
    lastAt: 0,
    compaction: null,
    children: {},
    background: {},
    turnBy: '',
  };
}

/* ---------- a supervisor's messages ---------- */

/* { sourceId, sessionId, key, title, body } when the first line of `text` is the line Claude Code Plus puts before a
   message a supervisor sends for the user, `body` being the words after that line; else null. Conversations saved by
   its older builds say "steward" instead, and a Claude Code supervisor's key is its bare session id. */
function supervisorOf(text) {
  const t = typeof text === 'string' ? text : String(text || '');
  const m = supervisorLine.senderOf(t);
  if (!m) return null;
  return { sourceId: m.sourceId, sessionId: m.sessionId, key: m.key, title: m.title.replace(/\s+/g, ' ').trim().slice(0, 200), body: supervisorLine.bodyOf(t) };
}

/* { sourceId, sessionId, title, body } when the first line of `text` is the whole line Agent Plus puts before a
   message from another conversation, `body` being the words after it; else null. */
function senderOf(text) {
  const m = messageLine.messageFrom(typeof text === 'string' ? text : '');
  return m ? { sourceId: m.sourceId, sessionId: m.sessionId, title: m.title, body: m.body } : null;
}

/* ---------- formatting, shared with the tests ---------- */

function fmtDuration(ms) {
  if (typeof ms !== 'number' || !isFinite(ms) || ms < 0) return '';
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m${String(s % 60).padStart(2, '0')}s`;
  return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}m`;
}

function fmtCost(usd) {
  if (typeof usd !== 'number' || !isFinite(usd)) return '';
  if (usd === 0) return '$0.00';
  return usd < 0.01 ? `$${usd.toFixed(3)}` : `$${usd.toFixed(2)}`;
}

function fmtTokens(n) {
  if (typeof n !== 'number' || !isFinite(n)) return '';
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}k`;
  return String(Math.round(n));
}

/* `amazon-bedrock/us.xai.grok-4.7` -> `grok-4.7 (US)`, `qwen.qwen3-coder-30b-a3b-v1:0` -> `qwen3-coder-30b-a3b`:
   the geography stays, at the end, because the same model under another geography may not be callable from the Region
   OpenCode uses. A vendor prefix has only letters and hyphens, so the dot in `gpt-5.1` stays. */
function shortModel(id) {
  if (!id) return '';
  let s = String(id);
  s = s.slice(s.lastIndexOf('/') + 1);
  const region = REGION_PREFIX.exec(s);
  s = s.replace(REGION_PREFIX, '').replace(/^[a-z][a-z-]*\./, '');
  s = s.replace(/-v\d+(:\d+)?$/, '').replace(/-\d+:\d+$/, '').replace(/:\d+$/, '');
  return region ? `${s} (${REGIONS[region[1]]})` : s;
}

function contextPct(used, window) {
  return window > 0 && typeof used === 'number' ? Math.round((used / window) * 100) : null;
}

/* OpenCode's replay of a saved turn has no times and no usage, so a duration under a second and a context share
   without usage are left out; they would show as 0s and ctx 0%. */
function figuresText(f) {
  const parts = [f.durationMs >= 1000 ? fmtDuration(f.durationMs) : ''];
  if (f.contextUsed > 0 && f.contextPct != null) parts.push(`ctx ${f.contextPct}%`);
  else if (f.contextUsed > 0) parts.push(`ctx ${fmtTokens(f.contextUsed)}`);
  if (f.costUsd != null) parts.push(`cost ${fmtCost(f.costUsd)}`);
  if (f.model) parts.push(f.effort ? `${f.model} ${f.effort}` : f.model);
  return parts.filter(Boolean).join(' · ');
}

function clip(text, max = MAX_SHOWN) {
  const s = String(text == null ? '' : text);
  return s.length > max ? `${s.slice(0, max)}\n… (${s.length - max} more characters)` : s;
}

function oneLine(s, max = 200) {
  const line = String(s).split('\n').find((l) => l.trim()) || '';
  return line.length > max ? `${line.slice(0, max)}…` : line;
}

/* The words after a tool's name on its card: the command, path or pattern it was called with, or the questions of
   OpenCode's question tool. */
function summarizeInput(name, input) {
  if (!input || typeof input !== 'object') return '';
  if (typeof input.command === 'string') return oneLine(input.command);
  if (Array.isArray(input.questions)) {
    const asked = input.questions.map((q) => q && (q.question || q.header)).filter((q) => typeof q === 'string' && q);
    if (asked.length) return oneLine(asked.join(' · '));
  }
  const where = input.path || input.file_path || input.cwd;
  if (typeof input.pattern === 'string') return oneLine(where ? `${input.pattern}  in ${where}` : input.pattern);
  if (typeof where === 'string') {
    if (name === 'read_file' && (input.offset || input.limit)) {
      const from = Number(input.offset) || 1;
      return input.limit ? `${where}:${from}-${from + Number(input.limit) - 1}` : `${where}:${from}-`;
    }
    return oneLine(where);
  }
  const first = Object.values(input).find((v) => typeof v === 'string');
  if (first) return oneLine(first);
  const json = JSON.stringify(input);
  return json === '{}' ? '' : oneLine(json);
}

function inputText(input) {
  try {
    return clip(JSON.stringify(input == null ? {} : input, null, 2));
  } catch (e) {
    return String(input);
  }
}

const ERROR_LABELS = {
  auth: "Couldn't sign in",
  permission: 'Access denied',
  modelNotEnabled: 'Model not enabled',
  throttled: 'Throttled',
  contextTooLong: 'Conversation too long for this model',
  badRequest: 'Request rejected',
  refused: 'Refused',
  unavailable: 'Model unavailable',
  aborted: 'Stopped',
};

function errorText(error) {
  if (!error) return 'The turn failed.';
  if (typeof error === 'string') return error;
  const label = ERROR_LABELS[error.kind];
  const msg = error.message || '';
  return label ? (msg ? `${label}: ${msg}` : label) : msg || 'The turn failed.';
}

/* A turn that OpenCode had not stopped within the wait after Stop, so the extension ended it (opencode/index.js
   watchStop). Its message says what happens next and has no label, since the model is not at fault; the messages
   queued behind it are dropped as for any stop. */
const stuckEnd = (ev) => ev.reason === 'error' && !!ev.error && ev.error.kind === 'stuck';

const END_NOTICES = {
  aborted: ['info', 'Stopped.'],
  maxTokens: ['info', "The reply reached the model's output limit and was cut off."],
  refused: ['error', 'The model declined to answer.'],
  reasoningOnly: ['info', "The model's reply had reasoning but no text."],
  toolUse: ['info', 'The turn ended while the model still wanted to call tools.'],
};

/* ---------- state helpers ---------- */

function timeOf(s, at, now) {
  if (typeof at === 'number' && isFinite(at)) return at;
  if (typeof now === 'number' && isFinite(now)) return now;
  return s.lastAt || 0;
}

let building = null;

/* Runs `fn` on `s` with its items copied once into `building`. The states in between are thrown away, so none is
   ever compared with another, and copying the list for every event would take quadratic time. */
function inBatch(s, fn) {
  const outer = building;
  building = s.items.slice();
  try { return fn({ ...s, items: building }); } finally { building = outer; }
}

function append(s, item) {
  const seq = s.seq + 1;
  const id = `i${seq}`;
  if (s.items === building) {
    building.push({ id, ...item });
    return { s: { ...s, seq }, id };
  }
  return { s: { ...s, seq, items: [...s.items, { id, ...item }] }, id };
}

function indexOf(id) {
  return Number(String(id).slice(1)) - 1;
}

/* The latest item that `ok` accepts, or undefined. */
function lastItem(s, ok) {
  for (let i = s.items.length - 1; i >= 0; i--) if (ok(s.items[i])) return s.items[i];
  return undefined;
}

function replace(s, id, patch) {
  const i = indexOf(id);
  const old = s.items[i];
  if (!old) return s;
  if (s.items === building) {
    building[i] = { ...old, ...patch };
    return s;
  }
  const items = s.items.slice();
  items[i] = { ...old, ...patch };
  return { ...s, items };
}

function statusOf(s) {
  if (Object.keys(s.pending).length) return 'waiting';
  return s.turn ? 'working' : 'idle';
}

function settle(s) {
  return { ...s, status: statusOf(s) };
}

function startTurn(s, id, at, effort) {
  const model = s.model;
  return settle({
    ...s,
    retry: null,
    lastAt: at,
    turn: {
      id: id || `t${s.seq + 1}`,
      startedAt: at,
      effort: typeof effort === 'string' ? effort : '',
      modelId: model ? model.id : '',
      contextWindow: model ? model.contextWindow || 0 : 0,
      tools: {},
      costUsd: 0,
      costKnown: false,
      contextUsed: null,
    },
  });
}

function ensureTurn(s, at) {
  return s.turn ? s : startTurn(s, null, at);
}

/* Text and reasoning deltas extend the last item when it is the same kind in the same turn. */
function addDelta(s, kind, delta, at) {
  if (!delta) return s;
  s = ensureTurn(s, at);
  const last = s.items[s.items.length - 1];
  if (last && last.kind === kind && last.turn === s.turn.id) return replace(s, last.id, { text: last.text + delta });
  return append(s, { kind, turn: s.turn.id, at, text: delta }).s;
}

/* Clears `permissionItem` on the call that asked, if it still names this request. */
function unwait(s, permissionId) {
  const req = s.items[indexOf(permissionId)];
  const callId = req && req.toolItem;
  const call = callId ? s.items[indexOf(callId)] : null;
  return call && call.permissionItem === permissionId ? replace(s, callId, { permissionItem: null }) : s;
}

function rememberDiff(s, requestId, diff) {
  const diffs = { ...s.diffs, [requestId]: diff };
  const diffOrder = [...s.diffOrder, requestId];
  while (diffOrder.length > 20) delete diffs[diffOrder.shift()];
  return { ...s, diffs, diffOrder };
}

function endTurn(s, ev, at) {
  const turn = s.turn;
  for (const toolItemId of Object.values(turn.tools)) {
    const item = s.items[indexOf(toolItemId)];
    if (item && item.state === 'running') s = replace(s, toolItemId, { state: 'aborted', doneAt: at });
  }
  for (const itemId of Object.values(s.pending)) s = replace(unwait(s, itemId), itemId, { decision: 'cancelled' });
  s = { ...s, pending: {} };
  if (ev.reason === 'error') {
    s = append(s, { kind: 'notice', turn: turn.id, at, level: 'error', text: errorText(ev.error) }).s;
  } else if (END_NOTICES[ev.reason]) {
    const [level, text] = END_NOTICES[ev.reason];
    s = append(s, { kind: 'notice', turn: turn.id, at, level, text }).s;
  }
  const used = turn.contextUsed != null ? turn.contextUsed : s.contextUsed;
  const figures = {
    durationMs: Math.max(0, at - turn.startedAt),
    contextUsed: used || 0,
    contextWindow: turn.contextWindow,
    contextPct: contextPct(used, turn.contextWindow),
    turnCostUsd: turn.costKnown ? turn.costUsd : null,
    costUsd: s.costKnown ? s.costUsd : null,
    model: shortModel(turn.modelId),
    modelId: turn.modelId,
    effort: turn.effort || '',
    reason: ev.reason || 'endTurn',
  };
  figures.text = figuresText(figures);
  s = append(s, { kind: 'figures', turn: turn.id, at, ...figures }).s;
  return settle({ ...s, turn: null, retry: null, lastAt: at });
}

function attachmentsOf(list) {
  return (Array.isArray(list) ? list : []).filter((a) => a && typeof a.kind === 'string')
    .map((a) => ({ kind: a.kind, name: String(a.name || a.kind) }));
}

function subagentOf(ev) {
  const a = ev && ev.subagent;
  return a && typeof a.childId === 'string' ? { childId: a.childId, title: String(a.title || '') } : null;
}

/* ---------- subagents ---------- */

function childStep(c, e) {
  let entries = c.entries.slice();
  const last = entries[entries.length - 1];
  if ((e.type === 'text' || e.type === 'reasoning') && e.delta) {
    const kind = e.type;
    if (last && last.kind === kind) entries[entries.length - 1] = { ...last, text: clip(last.text + e.delta, CHILD_TEXT) };
    else entries.push({ kind, text: clip(e.delta, CHILD_TEXT) });
  } else if (e.type === 'toolCall') {
    entries.push({ kind: 'tool', id: e.id, name: e.name || 'tool', summary: summarizeInput(e.name, e.input), state: 'running', result: '' });
  } else if (e.type === 'toolResult') {
    let i = entries.length - 1;
    while (i >= 0 && !(entries[i].kind === 'tool' && entries[i].id === e.id)) i--;
    const patch = { state: e.isError ? 'error' : 'done', result: clip(e.content, CHILD_TEXT) };
    if (i >= 0) entries[i] = { ...entries[i], ...patch };
    else entries.push({ kind: 'tool', id: e.id, name: 'tool', summary: '', ...patch });
  } else {
    return c;
  }
  let dropped = c.dropped;
  if (entries.length > CHILD_ENTRIES) { dropped += entries.length - CHILD_ENTRIES; entries = entries.slice(-CHILD_ENTRIES); }
  const end = entries[entries.length - 1];
  const lastLine = end.kind === 'tool' ? `${end.name}${end.summary ? ` ${end.summary}` : ''}`
    : String(end.text).split('\n').filter((l) => l.trim()).pop() || '';
  return { ...c, entries, dropped, last: oneLine(lastLine, 160) };
}

function toolItemOf(s, toolId) {
  if (!toolId) return null;
  const id = s.turn && s.turn.tools[toolId];
  if (id) return id;
  const found = lastItem(s, (it) => it.kind === 'tool' && it.toolId === toolId);
  return found ? found.id : null;
}

/* `since` is when the subagent was first heard of, `ended` when it first stopped running (0 while it runs). */
function childView(c) {
  return { childId: c.childId, title: c.title, status: c.status, error: c.error, entries: c.entries, dropped: c.dropped, last: c.last,
    since: c.since || 0, ended: c.ended || 0 };
}

function onSubagent(s, ev, at) {
  const childId = typeof ev.childId === 'string' ? ev.childId : '';
  if (!childId) return s;
  const before = s.children[childId] || { childId, title: '', status: 'running', error: '', toolId: '', host: null, entries: [], dropped: 0, last: '', since: at };
  let c = {
    ...before,
    title: typeof ev.title === 'string' && ev.title ? ev.title : before.title,
    status: ['running', 'done', 'stopped', 'failed'].includes(ev.status) ? ev.status : before.status,
    error: typeof ev.error === 'string' ? ev.error : before.error,
  };
  c.ended = c.status === 'running' ? 0 : before.ended || at;
  if (ev.event && typeof ev.event === 'object') c = childStep(c, ev.event);
  if (typeof ev.toolId === 'string' && ev.toolId) c.toolId = ev.toolId;
  let host = c.host;
  const hostItem = host ? s.items[indexOf(host)] : null;
  const toolHost = toolItemOf(s, c.toolId);
  /* A subagent already drawn on a card of its own stays there even once its call is known. */
  if (toolHost && toolHost !== host && (!hostItem || hostItem.kind === 'tool')) {
    if (hostItem) s = replace(s, host, { child: null });
    host = toolHost;
  }
  if (!host) {
    const r = append(s, { kind: 'subagent', turn: s.turn ? s.turn.id : null, at, ...childView(c) });
    s = r.s;
    host = r.id;
  } else {
    const item = s.items[indexOf(host)];
    s = replace(s, host, item && item.kind === 'tool' ? { child: childView(c) } : childView(c));
  }
  c.host = host;
  return { ...s, children: { ...s.children, [childId]: c }, lastAt: at };
}

/* ---------- what an edit changed, a todo list, a file ---------- */

/* A tool row shows at most DIFF_ROWS rows of a change, each line clipped to DIFF_LINE characters; unchanged runs keep
   DIFF_CONTEXT lines on each side of a change. Two texts are compared line by line only up to DIFF_CELLS line pairs
   between their first and last difference; beyond that the old lines are all shown removed and the new ones added. */
const DIFF_ROWS = 160;
const DIFF_LINE = 400;
const DIFF_CONTEXT = 3;
const DIFF_CELLS = 400000;

function textLines(s) {
  const t = String(s == null ? '' : s).replace(/\r\n?/g, '\n');
  if (!t) return [];
  const lines = t.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  return lines;
}

/* Rows { k: ' ' | '-' | '+', t, o?, n? } turning lines `a` into `b`; o and n are 1-based line numbers in each. */
function lineOps(a, b) {
  let p = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) p++;
  let q = 0;
  while (q < a.length - p && q < b.length - p && a[a.length - 1 - q] === b[b.length - 1 - q]) q++;
  const A = a.slice(p, a.length - q);
  const B = b.slice(p, b.length - q);
  const out = [];
  let o = 1;
  let n = 1;
  const same = (t) => out.push({ k: ' ', t, o: o++, n: n++ });
  const del = (t) => out.push({ k: '-', t, o: o++ });
  const add = (t) => out.push({ k: '+', t, n: n++ });
  for (let i = 0; i < p; i++) same(a[i]);
  if (A.length && B.length && A.length * B.length <= DIFF_CELLS) {
    const w = B.length + 1;
    const L = new Uint32Array((A.length + 1) * w);
    for (let i = A.length - 1; i >= 0; i--) {
      for (let j = B.length - 1; j >= 0; j--) L[i * w + j] = A[i] === B[j] ? L[(i + 1) * w + j + 1] + 1 : Math.max(L[(i + 1) * w + j], L[i * w + j + 1]);
    }
    let i = 0;
    let j = 0;
    while (i < A.length && j < B.length) {
      if (A[i] === B[j]) { same(A[i]); i++; j++; } else if (L[(i + 1) * w + j] >= L[i * w + j + 1]) del(A[i++]); else add(B[j++]);
    }
    while (i < A.length) del(A[i++]);
    while (j < B.length) add(B[j++]);
  } else {
    for (const t of A) del(t);
    for (const t of B) add(t);
  }
  for (let i = a.length - q; i < a.length; i++) same(a[i]);
  return out;
}

/* Keeps DIFF_CONTEXT unchanged lines next to each change and puts { k: '~', count } where the rest were. */
function foldUnchanged(rows) {
  const out = [];
  let i = 0;
  while (i < rows.length) {
    if (rows[i].k !== ' ') { out.push(rows[i++]); continue; }
    let j = i;
    while (j < rows.length && rows[j].k === ' ') j++;
    const head = i === 0 ? 0 : DIFF_CONTEXT;
    const tail = j === rows.length ? 0 : DIFF_CONTEXT;
    if (j - i > head + tail + 1) {
      out.push(...rows.slice(i, i + head), { k: '~', count: j - i - head - tail }, ...rows.slice(j - tail, j));
    } else {
      out.push(...rows.slice(i, j));
    }
    i = j;
  }
  return out;
}

/* The rows of a patch: OpenCode's apply_patch text (*** Update File: …) or a unified diff. */
function patchOps(text) {
  const rows = [];
  const files = [];
  const lines = textLines(text);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let m;
    if (/^\*\*\* (Begin|End) Patch/.test(line) || /^(diff --git |index )/.test(line) || line.startsWith('\\')) continue;
    /* A file's two header lines; a removed line that starts with "--" is not one. */
    if (line.startsWith('--- ') && (lines[i + 1] || '').startsWith('+++ ')) continue;
    if ((m = /^\*\*\* (Add|Update|Delete) File: (.+)$/.exec(line))) { files.push(m[2].trim()); rows.push({ k: 'f', t: `${m[1]} ${m[2].trim()}` }); continue; }
    if ((m = /^\*\*\* Move to: (.+)$/.exec(line))) { rows.push({ k: 'f', t: `Move to ${m[1].trim()}` }); continue; }
    if ((m = /^\+\+\+ (?:b\/)?(.+)$/.exec(line)) && (lines[i - 1] || '').startsWith('--- ')) { const f = m[1].trim(); if (f !== '/dev/null') { files.push(f); rows.push({ k: 'f', t: f }); } continue; }
    if (line.startsWith('@@')) { rows.push({ k: '@', t: line }); continue; }
    if (line.startsWith('+')) rows.push({ k: '+', t: line.slice(1) });
    else if (line.startsWith('-')) rows.push({ k: '-', t: line.slice(1) });
    else rows.push({ k: ' ', t: line.startsWith(' ') ? line.slice(1) : line });
  }
  return { rows, path: files[0] || '' };
}

/* { kind, path, rows, added, removed, more } for the page, `more` being the rows past DIFF_ROWS. */
function changeView(kind, path, rows) {
  let added = 0;
  let removed = 0;
  for (const r of rows) { if (r.k === '+') added++; else if (r.k === '-') removed++; }
  const shown = rows.slice(0, DIFF_ROWS).map((r) => (typeof r.t === 'string' && r.t.length > DIFF_LINE ? { ...r, t: `${r.t.slice(0, DIFF_LINE)}…` } : r));
  return { kind, path: String(path || ''), rows: shown, added, removed, more: Math.max(0, rows.length - DIFF_ROWS) };
}

const pick = (o, keys) => { for (const k of keys) if (typeof o[k] === 'string') return o[k]; return undefined; };
const PATH_KEYS = ['filePath', 'file_path', 'filepath', 'path'];

/*
 * The change an edit, write or patch call makes, worked out from its arguments: old and new strings (edit, multiedit),
 * the whole content (a write), or a patch's text. null for any other call.
 */
function changeOf(name, input) {
  if (!input || typeof input !== 'object') return null;
  const where = pick(input, PATH_KEYS) || '';
  const before = pick(input, ['oldString', 'old_string', 'old_str']);
  const after = pick(input, ['newString', 'new_string', 'new_str']);
  if (before !== undefined && after !== undefined) return changeView('edit', where, foldUnchanged(lineOps(textLines(before), textLines(after))).map(({ k, t, count }) => (k === '~' ? { k, count } : { k, t })));
  if (Array.isArray(input.edits) && input.edits.length) {
    const rows = [];
    for (const e of input.edits) {
      if (!e || typeof e !== 'object') continue;
      const o = pick(e, ['oldString', 'old_string', 'old_str']);
      const n = pick(e, ['newString', 'new_string', 'new_str']);
      if (o === undefined || n === undefined) continue;
      if (rows.length) rows.push({ k: '@', t: '' });
      rows.push(...foldUnchanged(lineOps(textLines(o), textLines(n))).map(({ k, t, count }) => (k === '~' ? { k, count } : { k, t })));
    }
    return rows.length ? changeView('edit', where, rows) : null;
  }
  const patch = pick(input, ['patchText', 'patch_text', 'patch']);
  if (patch !== undefined) {
    const p = patchOps(patch);
    return p.rows.length ? changeView('patch', where || p.path, p.rows) : null;
  }
  const content = pick(input, ['content']);
  if (content !== undefined && /write|create/i.test(String(name || ''))) return changeView('write', where, textLines(content).map((t) => ({ k: '+', t })));
  return null;
}

/* A permission request's whole before and after texts, with line numbers and the unchanged runs folded. */
function changeOfTexts(path, before, after) {
  const b = typeof before === 'string' ? before : '';
  return changeView(b ? 'edit' : 'write', path, foldUnchanged(lineOps(textLines(b), textLines(after))));
}

const TODO_STATES = new Set(['pending', 'in_progress', 'completed', 'cancelled']);
/* The list a todowrite call sets: [{ content, status }], or null. */
function todosOf(name, input) {
  if (!/^todo_?write$/i.test(String(name || '')) || !input || !Array.isArray(input.todos)) return null;
  const list = input.todos.filter((t) => t && typeof t.content === 'string' && t.content.trim())
    .slice(0, 100).map((t) => ({ content: oneLine(t.content, 300), status: TODO_STATES.has(t.status) ? t.status : 'pending' }));
  return list.length ? list : null;
}

function todoSummary(todos) {
  const done = todos.filter((t) => t.status === 'completed').length;
  return `${todos.length} item${todos.length === 1 ? '' : 's'}${done ? ` · ${done} done` : ''}`;
}

/* The file a call reads or writes: { path, line? }. */
function fileOf(input, change) {
  const where = input && typeof input === 'object' ? pick(input, PATH_KEYS) : undefined;
  const p = where || (change && change.path) || '';
  if (!p || p.length > 1024 || /[\n\0]/.test(p)) return null;
  const from = input && Number(input.offset);
  return from >= 1 ? { path: p, line: Math.floor(from) } : { path: p };
}

/* ---------- forms ---------- */

function optionsOf(list) {
  return (Array.isArray(list) ? list : []).filter((o) => o && (typeof o.const === 'string' || typeof o.const === 'number'))
    .map((o) => ({ value: String(o.const), label: String(o.title || o.const), description: typeof o.description === 'string' ? o.description : '' }));
}

/*
 * Builds a form's fields from the JSON Schema object an agent's question carries: text, choice (one of), multi (any
 * of), boolean, number and integer. A string property `<key>_custom` next to a choice or multi `<key>` is that
 * field's own-answer box (`otherKey`), the way OpenCode's question tool asks.
 */
function formFields(schema) {
  const props = schema && typeof schema === 'object' && schema.properties && typeof schema.properties === 'object' ? schema.properties : {};
  const required = new Set(Array.isArray(schema && schema.required) ? schema.required : []);
  const fields = [];
  for (const [key, p] of Object.entries(props)) {
    if (!p || typeof p !== 'object') continue;
    const base = {
      key,
      title: String(p.title || key),
      description: typeof p.description === 'string' ? p.description : '',
      required: required.has(key),
    };
    if (p.default !== undefined) base.default = p.default;
    if (p.type === 'array') {
      const items = p.items || {};
      const options = items.anyOf || items.oneOf ? optionsOf(items.anyOf || items.oneOf) : optionsOf((items.enum || []).map((v) => ({ const: v })));
      fields.push({ ...base, type: 'multi', options, minItems: Number(p.minItems) || 0, maxItems: Number(p.maxItems) || 0 });
    } else if (p.type === 'boolean') {
      fields.push({ ...base, type: 'boolean' });
    } else if (p.type === 'number' || p.type === 'integer') {
      const f = { ...base, type: p.type };
      if (typeof p.minimum === 'number') f.minimum = p.minimum;
      if (typeof p.maximum === 'number') f.maximum = p.maximum;
      fields.push(f);
    } else if (Array.isArray(p.oneOf) || Array.isArray(p.anyOf) || Array.isArray(p.enum)) {
      const options = p.enum ? optionsOf(p.enum.map((v, i) => ({ const: v, title: Array.isArray(p.enumNames) ? p.enumNames[i] : v }))) : optionsOf(p.oneOf || p.anyOf);
      fields.push({ ...base, type: 'choice', options });
    } else {
      const f = { ...base, type: 'text' };
      if (typeof p.maxLength === 'number') f.maxLength = p.maxLength;
      if (typeof p.minLength === 'number') f.minLength = p.minLength;
      fields.push(f);
    }
  }
  for (const f of fields) {
    if (f.type !== 'text' || !f.key.endsWith('_custom')) continue;
    const owner = fields.find((g) => g.key === f.key.slice(0, -'_custom'.length) && (g.type === 'choice' || g.type === 'multi'));
    if (owner) { owner.otherKey = f.key; owner.otherLabel = f.description || 'Your own answer'; f.otherOf = owner.key; }
  }
  return fields.filter((f) => !f.otherOf);
}

/*
 * Builds the answer's content from the form values: values[key] is a string, an array of strings (multi) or a
 * boolean, and values[otherKey] is the own-answer text. Returns { content, errors }; each error is a sentence for the
 * user, such as "Count: enter a whole number."
 */
function formContent(fields, values) {
  const v = values && typeof values === 'object' ? values : {};
  const content = {};
  const errors = [];
  for (const f of Array.isArray(fields) ? fields : []) {
    const raw = v[f.key];
    const other = f.otherKey && typeof v[f.otherKey] === 'string' ? v[f.otherKey].trim() : '';
    if (other) content[f.otherKey] = other;
    let answered = !!other;
    if (f.type === 'choice') {
      const pick = typeof raw === 'string' && f.options.some((o) => o.value === raw) ? raw : '';
      if (pick) { content[f.key] = pick; answered = true; }
    } else if (f.type === 'multi') {
      const picks = (Array.isArray(raw) ? raw : []).map(String).filter((x) => f.options.some((o) => o.value === x));
      if (picks.length) { content[f.key] = picks; answered = true; }
      const n = picks.length + (other ? 1 : 0);
      if (f.maxItems && n > f.maxItems) errors.push(`${f.title}: pick at most ${f.maxItems}.`);
      if (f.minItems && n && n < f.minItems) errors.push(`${f.title}: pick at least ${f.minItems}.`);
    } else if (f.type === 'boolean') {
      content[f.key] = raw === true || raw === 'true';
      answered = true;
    } else if (f.type === 'number' || f.type === 'integer') {
      const text = raw == null ? '' : String(raw).trim();
      if (text) {
        const n = Number(text);
        if (!Number.isFinite(n) || (f.type === 'integer' && !Number.isInteger(n))) errors.push(`${f.title}: enter ${f.type === 'integer' ? 'a whole number' : 'a number'}.`);
        else if (typeof f.minimum === 'number' && n < f.minimum) errors.push(`${f.title}: at least ${f.minimum}.`);
        else if (typeof f.maximum === 'number' && n > f.maximum) errors.push(`${f.title}: at most ${f.maximum}.`);
        else { content[f.key] = n; answered = true; }
      }
    } else {
      const text = typeof raw === 'string' ? raw : '';
      if (text.trim()) {
        if (f.maxLength && text.length > f.maxLength) errors.push(`${f.title}: at most ${f.maxLength} characters.`);
        else { content[f.key] = text; answered = true; }
      }
    }
    if (f.required && !answered && !errors.some((e) => e.startsWith(`${f.title}:`))) errors.push(`${f.title}: needs an answer.`);
  }
  return { content, errors };
}

/* ---------- the reducer ---------- */

function reduce(s, ev, now) {
  if (!s) s = initialState();
  if (!ev || typeof ev.type !== 'string') return s;
  const at = timeOf(s, ev.at, now);
  switch (ev.type) {
    case 'turnStart':
      if (s.turn) s = endTurn(s, { reason: 'endTurn' }, at);
      /* turnStart names the model as <provider>/<model>; its context window comes later, with ui.model or usage. */
      if (typeof ev.modelId === 'string' && ev.modelId && (!s.model || s.model.id !== ev.modelId)) {
        s = { ...s, model: { id: ev.modelId, name: ev.modelId, vendor: '', contextWindow: 0 } };
      }
      s = { ...startTurn(s, ev.turnId, at, ev.effort), turnBy: '' };
      /* A turn the agent began itself has no user message to explain the reply that follows. */
      if (ev.unsolicited === true) s = append(s, { kind: 'notice', turn: s.turn.id, at, level: 'info', text: UNSOLICITED_NOTE }).s;
      return s;

    case 'userMessage': {
      /* Text a plugin added for the model to read, not something the user wrote. */
      if (ev.synthetic === true) return s;
      const text = String(ev.text || '');
      let queued = s.queued;
      const qi = queued.findIndex((q) => (q.sent != null ? q.sent : q.text).trim() === text.trim());
      if (qi >= 0) queued = [...queued.slice(0, qi), ...queued.slice(qi + 1)];
      const from = supervisorOf(text);
      const peer = from ? null : senderOf(text);
      const item = { kind: 'user', turn: s.turn ? s.turn.id : null, at, text: from ? from.body : peer ? peer.body : text };
      if (from) item.supervisor = { sourceId: from.sourceId, sessionId: from.sessionId, title: from.title };
      if (peer) item.sender = { sourceId: peer.sourceId, sessionId: peer.sessionId, title: peer.title };
      if (typeof ev.messageId === 'string' && ev.messageId) item.messageId = ev.messageId;
      const shown = attachmentsOf(ev.attachments);
      if (shown.length) item.attachments = shown;
      const turnBy = (peer || (!from && isNotice(text))) && s.turnBy !== 'user' ? 'message' : 'user';
      const r = append({ ...s, queued, lastAt: at, turnBy }, item);
      return r.s;
    }

    case 'text':
      return { ...addDelta(s, 'text', ev.delta, at), retry: null };

    case 'reasoning':
      return { ...addDelta(s, 'reasoning', ev.delta, at), retry: null };

    case 'toolCall': {
      s = ensureTurn(s, at);
      const change = changeOf(ev.name, ev.input);
      const todos = todosOf(ev.name, ev.input);
      const file = fileOf(ev.input, change);
      const prompt = SUBAGENT_CALLS.has(ev.name) && ev.input && typeof ev.input.prompt === 'string' ? clip(ev.input.prompt) : null;
      const r = append(s, {
        kind: 'tool', turn: s.turn.id, at, toolId: ev.id, name: ev.name || 'tool',
        /* A patch names its files only inside its text, whose first line says nothing. */
        summary: todos ? todoSummary(todos) : change && change.kind === 'patch' && change.path ? oneLine(change.path) : summarizeInput(ev.name, ev.input), input: inputText(ev.input),
        state: 'running', result: '', doneAt: null,
        ...(change ? { change } : {}), ...(todos ? { todos } : {}), ...(file ? { file } : {}), ...(prompt != null ? { prompt } : {}),
        ...(subagentOf(ev) ? { subagent: subagentOf(ev) } : {}),
      });
      return { ...r.s, retry: null, lastAt: at, turn: { ...r.s.turn, tools: { ...r.s.turn.tools, [ev.id]: r.id } } };
    }

    case 'toolResult': {
      const patch = {
        state: ev.isError ? 'error' : 'done', result: clip(ev.content), doneAt: at,
        display: ev.display && typeof ev.display === 'object' ? ev.display : null,
      };
      let itemId = s.turn && s.turn.tools[ev.id];
      if (!itemId) {
        const found = lastItem(s, (it) => it.kind === 'tool' && it.toolId === ev.id);
        itemId = found && found.id;
      }
      if (itemId) {
        s = replace(s, itemId, patch);
        const asked = s.items[indexOf(itemId)].questionItem;
        if (asked) s = replace(s, asked, { doneAt: at });
        return { ...s, lastAt: at };
      }
      return append(s, {
        kind: 'tool', turn: s.turn ? s.turn.id : null, at, toolId: ev.id, name: 'tool', summary: '', input: '', ...patch,
      }).s;
    }

    case 'permission': {
      s = ensureTurn(s, at);
      const req = ev.request || {};
      const { diff, ...rest } = req;
      const named = typeof ev.toolId === 'string' && ev.toolId ? toolItemOf(s, ev.toolId) : null;
      const callId = named || (ev.toolId ? null : [...Object.values(s.turn.tools)].reverse().find((id) => { const it = s.items[indexOf(id)]; return it && it.state === 'running' && it.name === req.tool; }));
      const call = callId ? s.items[indexOf(callId)] : null;
      const asking = call && call.state === 'running' ? callId : null;
      const r = append(s, {
        kind: 'permission', turn: s.turn.id, at, requestId: ev.requestId,
        request: { ...rest, hasDiff: !!(diff && typeof diff === 'object') }, decision: null,
        ...(asking ? { toolItem: asking } : {}),
        ...(subagentOf(ev) ? { subagent: subagentOf(ev) } : {}),
      });
      s = { ...r.s, pending: { ...r.s.pending, [ev.requestId]: r.id } };
      if (asking) s = replace(s, asking, { permissionItem: r.id });
      if (diff && typeof diff === 'object') {
        s = rememberDiff(s, ev.requestId, diff);
        /* The call's row shows the whole file's change, with line numbers, in place of what its input alone tells. */
        if (callId && typeof diff.after === 'string') s = replace(s, callId, { change: changeOfTexts(diff.path || req.path, diff.before, diff.after) });
      }
      return settle(s);
    }

    case 'question': {
      s = ensureTurn(s, at);
      const callId = typeof ev.toolId === 'string' && ev.toolId ? toolItemOf(s, ev.toolId) : null;
      const call = callId ? s.items[indexOf(callId)] : null;
      const settled = ev.settled === 'accept' ? 'answered' : ev.settled === 'decline' || ev.settled === 'cancel' ? 'dismissed' : null;
      const answer = settled === 'answered' && ev.answer && typeof ev.answer === 'object' && !Array.isArray(ev.answer) ? { answer: { ...ev.answer } } : {};
      const r = append(s, {
        kind: 'question', turn: s.turn.id, at, requestId: String(ev.requestId || ''), message: String(ev.message || ''),
        fields: formFields(ev.schema), decision: settled, ...answer,
        ...(call ? { toolId: ev.toolId, summary: call.summary || '' } : {}),
        ...(subagentOf(ev) ? { subagent: subagentOf(ev) } : {}),
      });
      s = call ? replace(r.s, callId, { questionItem: r.id }) : r.s;
      if (settled) return s;
      return settle({ ...s, pending: { ...s.pending, [ev.requestId]: r.id } });
    }

    case 'questionSettled': {
      const itemId = s.pending[ev.requestId] ||
        (lastItem(s, (it) => it.kind === 'question' && it.requestId === ev.requestId) || {}).id;
      if (!itemId) return s;
      const pending = { ...s.pending };
      delete pending[ev.requestId];
      return settle({ ...replace(s, itemId, { decision: ev.action === 'accept' ? 'answered' : 'dismissed' }), pending });
    }

    /* The user's answer to a question, kept on its row: OpenCode's events do not carry it, and a page
       drawn again from the state (after a rewind) needs it to show the answer. */
    case 'ui.questionAnswer': {
      const it = lastItem(s, (x) => x.kind === 'question' && x.requestId === String(ev.requestId || ''));
      if (!it || !ev.content || typeof ev.content !== 'object') return s;
      return replace(s, it.id, { answer: { ...ev.content } });
    }

    case 'compaction': {
      const status = ['running', 'completed', 'failed', 'cancelled'].includes(ev.status) ? ev.status : '';
      if (!status) return s;
      const open = s.compaction && s.items[indexOf(s.compaction)];
      const patch = { status, at, summary: typeof ev.summary === 'string' ? clip(ev.summary) : '', error: typeof ev.error === 'string' ? ev.error : '' };
      if (open && open.status === 'running') {
        s = replace(s, s.compaction, status === 'running' ? {} : patch);
      } else {
        const r = append(s, { kind: 'compaction', turn: s.turn ? s.turn.id : null, ...patch });
        s = { ...r.s, compaction: r.id };
      }
      return { ...s, compaction: status === 'running' ? s.compaction : null, lastAt: at };
    }

    case 'subagent':
      return onSubagent(s, ev, at);

    case 'background': {
      const id = typeof ev.id === 'string' ? ev.id : '';
      if (!id || (ev.status !== 'running' && ev.status !== 'done')) return s;
      const before = s.background[id];
      const background = { ...s.background, [id]: { id, kind: ev.kind === 'shell' ? 'shell' : 'other', title: String(ev.title || ''), status: ev.status,
        since: before ? before.since : at, pid: Number(ev.pid) || 0 } };
      const keys = Object.keys(background);
      if (keys.length > 50) for (const k of keys.slice(0, keys.length - 50)) if (background[k].status !== 'running') delete background[k];
      return { ...s, background };
    }

    case 'permissionSettled': {
      const itemId = s.pending[ev.requestId] ||
        (lastItem(s, (it) => it.kind === 'permission' && it.requestId === ev.requestId) || {}).id;
      if (!itemId) return s;
      const pending = { ...s.pending };
      delete pending[ev.requestId];
      return settle({ ...replace(unwait(s, itemId), itemId, { decision: ev.decision }), pending });
    }

    case 'usage': {
      const cost = typeof ev.costUsd === 'number' && isFinite(ev.costUsd) ? ev.costUsd : null;
      const used = typeof ev.contextUsed === 'number' ? ev.contextUsed : s.contextUsed;
      /* A usage event may carry the context window; it fills in the model's window until the model list has one. */
      const win = typeof ev.contextWindow === 'number' && isFinite(ev.contextWindow) && ev.contextWindow > 0 ? ev.contextWindow : 0;
      s = { ...s, contextUsed: used, retry: null };
      if (win && s.model && !s.model.contextWindow && (!s.turn || !s.turn.modelId || s.turn.modelId === s.model.id)) s = { ...s, model: { ...s.model, contextWindow: win } };
      if (cost != null) s = { ...s, costUsd: s.costUsd + cost, costKnown: true };
      if (s.turn) {
        s = {
          ...s,
          turn: {
            ...s.turn,
            contextWindow: win || s.turn.contextWindow,
            contextUsed: used,
            costUsd: s.turn.costUsd + (cost || 0),
            costKnown: s.turn.costKnown || cost != null,
          },
        };
      }
      return s;
    }

    case 'retry':
      /* Attempt 0 means the retry has started. */
      if (!(ev.attempt > 0)) return { ...s, retry: null };
      return {
        ...s,
        retry: {
          attempt: ev.attempt || 1,
          waitMs: typeof ev.waitMs === 'number' ? ev.waitMs : 0,
          error: errorText(ev.error),
          at,
        },
      };

    case 'turnEnd':
      if ((ev.reason === 'aborted' || stuckEnd(ev)) && s.queued.length) s = { ...s, queued: [] };
      if (!s.turn) {
        if (ev.reason !== 'error') return s;
        return append(s, { kind: 'notice', turn: null, at, level: 'error', text: errorText(ev.error) }).s;
      }
      return endTurn(s, ev, at);

    case 'title':
      return { ...s, title: String(ev.title || '') };

    case 'ui.model': {
      const m = ev.model;
      if (!m || !m.id) return s;
      const model = { id: m.id, name: m.name || '', vendor: m.vendor || '', contextWindow: m.contextWindow || 0 };
      /* A running turn on this model gets its context window too, which OpenCode learns from the model's first call. */
      const turn = s.turn && (s.turn.modelId === m.id || !s.turn.modelId)
        ? { ...s.turn, modelId: m.id, contextWindow: model.contextWindow || s.turn.contextWindow } : s.turn;
      return { ...s, model, turn };
    }

    case 'ui.queued': {
      const text = String(ev.text || '');
      const images = Math.max(0, Math.floor(Number(ev.images) || 0));
      const selections = Math.max(0, Math.floor(Number(ev.selections) || 0));
      if (!text.trim() && !images && !selections) return s;
      const qseq = s.qseq + 1;
      const from = supervisorOf(text);
      const peer = from ? null : senderOf(text);
      /* `sent` keeps the whole text, to match the userMessage that brings it back. */
      const q = from ? { id: `q${qseq}`, text: from.body, sent: text, supervisor: { sourceId: from.sourceId, sessionId: from.sessionId, title: from.title }, at }
        : peer ? { id: `q${qseq}`, text: peer.body, sent: text, sender: { sourceId: peer.sourceId, sessionId: peer.sessionId, title: peer.title }, at }
          : { id: `q${qseq}`, text, at };
      if (images) q.images = images;
      if (selections) q.selections = selections;
      return { ...s, qseq, queued: [...s.queued, q] };
    }

    default:
      return s;
  }
}

function reduceAll(events, state, now) {
  return inBatch(state || initialState(), (s) => {
    for (const ev of events) s = reduce(s, ev, now);
    return s;
  });
}

/* ---------- a saved session ---------- */

function partsText(parts) {
  if (!Array.isArray(parts)) return String(parts == null ? '' : parts);
  return parts.map((p) => (p.type === 'text' ? p.text : p.type === 'image' ? '[image]' : '')).join('\n');
}

/*
 * Rebuilds the view from a conversation's history records (contracts.js SessionRecord), as if its events had just happened.
 * A user message with text starts a turn; tool results also come in user messages, and those stay in the turn
 * before. Restored turns end at their last message or usage record. `modelInfo(providerId, modelId)` may give the
 * context window for the ctx figures.
 */
function fromRecords(records, opts = {}) {
  const lookup = typeof opts.modelInfo === 'function' ? opts.modelInfo : () => null;
  const setModel = (s, providerId, modelId) => {
    if (!modelId) return s;
    const info = lookup(providerId, modelId) || { id: modelId, contextWindow: 0 };
    return reduce(s, { type: 'ui.model', model: info });
  };
  return inBatch(initialState(), (s) => replay(s, records, setModel));
}

function replay(s, records, setModel) {
  let lastAt = 0;
  let n = 0;
  for (const r of Array.isArray(records) ? records : []) {
    if (!r || typeof r !== 'object') continue;
    const at = typeof r.at === 'number' ? r.at : r.kind === 'meta' ? r.createdAt : lastAt;
    switch (r.kind) {
      case 'meta':
        s = setModel(s, r.providerId, r.modelId);
        if (r.title) s = reduce(s, { type: 'title', title: r.title });
        break;
      case 'model':
        s = setModel(s, r.providerId, r.modelId);
        break;
      case 'title':
        s = reduce(s, { type: 'title', title: r.title });
        break;
      case 'usage': {
        const used = (r.input || 0) + (r.output || 0) + (r.cacheRead || 0) + (r.cacheWrite || 0);
        s = reduce(s, { type: 'usage', input: r.input, output: r.output, contextUsed: used, costUsd: r.costUsd }, at);
        break;
      }
      case 'message': {
        const msg = r.message || {};
        const blocks = Array.isArray(msg.content) ? msg.content : [];
        if (msg.role === 'user') {
          for (const b of blocks) {
            if (b.type === 'toolResult') {
              s = reduce(s, { type: 'toolResult', id: b.toolUseId, content: partsText(b.content), isError: !!b.isError, at });
            }
          }
          const words = blocks.filter((b) => b.type === 'text').map((b) => b.text).join('\n');
          const images = blocks.filter((b) => b.type === 'image').length;
          if (words || images) {
            if (s.turn) s = reduce(s, { type: 'turnEnd', turnId: s.turn.id, reason: 'endTurn', at: lastAt });
            s = reduce(s, { type: 'turnStart', turnId: `h${++n}`, at });
            const note = images ? `[${images} image${images > 1 ? 's' : ''}]` : '';
            s = reduce(s, { type: 'userMessage', text: [words, note].filter(Boolean).join('\n'), at });
          }
        } else if (msg.role === 'assistant') {
          for (const b of blocks) {
            if (b.type === 'reasoning') s = reduce(s, { type: 'reasoning', delta: b.text || '' }, at);
            else if (b.type === 'text') s = reduce(s, { type: 'text', delta: b.text || '' }, at);
            else if (b.type === 'toolUse') s = reduce(s, { type: 'toolCall', id: b.id, name: b.name, input: b.input, at });
          }
        }
        break;
      }
      default:
        break;
    }
    if ((r.kind === 'message' || r.kind === 'usage') && at > lastAt) lastAt = at;
  }
  if (s.turn) s = reduce(s, { type: 'turnEnd', turnId: s.turn.id, reason: 'endTurn', at: lastAt });
  return s;
}

/* ---------- what the page gets ---------- */

/* Oldest first, each with the item it is drawn on. */
function backgroundOf(s) {
  const out = [];
  for (const c of Object.values(s.children)) {
    if (c.status === 'running') out.push({ kind: 'subagent', id: c.childId, title: c.title || 'Subagent', since: c.since || 0, detail: c.last || '', itemId: c.host || '' });
  }
  for (const b of Object.values(s.background)) {
    if (b.status === 'running') out.push({ kind: 'shell', id: b.id, title: b.title || 'command', since: b.since || 0, detail: b.pid ? `process ${b.pid}` : '', itemId: toolItemOf(s, b.id) || '' });
  }
  return out.sort((a, b) => a.since - b.since);
}

function head(s) {
  const window = s.model ? s.model.contextWindow || 0 : 0;
  return {
    status: s.status,
    title: s.title,
    model: s.model ? { id: s.model.id, name: s.model.name, short: shortModel(s.model.id) } : null,
    contextUsed: s.contextUsed,
    contextWindow: window,
    contextPct: s.contextUsed > 0 ? contextPct(s.contextUsed, window) : null,
    contextText: s.contextUsed ? `${fmtTokens(s.contextUsed)}${window ? ` of ${fmtTokens(window)}` : ''} tokens` : '',
    costUsd: s.costKnown ? s.costUsd : null,
    costText: s.costKnown ? fmtCost(s.costUsd) : '',
    queued: s.queued,
    retry: s.retry,
    turnStartedAt: s.turn ? s.turn.startedAt : null,
    pending: Object.keys(s.pending).length,
    background: backgroundOf(s),
    waitingFor: Object.keys(s.pending).some((k) => (s.items[indexOf(s.pending[k])] || {}).kind === 'question') ? 'question' : 'permission',
    byMessage: s.turnBy === 'message',
  };
}

function toView(s) {
  return { items: s.items, head: head(s) };
}

/* Items of `next` that are new or differ from `prev`, in display order. */
function changedItems(prev, next) {
  const before = prev ? prev.items : [];
  const out = [];
  for (let i = 0; i < next.items.length; i++) if (before[i] !== next.items[i]) out.push(next.items[i]);
  return out;
}

module.exports = {
  initialState,
  reduce,
  reduceAll,
  fromRecords,
  head,
  toView,
  changedItems,
  statusOf,
  fmtDuration,
  fmtCost,
  fmtTokens,
  shortModel,
  figuresText,
  summarizeInput,
  errorText,
  formFields,
  formContent,
  changeOf,
  changeOfTexts,
  lineOps,
  todosOf,
  fileOf,
  supervisorOf,
  senderOf,
};

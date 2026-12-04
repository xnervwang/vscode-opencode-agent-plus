// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.
// Source: vscode-agent-plus src/message-line.js; sync-shared.js copies it, so edit it there.

'use strict';
/*
 * The first line of a message one conversation sends another through Agent Plus (docs/protocol.md, "Messages between
 * conversations"):
 *
 *   Message from "<title>" (<sourceId>:<sessionId>), not from the user:
 *
 * Agent Plus puts it before the text it delivers, and each feature extension uses parse() to tell such a message from
 * one the user typed: for its page, for the hint to the model, and for lastUserAt. Only the whole line counts; a
 * message the user typed may well begin "Message from". shared/plugin/hooks/messaging.py keeps the same rules for the
 * plugins' Python, and the tests hold the two to one set of examples. Both count characters as code points and use no
 * regular expression class for white space, whose members differ between JavaScript and Python.
 */

const PREFIX = 'Message from "';
const MIDDLE = '" (';
const SUFFIX = '), not from the user:';
const MAX_TITLE = 200;
const MAX_ID = 200;
/* The source ids Agent Plus can name in the line. */
const SOURCE = /^[A-Za-z0-9._-]{1,64}$/;
/* The marks the extensions draw with a title (src/title-marks.js), each with an optional variation selector. */
const MARKS = /(?:\u{1F451}|\u{1F6CE}|\u{1F4E9}|\u2709|\u23F3)[\uFE0E\uFE0F]?/gu;

const points = (s) => Array.from(s);
/* A control character, or one of the line and paragraph separators. */
const breaks = (c) => { const n = c.codePointAt(0); return n < 0x20 || n === 0x7f || n === 0x85 || n === 0x2028 || n === 0x2029; };
const trimSpaces = (s) => s.replace(/^ +| +$/g, '');

/* A session id the line can carry: 1 to MAX_ID code points, no control character, no space at either end. */
function usableSession(id) {
  if (typeof id !== 'string' || !id) return false;
  const p = points(id);
  return p.length <= MAX_ID && !p.some(breaks) && id[0] !== ' ' && id[id.length - 1] !== ' ';
}

/*
 * `title` as the line carries it: marks taken out, control characters and line breaks made spaces, '"' made "'", runs
 * of spaces made one, the ends trimmed, cut to MAX_TITLE code points. An empty result gives `sessionId` instead.
 */
function cleanTitle(title, sessionId = '') {
  let s = String(title == null ? '' : title).replace(MARKS, ' ');
  s = points(s).map((c) => (breaks(c) ? ' ' : c === '"' ? "'" : c)).join('');
  s = trimSpaces(s.replace(/ {2,}/g, ' '));
  s = trimSpaces(points(s).slice(0, MAX_TITLE).join(''));
  return s || String(sessionId || '');
}

/* The first line for a message from conversation (sourceId, sessionId) titled `title`; '' when either id cannot be
   named in it. */
function firstLine({ title, sourceId, sessionId } = {}) {
  if (typeof sourceId !== 'string' || !SOURCE.test(sourceId) || !usableSession(sessionId)) return '';
  return `${PREFIX}${cleanTitle(title, sessionId)}${MIDDLE}${sourceId}:${sessionId}${SUFFIX}`;
}

/* `text` with the first line before it, or '' when there is no first line to give. */
function compose({ title, sourceId, sessionId, text }) {
  const line = firstLine({ title, sourceId, sessionId });
  return line ? `${line}\n${String(text == null ? '' : text)}` : '';
}

/*
 * { title, sourceId, sessionId, key } when `line` is a first line in full, else null. One carriage return at its end
 * is let through, for text whose lines end in CR LF.
 */
function parse(line) {
  if (typeof line !== 'string') return null;
  const s = line.endsWith('\r') ? line.slice(0, -1) : line;
  if (!s.startsWith(PREFIX) || !s.endsWith(SUFFIX)) return null;
  const inner = s.slice(PREFIX.length, s.length - SUFFIX.length);
  const cut = inner.indexOf(MIDDLE);
  if (cut < 0) return null;
  const title = inner.slice(0, cut), rest = inner.slice(cut + MIDDLE.length);
  const colon = rest.indexOf(':');
  if (colon < 0) return null;
  const sourceId = rest.slice(0, colon), sessionId = rest.slice(colon + 1);
  const t = points(title);
  if (t.length > MAX_TITLE || t.some((c) => breaks(c) || c === '"')) return null;
  if (!SOURCE.test(sourceId) || !usableSession(sessionId)) return null;
  return { title, sourceId, sessionId, key: `${sourceId}:${sessionId}` };
}

/* The parse() of the first line of `text` with `body`, the rest after that line, or null. */
function messageFrom(text) {
  if (typeof text !== 'string') return null;
  const end = text.indexOf('\n');
  const got = parse(end < 0 ? text : text.slice(0, end));
  return got ? Object.assign(got, { body: end < 0 ? '' : text.slice(end + 1) }) : null;
}

/* Whether `text` is a message another conversation sent, by its first line. */
const isMessage = (text) => messageFrom(text) !== null;

/* The parse() of every line of `text` that is a first line, for text that may hold several messages. */
function messagesIn(text) {
  return typeof text === 'string' ? text.split('\n').map(parse).filter(Boolean) : [];
}

module.exports = { PREFIX, MIDDLE, SUFFIX, MAX_TITLE, MAX_ID, cleanTitle, firstLine, compose, parse, messageFrom, isMessage, messagesIn };

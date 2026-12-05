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
 * one the user typed. Only the whole line counts; a user's own message may well begin "Message from".
 * shared/plugin/hooks/messaging.py keeps the same rules in Python, and the tests check the two against one set of
 * examples. Both count code points and avoid regular expression classes for white space, whose members differ between
 * JavaScript and Python.
 */

const PREFIX = 'Message from "';
const MIDDLE = '" (';
const SUFFIX = '), not from the user:';
const MAX_TITLE = 200;
const MAX_ID = 200;
const SOURCE = /^[A-Za-z0-9._-]{1,64}$/;
/* The marks of src/title-marks.js, each with an optional variation selector. */
const MARKS = /(?:\u{1F451}|\u{1F6CE}|\u{1F4E9}|\u2709|\u23F3)[\uFE0E\uFE0F]?/gu;

const points = (s) => Array.from(s);
/* A control character, or one of the line and paragraph separators. */
const breaks = (c) => { const n = c.codePointAt(0); return n < 0x20 || n === 0x7f || n === 0x85 || n === 0x2028 || n === 0x2029; };
const trimSpaces = (s) => s.replace(/^ +| +$/g, '');

function usableSession(id) {
  if (typeof id !== 'string' || !id) return false;
  const p = points(id);
  return p.length <= MAX_ID && !p.some(breaks) && id[0] !== ' ' && id[id.length - 1] !== ' ';
}

/* Breaks as spaces and " as ', so that the text fits between the quotes of the first line. */
const plain = (s) => points(s).map((c) => (breaks(c) ? ' ' : c === '"' ? "'" : c)).join('');

function cleanTitle(title, sessionId = '') {
  let s = plain(String(title == null ? '' : title).replace(MARKS, ' '));
  s = trimSpaces(s.replace(/ {2,}/g, ' '));
  s = trimSpaces(points(s).slice(0, MAX_TITLE).join(''));
  return s || trimSpaces(points(plain(String(sessionId || ''))).slice(0, MAX_TITLE).join(''));
}

/* The first line for a message from conversation (sourceId, sessionId) titled `title`; '' when either id does not fit
   in it. */
function firstLine({ title, sourceId, sessionId } = {}) {
  if (typeof sourceId !== 'string' || !SOURCE.test(sourceId) || !usableSession(sessionId)) return '';
  return `${PREFIX}${cleanTitle(title, sessionId)}${MIDDLE}${sourceId}:${sessionId}${SUFFIX}`;
}

function compose({ title, sourceId, sessionId, text }) {
  const line = firstLine({ title, sourceId, sessionId });
  return line ? `${line}\n${String(text == null ? '' : text)}` : '';
}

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

function messageFrom(text) {
  if (typeof text !== 'string') return null;
  const end = text.indexOf('\n');
  const got = parse(end < 0 ? text : text.slice(0, end));
  return got ? Object.assign(got, { body: end < 0 ? '' : text.slice(end + 1) }) : null;
}

const isMessage = (text) => messageFrom(text) !== null;

function messagesIn(text) {
  return typeof text === 'string' ? text.split('\n').map(parse).filter(Boolean) : [];
}

module.exports = { PREFIX, MIDDLE, SUFFIX, MAX_TITLE, MAX_ID, cleanTitle, firstLine, compose, parse, messageFrom, isMessage, messagesIn };

// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.
// Source: vscode-agent-plus src/supervisor-line.js; sync-shared.js copies it, so edit it there.

'use strict';
/*
 * The first line of a message a supervisor sends for the user (docs/protocol.md, "The supervisor's first line"):
 *
 *   Sent by the supervisor "<title>" (<key>) for the user:
 *
 * <key> is the supervisor's key: a Claude Code session id, a UUID in lower case, or `<sourceId>:<sessionId>` for another
 * agent's conversation. Claude Code Plus puts the line before each message a supervisor passes on, and each feature
 * extension reads it to tell such a message from one the user typed.
 *
 * Earlier builds wrote "steward" for "supervisor", and a line with either word is read. Letters outside the title and the
 * key match in any case, a UUID is read in lower case, and in `<sourceId>:<sessionId>` the source id must be in lower
 * case while the session id keeps its case. `claude-code:<sessionId>` names a Claude Code conversation too and reads as
 * its bare session id. shared/plugin/hooks/supervisor_line.py keeps the same rules for the plugins' Python, and the tests
 * hold the two to one set of examples: characters are counted as code points, only A to Z change case, and no regular
 * expression class for white space is used, since its members differ between JavaScript and Python. This file depends
 * on no other.
 */

const HEAD = 'Sent by the supervisor ';
const TAIL = ' for the user:';
/* The words earlier builds and this one write after "Sent by the". */
const WORDS = ['supervisor', 'steward'];
const MAX_TITLE = 200;
const CLAUDE = 'claude-code';
const UUID = /^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}$/;
const KEY = /^([a-z0-9][a-z0-9-]{0,63}):([A-Za-z0-9][A-Za-z0-9_-]{0,199})$/;
/* The marks the extensions draw with a title, each with an optional variation selector (as in src/message-line.js). */
const MARKS = /(?:\u{1F451}|\u{1F6CE}|\u{1F4E9}|\u2709|\u23F3)[\uFE0E\uFE0F]?/gu;
/* What senderOf() skips before the first line. */
const LEADING = ' \t\n\r\u000b\u000c';

const points = (s) => Array.from(s);
/* A control character, or one of the line and paragraph separators. */
const breaks = (c) => { const n = c.codePointAt(0); return n < 0x20 || n === 0x7f || n === 0x85 || n === 0x2028 || n === 0x2029; };
const trimSpaces = (s) => s.replace(/^ +| +$/g, '');
/* `s` with A to Z in lower case and every other character as it is. */
const fold = (s) => s.replace(/[A-Z]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 32));

/*
 * `title` as the line carries it, by the rules of cleanTitle in src/message-line.js: marks taken out, control characters
 * and line breaks made spaces, '"' made "'", runs of spaces made one, the ends trimmed, cut to MAX_TITLE code points.
 */
function cleanTitle(title) {
  let s = (typeof title === 'string' ? title : '').replace(MARKS, ' ');
  s = points(s).map((c) => (breaks(c) ? ' ' : c === '"' ? "'" : c)).join('');
  s = trimSpaces(s.replace(/ {2,}/g, ' '));
  return trimSpaces(points(s).slice(0, MAX_TITLE).join(''));
}

/* `key` as the line names a supervisor: a UUID in lower case, `<sourceId>:<sessionId>` as it is, and '' for anything
   else. */
function keyOf(key) {
  if (typeof key !== 'string') return '';
  if (UUID.test(key)) return key.toLowerCase();
  const m = KEY.exec(key);
  if (!m) return '';
  if (m[1] === CLAUDE) return UUID.test(m[2]) ? m[2].toLowerCase() : '';
  return key;
}

/* [sourceId, sessionId] of a key that keyOf() gives. */
const partsOf = (key) => {
  const i = key.indexOf(':');
  return i < 0 ? [CLAUDE, key] : [key.slice(0, i), key.slice(i + 1)];
};

/* The line for a message from supervisor `key` titled `title`; the title is left out when it is empty once cleaned or
   is the key itself. '' when `key` is not a key. */
function firstLine({ title, key } = {}) {
  const k = keyOf(key);
  if (!k) return '';
  const t = cleanTitle(title);
  return `${HEAD}${t && t !== k ? `"${t}" ` : ''}(${k})${TAIL}`;
}

/*
 * { key, title, sourceId, sessionId } when `line` is the whole first line, else null. White space (spaces and tabs) at
 * its end is let through, and then one carriage return.
 */
function parse(line) {
  if (typeof line !== 'string') return null;
  let s = line.endsWith('\r') ? line.slice(0, -1) : line;
  s = s.replace(/[ \t]+$/, '');
  const low = fold(s);
  const word = WORDS.find((w) => low.startsWith(`sent by the ${w} `));
  const tail = ')' + fold(TAIL);
  if (word === undefined || !low.endsWith(tail)) return null;
  const start = `sent by the ${word} `.length;
  if (s.length < start + tail.length) return null;
  const inner = s.slice(start, s.length - tail.length);
  const cut = inner.lastIndexOf('(');
  if (cut < 0) return null;
  const before = inner.slice(0, cut), key = keyOf(inner.slice(cut + 1));
  let title;
  if (before === '') title = '';
  else if (before.length >= 3 && before.startsWith('"') && before.endsWith('" ')) title = before.slice(1, -2);
  else return null;
  if (!key) return null;
  const [sourceId, sessionId] = partsOf(key);
  return { key, title, sourceId, sessionId };
}

/* [the first line of `text` after the white space it starts with, the rest after that line], or null. */
function first(text) {
  if (typeof text !== 'string') return null;
  let i = 0;
  while (i < text.length && LEADING.includes(text[i])) i++;
  const s = text.slice(i), end = s.indexOf('\n');
  return end < 0 ? [s, ''] : [s.slice(0, end), s.slice(end + 1)];
}

/* parse() of the first line of `text` after the white space it starts with, or null. */
function senderOf(text) {
  const got = first(text);
  return got ? parse(got[0]) : null;
}

/* `text` after its first line when that line is a supervisor's first line ('' when nothing follows it), and `text`
   itself when it is not. */
function bodyOf(text) {
  if (typeof text !== 'string') return '';
  const got = first(text);
  return got && parse(got[0]) ? got[1] : text;
}

module.exports = { HEAD, TAIL, MAX_TITLE, cleanTitle, keyOf, firstLine, parse, senderOf, bodyOf };

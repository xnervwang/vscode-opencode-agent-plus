// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * What comes into a conversation as a message without being words the user typed (Agent Plus docs/protocol.md,
 * "Notices and hand-offs" and "Messages between conversations"): a notice an extension sends a supervisor, a hand-off
 * a conversation passes to its supervisor, and a message another conversation sent through Agent Plus. Such a message
 * leaves lastUserAt alone, and a turn it starts with nothing from the user ends with lastTurnByUser false.
 *
 * A message a supervisor sent for the user, under its own first line (src/shared/supervisor-line.js), is the user's.
 */
const { isMessage } = require('./shared/message-line');

/* How a notice or a hand-off begins; earlier builds wrote "Steward notice from ". */
const NOTICE_HEADS = Object.freeze(['Supervisor notice from ', 'Steward notice from ', 'Handoff from ']);

/* Whether `text`, after the white space it starts with, begins as a notice or a hand-off does. */
function isNotice(text) {
  const t = typeof text === 'string' ? text.replace(/^\s+/, '') : '';
  return NOTICE_HEADS.some((h) => t.startsWith(h));
}

/* Whether `text` came in as a message but is not the user's: a notice, a hand-off, or another conversation's message. */
const notTyped = (text) => isNotice(text) || isMessage(typeof text === 'string' ? text : '');

module.exports = { NOTICE_HEADS, isNotice, notTyped };

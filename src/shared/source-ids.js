// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.
// Source: vscode-agent-plus src/source-ids.js; sync-shared.js copies it, so edit it there.

'use strict';
/*
 * OpenCode's two source ids (docs/protocol.md, Source ids). OpenCode Agent Plus registered its conversations as
 * 'opencode-plus', the extension's earlier name, and moves to 'opencode', the agent's name, as 'claude-code' and 'codex'
 * are, once every extension that reads source ids on this machine declares in its package.json that it reads the new
 * one. It then writes source-ids.json in the shared folder, which only ever moves to the new id. The two name one
 * source for every reader, and keep doing so: plans, title records and transcripts written before still name the old
 * one.
 *
 * canonical() gives either id as the one the file names, so that what the session list keeps for a conversation is
 * found under either id and is written under the one in use. The registry (src/sources.js) finds a source under either
 * id. shared/plugin/hooks/source_ids.py keeps the same rules for the shared Python. OpenCode Agent Plus ships a copy of
 * this file and writes the file with record().
 *
 * No editor API here: the tests load this file directly.
 */
const fs = require('fs');
const path = require('path');
const { sharedHome } = require('./files');

const OPENCODE = 'opencode';
const OPENCODE_EARLIER = 'opencode-plus';
const OPENCODE_IDS = [OPENCODE, OPENCODE_EARLIER];
const FILE = 'source-ids.json';
const FORMAT = 1;
/* What an extension's package.json gives as `agentPlus.sourceIds` when it reads both of OpenCode's ids as one source.
   OpenCode Agent Plus moves to the new id only when every reader installed beside it gives at least this. */
const READS_BOTH = 2;

let read = { sig: null, id: OPENCODE_EARLIER, file: '' };

/** The id OpenCode's conversations are written with now: OPENCODE once source-ids.json says so, else the earlier one. */
function opencodeId() {
  const file = path.join(sharedHome(), FILE);
  let sig = '';
  try { const st = fs.statSync(file); sig = `${st.ino}:${st.size}:${st.mtimeMs}`; } catch (_) { return OPENCODE_EARLIER; }
  if (sig !== read.sig || file !== read.file) {
    let id = OPENCODE_EARLIER;
    try {
      const d = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (d && d.format === FORMAT && OPENCODE_IDS.includes(d.opencode)) id = d.opencode;
    } catch (_) { /* unreadable: the earlier id */ }
    read = { sig, id, file };
  }
  return read.id;
}

const isOpencode = (id) => OPENCODE_IDS.includes(id);
/** `id`, with either of OpenCode's ids given as the one in use. */
const canonical = (id) => (isOpencode(id) ? opencodeId() : id);
/** Whether `a` and `b` name one source. */
const same = (a, b) => a === b || (isOpencode(a) && isOpencode(b));

/** The record written when OpenCode Agent Plus moves to the new id. */
const record = (at) => ({ format: FORMAT, opencode: OPENCODE, at });

/** Whether a reader's package.json `agentPlus` object says it reads both of OpenCode's ids as one source. */
const readsBoth = (agentPlus) => !!agentPlus && typeof agentPlus === 'object' && Number.isInteger(agentPlus.sourceIds) && agentPlus.sourceIds >= READS_BOTH;

module.exports = { OPENCODE, OPENCODE_EARLIER, OPENCODE_IDS, FILE, FORMAT, READS_BOTH, opencodeId, isOpencode, canonical, same, record, readsBoth };

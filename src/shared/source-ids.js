// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.
// Source: vscode-agent-plus src/source-ids.js; sync-shared.js copies it, so edit it there.

'use strict';
/*
 * The core follows Agent Plus's docs/protocol.md, section "Source ids", for OpenCode's two source ids.
 * OpenCode Agent Plus registered conversations under 'opencode-plus', the extension's earlier name.
 * 'opencode' is the agent's name, like 'claude-code' and 'codex'.
 *
 * OpenCode Agent Plus registers as 'opencode' when Agent Plus declares agentPlus.sourceIds of at least READS_BOTH in
 * its package.json and each of Claude Code Plus and Codex Plus installed in OpenCode Agent Plus's extension host does
 * the same. When it registers as 'opencode', it writes source-ids.json in the shared folder. 'opencode' is the only id
 * written to that file. OpenCode Agent Plus ships a copy of this module and builds the file's contents with record().
 *
 * Older plans, title records and transcripts still name 'opencode-plus', so all readers treat the two ids as one
 * source. canonical() maps either id to the id in use, as named in source-ids.json. This lets the session list find a
 * conversation's data under either id and write it under the id in use. The registry in src/sources.js finds the
 * source under either id. The shared Python code follows the same rules in shared/plugin/hooks/source_ids.py.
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

/** The record written when OpenCode Agent Plus moves to the new id; `at` is the time in epoch milliseconds. */
const record = (at) => ({ format: FORMAT, opencode: OPENCODE, at });

/** Whether a reader's package.json `agentPlus` object gives `sourceIds` of at least READS_BOTH. */
const readsBoth = (agentPlus) => !!agentPlus && typeof agentPlus === 'object' && Number.isInteger(agentPlus.sourceIds) && agentPlus.sourceIds >= READS_BOTH;

module.exports = { OPENCODE, OPENCODE_EARLIER, OPENCODE_IDS, FILE, FORMAT, READS_BOTH, opencodeId, isOpencode, canonical, same, record, readsBoth };

// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The id this extension registers its conversations under in Agent Plus (Agent Plus's docs/protocol.md, "Source ids"):
 * 'opencode', OpenCode's name, as the other agents' ids are their names, once every extension that reads source ids
 * beside it declares that it reads that one; until then 'opencode-plus', this extension's earlier name.
 *
 * decide() runs once, when the extension activates and before its source registers. It checks Agent Plus, Claude Code
 * Plus and Codex Plus as installed and enabled in this extension host: each must give `agentPlus.sourceIds` of at least
 * 2 in its package.json; one that is not installed is not checked. With the new id it writes source-ids.json in the
 * shared folder, which only ever moves to the new id, so that readers outside this window know which one is in use.
 * current() gives the id picked, and the earlier one before decide() has run. The processes this extension starts get
 * the id in AGENT_PLUS_OPENCODE_ID (pluginEnv() in src/workplan/index.js), which they take over the file.
 */
const fs = require('fs');
const path = require('path');
const ids = require('../shared/source-ids');
const { writeAtomic, sharedHome } = require('../shared/files');

const CORE = 'xnervwang.agent-plus';
const READERS = [CORE, 'xnervwang.claude-code-plus', 'xnervwang.codex-plus'];
const ENV = 'AGENT_PLUS_OPENCODE_ID';

let picked = '';

/* The readers that keep the move back: installed here, and not declaring that they read the new id. */
function holdingBack(extensions) {
  const out = [];
  for (const id of READERS) {
    let ext = null;
    try { ext = extensions.getExtension(id); } catch (_) { ext = null; }
    if (!ext) { if (id === CORE) out.push(id); continue; }
    let pkg = null;
    try { pkg = ext.packageJSON; } catch (_) { pkg = null; }
    if (!ids.readsBoth(pkg && pkg.agentPlus)) out.push(id);
  }
  return out;
}

/* Picks the id and, for the new one, writes source-ids.json when it does not say so yet. Returns { id, waitsOn }, where
   `waitsOn` names the extensions that keep the earlier id in use. */
function decide(extensions, { log = () => {}, now = Date.now } = {}) {
  const waitsOn = holdingBack(extensions);
  picked = waitsOn.length ? ids.OPENCODE_EARLIER : ids.OPENCODE;
  if (!waitsOn.length && ids.opencodeId() !== ids.OPENCODE) {
    try {
      fs.mkdirSync(sharedHome(), { recursive: true });
      writeAtomic(path.join(sharedHome(), ids.FILE), JSON.stringify(ids.record(now())) + '\n');
    } catch (e) {
      log(`source id: writing ${ids.FILE}: ${(e && e.message) || e}`);
    }
  }
  return { id: picked, waitsOn };
}

const current = () => picked || ids.OPENCODE_EARLIER;
/** Whether `key` is "<one of OpenCode's ids>:<session id>"; gives the session id, or ''. */
const sessionOfKey = (key) => {
  if (typeof key !== 'string') return '';
  const i = key.indexOf(':');
  return i > 0 && ids.isOpencode(key.slice(0, i)) && i < key.length - 1 ? key.slice(i + 1) : '';
};

module.exports = { decide, current, sessionOfKey, holdingBack, READERS, ENV, reset: () => { picked = ''; } };

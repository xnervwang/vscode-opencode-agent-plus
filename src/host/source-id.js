// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * This extension registers its conversations under one of two source ids in Agent Plus (Agent Plus's
 * docs/protocol.md, "Source ids"). The id 'opencode' matches OpenCode's name, just as the other agents' ids match
 * their names. The id 'opencode-plus' comes from this extension's earlier name.
 *
 * decide() runs once at activation, before the source registers under the chosen id and before OpenCode starts with
 * that id in its environment. It picks 'opencode' if Agent Plus is installed and enabled in this extension host and
 * declares agentPlus.sourceIds of at least 2 in its package.json. Claude Code Plus and Codex Plus must each make the
 * same declaration if installed and enabled in this host. Otherwise the id stays 'opencode-plus'.
 *
 * When decide() picks 'opencode', it writes that id to source-ids.json in the shared folder unless the file already
 * names 'opencode'. Readers outside this window can use the file to find the id in use. The only id written to it is
 * 'opencode'.
 *
 * current() returns the chosen id, or 'opencode-plus' before decide() runs. Processes started by this extension get
 * the id in AGENT_PLUS_OPENCODE_ID through pluginEnv() in src/workplan/index.js. They use it in preference to the file.
 */
const fs = require('fs');
const path = require('path');
const ids = require('../shared/source-ids');
const { writeAtomic, sharedHome } = require('../shared/files');

const CORE = 'xnervwang.agent-plus';
const READERS = [CORE, 'xnervwang.claude-code-plus', 'xnervwang.codex-plus'];
const ENV = 'AGENT_PLUS_OPENCODE_ID';

let picked = '';

/* The extensions that keep the earlier id in use: Agent Plus when it is missing, and each of the three installed here
   that does not declare that it reads the new id. */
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

/* Returns { id, waitsOn }, with holdingBack()'s list as `waitsOn`. */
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

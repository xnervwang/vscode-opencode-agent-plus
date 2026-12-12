// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * This module finds Claude Code Plus's plugin data folder, which holds the supervisors' table. The folder named NAME is
 * in use if it contains the file MARK. Otherwise, the folder named EARLIER_NAME is in use. The work plan plugin defines
 * this rule in opencode-plugin/agent-work-plan/hooks/claude_data.py, a copy of the file from Agent Plus. The names are
 * read from that copy, so they are written only there. `names()` caches the names after the first read that finds all
 * three because the file is in the extension's own folder and does not change while the extension runs. The folder in
 * use is found again at every call of folder() and folderIn(), since Claude Code Plus can move it while this window
 * runs. The work plan plugin's index.js runs inside OpenCode as a single file and so picks the folder with code of its
 * own.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const RULE = path.join(__dirname, '..', '..', 'opencode-plugin', 'agent-work-plan', 'hooks', 'claude_data.py');

/** { name, earlier, mark } from the text of claude_data.py, or null when one of them is missing. */
function namesIn(text) {
  const named = (constant) => {
    const m = new RegExp(`^${constant} = "([^"/\\\\]+)"\r?$`, 'm').exec(String(text || ''));
    return m ? m[1] : '';
  };
  const names = { name: named('NAME'), earlier: named('EARLIER_NAME'), mark: named('MARK') };
  return names.name && names.earlier && names.mark ? names : null;
}

let kept = null;
/** The names in the shipped claude_data.py, or null when it cannot be read. */
function names() {
  if (kept) return kept;
  let text;
  try { text = fs.readFileSync(RULE, 'utf8'); } catch (_) { return null; }
  kept = namesIn(text);
  return kept;
}

/** Claude Code's configuration folder: CLAUDE_CONFIG_DIR, else ~/.claude. */
const configDir = (env = process.env) => env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');

/** The folder in use in `parent` (plugins/data in Claude Code's configuration folder); null without the names. */
function folderIn(parent, given = names()) {
  if (!given) return null;
  const moved = path.join(parent, given.name);
  let marked = false;
  try { marked = fs.statSync(path.join(moved, given.mark)).isFile(); } catch (_) { /* not moved */ }
  return marked ? moved : path.join(parent, given.earlier);
}

/** folderIn() for <config>/plugins/data, <config> being configDir(env). */
const folder = (env = process.env) => folderIn(path.join(configDir(env), 'plugins', 'data'));

module.exports = { RULE, namesIn, names, configDir, folderIn, folder };

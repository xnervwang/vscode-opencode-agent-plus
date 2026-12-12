// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Which folder is Claude Code Plus's plugin data folder, where its supervisors' table is, by the rule of the work plan
 * plugin's claude_data.py (opencode-plugin/agent-work-plan/hooks/claude_data.py, copied from Agent Plus): the folder
 * named NAME is the one in use when it holds the file MARK; otherwise the one named EARLIER_NAME is. The names are read
 * from that file, the copy this extension ships, so they are written only there. The file is read once: it is in the
 * extension's own folder and does not change while the extension runs. The folder is judged again on every call, since
 * Claude Code Plus can move it while this window runs. The plugin's index.js follows the same rule on its own, as it
 * runs inside OpenCode as a single file.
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
/** The names in the shipped claude_data.py, or null while it cannot be read. */
function names() {
  if (kept) return kept;
  let text;
  try { text = fs.readFileSync(RULE, 'utf8'); } catch (_) { return null; }
  kept = namesIn(text);
  return kept;
}

/** Claude Code's configuration folder: CLAUDE_CONFIG_DIR, else ~/.claude. */
const configDir = (env = process.env) => env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');

/** The folder in use in `parent`, a <config>/plugins/data folder; null without the names. */
function folderIn(parent, given = names()) {
  if (!given) return null;
  const moved = path.join(parent, given.name);
  let marked = false;
  try { marked = fs.statSync(path.join(moved, given.mark)).isFile(); } catch (_) { /* not moved */ }
  return marked ? moved : path.join(parent, given.earlier);
}

/** The folder in use under Claude Code's configuration folder; null without the names. */
const folder = (env = process.env) => folderIn(path.join(configDir(env), 'plugins', 'data'));

module.exports = { RULE, namesIn, names, configDir, folderIn, folder };

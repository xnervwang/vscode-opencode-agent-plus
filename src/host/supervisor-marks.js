// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Finds which of this extension's conversations are supervisors. Their chat tabs get a crown after the title
 * (src/shared/title-marks.js withMarks), and Agent Plus's lists get `steward: true` for them (its docs/protocol.md,
 * Conversations and Session). The supervisors' table is Claude Code Plus's stewards.json (Agent Plus's
 * docs/protocol.md, "Conversation keys and the supervisors' table"). A conversation is a supervisor when the table has
 * an entry under its key, opencode-plus:<session id>, that looks after a conversation or has "All, including new ones"
 * or "New conversations" on, as steward_table.is_steward decides in the work plan plugin. Tables older than version 5
 * cannot name another agent's conversation as a supervisor.
 *
 * Nothing here watches the file. check() finds the table's folder again (src/host/claude-data.js), since Claude Code
 * Plus can move it, and reads the table again only when its path, size, modification time or inode changed; a file
 * that does not parse, such as one caught while it is being replaced, leaves the supervisors as they were and is read
 * again at the next check. The extension checks at the session list's poll, when Agent Plus says the supervisors may
 * have changed, and every half minute when it rewrites its window entry.
 */
const fs = require('fs');
const path = require('path');
const claudeData = require('./claude-data');

const FILE = 'stewards.json';
const PREFIX = 'opencode-plus:';
const FIRST_VERSION = 5;

/* Where Claude Code Plus keeps the table now: in the folder in use, as steward_table.claude_data_dir finds it. Null
   when the rule's names cannot be read. */
function tablePath(env = process.env) {
  const dir = claudeData.folder(env);
  return dir ? path.join(dir, FILE) : null;
}

/** The session ids of this extension's supervisors in a parsed table. */
function supervisorsIn(data) {
  const out = new Set();
  if (!data || typeof data !== 'object' || !Number.isInteger(data.version) || data.version < FIRST_VERSION) return out;
  const entries = data.stewards && typeof data.stewards === 'object' ? data.stewards : {};
  for (const [key, e] of Object.entries(entries)) {
    if (!key.startsWith(PREFIX) || key.length === PREFIX.length || !e || typeof e !== 'object') continue;
    const manages = Array.isArray(e.manages) && e.manages.length > 0;
    if (manages || e.all === true || (typeof e.newSince === 'number' && e.newSince > 0)) out.add(key.slice(PREFIX.length));
  }
  return out;
}

/*
 * deps, all optional:
 *   file       the table's path; unless given, tablePath() at every check
 *   log(line)
 */
function createSupervisorMarks({ file = null, log = () => {} } = {}) {
  let stamp = null;
  let ids = new Set();
  let gone = false;
  const moved = new Set();
  const say = (line) => { try { log(line); } catch (_) { /* not logged */ } };

  function check() {
    if (gone) return false;
    const at = file || tablePath();
    let now = '';
    try {
      const st = fs.statSync(at);
      now = `${at}:${st.size}:${st.mtimeMs}:${st.ino}`;
    } catch (_) { now = ''; }
    if (now === stamp) return false;
    let next = new Set();
    if (now) {
      try {
        next = supervisorsIn(JSON.parse(fs.readFileSync(at, 'utf8')));
      } catch (_) {
        stamp = null;
        return false;
      }
    }
    stamp = now;
    if (next.size === ids.size && [...next].every((id) => ids.has(id))) return false;
    ids = next;
    say(ids.size ? `supervisors in Claude Code Plus's table: ${[...ids].join(', ')}` : 'no supervisors in Claude Code Plus\'s table');
    for (const fn of [...moved]) { try { fn(); } catch (e) { say(`a supervisor marks listener failed: ${(e && e.message) || e}`); } }
    return true;
  }

  return {
    check,
    /** Whether conversation `id` is a supervisor, as of the last check. */
    has: (id) => typeof id === 'string' && ids.has(id),
    list: () => [...ids],
    onDidChange(fn) { moved.add(fn); return { dispose: () => moved.delete(fn) }; },
    dispose() { gone = true; moved.clear(); },
  };
}

module.exports = { createSupervisorMarks, supervisorsIn, tablePath, FILE, FIRST_VERSION };

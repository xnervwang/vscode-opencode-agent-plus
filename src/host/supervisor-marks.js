// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Which of this extension's conversations are supervisors, for the crown after their titles: on their chat tabs
 * (src/shared/title-marks.js withMarks) and, through `steward: true`, in Agent Plus's lists (its docs/protocol.md,
 * Conversations and Session). The supervisors' table is Claude Code Plus's stewards.json (Agent Plus's
 * docs/protocol.md, "Conversation keys and the supervisors' table"). A conversation is a supervisor when the table has
 * an entry under its key, opencode-plus:<session id>, that looks after a conversation or has "All, including new ones"
 * or "New conversations" on, as steward_table.is_steward decides in the work plan plugin. Tables older than version 5
 * cannot name another agent's conversation as a supervisor.
 *
 * Nothing here watches the file. check() reads it again only when its size, modification time or inode changed; a
 * file that does not parse, such as one caught while it is being replaced, leaves the supervisors as they were and is
 * read again at the next check. The extension checks at the session list's poll, when Agent Plus says the
 * supervisors may have changed, and with the window entry it rewrites every half minute.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const DATA_NAME = 'agent-work-plan-claude-code-extras';
const FILE = 'stewards.json';
const PREFIX = 'opencode-plus:';
const FIRST_VERSION = 5;

/* Where Claude Code Plus keeps the table, found as steward_table.claude_data_dir finds it. */
function tablePath(env = process.env) {
  const base = env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  return path.join(base, 'plugins', 'data', DATA_NAME, FILE);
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
 *   file       the table's path, tablePath() unless given
 *   log(line)
 */
function createSupervisorMarks({ file = tablePath(), log = () => {} } = {}) {
  let stamp = null;
  let ids = new Set();
  let gone = false;
  const moved = new Set();
  const say = (line) => { try { log(line); } catch (_) { /* not logged */ } };

  /* Reads the table again if the file changed; true when the set of supervisors changed, and then its listeners are told. */
  function check() {
    if (gone) return false;
    let now = '';
    try {
      const st = fs.statSync(file);
      now = `${st.size}:${st.mtimeMs}:${st.ino}`;
    } catch (_) { now = ''; }
    if (now === stamp) return false;
    let next = new Set();
    if (now) {
      try {
        next = supervisorsIn(JSON.parse(fs.readFileSync(file, 'utf8')));
      } catch (_) {
        stamp = null;
        return false;
      }
    }
    stamp = now;
    if (next.size === ids.size && [...next].every((id) => ids.has(id))) return false;
    ids = next;
    say(ids.size ? `supervisors here by Claude Code Plus's table: ${[...ids].join(', ')}` : 'no conversation here is a supervisor by Claude Code Plus\'s table');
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

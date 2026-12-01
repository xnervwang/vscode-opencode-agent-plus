// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Reloading the window closes every conversation open here, and a turn still running is aborted, which cancels it on
 * the OpenCode backend. The user, whose window just came back, has no sign that their turn was stopped. This records
 * which conversations had a turn running when the window went, so the window that reopens one can tell them. Each is
 * kept in <store>/<id>.json, { format: 1, at }, in this extension's global storage, so a reload or another window
 * carries it over. A record older than KEEP_MS is ignored: a reload reopens a conversation within seconds, and a
 * stale one no longer describes the window the user is looking at.
 *
 *   <store>/<id>.json   { format: 1, at }
 */
const fs = require('fs');
const path = require('path');
const { validId } = require('./session-manager');
const { writeAtomic } = require('../shared/files');

const FORMAT = 1;
const KEEP_MS = 10 * 60 * 1000;

/*
 * deps:
 *   store()    the folder of the records, in this extension's global storage
 *   now()      optional, for tests
 *   keepMs     optional, for tests
 *   log(line)  optional
 */
function createInterrupted(deps) {
  const now = deps.now || Date.now;
  const keepMs = deps.keepMs || KEEP_MS;
  const log = (line) => { try { if (deps.log) deps.log(line); } catch (_) { /* not logged */ } };
  const file = (id) => (validId(id) ? path.join(deps.store(), `${id}.json`) : '');

  return {
    /* Records that `id` had a turn running when the window closed. Synchronous: it runs while the window goes. */
    save(id) {
      const target = file(id);
      if (!target) return;
      try {
        fs.mkdirSync(deps.store(), { recursive: true });
        writeAtomic(target, JSON.stringify({ format: FORMAT, at: now() }));
      } catch (e) { log(`recording the interrupted turn of ${id} failed: ${(e && e.message) || e}`); }
    },
    /* Reads and removes the record for `id`. Returns { at } when one is there and no older than keepMs, null otherwise. */
    take(id) {
      const target = file(id);
      if (!target) return null;
      let rec = null;
      try { rec = JSON.parse(fs.readFileSync(target, 'utf8')); } catch (_) { rec = null; }
      try { fs.unlinkSync(target); } catch (_) { /* already gone */ }
      if (!rec || rec.format !== FORMAT || !(Number(rec.at) > 0) || now() - Number(rec.at) > keepMs) return null;
      return { at: Number(rec.at) };
    },
    /* For a deleted conversation. */
    forget(id) { const target = file(id); if (!target) return; try { fs.unlinkSync(target); } catch (_) { /* already gone */ } },
    file,
  };
}

module.exports = { createInterrupted, FORMAT, KEEP_MS };

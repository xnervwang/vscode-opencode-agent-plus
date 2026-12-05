// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Tells a window that a later version of this extension has been installed while it runs an earlier one.
 *
 * VS Code does not restart an extension that is running when another version of it is installed, and says nothing about
 * it: the window goes on running the earlier build until someone reloads it. vscode.extensions.onDidChange does not fire
 * in that window either, whether the update comes from the Extensions view (or Install from VSIX) or from the command
 * line's --install-extension, and getExtension goes on describing the build that runs. What does change is the editor's
 * list of installed extensions, extensions.json: its entry for this extension names the version installed now.
 *
 * So that one file is watched, and read again whenever it changes. The editor writes it by replacing it, and a watch on
 * a file stays with the file it was set on, so each replacement sets the watch again on the new one. Nothing is polled.
 *
 * The list is the one of the profile the window runs: a profile other than the default one keeps its extensions.json
 * and the global storage of its extensions in its own folder; the default profile's list is beside the installs.
 */
const fs = require('fs');
const path = require('path');

/* Changes that come close together are read once, after the last of them. */
const SETTLE_MS = 300;
const VERSION = /^\d+(\.\d+)*$/;

/** Whether version a is behind version b, comparing dot-separated numbers; false when either is not of that form. */
function older(a, b) {
  if (!VERSION.test(String(a)) || !VERSION.test(String(b))) return false;
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] || 0, y = pb[i] || 0;
    if (x !== y) return x < y;
  }
  return false;
}

/** The highest version of `id` that `list`, the parsed extensions.json, says is installed, or '' for none. */
function installedVersion(list, id) {
  if (!Array.isArray(list)) return '';
  const want = String(id).toLowerCase();
  let best = '';
  for (const e of list) {
    const v = e && e.identifier && String(e.identifier.id || '').toLowerCase() === want ? String(e.version || '') : '';
    if (VERSION.test(v) && (!best || older(best, v))) best = v;
  }
  return best;
}

/**
 * The version to tell the window about: the installed one when it is later than `running` and has not been told yet,
 * otherwise ''. An uninstall leaves no entry, and a downgrade or the same version installed again an entry that is not
 * later, so none of them is told.
 */
function toTell(list, id, running, told) {
  const v = installedVersion(list, id);
  return v && older(running, v) && !told.has(v) ? v : '';
}

/** The extensions.json that lists what the window's profile has installed (see the top of this file). */
function listFile(extensionPath, globalStorage) {
  const m = /^(.*[\\/]profiles[\\/][^\\/]+)[\\/]globalStorage[\\/][^\\/]+[\\/]?$/.exec(String(globalStorage || ''));
  if (m) {
    const own = path.join(m[1], 'extensions.json');
    if (fs.existsSync(own)) return own;
  }
  return path.join(path.dirname(extensionPath), 'extensions.json');
}

/* Times a watch is set again when the file that replaced the watched one is not there yet, each a settle apart. */
const REARM_TRIES = 5;

/*
 * Watches `file` and calls offer(version) once for each later version of `id` it comes to list. `running` is the version
 * this window runs. `watch` and `read` stand in for fs.watch and reading the file in the tests. A file that cannot be
 * watched is logged and left alone, and the window is not told; nothing else depends on it.
 */
function create({ file, id, running, offer, log = () => {}, watch = fs.watch, read = (f) => fs.readFileSync(f, 'utf8'),
  settleMs = SETTLE_MS, later = setTimeout, cancel = clearTimeout }) {
  const told = new Set();
  let watcher = null, timer = null, closed = false, replaced = false, tries = 0;
  const check = () => {
    if (closed) return '';
    let list;
    /* Unreadable, or read halfway through a write: the write's own change reads it again. */
    try { list = JSON.parse(read(file)); } catch (_) { return ''; }
    const v = toTell(list, id, running, told);
    if (!v) return '';
    told.add(v);
    log(`${id} ${v} is installed; this window runs ${running}`);
    offer(v);
    return v;
  };
  const stop = () => { if (watcher) { try { watcher.close(); } catch (_) { /* gone */ } watcher = null; } };
  /* A burst that replaced the file leaves the watch on the file that was replaced, so it is set again before reading. */
  const settle = () => {
    timer = null;
    if (replaced) { replaced = false; tries = 0; arm(true); }
    check();
  };
  const arm = (again = false) => {
    stop();
    if (closed) return false;
    try {
      watcher = watch(file, { persistent: false }, (event) => {
        if (event === 'rename') replaced = true;
        if (timer) cancel(timer);
        timer = later(settle, settleMs);
      });
      if (watcher && typeof watcher.on === 'function') watcher.on('error', (e) => { log(`watching ${file}: ${e.message}`); stop(); });
      return true;
    } catch (e) {
      watcher = null;
      if (again && e && e.code === 'ENOENT' && tries < REARM_TRIES) { tries++; timer = later(() => { timer = null; if (arm(true)) check(); }, settleMs); return false; }
      log(`watching ${file}: ${(e && (e.code || e.message)) || e}; a later version installed while this window runs is not told`);
      return false;
    }
  };
  arm();
  check();
  return {
    check,
    watching: () => !!watcher,
    told: () => [...told],
    dispose() { closed = true; if (timer) { cancel(timer); timer = null; } stop(); },
  };
}

module.exports = { SETTLE_MS, older, installedVersion, toTell, listFile, create };

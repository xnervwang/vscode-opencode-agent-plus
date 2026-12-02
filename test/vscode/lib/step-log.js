// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Fills look.json's `log` for each picture with what happened since the picture before. `stepLog(...)` returns a
 * function that, called once per picture, gives the lines the extension wrote to its log since the last call, the
 * notices it gave the user, and the notifications on screen at that moment. The extension's log is the file VS Code
 * keeps for its output channel, under `logs` in the user data folder, one per window session.
 */
const fs = require('fs');
const path = require('path');

/* The files VS Code keeps for the output channels of extension `id` under `dir`. */
function logFiles(dir, id) {
  const found = [];
  const walk = (d, depth) => {
    let list = [];
    try { list = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of list) {
      const f = path.join(d, e.name);
      if (e.isDirectory() && depth < 6) walk(f, depth + 1);
      else if (e.isFile() && path.basename(d) === id && f.endsWith('.log')) found.push(f);
    }
  };
  walk(dir, 0);
  return found.sort();
}

/* The entries of `now` that are not in `before`, where `now` is `before` with entries added at its end and, past its
   limit, dropped from its start. */
function added(before, now) {
  let k = Math.min(before.length, now.length);
  while (k > 0 && !before.slice(before.length - k).every((x, i) => x === now[i])) k--;
  return now.slice(k);
}

/*
 * page: the workbench page; call: runs code in the extension host; logs: the user data folder's `logs`; id: the
 * extension's id. The notices come from the extension's test API, read only when the extension is already active, so
 * that reading them never starts it.
 */
function stepLog({ page, call, logs, id }) {
  const seen = new Map();
  let told = [];
  return async () => {
    const lines = [];
    for (const f of logFiles(logs, id)) {
      let all = [];
      try { all = fs.readFileSync(f, 'utf8').split('\n').filter(Boolean); } catch { continue; }
      lines.push(...all.slice(seen.get(f) || 0));
      seen.set(f, all.length);
    }
    const now = await call(`const e = vscode.extensions.getExtension(${JSON.stringify(id)});
      return e && e.isActive && e.exports && e.exports.test && typeof e.exports.test.told === 'function' ? e.exports.test.told() : null;`, undefined, 5000).catch(() => null);
    if (Array.isArray(now)) {
      for (const t of added(told, now)) lines.push(`notice from the extension: ${t}`);
      told = now;
    }
    /* A toast holds style elements of its own, so only the text drawn for its message is read. */
    const toasts = await page.evaluate(() => [...document.querySelectorAll('.notifications-toasts .notification-toast')]
      .filter((t) => t.offsetParent).map((t) => (t.querySelector('.notification-list-item-message') || t).innerText.replace(/\s+/g, ' ').trim())).catch(() => []);
    for (const t of toasts) lines.push(`notification on screen: ${t}`);
    return lines;
  };
}

module.exports = { stepLog, logFiles, added };

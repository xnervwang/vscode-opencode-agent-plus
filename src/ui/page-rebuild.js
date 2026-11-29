// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Builds a chat page again when one of its scripts did not arrive.
 *
 * A webview's page and every file it loads normally go through the editor's webview service worker, and all webviews
 * of every window share one of those workers. The address a worker is registered under includes the remote the window
 * is connected to, so when windows on two different remotes are open, each one that builds a webview registers the
 * worker under its own address and the browser installs it again. A page made while that happens is not served by any
 * worker: its requests for its scripts go out to the network and fail at once. The answer to a request already in
 * flight when the worker changes goes to the new worker, and the old one, which still holds the request, gives up on
 * it after 30 seconds. Either way the page never gets its scripts, so it shows no conversation and takes no input.
 *
 * Setting the panel's HTML again makes the editor build a new page, served by whichever worker is in place by then, as
 * the editor's Developer: Reload Webviews command does. The page itself reports a script that did not arrive
 * (pageWatch, below, runs inline before the page's other scripts); a script that arrived and threw would throw again,
 * and is not reported. Twice at most for one panel, 2 and 10 seconds after the reports, so that when a file really is
 * missing the page is left as it is, with a line in the log.
 */
const DELAYS_MS = [2000, 10000];
const MARK = /\n?<!-- built again \d+ -->$/;

/* The editor sends a new page only when the HTML changes. */
function marked(html, n) {
  return String(html).replace(MARK, '') + `\n<!-- built again ${n} -->`;
}

/*
 * Runs in the page, inline and before the page's other scripts, as `(${pageWatch})(window, acquireVsCodeApi)`. Reports
 * the first of the page's <script src> elements that fails to load ('scriptNotDelivered' { file }); an error thrown by
 * a script that did load has the window as its target and is not reported. A page may take its VS Code API object only
 * once, so this shares it with media/chat.js as window.ChatVsCodeApi(), taken when either first needs it. Its source
 * text is what the page runs, so it uses nothing from this module.
 */
function pageWatch(win, acquire) {
  if (!win || typeof acquire !== 'function') return;
  let api = null;
  const get = () => api || (api = acquire());
  win.ChatVsCodeApi = get;
  let told = false;
  win.addEventListener('error', (e) => {
    const el = e && e.target;
    if (told || !el || el.tagName !== 'SCRIPT' || !el.src) return;
    told = true;
    const file = String(el.src).split(/[?#]/)[0].split('/').pop();
    try { get().postMessage({ type: 'scriptNotDelivered', file }); } catch (_) { /* no API to tell with */ }
  }, true);
}

/* The inline script for the page, with the CSP nonce that lets it run. */
function watchScript(nonce) {
  return `<script nonce="${nonce}">(${pageWatch})(window, typeof acquireVsCodeApi === 'function' ? acquireVsCodeApi : null);</script>`;
}

/*
 * One panel's rebuilds. create({ webview, build, onBuild, log, setTimer, clearTimer, delays }):
 *   webview     the panel's webview, whose html is set again
 *   build()     the page's HTML, made afresh (its nonce too)
 *   onBuild(n)  called just before the n-th new page is set, so that the caller waits for that page's 'ready'
 *   log(line)   writes a line to the extension's log
 * notDelivered(file) is called with each report and returns the delay of the build it scheduled, or 0: none while one
 * is waiting, and none after the last delay. dispose() stops a build not yet made, for a panel that was closed.
 */
function create({ webview, build, onBuild = () => {}, log = () => {}, setTimer = setTimeout, clearTimer = clearTimeout, delays = DELAYS_MS } = {}) {
  let reports = 0;
  let built = 0;
  let timer = null;
  let gone = false;
  const name = (file) => {
    const f = String(file || '').slice(0, 120);
    return /^[\w.-]+$/.test(f) ? f : 'a script';
  };
  return {
    notDelivered(file) {
      if (gone || timer) return 0;
      reports += 1;
      if (reports > delays.length) {
        if (reports === delays.length + 1) log(`still did not get ${name(file)} after being built again ${delays.length} times; left as it is`);
        return 0;
      }
      const n = reports;
      const ms = delays[n - 1];
      timer = setTimer(() => {
        timer = null;
        if (gone) return;
        let html;
        try { html = build(); } catch (e) { log(`could not be made again: ${(e && e.message) || e}`); return; }
        try {
          onBuild(n);
          webview.html = marked(html, n);
          built = n;
          log(`did not get ${name(file)}; built again (${n} of ${delays.length})`);
        } catch (_) { /* the panel was closed meanwhile */ }
      }, ms);
      return ms;
    },
    state() { return { reports, built, waiting: !!timer, gaveUp: reports > delays.length }; },
    dispose() {
      gone = true;
      if (timer) clearTimer(timer);
      timer = null;
    },
  };
}

module.exports = { create, marked, pageWatch, watchScript, DELAYS_MS };

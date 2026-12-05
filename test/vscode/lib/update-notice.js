// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * A later version of this extension installed while the window runs this one (src/host/update-notice.js), for
 * test/vscode/run.js after its other steps. The package the run installed is made again with two later versions in its
 * manifest; the first is installed from the window, as the Extensions view and Install from VSIX do, the second from
 * the command line of the VS Code that runs it. The editor neither restarts the extension nor tells it, so the window
 * says itself, once for each version, that it runs the earlier one until it reloads. The run's own package goes back
 * in last, an earlier version, which says nothing, and the notice's Reload Window button then starts the window again
 * on it.
 */
const cp = require('child_process');
const fs = require('fs');
const path = require('path');
const { logFiles } = require('./step-log');

const ID = 'xnervwang.opencode-agent-plus';
const sameList = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const STEM = / is installed\. Reload the window once to start it; until then this window runs /;

/* The package `vsix` with `version` in its package.json and its manifest, written to `dst`. */
function repack(vsix, dst, version) {
  const py = process.platform === 'win32' ? 'python' : 'python3';
  const r = cp.spawnSync(py, ['-I', '-c', [
    'import json, re, sys, zipfile',
    'src, dst, version = sys.argv[1:4]',
    'with zipfile.ZipFile(src) as a, zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED) as b:',
    '    for i in a.infolist():',
    '        data = a.read(i.filename)',
    '        if i.filename == "extension/package.json":',
    '            p = json.loads(data)',
    '            p["version"] = version',
    '            data = json.dumps(p, indent=2).encode()',
    '        elif i.filename == "extension.vsixmanifest":',
    '            data = re.sub(rb\'(<Identity [^>]*Version=")[^"]*\', lambda m: m.group(1) + version.encode(), data, count=1)',
    '        b.writestr(i, data)',
  ].join('\n'), vsix, dst, version], { encoding: 'utf8' });
  return r.status === 0 ? { file: dst } : { error: `${r.status} ${(r.stderr || '').slice(0, 300)}` };
}

/* t: { page, call, ext, check, shot, until, sleep, code, env, exts, user, vsix, dir, reload, hostUp } */
async function run(t) {
  const { page, call, ext, check, shot, until, sleep, code, env, exts, user, vsix, dir, reload, hostUp } = t;
  const running = () => call(`const e = vscode.extensions.getExtension(${JSON.stringify(ID)}); return e ? { version: e.packageJSON.version, active: e.isActive, pid: process.pid } : null;`);
  const listed = () => { try { return JSON.parse(fs.readFileSync(path.join(exts, 'extensions.json'), 'utf8')).filter((e) => e.identifier && e.identifier.id === ID).map((e) => e.version); } catch (_) { return []; } };
  /* A machine with no inotify instance or watch left for this user refuses the watch itself, which the extension logs;
     then nothing here can be told, however the code behaves. The log is the newest window session's. */
  const refused = () => {
    const newest = logFiles(path.join(user, 'logs'), ID).pop();
    let text = '';
    try { text = newest ? fs.readFileSync(newest, 'utf8') : ''; } catch (_) { /* gone */ }
    const m = /extensions\.json: (EMFILE|ENOSPC)\b/.exec(text);
    return m ? m[1] : '';
  };
  const verdict = (cond, msg, detail) => {
    const why = cond ? '' : refused();
    if (why) console.log(`  note  ${msg}: not checked, since this machine refused to watch another file (${why})`);
    else check(cond, msg, detail);
  };

  await until(() => ext('return !!(api && api.test);'), 60000);
  const was = await running();
  if (!check(!!was && was.active && listed().includes(was.version), 'the window runs the version of this extension that is installed', { running: was, listed: listed() })) return;
  if (!check(!!vsix && fs.existsSync(vsix), 'the package the run installed is there to make later versions of', vsix)) return;
  if (refused()) { console.log(`  note  a later version installed while the window runs is not checked: this machine refused to watch extensions.json (${refused()})`); return; }
  const bump = (n) => was.version.split('.').map((x, i, a) => (i === a.length - 1 ? String(Number(x) + n) : x)).join('.');
  const later = [bump(1), bump(2)];
  const packed = later.map((v) => repack(vsix, path.join(dir, `update-${v}.vsix`), v));
  if (!check(packed.every((p) => p.file), `the package is made again as ${later.join(' and ')}`, packed)) return;

  const cli = (file, force) => {
    const r = code(['--install-extension', file, ...(force ? ['--force'] : []), `--extensions-dir=${exts}`, `--user-data-dir=${user}`], env);
    return { ok: r.status === 0, said: `${r.status} ${r.out}`.slice(0, 600) };
  };
  const said = (version) => `OpenCode Agent Plus ${version} is installed. Reload the window once to start it; until then this window runs ${was.version}.`;
  const toldOf = async (version) => ((await ext('return api.test.told();').catch(() => null)) || []).filter((x) => x === said(version)).length;
  const toldAny = async () => ((await ext('return api.test.told();').catch(() => null)) || []).filter((x) => STEM.test(x));
  /* The notifications drawn in the window, toasts and the list, each without the time this extension puts before it. */
  const shown = () => page.evaluate(() => [...document.querySelectorAll('.notification-list-item')].filter((n) => n.offsetParent).map((n) => {
    const m = n.querySelector('.notification-list-item-message');
    return { text: m ? m.innerText.replace(/\s+/g, ' ').trim().replace(/^\[[^\]]+\] /, '') : '', buttons: [...n.querySelectorAll('.monaco-button')].map((b) => b.innerText.trim()).filter(Boolean) };
  })).catch(() => []).then((all) => all.filter((n) => STEM.test(n.text)));
  const noticeOf = (version) => until(async () => (await shown()).find((n) => n.text === said(version)) || null, 30000, 300);
  /* Marks the toast saying `text`, for the close view of the picture. */
  const mark = (text) => page.evaluate((s) => {
    for (const e of document.querySelectorAll('.notification-toast')) e.toggleAttribute('data-test-update', e.innerText.includes(s));
  }, text).catch(() => {});

  await call('await vscode.commands.executeCommand("notifications.clearAll"); return true;');
  let reloaded = false;
  try {
    /* 1: from the window. */
    const fromWindow = await call('await vscode.commands.executeCommand("workbench.extensions.installExtension", vscode.Uri.file(arg)); return true;', packed[0].file, 300000)
      .then(() => '', (e) => String(e.message || e));
    const listed1 = await until(() => listed().includes(later[0]) || null, 30000, 300);
    const n1 = listed1 && await noticeOf(later[0]);
    const r1 = await running();
    verdict(!fromWindow && !!listed1 && !!n1 && n1.buttons.includes('Reload Window') && !!r1 && r1.version === was.version && r1.pid === was.pid
      && await toldOf(later[0]) === 1,
    `installed from the window, ${later[0]} is told once with a Reload Window button, while the window goes on running ${was.version} in the same extension host`,
    { install: fromWindow, listed: listed(), notices: await shown(), told: await toldAny(), running: r1 });
    await mark(said(later[0]));
    await shot('un1-installed-from-window', { features: ['update notice'], part: '.notification-toast[data-test-update]', settle: 300,
      expect: `A notification at the bottom right that starts with a time in brackets and says "${said(later[0])}", with a Reload Window button. VS Code may show a notification of its own about the install above or below it.` });

    /* 2: from the command line. */
    const fromCli = cli(packed[1].file, false);
    const listed2 = fromCli.ok && await until(() => listed().includes(later[1]) || null, 30000, 300);
    const n2 = listed2 && await noticeOf(later[1]);
    const r2 = await running();
    verdict(fromCli.ok && !!listed2 && !!n2 && n2.buttons.includes('Reload Window') && !!r2 && r2.pid === was.pid
      && await toldOf(later[1]) === 1 && await toldOf(later[0]) === 1,
    `installed from the command line, ${later[1]} is told the same way, and ${later[0]} is not told again`,
    { install: fromCli.said, listed: listed(), notices: await shown(), told: await toldAny(), running: r2 });
    await mark(said(later[1]));
    await shot('un2-installed-from-cli', { features: ['update notice'], part: '.notification-toast[data-test-update]', settle: 300,
      expect: `A notification at the bottom right that starts with a time in brackets and says "${said(later[1])}", with a Reload Window button. The notification about ${later[0]} may still show above it; no other notification names a version of OpenCode Agent Plus.` });

    /* 3: the run's own package back, an earlier version than the one installed: nothing more is said. */
    const back = cli(vsix, true);
    const listed3 = back.ok && await until(() => { const l = listed(); return (l.includes(was.version) && !l.includes(later[1])) || null; }, 30000, 300);
    await sleep(3000);
    const told3 = await toldAny();
    verdict(!!listed3 && sameList(told3, [said(later[0]), said(later[1])]),
      `with ${was.version} installed back over ${later[1]}, nothing more is said`, { install: back.said, listed: listed(), told: told3 });

    /* 4: Reload Window on the notice of the last version told. */
    await call('await vscode.commands.executeCommand("notifications.showList"); return true;');
    await sleep(800);
    const before = Date.now();
    const clicked = await page.evaluate((text) => {
      const n = [...document.querySelectorAll('.notification-list-item')].find((e) => e.offsetParent && e.innerText.includes(text));
      const b = n && [...n.querySelectorAll('.monaco-button')].find((x) => x.innerText.trim() === 'Reload Window');
      if (b) b.click();
      return !!b;
    }, said(later[1]));
    let host = null;
    if (clicked) {
      await sleep(1500);
      await page.waitForSelector('.monaco-workbench', { timeout: 90000 }).catch(() => {});
      host = await hostUp(before).catch(() => null);
      reloaded = !!host;
    }
    const r4 = reloaded && await until(async () => { const r = await running().catch(() => null); return r && r.active ? r : null; }, 60000, 1000);
    verdict(clicked && !!r4 && r4.version === was.version && r4.pid !== was.pid,
      `its Reload Window button reloads the window, which runs ${was.version} again`, { clicked, host: !!host, running: r4 || null });
  } finally {
    if (!listed().every((v) => v === was.version)) cli(vsix, true);
    if (!reloaded) await reload().catch(() => {});
    await until(() => ext('return !!(api && api.test);').catch(() => null), 60000);
    await call('await vscode.commands.executeCommand("notifications.clearAll"); return true;').catch(() => {});
    await call('await vscode.commands.executeCommand("notifications.hideList"); return true;').catch(() => {});
  }
}

module.exports = { run, repack };

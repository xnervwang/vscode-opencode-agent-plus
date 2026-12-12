// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * node test/vscode/readme-shots.js --pack <dir> --vsix <.vsix> --agent-plus <.vsix> --opencode <OpenCode 2 executable>
 *   [--vscode <executable>] [--cache <dir>] [--fonts <fonts.conf>] [--out <dir>] [<shot> ...]
 *
 * Takes the screenshots of the README and the handbook (images/shots) in a VS Code of its own, with Agent Plus and this
 * extension installed from the .vsix files given, so a feature can be shown before it is published. With shot names it
 * takes only those. Needs @vscode/test-electron and playwright-core, as run.js does; on Linux, window.js starts the window
 * under xvfb-run with a screen of SIZE at SCALE times the pixel density.
 *
 * The pack is the demo pack whose pack.json has an "opencode" entry: OpenCode's folders and the demo project as they
 * were recorded under that entry's root. They are copied back to the same paths, so OpenCode's records are used as they
 * are and the window shows only paths under the root. The OpenCode given is copied there too and runs the demo
 * conversations with the model they were recorded with; the permission request in its shot comes from a turn sent here.
 * VS Code and the extensions are kept in --cache between runs, apart from the window tests' folders.
 *
 * Under `node --test` this file does nothing: the default test patterns pick up every .js under test/.
 */
if (process.env.NODE_TEST_CONTEXT) return;

const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');
const win = require('./lib/window');
const { until, sleep, frameWith } = win;

const REPO = path.join(__dirname, '..', '..');
const SCALE = 2;
const SIZE = '1600x1000';
const SHOTS = ['overview', 'chat-page', 'plan-bar', 'permission', 'agent-map', 'model-list', 'outline', 'file-links',
  'tab-menu', 'message-box', 'conversations-list', 'new-bar'];
const VSCODE_VERSION = process.env.OPENCODE_AGENT_PLUS_VSCODE_VERSION || '1.147.0';

const args = process.argv.slice(2);
const flag = (name, dflt = '') => { const i = args.indexOf(name); if (i < 0) return dflt; const v = args[i + 1] || ''; args.splice(i, 2); return v; };
const PACK = path.resolve(flag('--pack'));
const VSIX = path.resolve(flag('--vsix'));
const AGENT_PLUS = path.resolve(flag('--agent-plus'));
const OPENCODE = path.resolve(flag('--opencode'));
const VSCODE = flag('--vscode');
const CACHE = path.resolve(flag('--cache', path.join(os.homedir(), '.cache', 'opencode-agent-plus-shots')));
const FONTS = flag('--fonts');
const OUT = path.resolve(flag('--out', path.join(REPO, 'images', 'shots')));
const ONLY = args.filter((a) => SHOTS.includes(a));
const want = (name) => !ONLY.length || ONLY.includes(name);
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

/* The window's environment: none of the variables that send a VS Code command line to the VS Code running this script,
   and HOME with OpenCode's four XDG folders under the demo's home. */
function cleanEnv(home) {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^(VSCODE_|ELECTRON_|AWS_|OPENCODE_)/.test(k) || k === 'LD_LIBRARY_PATH' || k === 'CLAUDE_CONFIG_DIR') delete env[k];
  return { ...env, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), XDG_DATA_HOME: path.join(home, '.local', 'share'),
    XDG_STATE_HOME: path.join(home, '.local', 'state'), XDG_CACHE_HOME: path.join(home, '.cache'),
    ...(FONTS ? { FONTCONFIG_FILE: path.resolve(FONTS) } : {}) };
}

function writeSettings(user, extra) {
  fs.mkdirSync(path.join(user, 'User'), { recursive: true });
  fs.writeFileSync(path.join(user, 'User', 'settings.json'), JSON.stringify({
    'telemetry.telemetryLevel': 'off', 'extensions.autoUpdate': false, 'extensions.autoCheckUpdates': false, 'update.mode': 'none',
    'workbench.startupEditor': 'none', 'workbench.tips.enabled': false, 'security.workspace.trust.enabled': false,
    'workbench.colorTheme': 'Default Dark Modern', 'chat.disableAIFeatures': true, 'git.enabled': false,
    'window.dialogStyle': 'custom', 'window.menuStyle': 'custom', 'agentPlus.webviewRequestLimit': 'leave',
    'workbench.secondarySideBar.defaultVisibility': 'hidden', ...extra,
  }, null, 2));
}

/* Copies the pack's OpenCode folders and project back under the root they were recorded in. */
function seed(entry) {
  fs.rmSync(entry.root, { recursive: true, force: true });
  const from = path.join(PACK, entry.folder);
  fs.cpSync(path.join(from, 'home'), path.join(entry.root, 'home'), { recursive: true });
  fs.cpSync(path.join(from, 'ws'), path.join(entry.root, 'ws'), { recursive: true });
  const bin = path.join(entry.root, 'bin', 'opencode');
  fs.mkdirSync(path.dirname(bin), { recursive: true });
  fs.copyFileSync(OPENCODE, bin);
  fs.chmodSync(bin, 0o755);
  return bin;
}

/* A detached `sleep` that carries `session` in OPENCODE_SESSION_ID, as a command the conversation left running does: started
   by setsid from a shell that exits at once, so its parent is init. Linux only, where the agent map finds it through /proc. */
function detachSleep(env, session, cwd) {
  if (process.platform !== 'linux') return () => {};
  cp.spawnSync('sh', ['-c', 'setsid sleep 1800 < /dev/null > /dev/null 2>&1 &'], { env: { ...env, OPENCODE_SESSION_ID: session }, cwd, stdio: 'ignore' });
  const mark = `OPENCODE_SESSION_ID=${session}`;
  return () => {
    for (const d of fs.readdirSync('/proc').filter((n) => /^\d+$/.test(n))) {
      try {
        if (fs.readFileSync(`/proc/${d}/comm`, 'utf8').trim() !== 'sleep') continue;
        if (!fs.readFileSync(`/proc/${d}/environ`, 'utf8').split('\0').includes(mark)) continue;
        process.kill(Number(d), 'SIGTERM');
      } catch (_) { /* gone, or not ours */ }
    }
  };
}

async function main() {
  const manifest = JSON.parse(fs.readFileSync(path.join(PACK, 'pack.json'), 'utf8'));
  const entry = manifest.opencode;
  if (!entry || !fs.existsSync(VSIX) || !fs.existsSync(AGENT_PLUS) || !fs.existsSync(OPENCODE)) {
    throw new Error('usage: readme-shots.js --pack <dir whose pack.json has "opencode"> --vsix <.vsix> --agent-plus <.vsix> --opencode <executable> [--vscode <executable>] [--cache <dir>] [--fonts <fonts.conf>] [--out <dir>] [<shot> ...]');
  }
  fs.mkdirSync(OUT, { recursive: true });
  const bin = seed(entry);
  const home = path.join(entry.root, 'home');
  const run = path.join(entry.root, 'run');
  const p = { exts: path.join(CACHE, 'exts'), user: path.join(run, 'user'), folder: path.join(entry.root, entry.workspace), control: path.join(run, 'ctl') };
  for (const d of [p.exts, p.user, p.control]) fs.mkdirSync(d, { recursive: true });
  const env = cleanEnv(home);
  for (const k of ['XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_STATE_HOME', 'XDG_CACHE_HOME']) fs.mkdirSync(env[k], { recursive: true });

  const exe = VSCODE ? path.resolve(VSCODE)
    : await require('@vscode/test-electron').downloadAndUnzipVSCode({ version: VSCODE_VERSION, cachePath: path.join(CACHE, 'vscode') });
  const cli = path.join(path.dirname(exe), 'bin', 'code');
  const code = (a) => { const r = cp.spawnSync(cli, a, { env, encoding: 'utf8', maxBuffer: 64 << 20 }); return { status: r.status, out: `${r.stdout || ''}${r.stderr || ''}`.trim() }; };
  /* This extension depends on Agent Plus, so Agent Plus goes in first. */
  for (const file of [AGENT_PLUS, VSIX]) {
    const r = code(['--install-extension', file, '--force', `--extensions-dir=${p.exts}`, `--user-data-dir=${p.user}`]);
    if (r.status !== 0) throw new Error(`installing ${file}: ${r.out}`);
  }
  log('installed', code(['--list-extensions', '--show-versions', `--extensions-dir=${p.exts}`, `--user-data-dir=${p.user}`]).out.replace(/\n/g, ', '));
  writeSettings(p.user, { 'opencodeAgentPlus.model': entry.model, 'opencodeAgentPlus.opencode.path': bin });
  const [main, other] = entry.sessions;
  const stopSleep = detachSleep(env, main, p.folder);

  const playwright = require('playwright-core');
  const w = await win.open({ exe, profile: p, env, playwright, log: path.join(run, 'vscode.log'), size: SIZE, scale: SCALE });
  const { page, call } = w;
  const exec = (command, ...a) => call(`await vscode.commands.executeCommand(${JSON.stringify(command)}, ...arg); return true;`, a);
  const snap = async (name, clip) => {
    await exec('notifications.hideToasts').catch(() => {});
    const c = { x: Math.round(clip.x), y: Math.round(clip.y), width: Math.round(clip.width), height: Math.round(clip.height) };
    await page.screenshot({ path: path.join(OUT, `${name}.png`), animations: 'disabled', clip: c });
    log('shot', name, `${c.width * SCALE}x${c.height * SCALE}`);
  };
  const part = (id) => page.evaluate((id) => {
    const e = document.getElementById(id);
    if (!e || !e.offsetWidth) return null;
    const b = e.getBoundingClientRect();
    return { x: b.left, y: b.top, width: b.width, height: b.height };
  }, id);
  /* The whole window less the title bar and the status bar, which show the window's name. */
  const body = async () => {
    const t = await part('workbench.parts.titlebar'), s = await part('workbench.parts.statusbar');
    const top = t ? t.y + t.height : 0, bottom = s ? s.y : await page.evaluate(() => innerHeight);
    return { x: 0, y: top, width: await page.evaluate(() => innerWidth), height: bottom - top };
  };
  const editor = () => part('workbench.parts.editor');
  const sidebar = () => part('workbench.parts.sidebar');
  /* A box in the window around the elements `selectors` pick in frame `f`, with `pad` CSS pixels around them. */
  const around = async (f, selectors, pad = 8) => {
    const boxes = [];
    for (const s of selectors) { const h = await f.$(s); const b = h && await h.boundingBox(); if (b) boxes.push(b); }
    if (!boxes.length) return null;
    const x = Math.min(...boxes.map((b) => b.x)) - pad, y = Math.min(...boxes.map((b) => b.y)) - pad;
    const r = Math.max(...boxes.map((b) => b.x + b.width)) + pad, bt = Math.max(...boxes.map((b) => b.y + b.height)) + pad;
    return { x: Math.max(0, x), y: Math.max(0, y), width: r - Math.max(0, x), height: bt - Math.max(0, y) };
  };
  const away = async () => { await page.mouse.move(2, 450); await sleep(300); };
  /* Widens the side bar to `to` CSS pixels by dragging the sash on its right edge. */
  const widen = async (to = 460) => {
    const sb = await sidebar();
    if (!sb || sb.width >= to - 4) return;
    const x = sb.x + sb.width, y = sb.y + sb.height / 2;
    await page.mouse.move(x - 1, y);
    await page.mouse.down();
    await page.mouse.move(sb.x + to, y, { steps: 8 });
    await page.mouse.up();
    await sleep(500);
  };
  /* The chat page of conversation `id`, opened in front. */
  const openChat = async (id) => {
    await exec('opencodeAgentPlus.openConversation', id);
    const f = await until(async () => {
      const g = await frameWith(page, '#input', 3000);
      return g && await g.evaluate(() => document.querySelectorAll('#log .msg.user').length > 0) ? g : null;
    }, 90000, 500);
    if (!f) throw new Error(`conversation ${id} did not open with its messages in 90 s`);
    await until(() => f.evaluate(() => !/Loading models/.test(document.getElementById('model').textContent)), 60000, 500);
    await sleep(2500);
    return f;
  };
  /* Scrolls the log so that your message containing `text` is at the top. */
  const toMessage = (f, text) => f.evaluate((t) => {
    const m = [...document.querySelectorAll('#log .msg.user')].find((e) => e.textContent.includes(t));
    const l = document.getElementById('log');
    if (!m) return false;
    l.scrollTop += m.getBoundingClientRect().top - l.getBoundingClientRect().top - 8;
    return true;
  }, text);
  const idle = (f) => f.evaluate(() => document.getElementById('stop').hidden && !document.querySelector('#log .permission:not(.settled), #log .question:not(.settled)'));

  try {
    await w.hostUp();
    await sleep(4000);
    await exec('workbench.action.closeAuxiliaryBar').catch(() => {});
    await exec('workbench.action.closePanel').catch(() => {});
    await exec('workbench.view.extension.agentPlusSessions');
    await sleep(2000);
    await widen();
    if (other) await openChat(other);
    let chat = await openChat(main);

    if (want('overview')) {
      await toMessage(chat, entry.overview);
      await away();
      await snap('overview', await body());
    }
    if (want('chat-page')) {
      await toMessage(chat, entry.overview);
      await away();
      await snap('chat-page', await editor());
    }
    if (want('plan-bar')) {
      /* The bar shows a bubble's rows in a list above it while the pointer rests on the bubble, and closes the list when
         the page reports that the pointer left the bar. Taking a screenshot makes the page report that, so the report is
         held back for the moment of the picture and handed to the bar afterwards, which closes the list. */
      const listBox = async () => { const h = await chat.$('[data-agent-plus-plan-bar-list]'); const b = h && await h.boundingBox(); return b && b.height > 0 ? b : null; };
      const hold = (on) => chat.evaluate((on) => {
        if (on) {
          window.readmeShotsHold = (e) => { if (e.target && e.target.closest && e.target.closest('[data-agent-plus-plan-bar]')) e.stopImmediatePropagation(); };
          for (const t of ['mouseleave', 'mouseout']) window.addEventListener(t, window.readmeShotsHold, true);
        } else if (window.readmeShotsHold) {
          for (const t of ['mouseleave', 'mouseout']) window.removeEventListener(t, window.readmeShotsHold, true);
          delete window.readmeShotsHold;
          document.querySelector('[data-agent-plus-plan-bar]').dispatchEvent(new MouseEvent('mouseleave'));
        }
      }, on);
      await chat.evaluate(() => { const l = document.getElementById('log'); l.scrollTop = l.scrollHeight; });
      await sleep(600);
      const bubble = await chat.$('[data-agent-plus-plan-bar] .apb-b');
      const b = bubble && await bubble.boundingBox();
      if (!b) log('no plan bar: plan-bar skipped');
      else {
        await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 6 });
        if (!await until(listBox, 4000, 100)) log('the plan bar showed no list: plan-bar skipped');
        else {
          await hold(true);
          await sleep(300);
          await snap('plan-bar', await around(chat, ['[data-agent-plus-plan-bar-list]', '[data-agent-plus-plan-bar]', '#composer']));
          if (!await listBox()) log('the plan bar closed its list during the shot: plan-bar is not usable');
          await hold(false);
        }
      }
      await away();
      if (await until(async () => !await listBox(), 3000, 200) !== true) log('the plan bar list stayed open after the shot');
    }
    if (want('permission') || want('agent-map')) {
      await chat.fill('#input', entry.livePrompt);
      await chat.press('#input', 'Enter');
      const asked = await until(() => chat.$('#log .permission:not(.settled) button[data-decision="allowOnce"]'), 300000, 1000);
      if (!asked) log('no permission request came in 5 minutes: permission skipped');
      else {
        await sleep(1500);
        if (want('permission')) { await away(); await snap('permission', await editor()); }
        await chat.click('#log .permission:not(.settled) button[data-decision="allowOnce"]');
      }
      const end = Date.now() + 300000;
      while (Date.now() < end) {
        if (await chat.$('#log .permission:not(.settled) button[data-decision="allowOnce"]')) await chat.click('#log .permission:not(.settled) button[data-decision="allowOnce"]').catch(() => {});
        if (await idle(chat)) break;
        await sleep(1000);
      }
      await sleep(3000);
    }
    if (want('agent-map')) {
      const pill = await until(() => chat.evaluate(() => { const b = document.getElementById('background'); return b && !b.hidden && /detached/.test(b.textContent); }), process.platform === 'linux' ? 45000 : 1, 1000);
      if (!pill) log('the background pill counted no detached command: agent-map skipped');
      else {
        await chat.click('#background summary');
        await until(() => chat.$('.map-dialog'), 5000, 200);
        await sleep(1200);
        await away();
        await snap('agent-map', await around(chat, ['.map-dialog'], 12));
        await page.keyboard.press('Escape');
        await sleep(400);
      }
    }
    if (want('model-list')) {
      await chat.click('#model');
      await until(() => chat.evaluate(() => !document.getElementById('modelMenu').hidden), 5000, 200);
      await sleep(800);
      await snap('model-list', await around(chat, ['#modelMenu', '#composer']));
      await page.keyboard.press('Escape');
      await sleep(400);
    }
    if (want('outline')) {
      await chat.click('#navBtn');
      await sleep(800);
      await away();
      await snap('outline', await editor());
      await chat.click('#navBtn');
      await sleep(400);
    }
    if (want('file-links')) {
      const reply = await chat.evaluateHandle(() => [...document.querySelectorAll('#log .msg.reply')].reverse().find((r) => r.querySelector('a.file-link')) || null);
      const el = reply.asElement();
      if (!el) log('no reply with a file link: file-links skipped');
      else {
        await el.evaluate((r) => { const l = document.getElementById('log'); l.scrollTop += r.getBoundingClientRect().top - l.getBoundingClientRect().top - 40; });
        await sleep(600);
        await away();
        const b = await el.boundingBox();
        const e = await editor();
        await snap('file-links', { x: e.x, y: Math.max(e.y, b.y - 24), width: e.width, height: Math.min(b.height + 48, e.height) });
      }
    }
    if (want('tab-menu')) {
      await page.click('.tabs-container .tab.active', { button: 'right' });
      await page.locator('.monaco-menu .action-label', { hasText: 'Rename Conversation' }).first().waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
      await sleep(500);
      const tab = await page.$('.tabs-container .tab.active'), menu = await page.$('.monaco-menu');
      const a = tab && await tab.boundingBox(), m = menu && await menu.boundingBox();
      if (a && m) {
        const x = Math.min(a.x, m.x) - 8, y = a.y - 4;
        await snap('tab-menu', { x, y, width: Math.max(a.x + a.width, m.x + m.width) + 8 - x, height: m.y + m.height + 8 - y });
      } else log('no tab menu: tab-menu skipped');
      await page.keyboard.press('Escape');
      await sleep(400);
    }
    if (want('message-box')) {
      const file = path.join(p.folder, entry.selection.file);
      await call(`const d = await vscode.workspace.openTextDocument(arg.file);
        const e = await vscode.window.showTextDocument(d, { viewColumn: vscode.ViewColumn.Beside, preview: false });
        e.selection = new vscode.Selection(arg.from, 0, arg.to, 0); e.revealRange(e.selection); return true;`, { file, from: entry.selection.from, to: entry.selection.to });
      await sleep(1500);
      chat = await frameWith(page, '#input', 20000);
      await until(() => chat.evaluate(() => !document.getElementById('ctxPill').hidden), 10000, 300);
      await sleep(800);
      await away();
      await snap('message-box', await editor());
      await exec('workbench.action.closeActiveEditor').catch(() => {});
      await sleep(800);
    }
    if (want('conversations-list') || want('new-bar')) {
      await exec('workbench.view.extension.agentPlusSessions');
      await sleep(2500);
      await away();
      const sb = await sidebar();
      if (want('conversations-list')) await snap('conversations-list', { x: sb.x, y: sb.y, width: sb.width, height: Math.min(sb.height, 330) });
      if (want('new-bar')) await snap('new-bar', { x: sb.x, y: sb.y, width: sb.width, height: 119 });
    }
  } finally {
    await w.close();
    stopSleep();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });

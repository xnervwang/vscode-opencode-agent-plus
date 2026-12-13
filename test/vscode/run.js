// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * node test/vscode/run.js --local --vscode <executable> --out <dir> [--agent-plus <.vsix>] [--backend fake|opencode]
 *   [--opencode <executable>] [--model <provider/model>] [--aws-profile <name>] [--aws-region <region>]
 *   [--deps <folder with node_modules>] [--fonts <fonts.conf>]
 *   [--vsix <.vsix>] [--restricted | --download | --steward | --title-order [--claude-code <id or .vsix>] [--codex <id or .vsix>]]
 * CI=true node test/vscode/run.js --out <dir> --agent-plus <.vsix> [--vsix <.vsix>] [--cache <folder>] [--restricted]
 *
 * Packs this extension (build/pack-vsix.js), or uses the .vsix given with --vsix, installs it and Agent Plus into a
 * profile of its own, starts that VS Code (under xvfb-run on Linux) and goes through the steps below, saving a
 * screenshot of each to <out>/shots with a look.json that test/vscode/LOOK.md explains. `fake` (the default) puts
 * test/vscode/fake-backend.js behind the chat; `opencode` uses the real backend with the OpenCode at --opencode and
 * the AWS profile given with --aws-profile (AWS_PROFILE when it is left out), for a run against a real model.
 * With OpenCode 2 the page's mode and effort pickers are switched and the next turns checked against what OpenCode
 * recorded, a subagent's session stays out of the list and the turn OpenCode starts after the subagent finishes shows in
 * the page, the model adds a row to the work plan with the plugin's tool and Agent Plus's Work plan view shows it,
 * and with the token mode switched to Interface the next message gets no plan; then a command picked from the / list
 * compacts the conversation, a pasted image (with Claude Haiku 4.5), a file picked with @ and an editor selection go with
 * a message, a subagent's progress shows on its card, and the question tool's form is answered in the page; the plan bar
 * shows the plan's row and opens the Work plan view, the conversation is renamed from its tab's menu, a delivery through
 * the source is refused while a request waits, and a reply in a tab not in front puts an envelope after its title. The
 * chat tab's icon is checked for its state dot. Then a permission request is answered from its diff's title bar, the
 * conversation is rewound (cancelled first, which puts the files back, then for real, in a workspace with an empty git
 * repository so OpenCode can restore files), a reply shows a local image, a shell command moved to the background shows
 * on the background pill until it ends, Esc stops a turn, the info box and the MCP list show, and a fork opens from the
 * tab's menu, listed beside the conversation in Agent Plus's session list. After the reload a replayed message keeps the
 * time it was sent, and when a reload stops a turn that waits on a request, one notification says so. A supervisor's
 * message delivered through the source goes into the conversation past the draft in the
 * message box, waits in the queue during a turn, and shows its badge in both languages, both themes and a narrow log
 * (lib/supervisor-message.js). On the fake backend, a conversation led by a stand-in supervisor with a plan row waiting
 * on the build is checked with the clock set ahead: its lead is told after half an hour idle and an hour later, not
 * while a background command runs, and not for a row waiting on the user; its plan bar names the lead in English,
 * in Chinese and in a narrow bar (lib/unwatched.js). The icons are shot in the
 * Extensions view, and on Agent Plus's rows once a second source is registered (Agent Plus draws a source's logo only
 * then). The fake run goes through Agent Plus's session list with this extension's conversations (lib/session-list.js):
 * their rows, dots and stripes, the actions OpenCode carries out, Recently closed, Find Conversation, the New bar, Account & usage, and the look in both themes and a narrow side bar.
 * With an Agent Plus that keeps temporary conversations, one started from the New bar's hourglass has the hourglass on
 * its tab, stays out of that list, and is deleted from the notification that comes when its tab closes
 * (lib/temporary.js). A chat page whose script is missing when it opens is built again and works once the file is back
 * (lib/page-rebuild.js). On the fake backend, one of this extension's conversations messages another with the plugin's
 * message_conversation tool, stand-ins for Claude Code Plus's and Codex Plus's conversations message it too
 * (lib/messages.js). On the fake backend too, one of this extension's conversations supervises another: it calls
 * supervise_list and supervise_relay, the test plays the Claude Code Plus window that takes the request and has Agent
 * Plus confirm it with this extension, and the other conversation shows it as a message its supervisor sent for the
 * user (lib/supervisors.js). Agent Plus's closeConversation() closes an idle conversation's tab, and a busy one's only
 * when the call is confirmed; resumeConversation() then reopens the idle one with a message, and the conversation
 * replies (lib/conversation-actions.js). Agent Plus's setModel() moves a conversation to another model and effort: its
 * picker shows them, a notice names the supervisor, and its model file records the change (lib/supervisor-model.js).
 * Last, later versions of this extension are installed while the window runs this
 * one, from the window and from the command line; the window shows one notice for each, with a Reload Window button
 * (lib/update-notice.js). With OpenCode 1 the notice that the work plan needs OpenCode 2 is shown once, the / and @
 * lists, question forms and compaction line show only what it offers, and its tab offers Fork but not Rename. The
 * plugin writes what it does to <out>/plugin.jsonl (OPENCODE_AGENT_PLUS_PLAN_LOG).
 * After its own steps, the fake run also goes through the OpenCode 2 steps: with OPENCODE_AGENT_PLUS_FAKE_DEMO=1 the fake
 * backend answers the same prompts (fake-backend.js PROMPTS), and lib/gap-ci.js reads what it recorded where OpenCode's
 * own record is read. Its plan row is a plan file the test writes; the plugin's own steps (its tool, its injection) are
 * left to the real runs. Before the reload three chat tabs are open, one behind another and one in a split to the
 * right; after it each is back in its group with its own conversation.
 * --restricted runs test/vscode/lib/restricted.js instead: the folder untrusted, then trusted.
 * --steward runs test/vscode/lib/steward.js instead, with the real backend and OpenCode 2: a stand-in for Claude Code Plus's
 * source names a lead and an observer for the conversation, and the model hands messages to the lead while the lead
 * changes, is closed and goes away, until the stand-in names no supervisor.
 * --title-order runs test/vscode/lib/title-order.js instead, on the fake backend, with Claude Code and Codex installed;
 * it checks where their editor title buttons and this extension's land.
 * --download runs test/vscode/lib/download.js instead, with the real backend and no OpenCode to find (no --opencode, no
 * setting, PATH without a folder holding one): the notification's button downloads OpenCode from GitHub.
 * OPENCODE_AGENT_PLUS_UI_STEPS, a regular expression of the step names in test/vscode/lib/steps.js, takes only the steps
 * it matches and the earlier ones they rely on; each step prints its name as it starts. A failed check keeps a screenshot
 * and each frame's visible text in <out>/failures, and VS Code's logs are copied to <out>/vscode-logs at the end.
 * Exits non-zero if a check fails. Needs playwright-core (found through --deps or NODE_PATH). --fonts gives VS Code a
 * fontconfig file of its own, for a machine with no CJK font, where Chinese text would be drawn as boxes.
 * With CI=true and no --vscode, the version of VS Code in VSCODE_VERSION is downloaded with @vscode/test-electron
 * (found the same way) into --cache, by default a folder under RUNNER_TEMP or the system's temporary folder. The fake
 * and the Restricted Mode runs work on Linux, macOS and Windows; on the last two the window opens without xvfb-run.
 *
 * Under `node --test` this file does nothing: the default test patterns pick up every .js under test/.
 */
if (process.env.NODE_TEST_CONTEXT) return;

const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const HERE = __dirname;
const ROOT = path.resolve(HERE, '..', '..');
const args = process.argv.slice(2);
const flag = (name, d = '') => { const i = args.indexOf(name); if (i < 0) return d; const v = args[i + 1] || ''; args.splice(i, 2); return v; };
const has = (name) => { const i = args.indexOf(name); if (i < 0) return false; args.splice(i, 1); return true; };

const LOCAL = has('--local');
const EXE = flag('--vscode');
const VSIX = flag('--vsix');
const CACHE = flag('--cache');
/* The same VS Code as the local runs use; OPENCODE_AGENT_PLUS_VSCODE_VERSION sets another for a CI=true run, such as stable. */
const VSCODE_VERSION = process.env.OPENCODE_AGENT_PLUS_VSCODE_VERSION || '1.147.0';
const OUT = path.resolve(flag('--out', path.join(os.tmpdir(), `opencode-agent-plus-ui-${Date.now()}`)));
/* 1.4.0 or later: the plan bar needs Agent Plus's planSummary. Without --agent-plus, the newest package built in a
   vscode-agent-plus checkout beside this repository. */
function siblingAgentPlus() {
  const dir = path.join(ROOT, '..', 'vscode-agent-plus', 'build');
  const found = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /^xnervwang\.agent-plus-[\d.]+\.vsix$/.test(f)) : [];
  const v = (f) => f.match(/([\d.]+)\.vsix$/)[1].split('.').map(Number);
  found.sort((a, b) => { const x = v(a), y = v(b); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; });
  return found.length ? path.join(dir, found[found.length - 1]) : '';
}
const AGENT_PLUS = flag('--agent-plus') || siblingAgentPlus();
const DOWNLOAD = has('--download');
const BACKEND = DOWNLOAD ? 'opencode' : flag('--backend', 'fake');
const OPENCODE = flag('--opencode');
const MODEL = flag('--model', BACKEND === 'fake' ? 'fake/fake-small' : 'amazon-bedrock/us.xai.grok-4.7');
const AWS = { profile: flag('--aws-profile', process.env.AWS_PROFILE || ''), region: flag('--aws-region', process.env.AWS_REGION || 'us-east-1') };
const DEPS = flag('--deps');
const FONTS = flag('--fonts');
const RESTRICTED = has('--restricted');
const STEWARD_RUN = has('--steward');
const TITLE_ORDER = has('--title-order');
const ID = 'xnervwang.opencode-agent-plus';
const HAIKU = 'amazon-bedrock/us.anthropic.claude-haiku-4-5-20251001-v1:0';

/* A PNG of one colour, for the paste step. */
function solidPng(r, g, b, size = 32) {
  const zlib = require('zlib');
  const table = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const x of buf) c = table[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => {
    const t = Buffer.from(type, 'ascii');
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const sum = Buffer.alloc(4); sum.writeUInt32BE(crc(Buffer.concat([t, data])));
    return Buffer.concat([len, t, data, sum]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: size }, () => [r, g, b]).flat())]);
  const raw = Buffer.concat(Array.from({ length: size }, () => row));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/* An empty git repository, made without running git: OpenCode keeps file snapshots, and so can rewind files, only
   inside a git repository. */
function emptyGitRepo(dir) {
  const g = path.join(dir, '.git');
  for (const d of ['objects/info', 'objects/pack', 'refs/heads', 'refs/tags', 'info']) fs.mkdirSync(path.join(g, d), { recursive: true });
  fs.writeFileSync(path.join(g, 'HEAD'), 'ref: refs/heads/main\n');
  fs.writeFileSync(path.join(g, 'config'), '[core]\n\trepositoryformatversion = 0\n\tfilemode = true\n\tbare = false\n');
  fs.writeFileSync(path.join(g, 'info', 'exclude'), '');
}

/* Converts a time the page shows (HH:MM:SS for today, MM/DD HH:MM:SS for another day, YYYY/MM/DD HH:MM:SS for another
   year, in the page's local time) to epoch milliseconds; the date it leaves out is that of `near`. */
function pageTime(text, near) {
  const m = /(?:(?:(\d{4})\/)?(\d\d)\/(\d\d) )?(\d\d):(\d\d):(\d\d)/.exec(String(text || ''));
  if (!m) return 0;
  const n = new Date(near);
  const year = m[1] ? Number(m[1]) : n.getFullYear();
  const month = m[2] ? Number(m[2]) - 1 : n.getMonth();
  const day = m[3] ? Number(m[3]) : n.getDate();
  return new Date(year, month, day, Number(m[4]), Number(m[5]), Number(m[6])).getTime();
}

const need = (name) => require(DEPS ? path.join(DEPS, 'node_modules', name) : name);
const { open, until, sleep, frameWith, pickModel } = require('./lib/window');
const restricted = require('./lib/restricted');
const downloading = require('./lib/download');
const stewarding = require('./lib/steward');
const titleOrder = require('./lib/title-order');
const gapCi = require('./lib/gap-ci');
const sessionList = require('./lib/session-list');
const stepFilter = require('./lib/steps');
const { stepLog } = require('./lib/step-log');

/* VS Code's environment: none of the variables that would send the install to the VS Code running this script. A home
   given stands on Windows for the profile folders too, which Node's os.homedir() and the AppData lookups read there. */
function cleanEnv(home, extra) {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^(VSCODE_|ELECTRON_)/.test(k) || k === 'LD_LIBRARY_PATH') delete env[k];
  /* With a home of its own the window finds Claude Code Plus's folder in it, which the supervisors step writes to. */
  if (home) delete env.CLAUDE_CONFIG_DIR;
  const homes = !home ? {} : process.platform === 'win32'
    ? { HOME: home, USERPROFILE: home, APPDATA: path.join(home, 'AppData', 'Roaming'), LOCALAPPDATA: path.join(home, 'AppData', 'Local') }
    : { HOME: home };
  return { ...env, ...homes, ...extra };
}

/* VS Code's command line tool for `exe`, where @vscode/test-electron's resolveCliPathFromVSCodeExecutablePath finds it;
   on Windows a .cmd, which only a shell runs. */
function cliOf(exe) {
  const windows = process.platform === 'win32';
  const cli = windows ? path.join(path.dirname(exe), 'bin', 'code.cmd')
    : process.platform === 'darwin' ? path.resolve(exe, '..', '..', 'Resources', 'app', 'bin', 'code') : path.join(path.dirname(exe), 'bin', 'code');
  if (!fs.existsSync(cli)) throw new Error(`no VS Code command line tool at ${cli}`);
  return (argv, env) => {
    const r = windows
      ? cp.spawnSync(`"${cli}"`, argv.map((a) => `"${a}"`), { env, encoding: 'utf8', maxBuffer: 64 << 20, shell: true, windowsHide: true })
      : cp.spawnSync(cli, argv, { env, encoding: 'utf8', maxBuffer: 64 << 20 });
    return { status: r.status, out: `${r.stdout || ''}${r.stderr || ''}`.trim() };
  };
}

function writeSettings(user, extra) {
  fs.mkdirSync(path.join(user, 'User'), { recursive: true });
  fs.writeFileSync(path.join(user, 'User', 'settings.json'), JSON.stringify({
    'telemetry.telemetryLevel': 'off', 'extensions.autoUpdate': false, 'extensions.autoCheckUpdates': false, 'update.mode': 'none',
    'workbench.startupEditor': 'none', 'workbench.tips.enabled': false, 'security.workspace.trust.enabled': false,
    'workbench.colorTheme': 'Default Dark Modern', 'chat.disableAIFeatures': true, 'git.enabled': false,
    'window.dialogStyle': 'custom', 'workbench.editor.wrapTabs': true, 'agentPlus.webviewRequestLimit': 'leave',
    'workbench.secondarySideBar.defaultVisibility': 'hidden',
    /* Draws context menus in the page on macOS too, as on Linux and Windows, so that a tab's menu can be read and
       clicked. */
    'window.menuStyle': 'custom',
    /* macOS runners give VS Code a 1024 by 677 window, where the chat page drops its outline column. Two steps of zoom
       out give the page about the 1440 by 900 it has on Linux. */
    ...(process.platform === 'darwin' && process.env.CI === 'true' ? { 'window.zoomLevel': -2 } : {}),
    ...extra,
  }, null, 2));
}

/* OpenCode processes still running with this run's state folder in their environment (a background service an OpenCode
   subcommand without --standalone would have left); they are stopped. Linux only, where /proc shows another process's
   environment. */
function stopLeftovers(stateDir) {
  if (process.platform !== 'linux' || !stateDir) return 'no leftover check on this platform';
  const left = [];
  for (const pid of fs.readdirSync('/proc').filter((n) => /^\d+$/.test(n))) {
    let environ = '';
    try { environ = fs.readFileSync(`/proc/${pid}/environ`, 'utf8'); } catch (_) { continue; }
    if (!environ.split('\0').includes(`XDG_STATE_HOME=${stateDir}`)) continue;
    let cmd = '';
    try { cmd = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0').join(' ').trim(); } catch (_) { /* gone */ }
    if (!/opencode/.test(cmd)) continue;
    left.push(`${pid} ${cmd.slice(0, 80)}`);
    try { process.kill(Number(pid), 'SIGTERM'); } catch (_) { /* gone */ }
  }
  return left.length ? `stopped OpenCode processes left by this run: ${left.join('; ')}` : 'no OpenCode process of this run was left running';
}

async function main() {
  if (!LOCAL && process.env.CI !== 'true') throw new Error('runs only where CI=true, or with --local: it starts VS Code and installs extensions');
  if (!EXE && process.env.CI !== 'true') throw new Error('--vscode <executable> is needed: only a CI=true run downloads VS Code');
  if (EXE && !fs.existsSync(EXE)) throw new Error(`no VS Code at ${EXE}`);
  if (VSIX && !fs.existsSync(VSIX)) throw new Error(`no .vsix at ${VSIX}`);
  if (DOWNLOAD && (OPENCODE || RESTRICTED)) throw new Error('--download finds no OpenCode: it takes neither --opencode nor --restricted');
  if (BACKEND !== 'fake' && !DOWNLOAD && !AWS.profile) throw new Error('--backend opencode needs the AWS profile to sign in with: pass --aws-profile <name> or set AWS_PROFILE');
  if (TITLE_ORDER && (DOWNLOAD || RESTRICTED || STEWARD_RUN || BACKEND !== 'fake')) throw new Error('--title-order runs on the fake backend alone');
  if (STEWARD_RUN && (DOWNLOAD || RESTRICTED || BACKEND === 'fake')) throw new Error('--steward needs --backend opencode, and neither --download nor --restricted');
  if (!AGENT_PLUS || !fs.existsSync(AGENT_PLUS)) throw new Error(`no Agent Plus .vsix${AGENT_PLUS ? ` at ${AGENT_PLUS}` : ' beside this repository'}; pass --agent-plus <.vsix>`);
  /* The steps this run takes (lib/steps.js), or null for all of them. */
  const RUN = RESTRICTED ? 'restricted' : DOWNLOAD ? 'download' : STEWARD_RUN ? 'steward' : TITLE_ORDER ? 'title-order' : '';
  const only = process.env.OPENCODE_AGENT_PLUS_UI_STEPS || '';
  const picked = stepFilter.chosen(only, RUN);
  if (picked && !picked.size) {
    console.log(`  note  OPENCODE_AGENT_PLUS_UI_STEPS (${only}) picks none of this run's steps; nothing to run`);
    return;
  }
  if (picked) console.log(`  note  OPENCODE_AGENT_PLUS_UI_STEPS (${only}) picks ${[...picked].join(', ')}`);
  const playwright = need('playwright-core');
  const exe = EXE || await need('@vscode/test-electron').downloadAndUnzipVSCode({ version: VSCODE_VERSION,
    cachePath: path.resolve(CACHE || path.join(process.env.RUNNER_TEMP || os.tmpdir(), 'opencode-agent-plus-vscode')) });

  /* Resolved, since macOS's temporary folder is a link and Windows's can come in its short 8.3 form. */
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(process.env.RUNNER_TEMP || os.tmpdir(), 'opencode-agent-plus-ui-')));
  const shots = path.join(OUT, 'shots');
  fs.mkdirSync(shots, { recursive: true });
  const p = { exts: path.join(root, 'exts'), user: path.join(root, 'user'), folder: path.join(root, 'ws'), control: path.join(root, 'ctl'),
    home: path.join(root, 'home'), agentHome: path.join(root, 'agent-home') };
  for (const d of Object.values(p)) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(p.folder, 'README.md'), '# Demo project\n');
  fs.writeFileSync(path.join(p.folder, 'notes.txt'), 'Some notes.\n');
  fs.mkdirSync(path.join(p.folder, 'src'));
  fs.writeFileSync(path.join(p.folder, 'src', 'sum.js'), 'module.exports = (a, b) => a + b;\n');
  fs.writeFileSync(path.join(p.folder, 'codeword.txt'), 'The code word is KIWI-93.\n');
  fs.writeFileSync(path.join(p.folder, 'colours.txt'), 'Colours of the week.\nThe colour of the day is MAGENTA.\nThat is all.\n');
  const prepared = RESTRICTED ? restricted.prepareFolder(p.folder, root) : null;
  console.log(`temporary root ${root}; results in ${OUT}`);

  const vsix = VSIX ? path.resolve(VSIX) : path.join(root, 'opencode-agent-plus.vsix');
  if (VSIX) console.log(`this extension from ${vsix}`);
  else {
    const pack = cp.spawnSync(process.execPath, [path.join(ROOT, 'build', 'pack-vsix.js'), ROOT, '--out', vsix], { encoding: 'utf8' });
    if (pack.status !== 0) throw new Error(`packing failed: ${pack.stderr}`);
    console.log(pack.stdout.trim());
  }

  /*
   * The real backend signs in with the AWS profile of --aws-profile, given through the extension's own settings, so that
   * run keeps the real home (the profile's credential_process reads it); OpenCode's data, config, state and cache
   * folders all go under <out>/xdg, away from the user's own OpenCode. The fake one gets a home of its own.
   */
  const real = BACKEND !== 'fake';
  if (real) emptyGitRepo(p.folder);
  const xdg = path.join(OUT, 'xdg');
  const xdgEnv = real ? { XDG_CONFIG_HOME: path.join(xdg, 'config'), XDG_DATA_HOME: path.join(xdg, 'data'), XDG_STATE_HOME: path.join(xdg, 'state'), XDG_CACHE_HOME: path.join(xdg, 'cache') } : {};
  for (const d of Object.values(xdgEnv)) fs.mkdirSync(d, { recursive: true });
  /* Reads OpenCode's version line with this run's own folders (the fake backend reports OpenCode 2). */
  let line = 0;
  if (DOWNLOAD || !real) line = 2;
  else if (real) {
    const v = cp.spawnSync(OPENCODE || 'opencode', ['--version'], { env: { ...process.env, ...xdgEnv }, encoding: 'utf8' });
    const m = /(\d+)\.(\d+)\.(\d+)/.exec(`${v.stdout || ''}`);
    line = m ? Number(m[1]) : 0;
    console.log(`OpenCode ${m ? m[0] : 'of unknown version'}`);
    if (STEWARD_RUN && line < 2) throw new Error('--steward needs OpenCode 2: the handoff is a tool of the work plan plugin');
  }
  const planLog = path.join(OUT, 'plugin.jsonl');
  const env = cleanEnv(real ? '' : p.home, {
    OPENCODE_AGENT_PLUS_HOME: p.agentHome, OPENCODE_AGENT_PLUS_TEST_CONTROL: '1', ...xdgEnv, ...(FONTS ? { FONTCONFIG_FILE: path.resolve(FONTS) } : {}),
    ...(real ? { OPENCODE_AGENT_PLUS_PLAN_LOG: planLog } : {}),
    ...(real ? {} : { OPENCODE_AGENT_PLUS_TEST_BACKEND: path.join(HERE, 'fake-backend.js') }),
    /* What OpenCode 2 offers (modes, efforts, commands, attachments, rewinding), for the steps the fake run shares with
       the real ones; Restricted Mode's run keeps the plain fake. */
    ...(real || RESTRICTED ? {} : { OPENCODE_AGENT_PLUS_FAKE_DEMO: '1' }),
  });
  if (real) for (const k of Object.keys(env)) if (/^AWS_/.test(k)) delete env[k];
  if (!real && process.platform === 'win32') for (const k of ['APPDATA', 'LOCALAPPDATA']) fs.mkdirSync(env[k], { recursive: true });
  if (DOWNLOAD) {
    const { env: bare, dropped } = downloading.withoutOpenCode(env);
    Object.assign(env, bare);
    if (dropped.length) console.log(`  note  left out of PATH, since they hold an opencode: ${dropped.join(', ')}`);
  }
  const code = cliOf(exe);
  const neighbours = TITLE_ORDER ? [flag('--claude-code', 'anthropic.claude-code'), flag('--codex', 'openai.chatgpt')] : [];
  for (const ext of [AGENT_PLUS, vsix, ...neighbours]) {
    const r = code(['--install-extension', ext, `--extensions-dir=${p.exts}`, `--user-data-dir=${p.user}`, '--force'], env);
    if (r.status !== 0) throw new Error(`installing ${ext} failed: ${r.out}`);
  }
  console.log(code(['--list-extensions', '--show-versions', `--extensions-dir=${p.exts}`, `--user-data-dir=${p.user}`], env).out);
  writeSettings(p.user, { 'opencodeAgentPlus.model': MODEL, ...(OPENCODE ? { 'opencodeAgentPlus.opencode.path': OPENCODE } : {}),
    ...(real ? { 'opencodeAgentPlus.bedrock.profile': AWS.profile, 'opencodeAgentPlus.bedrock.region': AWS.region } : {}), ...(RESTRICTED ? restricted.TRUST_SETTINGS : {}) });

  const steps = [];
  let failed = 0, passed = 0;
  /* The window once it opens, and the name of the step under way (set by `step` below). */
  let win = null, stepNow = RUN || 'start';
  /* A failed check saves the window as it was at that moment: <out>/failures/<n>-<step>.png, and beside it a .json with
     the check and each frame's address and visible text. */
  const KEPT_FAILURES = 20;
  const keeping = [];
  const keepFailure = async (n, what) => {
    const at = stepNow;
    const base = path.join(OUT, 'failures', `${String(n).padStart(2, '0')}-${at}`);
    fs.mkdirSync(path.dirname(base), { recursive: true });
    await win.page.screenshot({ path: `${base}.png`, timeout: 10000 }).catch(() => {});
    const frames = await Promise.all(win.page.frames().map(async (f) => ({ url: f.url(),
      text: String(await Promise.race([f.evaluate(() => (document.body ? document.body.innerText : '')).catch((e) => `not read: ${e.message}`),
        sleep(5000).then(() => 'not read: no answer in 5 s')])).slice(0, 20000) })));
    fs.writeFileSync(`${base}.json`, JSON.stringify({ check: what, step: at, frames }, null, 2));
  };
  const check = (cond, what, detail) => {
    if (cond) { passed++; console.log(`  ok    ${what}`); return true; }
    failed++;
    console.log(`  FAIL  ${what}${detail === undefined ? '' : `: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`);
    const n = failed;
    if (win && n <= KEPT_FAILURES) keeping.push(keepFailure(n, what).catch((e) => console.log(`  note  failure ${n} was not kept: ${e.message}`)));
    return false;
  };

  const w = await open({ exe, profile: p, env, playwright, log: path.join(OUT, 'vscode.log'), trust: RESTRICTED });
  win = w;
  const { page, call } = w;
  /* Clears VS Code's notice that its Agent Host did not start. On Linux with a glibc older than 2.28 the Agent Host's
     native module cannot load, and from VS Code 1.150 the notice comes after every start and reload, over the right end
     of the chat. VS Code has no setting that keeps the Agent Host from starting. notifications.clearAll would also
     remove the notifications that some steps take shots of. */
  const AGENT_HOST_FAILED = 'The Agent Host failed to start.';
  let agentHostCleared = 0, agentHostWatching = true;
  const clearAgentHostNotice = async () => {
    const item = page.locator('.notification-list-item').filter({ hasText: AGENT_HOST_FAILED }).first();
    if (!await item.isVisible().catch(() => false)) return;
    await item.locator('.codicon-notifications-clear').first().dispatchEvent('click').catch(() => {});
    agentHostCleared++;
  };
  const agentHostWatch = (async () => {
    while (agentHostWatching) {
      try { await clearAgentHostNotice(); } catch (_) { /* the window is reloading */ }
      /* Unreferenced, so that a run that fails before closeWindow() stops this loop still exits. */
      await new Promise((resolve) => setTimeout(resolve, 500).unref());
    }
  })();
  /* Starts step `name` of lib/steps.js if this run takes it: prints the name, which the failures that follow are kept
     under, and returns true. */
  const step = (name) => {
    if (picked && !picked.has(name)) return false;
    stepNow = name;
    console.log(`  step  ${name}`);
    return true;
  };
  /* Closes the window after the failures are saved, then copies VS Code's logs. */
  const closeWindow = async () => {
    agentHostWatching = false;
    await agentHostWatch;
    if (agentHostCleared) console.log(`  note  cleared VS Code's notice "${AGENT_HOST_FAILED}" ${agentHostCleared} time(s)`);
    await Promise.all(keeping);
    await w.close();
    try { fs.cpSync(path.join(p.user, 'logs'), path.join(OUT, 'vscode-logs'), { recursive: true }); } catch (e) { console.log(`  note  VS Code's logs were not copied: ${e.message}`); }
  };
  const drawn = await page.evaluate(() => ({ size: `${window.innerWidth} by ${window.innerHeight}`, version: (/Code\/([\d.]+)/.exec(navigator.userAgent) || [])[1] }))
    .catch(() => ({ size: 'of unknown size' }));
  console.log(`  note  VS Code ${drawn.version || 'of unknown version'} on ${process.platform}-${process.arch}, its window ${drawn.size}`);
  let previous = null;
  const logSince = stepLog({ page, call, logs: path.join(p.user, 'logs'), id: ID });
  /* A screenshot of the window and of one part of it, recorded in look.json with what was logged and shown since the
     one before. `settle` is the wait before it, for a state that lasts only a moment. */
  const shot = async (name, { features, expect, unchanged = null, part = null, frame = null, note, settle = 600 } = {}) => {
    await sleep(settle);
    await clearAgentHostNotice().catch(() => {});
    const full = path.join(shots, `${name}-full.png`);
    await page.screenshot({ path: full });
    let image = full;
    if (part) {
      const el = await page.$(part);
      if (el) { image = path.join(shots, `${name}.png`); await el.screenshot({ path: image }); }
    }
    /* The size of `image`, from its PNG header. */
    const head = fs.readFileSync(image);
    const size = { width: head.readUInt32BE(16), height: head.readUInt32BE(20) };
    steps.push({ name, features: features || [name], expect, unchanged, image: path.basename(image), full: path.basename(full),
      previous: previous ? path.basename(previous) : null, width: size.width, height: size.height, log: await logSince(), ...(note ? { note } : {}) });
    previous = full;
    fs.writeFileSync(path.join(shots, 'look.json'), JSON.stringify(steps, null, 2));
    void frame;
  };
  const ext = (body, arg, ms) => call(`const e = vscode.extensions.getExtension(${JSON.stringify(ID)}); const api = e.isActive ? e.exports : await e.activate(); ${body}`, arg, ms);
  /* The id the extension registered its conversations under: 'opencode' when every reader beside it declares it reads
     that one, else 'opencode-plus' (src/host/source-id.js). */
  const ownSource = async () => (await ext('return api.test.source ? api.test.source.id : "";')) || 'opencode-plus';
  /* The chat tab of conversation `id` as VS Code's tab API has it: its label and whether it is in front. */
  const tabOf = (id) => call(`const t = vscode.window.tabGroups.all.flatMap((g) => g.tabs).find((x) => x.input instanceof vscode.TabInputCustom && x.input.uri.path.split("/")[1] === arg);
    return t ? { label: t.label, active: t.isActive } : null;`, id);
  /* The image the tab strip draws as the icon of the tab whose label starts with `label`. */
  const iconOf = (label) => page.evaluate((t) => {
    for (const tab of document.querySelectorAll('.tabs-container .tab')) {
      const name = tab.querySelector('.label-name');
      if (!name || !name.textContent.startsWith(t)) continue;
      const icon = tab.querySelector('.monaco-icon-label-iconpath');
      return icon ? icon.style.backgroundImage : 'no icon element';
    }
    return 'no such tab';
  }, label);
  /* Opens the context menu of the tab whose label starts with `label` and returns its items; the menu stays open. */
  const tabMenu = async (label) => {
    await page.evaluate((t) => {
      for (const tab of document.querySelectorAll('.tabs-container .tab')) {
        const name = tab.querySelector('.label-name');
        tab.toggleAttribute('data-test-tab', !!name && name.textContent.startsWith(t));
      }
    }, label);
    await page.click('.tabs-container .tab[data-test-tab]', { button: 'right' });
    const first = page.locator('.monaco-menu .action-label').first();
    await first.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
    return (await page.locator('.monaco-menu .action-label').allTextContents()).map((x) => x.trim()).filter(Boolean);
  };
  /* Renames the conversation of the tab whose label starts with `label` from that tab's context menu. */
  const renameFromTab = async (label, title, shotName) => {
    const items = await tabMenu(label);
    if (!items.includes('Rename Conversation')) { await page.keyboard.press('Escape'); return { items, renamed: false }; }
    if (shotName) await shot(shotName, { features: ['rename from the tab'], expect: 'The context menu of the chat tab is open; among its entries is "Rename Conversation".' });
    await page.locator('.monaco-menu .action-label', { hasText: 'Rename Conversation' }).first().click();
    await page.waitForSelector('.quick-input-widget input', { state: 'visible', timeout: 10000 });
    await page.fill('.quick-input-widget input', title);
    await page.keyboard.press('Enter');
    return { items, renamed: true };
  };

  /* ---------- steps the fake and the real runs share ---------- */

  /* The chat page's links to other conversations: [{ session, source, text, tip }]. */
  const convLinks = (f) => f.evaluate(() => [...document.querySelectorAll('#log a.conv-link')].map((a) => ({ session: a.dataset.session, source: a.dataset.source, text: a.textContent, tip: a.title })));
  const activeUri = () => call('const t = vscode.window.tabGroups.activeTabGroup.activeTab; return t && t.input instanceof vscode.TabInputCustom ? "opencodeagentplus-session:/" + t.input.uri.path.split("/")[1] : null;');
  const closeChat = (id) => call(`const tabs = vscode.window.tabGroups.all.flatMap((g) => g.tabs).filter((t) => t.input instanceof vscode.TabInputCustom && t.input.uri.path.split("/")[1] === arg);
    await vscode.window.tabGroups.close(tabs); return true;`, id).catch(() => false);
  /* Clicks the page's last link to conversation `id`; resolves to the id of the chat tab in front after the click. */
  const followLink = async (f, id) => {
    await f.evaluate((sid) => { const a = [...document.querySelectorAll('#log a.conv-link')].reverse().find((x) => x.dataset.session === sid);
      const l = document.getElementById('log');
      if (a) l.scrollTop += a.getBoundingClientRect().top - l.getBoundingClientRect().top - l.clientHeight / 2; }, id);
    await f.click(`#log a.conv-link[data-session="${id}"] >> nth=-1`);
    return until(async () => { const u = await activeUri(); return u === `opencodeagentplus-session:/${id}` ? id : null; }, 20000);
  };
  /* The outline beside the log, and the messages in the log. */
  const outlineOf = (f) => f.evaluate(() => {
    const o = document.getElementById('outline'), b = document.getElementById('navBtn');
    return { shown: !o.hidden && o.getBoundingClientRect().width > 50, button: !b.hidden, pressed: b.getAttribute('aria-pressed'),
      rows: [...o.querySelectorAll('.outline-row')].map((r) => ({ kind: r.classList.contains('outline-compaction') ? 'compaction' : 'user', text: r.textContent })),
      users: document.querySelectorAll('#log .msg.user').length, compactions: document.querySelectorAll('#log .compaction').length };
  });
  /* Scrolls the log to its end, clicks the outline's row `n` (0 first) and says how far the message it names is from the
     top of the log, and whether it flashed. */
  const jumpWith = async (f, n) => {
    await f.evaluate(() => { const l = document.getElementById('log'); l.scrollTop = l.scrollHeight; });
    await f.click(`#outline .outline-user >> nth=${n}`);
    await sleep(300);
    return f.evaluate((i) => {
      const u = document.querySelectorAll('#log .msg.user')[i], l = document.getElementById('log');
      return u ? { offset: Math.round(u.getBoundingClientRect().top - l.getBoundingClientRect().top), flash: u.classList.contains('flash'), canScroll: l.scrollHeight > l.clientHeight + 4 } : null;
    }, n);
  };
  /* Whether the page itself is scrolled (only its log should be), and by how much it is taller than its frame. */
  const pageScroll = (f) => f.evaluate(() => ({ scrolled: document.scrollingElement.scrollTop, top: Math.round(document.getElementById('middle').getBoundingClientRect().top),
    over: document.scrollingElement.scrollHeight - document.scrollingElement.clientHeight }));
  /* Clears a hover label the pointer left behind (a tab's, or one from a button whose row went away) by hovering the
     activity bar's Explorer icon, then a spot of the bar with no icon, where the icon's own label goes too. The pointer
     stays there: the workbench hears nothing of a move into a chat page, so a label would stay up after one. */
  const dropHover = async () => {
    await page.hover('.activitybar .action-item [aria-label^="Explorer"]', { timeout: 3000 }).catch(() => {});
    await sleep(1200);
    const spot = await page.evaluate(() => {
      const bar = document.querySelector('.activitybar');
      if (!bar) return null;
      const b = bar.getBoundingClientRect(), x = Math.round(b.left + b.width / 2);
      for (let y = Math.round(b.bottom - 140); y > b.top; y -= 8) {
        const e = document.elementFromPoint(x, y);
        if (e && bar.contains(e) && !e.closest('.action-item')) return { x, y };
      }
      return null;
    }).catch(() => null);
    await page.mouse.move(spot ? spot.x : 24, spot ? spot.y : 600);
    await sleep(300);
  };
  /* The outline step. The rail's middle button opens the list of the user's messages, a click on a row scrolls to that
     message, and the button hides and shows the list again; the list is left closed. */
  const outlineStep = async (f, name, expect) => {
    await dropHover();
    if (!(await outlineOf(f)).shown) await f.click('#navBtn').catch(() => {});
    const o = await until(async () => { const x = await outlineOf(f); return x.shown && x.rows.filter((r) => r.kind === 'user').length === x.users && x.users > 0 ? x : null; }, 15000);
    const jump = o ? await jumpWith(f, 0) : null;
    const still = await pageScroll(f);
    if (still.over > 0) console.log(`  note  the chat page is ${still.over} px taller than its frame; only its log scrolls`);
    check(!!o && !!jump && jump.flash && (!jump.canScroll || Math.abs(jump.offset) <= 40) && still.scrolled === 0 && still.top === 0,
      'the list of your messages over the log has a row for each, and a click on the first scrolls the log to it, not the page', { outline: o || await outlineOf(f), jump, page: still });
    await shot(name, { features: ['conversation outline'], expect, part: '#workbench\\.parts\\.editor' });
    await f.click('#navBtn');
    const closed = await until(async () => { const x = await outlineOf(f); return !x.shown && x.button && x.pressed === 'false' ? x : null; }, 5000);
    await f.click('#navBtn');
    const back = await until(async () => { const x = await outlineOf(f); return x.shown && x.pressed === 'true' ? x : null; }, 5000);
    check(!!closed && !!back, "the rail's list button hides the list and shows it again", { closed, back });
    /* Typing in the list's filter box keeps only the rows whose message contains the typed words. */
    const word = await f.evaluate(() => { const u = [...document.querySelectorAll('#log .msg.user .bubble')].pop(); return u ? (u.textContent.match(/[A-Za-z]{4,}/g) || [u.textContent.trim()]).pop() : ''; });
    const filtered = async (q) => { await f.fill('#outline .outline-filter', q); await sleep(300);
      return f.evaluate(() => ({ rows: [...document.querySelectorAll('#outline .outline-row')].map((r) => r.title), none: !!document.querySelector('#outline .outline-none') })); };
    const hit = await filtered(word), miss = await filtered('zzqx no such words'), all = await filtered('');
    check(!!word && hit.rows.length >= 1 && hit.rows.every((t) => t.toLowerCase().includes(word.toLowerCase())) && !miss.rows.length && miss.none && all.rows.length === o.rows.length,
      'the filter box keeps the messages with the words typed, says when none match, and shows all again when emptied', { word, hit, miss, all: all.rows.length });
    await f.click('#navBtn');
    await until(async () => !(await outlineOf(f)).shown, 5000);
    /* The rail's other buttons: to the first message, to the end, and back to the message before. */
    const where = () => f.evaluate(() => { const l = document.getElementById('log'); return { top: l.scrollTop, end: l.scrollHeight - l.scrollTop - l.clientHeight }; });
    await f.click('#railTop'); await sleep(300);
    const atTop = await where();
    await f.click('#railBottom'); await sleep(300);
    const atEnd = await where();
    await f.click('#railPrev'); await sleep(300);
    const prev = await f.evaluate(() => { const l = document.getElementById('log').getBoundingClientRect().top;
      const u = [...document.querySelectorAll('#log .msg.user')].find((m) => m.classList.contains('flash'));
      return u ? Math.round(u.getBoundingClientRect().top - l) : null; });
    check(atTop.top === 0 && atEnd.end < 4 && prev !== null && Math.abs(prev) <= 40,
      "the rail's buttons scroll to the first message, to the end, and back to the message before, which flashes", { atTop, atEnd, prev });
    return o;
  };
  /* Which subagent items the page draws, and the state of the Subagents button. */
  const subagentView = (f) => f.evaluate(() => {
    const shown = (e) => !!e && getComputedStyle(e).display !== 'none' && !!e.getClientRects().length;
    const b = document.getElementById('subBtn');
    return { button: !b.hidden, text: b.textContent, pressed: b.getAttribute('aria-pressed'),
      cards: [...document.querySelectorAll('#log .tool.subagent')].map(shown),
      folded: [...document.querySelectorAll('#log .tool.sub-fold')].map((t) => ({ card: shown(t), child: shown(t.querySelector('.child')) })),
      hidden: [...document.querySelectorAll('#log .sub-hide')].map(shown),
      waiting: [...document.querySelectorAll('#log .permission:not(.settled), #log .question:not(.settled)')].filter((e) => e.querySelector('.from-sub:not([hidden])')).map(shown) };
  });
  if (DOWNLOAD) {
    try {
      await w.hostUp();
      await until(() => ext('return !!(api && api.test);'), 60000);
      await downloading.run({ page, call, ext, check, shot, until, sleep, frameWith, control: p.control, home: p.agentHome, env, xdgEnv });
    } catch (e) {
      check(false, 'the window steps ran to their end', (e && e.stack) || String(e));
      try { await shot('99-failure', { expect: 'The window as it was when the run failed.', note: String(e && e.message) }); } catch (_) { /* no window */ }
    } finally {
      await closeWindow();
      console.log(`  note  ${stopLeftovers(xdgEnv.XDG_STATE_HOME)}`);
    }
    console.log(`\nVS Code window: ${passed} passed, ${failed} failed; screenshots in ${shots}`);
    process.exitCode = failed ? 1 : 0;
    return;
  }

  if (RESTRICTED) {
    try {
      await w.hostUp();
      await until(() => ext('return !!(api && api.test);'), 60000);
      await restricted.run({ page, call, ext, check, shot, until, sleep, frameWith, control: p.control, home: p.agentHome, real, opencode: OPENCODE, prepared,
        windowPid: w.proc.pid, aws: AWS });
    } catch (e) {
      check(false, 'the window steps ran to their end', (e && e.stack) || String(e));
      try { await shot('99-failure', { expect: 'The window as it was when the run failed.', note: String(e && e.message) }); } catch (_) { /* no window */ }
    } finally {
      await closeWindow();
      if (real) console.log(`  note  ${stopLeftovers(xdgEnv.XDG_STATE_HOME)}`);
    }
    console.log(`\nVS Code window: ${passed} passed, ${failed} failed; screenshots in ${shots}`);
    process.exitCode = failed ? 1 : 0;
    return;
  }

  if (TITLE_ORDER) {
    try {
      await w.hostUp();
      await until(() => ext('return !!(api && api.test);'), 60000);
      await titleOrder.run({ page, call, check, shot, until, sleep, folder: p.folder });
    } catch (e) {
      check(false, 'the window steps ran to their end', (e && e.stack) || String(e));
      try { await shot('99-failure', { expect: 'The window as it was when the run failed.', note: String(e && e.message) }); } catch (_) { /* no window */ }
    } finally {
      await closeWindow();
    }
    console.log(`\nVS Code window: ${passed} passed, ${failed} failed; screenshots in ${shots}`);
    process.exitCode = failed ? 1 : 0;
    return;
  }

  if (STEWARD_RUN) {
    try {
      await w.hostUp();
      await until(() => ext('return !!(api && api.test);'), 60000);
      await stewarding.run({ page, call, ext, check, shot, until, sleep, frameWith, folder: p.folder, root, plans: path.join(p.agentHome, 'plans'), planLog });
    } catch (e) {
      check(false, 'the window steps ran to their end', (e && e.stack) || String(e));
      try { await shot('99-failure', { expect: 'The window as it was when the run failed.', note: String(e && e.message) }); } catch (_) { /* no window */ }
    } finally {
      await closeWindow();
      console.log(`  note  ${stopLeftovers(xdgEnv.XDG_STATE_HOME)}`);
    }
    console.log(`\nVS Code window: ${passed} passed, ${failed} failed; screenshots in ${shots}`);
    process.exitCode = failed ? 1 : 0;
    return;
  }

  /* When the real model's first message was sent, to compare with the time the page shows for it after the reload. */
  let firstSentAt = 0;
  try {
    await w.hostUp();
    await until(() => ext('return !!(api && api.test);'), 60000);

    /* Outside any step: steps that OPENCODE_AGENT_PLUS_UI_STEPS can leave out use these, and so do later steps. */
    const pluginHome = path.join(p.agentHome, 'opencode-plugin', 'agent-work-plan');
    const plansDir = path.join(p.agentHome, 'plans');
    const setTheme = async (theme, cls) => {
      await call('await vscode.workspace.getConfiguration().update("workbench.colorTheme", arg, vscode.ConfigurationTarget.Global); return true;', theme);
      return until(() => page.evaluate((c) => document.querySelector('.monaco-workbench').classList.contains(c), cls), 20000);
    };
    /* Lists the open chat tabs as opencodeagentplus-session:/<id>, and brings one of them to the front. */
    const chatUris = () => call(`return vscode.window.tabGroups.all.flatMap((g) => g.tabs).filter((t) => t.input instanceof vscode.TabInputCustom && t.input.viewType === "opencodeAgentPlus.chat").map((t) => "opencodeagentplus-session:/" + t.input.uri.path.split("/")[1]);`);
    const front = (uri) => call(`const t = vscode.window.tabGroups.all.flatMap((g) => g.tabs).find((x) => x.input instanceof vscode.TabInputCustom && "opencodeagentplus-session:/" + x.input.uri.path.split("/")[1] === arg);
      await vscode.commands.executeCommand("vscode.openWith", t.input.uri, "opencodeAgentPlus.chat", { viewColumn: t.group.viewColumn, preview: false });
      return true;`, uri);

    if (step('basics')) {
      // 1. The work plan plugin is in place, and Agent Plus's session list has none of this extension's conversations yet.
      const inPlace = await until(() => ['index.js', 'hooks/plan_common.py', 'hooks/plan_agent.py', 'hooks/inject-work-plan.py'].every((f) => fs.existsSync(path.join(pluginHome, f)))
        && fs.existsSync(path.join(plansDir, 'config.json')), 20000);
      check(inPlace, "the extension's folder has the work plan plugin, its scripts and config.json");
      const ownBar = await page.evaluate(() => [...document.querySelectorAll('.activitybar .action-item [aria-label]')].some((a) => /^OpenCode Agent Plus/.test(a.getAttribute('aria-label'))));
      check(!ownBar, 'the activity bar has no OpenCode Agent Plus container: its conversations are in Agent Plus\'s session list');
      await sessionList.empty({ page, call, ext, check, shot, until, sleep });

      // 1b. The extension's own icon in the Extensions view.
      await call('await vscode.commands.executeCommand("workbench.view.extensions"); await vscode.commands.executeCommand("workbench.extensions.search", "@installed OpenCode Agent Plus"); return true;');
      const extIcon = await until(() => page.evaluate(() => {
        for (const row of document.querySelectorAll('.extensions-viewlet .monaco-list-row')) {
          if (!/OpenCode Agent Plus/.test(row.textContent)) continue;
          const img = row.querySelector('img.icon');
          return img && img.complete && img.naturalWidth > 0 ? { width: img.naturalWidth, height: img.naturalHeight } : null;
        }
        return null;
      }), 30000);
      check(!!extIcon && extIcon.width === 256 && extIcon.height === 256, 'the Extensions view lists OpenCode Agent Plus with its 256 by 256 icon', extIcon);
      await page.mouse.move(800, 600);
      await shot('01b-extensions-view-icon', { features: ['extension icon'],
        expect: 'The Extensions view in the side bar, searched for "@installed OpenCode Agent Plus", lists OpenCode Agent Plus with its icon at the left of the row: a rounded indigo square with a white document outline holding three list rows (the first with a green tick), and at its left edge a circle with a white ring, filled with the same indigo as the square, holding the OpenCode mark (an upright rectangular frame with the lower two thirds of its inside filled faintly). The icon is sharp, not stretched or cut off, and its rounded corners show the side bar behind them.',
        part: '#workbench\\.parts\\.sidebar' });
      await call('await vscode.commands.executeCommand("workbench.extensions.search", ""); await vscode.commands.executeCommand("workbench.view.extension.agentPlusSessions"); return true;');
    }

    step('new-conversation');
    // 2. A new conversation opens a chat tab.
    const before = Date.now();
    await page.click('.pane-header [aria-label="New Conversation"], .pane-header .codicon-add').catch(async () => { await call('return vscode.commands.executeCommand("opencodeAgentPlus.newConversation");'); });
    const tab = await until(() => call(`const t = vscode.window.tabGroups.activeTabGroup.activeTab;
      return t && t.input instanceof vscode.TabInputCustom ? { viewType: t.input.viewType, uri: "opencodeagentplus-session:/" + t.input.uri.path.split("/")[1], resource: t.input.uri.toString(), label: t.label } : null;`), 30000);
    check(tab && tab.viewType === 'opencodeAgentPlus.chat' && /^opencodeagentplus-session:\/ses_/.test(tab.uri), 'a new conversation opens a opencodeAgentPlus.chat tab of opencodeagentplus-session:/<id>', tab);
    let chat = await frameWith(page, '#input', 30000);
    check(!!chat, 'the chat page loaded in the tab');
    if (chat) {
      const sendLook = () => chat.evaluate(() => { const s = document.getElementById('send'); return { empty: s.classList.contains('empty'), opacity: Number(getComputedStyle(s).opacity) }; });
      const dimmed = await sendLook();
      await chat.fill('#input', 'x');
      const lit = await until(async () => { const v = await sendLook(); return v.empty ? null : v; }, 5000);
      await chat.fill('#input', '');
      const dimAgain = await until(async () => { const v = await sendLook(); return v.empty ? v : null; }, 5000);
      check(dimmed.empty && dimmed.opacity < 1 && !!lit && lit.opacity === 1 && !!dimAgain && dimAgain.opacity < 1,
        'the send button starts dimmed, lights up once something is typed and dims again when the box is emptied', { dimmed, lit, dimAgain });
      const hostPid = await ext('return process.pid;');
      const ownEntry = path.join(plansDir, 'windows', `${hostPid}.json`);
      const paged = await until(() => { try { const e = JSON.parse(fs.readFileSync(ownEntry, 'utf8')); return typeof e.pageAt === 'number' && Date.now() - e.pageAt < 60000 ? e.pageAt : null; } catch (_) { return null; } }, 40000);
      check(!!paged, 'with a chat page open, the window entry for Agent Plus gets a pageAt less than a minute old', { ownEntry, paged });
    }
    await shot('02-new-conversation', { features: ['new conversation', 'chat editor tab', 'send button dimmed while empty'],
      expect: `An editor tab is open with the chat page: no header repeating the conversation's title, which the tab shows; in the middle of the empty page the OpenCode mark and a one-line hint; at the bottom a rounded, centred message box; in its row of buttons under the text, a model pill showing ${real ? 'the Grok model' : 'Fake Small'} and, at the right end, a square send button with an arrow, dimmed while the box is empty.`,
      part: '#workbench\\.parts\\.editor' });

    let sessionId = tab ? tab.uri.replace(/^opencodeagentplus-session:\//, '') : '';
    const NEEDS_V2 = /The work plan needs OpenCode 2/;
    const toldV2 = async () => ((await ext('return api.test.told();')) || []).filter((t) => NEEDS_V2.test(t)).length;
    if (real && line === 1) {
      const n = await until(toldV2, 20000);
      const toast = await until(() => page.evaluate(() => [...document.querySelectorAll('.notification-toast, .notifications-toasts')].some((e) => /The work plan needs OpenCode 2/.test(e.textContent))), 10000);
      check(n === 1 && !!toast, 'on OpenCode 1 the notice "The work plan needs OpenCode 2" is shown once', { told: n, toast });
      await shot('02b-needs-opencode-2', { features: ['work plan notice on OpenCode 1'],
        expect: 'A notification at the bottom right says "The work plan needs OpenCode 2, and this is OpenCode 1.19.6. Update OpenCode to keep a work plan in these conversations."' });
    }
    if (!real && step('fake-chat')) {
      // 3. A message gets a reply; the permission request is answered from the page.
      if (chat) {
        await chat.fill('#input', 'Hello there, please fix the failing test');
        firstSentAt = Date.now();
        await chat.press('#input', 'Enter');
        let asked = await until(() => chat.$('button[data-decision="allowOnce"]'), 30000);
        check(!!asked, 'the reply streams in and stops at a permission request with Allow once');
        const waiting = await until(() => ext('return api.test.conversations().find((c) => c.activity === "waiting");'), 10000);
        check(!!waiting, 'the conversation is waiting for the user while the request is open', waiting);
        const box = await chat.evaluate(() => {
          const p = document.querySelector('#log .permission:not(.settled)');
          const what = p && p.querySelector('.perm-what');
          return p ? { label: p.querySelector('.perm-label').textContent, tool: p.querySelector('.perm-title .tool-name').textContent,
            summary: p.querySelector('.perm-title .perm-summary').textContent, what: what.hidden ? '' : what.textContent } : null;
        });
        check(!!box && box.label === 'Allow' && box.tool === 'edit_file?' && !box.summary && box.what === 'Edit sum.js',
          'the request\'s first line is the question and the line below names the call, as in Claude Code', box);
        const floating = await chat.evaluate(() => {
          const at = (e) => e.getBoundingClientRect();
          const log = document.getElementById('log'), bar = at(document.getElementById('bottom')), form = at(document.getElementById('composer'));
          const p = document.querySelector('#log .permission:not(.settled)');
          return { logBottom: Math.round(at(log).bottom), barBottom: Math.round(bar.bottom), barHeight: Math.round(bar.height),
            room: Math.round(parseFloat(getComputedStyle(log).paddingBottom)), gap: p ? Math.round(form.top - at(p).bottom) : null };
        });
        check(floating.logBottom === floating.barBottom && Math.abs(floating.room - floating.barHeight) <= 1 && floating.gap !== null && floating.gap >= 0 && floating.gap <= 60,
          'the log runs down behind the floating message box, keeps the bar\'s height free below its end, and the open request sits right above the box', floating);
        const waitIcon = await until(async () => { const t = await tabOf(sessionId); const i = t ? await iconOf(t.label) : ''; return /tab-waiting-dark-/.test(i) ? i : null; }, 10000);
        check(!!waitIcon, "while it waits, the chat tab's icon is the logo with a red dot", waitIcon || await iconOf((await tabOf(sessionId) || {}).label || ''));
        const waitRow = await chat.evaluate(() => {
          const r = [...document.querySelectorAll('#log .tool')].find((e) => e.querySelector('.tool-name').textContent === 'edit_file');
          const reply = document.querySelector('#log .msg.reply.tl');
          if (!r || !reply) return null;
          const dot = getComputedStyle(r, '::before');
          return { waiting: r.classList.contains('waiting'), state: r.querySelector('.tool-state').textContent, dot: dot.backgroundColor, animation: dot.animationName,
            replyDot: getComputedStyle(reply, '::before').backgroundColor };
        });
        check(!!waitRow && waitRow.waiting && waitRow.state === '' && waitRow.animation === 'none' && waitRow.dot === waitRow.replyDot,
          "while the request is open, the call that asks has a still grey dot like a reply row's and no status after its summary, as in Claude Code", waitRow);
        const spacing = await chat.evaluate(() => {
          const dot = (e) => e.getBoundingClientRect().top + (parseFloat(getComputedStyle(e, '::before').top) || 0) + 3.5;
          const think = document.querySelector('#log details.reasoning.tl');
          const user = think && think.previousElementSibling;
          const reply = think && think.nextElementSibling;
          const tool = reply && reply.nextElementSibling;
          return think && reply && tool && reply.matches('.msg.reply.tl') && tool.matches('.tool.tl') && user && user.matches('.msg.user')
            ? { userToThink: dot(think) - user.querySelector('.user-box').getBoundingClientRect().bottom, thinkToReply: dot(reply) - dot(think), replyToTool: dot(tool) - dot(reply) } : null;
        });
        check(!!spacing && Math.abs(spacing.userToThink - 34) <= 1.5 && Math.abs(spacing.thinkToReply - 52) <= 1.5 && Math.abs(spacing.replyToTool - 46) <= 1.5,
          "as in Claude Code, a thinking row's dot is 34px below your message's box, the reply's dot 52px below the thinking row's and the call's dot 46px below the reply's", spacing);
        const dayLine = await chat.evaluate(() => {
          const u = document.querySelector('#log .msg.user');
          const d = u && u.querySelector(':scope > .day-line');
          if (!d) return null;
          const waves = [...d.querySelectorAll('.day-wave')];
          return { first: u.firstElementChild === d, label: d.querySelector('.day-label').textContent, waves: waves.length,
            masked: waves.every((w) => /^url\(/.test(getComputedStyle(w).maskImage)), height: Math.round(waves[0] ? waves[0].getBoundingClientRect().height : 0),
            time: u.querySelector('.meta .time').textContent };
        });
        check(!!dayLine && dayLine.first && /^(Sun|Mon|Tue|Wed|Thu|Fri|Sat), [A-Z][a-z]{2} \d{1,2}$/.test(dayLine.label) && dayLine.waves === 2 && dayLine.masked && dayLine.height === 7
          && /^\d\d:\d\d:\d\d$/.test(dayLine.time),
          "the day's first message starts with its date between two wavy lines, and a time from today has no date in front, as in Claude Code Plus", dayLine);
        await shot('03-permission', { features: ['streamed reply', 'tool rows', 'permission request', 'date line'],
          expect: 'At the top the day\'s date (such as "Sat, Dec 5") between two thin wavy grey lines. Under it the user message "Hello there, please fix the failing test" in a box with a blue bar down its left edge, its time only hours, minutes and seconds; below it a reasoning block and a reply that starts "I\'ll look at the test first.", each on the thin line down the left with a dot; a read_file tool row (green dot, "2 lines"), an edit_file row waiting on the request (a grey dot, not blue, and nothing after "sum.js"); and, right above the message box, a framed permission box: "Allow edit_file?" in bold with a small down-pointing arrow at the right end of that row, "Edit sum.js" on the line below it, then the numbered rows 1 Allow once (highlighted), 2 Allow in this project, 3 Deny and a View diff row.',
          part: '#workbench\\.parts\\.editor' });
        // 3a. Folding a permission request with its arrow, across a reload of the page.
        if (asked) {
          const foldView = () => chat.evaluate(() => {
            const p = document.querySelector('#log .permission:not(.settled)');
            const b = p && p.querySelector('.perm-fold');
            if (!b) return null;
            const seen = (e) => !!e && e.getClientRects().length > 0;
            const box = p.getBoundingClientRect(), title = p.querySelector('.perm-title').getBoundingClientRect(), arrow = b.getBoundingClientRect();
            return { folded: p.classList.contains('folded'), expanded: b.getAttribute('aria-expanded'), answers: [...p.querySelectorAll('button[data-decision]')].filter(seen).length,
              time: seen(p.querySelector('.meta')), height: Math.round(box.height), titleHeight: Math.round(title.height),
              fromRight: Math.round(box.right - arrow.right), offMiddle: Math.round(Math.abs((arrow.top + arrow.bottom) / 2 - (title.top + title.bottom) / 2)) };
          });
          const opened = await foldView();
          await chat.click('#log .permission:not(.settled) .perm-fold');
          const folded = await until(async () => { const v = await foldView(); return v && v.folded ? v : null; }, 5000);
          /* The page before the reload can stay on screen for a while after it, as on a macOS runner; the mark tells it
             apart from the reloaded page. */
          await chat.evaluate(() => { window.oapBeforeReload = true; });
          await call('await vscode.commands.executeCommand("workbench.action.webview.reloadWebviewAction"); return true;');
          chat = await until(async () => {
            const f = await frameWith(page, '#input', 5000);
            return f && await f.evaluate(() => !window.oapBeforeReload && !!document.querySelector('#log .permission:not(.settled)')).catch(() => false) ? f : null;
          }, 30000);
          const redrawn = chat ? await until(async () => { const v = await foldView(); return v && v.folded ? v : null; }, 10000) : null;
          check(!!opened && !opened.folded && opened.expanded === 'true' && opened.answers === 3 && opened.fromRight <= 16 && opened.offMiddle <= 3
            && !!folded && folded.expanded === 'false' && folded.answers === 0 && !folded.time && folded.height <= folded.titleHeight + 20 && !!redrawn && redrawn.answers === 0,
          "the arrow folds the request to its title row, and it stays folded after the page reloads", { opened, folded, redrawn });
          await chat.hover('#input').catch(() => {});
          await shot('03a-permission-folded', { features: ['permission request folded'],
            expect: 'Right above the message box the permission box is folded to one row: "Allow edit_file?" in bold, the arrow at its right end now pointing up. No time, no "Edit sum.js", no numbered rows, View diff or hint under it. The rest of the conversation looks as in the picture before.',
            part: '#workbench\\.parts\\.editor' });
          if (chat) await chat.click('#log .permission:not(.settled) .perm-fold').catch(() => {});
          const unfolded = chat ? await until(async () => { const v = await foldView(); return v && !v.folded && v.answers === 3 ? v : null; }, 5000) : null;
          check(!!unfolded && unfolded.expanded === 'true', 'clicked again, the arrow opens the request with its three answers', unfolded);
          asked = chat ? await chat.$('#log .permission:not(.settled) button[data-decision="allowOnce"]') : null;
        }
        /* Answered from its diff's title bar rather than the page. */
        let fromTitle = false;
        if (asked) {
          /* Agent Plus asks for a token mode on its first start, and in a small window such as a macOS runner's that
             notification can cover the request's buttons. */
          await call('await vscode.commands.executeCommand("notifications.clearAll"); return true;').catch(() => {});
          await chat.click('#log .permission:not(.settled) button.diff');
          const allow = await page.waitForSelector('.editor-actions [aria-label="Allow Once"]', { timeout: 15000 }).catch(() => null);
          if (allow) {
            await shot('03b-diff-title-bar', { features: ['diff title bar answers'],
              expect: 'A diff editor "sum.js (proposed change)" is open, the old line on the left and the new one on the right; its title bar, at the right end of the tab row, has a check, a double check and a cross icon (Allow Once, Allow in This Project, Deny) before the usual editor actions.' });
            /* VS Code redraws the title bar as context keys change, so the button is looked up at the moment it is clicked. */
            await page.locator('.editor-actions [aria-label="Allow Once"]').first().click();
            /* The chat page was hidden behind the diff, so VS Code drew it again when the diff closed. */
            await until(() => call('return !vscode.window.tabGroups.all.flatMap((g) => g.tabs).some((t) => /proposed change/.test(t.label));'), 10000);
            chat = await frameWith(page, '#input', 30000);
            fromTitle = await until(() => chat.evaluate(() => /Allowed once/.test((document.querySelector('#log .permission .perm-result') || {}).textContent || '')), 15000);
          }
          const diffTab = await call('return vscode.window.tabGroups.all.flatMap((g) => g.tabs).some((t) => /proposed change/.test(t.label));');
          check(!!allow && !!fromTitle && !diffTab, "Allow Once in the diff's title bar answers the request, and the diff closes", { allow: !!allow, fromTitle, diffTab });
          if (!fromTitle) await asked.click().catch(() => {});
        }
        const done = await until(() => chat.evaluate(() => document.body.dataset.status === 'idle' && /subtracted instead of adding/.test(document.getElementById('log').textContent)), 30000);
        check(done, 'after Allow once the turn finishes with its last reply');
        const stopIcon = await until(async () => { const t = await tabOf(sessionId); const i = t ? await iconOf(t.label) : ''; return /tab-stopped-dark-/.test(i) ? i : null; }, 10000);
        check(!!stopIcon, "once the turn is over, the chat tab's icon is the plain logo", stopIcon);
        /* The rows of the first reply, from the row after your message to the last row before anything else. */
        const replyLine = await chat.evaluate(() => {
          const u = document.querySelector('#log .msg.user');
          const rows = [];
          for (let n = u && u.nextElementSibling; n && n.classList.contains('tl'); n = n.nextElementSibling) rows.push(n);
          if (rows.length < 2) return null;
          const px = (v) => parseFloat(v) || 0;
          const dotMiddle = (e) => { const b = getComputedStyle(e, '::before'); return px(b.top) + px(b.height) / 2; };
          const a = getComputedStyle(rows[0], '::after'), z = getComputedStyle(rows[rows.length - 1], '::after');
          const last = rows[rows.length - 1];
          return { rows: rows.length, firstStart: px(a.top), firstDot: dotMiddle(rows[0]), lastEnd: px(z.top) + px(z.height), lastDot: dotMiddle(last),
            lastHeight: Math.round(last.getBoundingClientRect().height) };
        });
        check(!!replyLine && Math.abs(replyLine.firstStart - replyLine.firstDot) <= 1 && Math.abs(replyLine.lastEnd - replyLine.lastDot) <= 1 && replyLine.lastHeight > replyLine.lastEnd + 10,
          "the line down the reply runs from its first row's dot to its last row's dot, not to the bottom of the last row, as in Claude Code", replyLine);
        await shot('04-reply', { features: ['reply', 'reply figures'],
          expect: 'Below your message\'s box the reply hangs on a thin line down the left with a dot on each row; the line starts at the first row\'s dot and stops at the last row\'s dot, not below it. The answered permission is a row like the tool rows: its time on a line of its own, then edit_file ending in "· Allowed once" and a small View diff button; the reply row reads "Fixed: sum subtracted instead of adding." with a code block, and its small grey time is followed by the turn\'s figures (a duration, ctx, "cost" and an amount, and the model name).',
          part: '#workbench\\.parts\\.editor' });

        // 4z. Rename from the chat tab's menu: the tab, the page and the list show the new title.
        const fakeLabel = (await tabOf(sessionId) || {}).label || '';
        const r = await renameFromTab(fakeLabel, 'Renamed in the fake run', '04z-tab-menu');
        const fakeRenamed = await until(async () => {
          const t = await tabOf(sessionId);
          const rows = (await ext('return api.test.sessions();')) || [];
          const pageTitle = await chat.evaluate(() => document.title);
          return t && t.label === 'Renamed in the fake run' && pageTitle === 'Renamed in the fake run' && rows.some((x) => x.id === sessionId && x.title === 'Renamed in the fake run') ? { tab: t.label, pageTitle } : null;
        }, 15000);
        check(r.renamed && !!fakeRenamed, "Rename in the chat tab's menu renames the conversation: the tab, the page and OpenCode's record follow", { r, fakeRenamed });

        // 4y. The info box, the mute button and the ring's outline.
        await chat.click('#infoBtn');
        const infoRows = await until(() => chat.evaluate(() => { const b = document.getElementById('infoBox'); return b && !b.hidden ? [...b.querySelectorAll('.info-row')].map((r) => r.textContent) : null; }), 10000);
        check(!!infoRows && infoRows.some((t) => t.includes(sessionId)) && infoRows.some((t) => /2\.0\.0-fake, acp process \d+/.test(t)), 'the info button opens a box with the session id, the agent and its process', infoRows);
        await shot('04y-info', { features: ['session info'],
          expect: 'Above the message box, opened from its "ℹ" button, a box with rows Session (an id starting ses_), Folder, OpenCode ("2.0.0-fake, acp process" and a number), Session database (a path) and Token mode (All features), and a "Copy all" button.',
          part: '#workbench\\.parts\\.editor' });
        await chat.press('#input', 'Escape');
        const infoClosed = await chat.evaluate(() => document.getElementById('infoBox').hidden);
        await chat.click('#sound');
        const muted = await until(async () => (await ext('return api.test.sound();')) === false && await chat.evaluate(() => document.getElementById('sound').classList.contains('muted')), 5000);
        await chat.click('#sound');
        const unmuted = await until(async () => (await ext('return api.test.sound();')) === true, 5000);
        await chat.hover('#input');
        check(infoClosed && muted && unmuted, 'Esc closes the box; the footer button mutes the chimes and turns them back on, kept by the extension', { infoClosed, muted, unmuted });
        await chat.evaluate(() => window.postMessage({ type: 'update', items: [], head: { status: 'idle', title: 'Renamed in the fake run', contextPct: 90, contextText: '28.8k of 32.0k tokens', queued: [], background: [] } }, '*'));
        const low = await until(() => chat.evaluate(() => document.getElementById('ring').classList.contains('low')), 5000);
        check(low, 'with 10% of the context left the ring is outlined');
        await shot('04y2-ring-low', { features: ['context ring outline'],
          expect: 'In the row of buttons under the message box, the context ring nine-tenths full, drawn in the warning colour with a thin circle of the same colour around it; further right a music-note button before the send button.',
          part: '#workbench\\.parts\\.editor' });
        /* The arc's round caps reach past each end of its dash. When the ring is nearly full, the dash is short enough
           that the caps leave a gap; with nothing used there is no arc at all. */
        const ringAt = async (pct, text) => {
          await chat.evaluate((h) => window.postMessage({ type: 'update', items: [], head: { status: 'idle', title: 'Renamed in the fake run', contextPct: h.pct, contextText: h.text, queued: [], background: [] } }, '*'), { pct, text });
          await sleep(300);
          return chat.evaluate(() => {
            const f = document.querySelector('#ring .fill'), s = getComputedStyle(f);
            return { dash: parseFloat((f.getAttribute('stroke-dasharray') || '').split(' ')[0]), round: 2 * Math.PI * Number(f.getAttribute('r')),
              caps: s.strokeLinecap === 'round' ? parseFloat(s.strokeWidth) : 0, shown: s.visibility };
          });
        };
        const nearlyFull = await ringAt(98, '31.4k of 32.0k tokens'), unused = await ringAt(0, '0 of 32.0k tokens');
        await ringAt(90, '28.8k of 32.0k tokens');
        check(nearlyFull.dash > 0 && nearlyFull.dash + nearlyFull.caps <= nearlyFull.round * 0.98 + 0.01 && nearlyFull.shown === 'visible' && unused.shown === 'hidden',
          'at 98% the ring\'s arc, caps included, leaves a gap before where it starts; with nothing used no arc is drawn', { nearlyFull, unused });

        // 4x. Fork from the chat tab's menu.
        const forkItems = await tabMenu((await tabOf(sessionId) || {}).label || '');
        let forkId = '';
        if (forkItems.includes('Fork Conversation')) {
          /* A menu ignores a click that comes right after it opened. */
          await sleep(700);
          await page.locator('.monaco-menu .action-label', { hasText: 'Fork Conversation' }).first().click();
          forkId = await until(async () => {
            const u = await call('const t = vscode.window.tabGroups.activeTabGroup.activeTab; return t && t.input instanceof vscode.TabInputCustom ? "opencodeagentplus-session:/" + t.input.uri.path.split("/")[1] : null;');
            return u && u !== `opencodeagentplus-session:/${sessionId}` ? u.replace(/^opencodeagentplus-session:\//, '') : null;
          }, 20000);
        } else await page.keyboard.press('Escape');
        const forkPage = forkId && await frameWith(page, '#input', 20000);
        const forkShows = forkPage && await until(() => forkPage.evaluate(() => /subtracted instead of adding/.test(document.getElementById('log').textContent)), 15000);
        check(!!forkId && !!forkShows, "Fork Conversation in the chat tab's menu opens a copy of the conversation in a new tab", { items: forkItems, forkId, forkShows });
        if (forkId) {
          await call(`const tabs = vscode.window.tabGroups.all.flatMap((g) => g.tabs).filter((t) => t.input instanceof vscode.TabInputCustom && t.input.uri.path.split("/")[1] === arg);
            await vscode.window.tabGroups.close(tabs); return true;`, forkId).catch(() => {});
          await sleep(800);
          chat = await frameWith(page, '#input', 20000);
        }
        // 4v. A reply naming the fork by its title and by its id links both, but not the page's own id; a click opens it.
        await chat.fill('#input', `Say: The copy is \u300CRenamed in the fake run (fork)\u300D, session ${forkId}; this one is ${sessionId}.`);
        await chat.press('#input', 'Enter');
        const linked = await until(async () => { const l = await convLinks(chat); return l.filter((x) => x.session === forkId).length >= 2 ? l : null; }, 20000);
        const own = await ownSource();
        check(!!linked && linked.every((x) => x.session === forkId && x.source === own) && linked.some((x) => /OpenCode Agent Plus conversation ses_/.test(x.tip)),
          "a reply naming another conversation by its title and by its id links both, not the page's own id, and a link's hover names the conversation", { linked: linked || await convLinks(chat) });
        await shot('04v-conversation-links', { features: ['links to other conversations'],
          expect: 'The last reply reads "The copy is 「Renamed in the fake run (fork)」, session ses_… ; this one is ses_…." where the fork\'s title inside the corner brackets and the first session id are links (link colour, dotted underline) and the second id, this conversation\'s own, is plain text. The outline of your messages is closed: nothing covers the top right of the log.',
          part: '#workbench\\.parts\\.editor' });
        const went = linked ? await followLink(chat, forkId) : null;
        check(!!went, 'a click on such a link opens that conversation in its own tab', { went, active: await activeUri() });
        await closeChat(forkId);
        await sleep(800);
        chat = await frameWith(page, '#input', 20000);

        // 4u. The outline of the two messages.
        await outlineStep(chat, '04u-outline',
          'Over the top right of the conversation a framed list with a "Filter your messages" box lists the two user messages, each with its time, and its date only for another day ("Hello there, please fix the failing test", then "Say: The copy is …"); the log is scrolled to the first message, which has a thin focus-coloured outline; the middle of the five small buttons on the right edge, the one that opens and closes the list, shows a chevron pointing right, while it points left with the list closed.');

        // 4t. The subagent filter, on subagent items posted to the page the way the extension posts them.
        const quiet = await subagentView(chat);
        const SUB = { childId: 'ses_childfake00000000000000', title: 'Look around' };
        await chat.evaluate((sub) => {
          const now = Date.now();
          window.postMessage({ type: 'update', now, items: [
            { id: 'zz1', kind: 'tool', name: 'task', summary: 'Look around the repository', input: '{"description":"Look around"}', state: 'done', result: 'Found three files.', at: now, doneAt: now,
              child: { childId: sub.childId, title: sub.title, status: 'done', entries: [{ kind: 'tool', name: 'bash', summary: 'ls', state: 'done', result: 'a' }, { kind: 'text', text: 'Listed the files.' }], dropped: 0, last: 'Listed the files.' } },
            { id: 'zz2', kind: 'tool', name: 'bash', summary: 'ls -la', input: '{"command":"ls -la"}', state: 'done', result: 'README.md', at: now, doneAt: now, subagent: sub },
            { id: 'zz3', kind: 'permission', at: now, requestId: 'perm-sub-1', request: { tool: 'bash', summary: 'ls -la', command: 'ls -la', hasDiff: false }, decision: 'allowOnce', subagent: sub },
            { id: 'zz4', kind: 'permission', at: now, requestId: 'perm-sub-2', request: { tool: 'bash', summary: 'rm -rf build', command: 'rm -rf build', hasDiff: false }, decision: null, subagent: sub },
            { id: 'zz5', kind: 'subagent', at: now, childId: 'ses_childfake11111111111111', title: 'Second helper', status: 'running', entries: [], dropped: 0, last: 'Reading notes.txt' },
          ] }, '*');
        }, SUB);
        const subShown = await until(async () => { const v = await subagentView(chat); return v.button && v.text === 'Subagents' ? v : null; }, 5000);
        /* A place in the middle of the whole log, to come back to once the subagents show again. */
        const placeBefore = await chat.evaluate(() => { const l = document.getElementById('log'); l.scrollTop = Math.floor((l.scrollHeight - l.clientHeight) / 2); return { top: l.scrollTop, room: l.scrollHeight - l.clientHeight }; });
        /* Scrolled away from the end, the subagent's open request stays right above the message box, over the rows the
           log scrolls behind the box. */
        const stuck = await chat.evaluate(() => {
          const p = [...document.querySelectorAll('#log .permission:not(.settled)')].pop(), form = document.getElementById('composer').getBoundingClientRect();
          const l = document.getElementById('log');
          return p ? { gap: Math.round(form.top - p.getBoundingClientRect().bottom), end: Math.round(l.scrollHeight - l.scrollTop - l.clientHeight) } : null;
        });
        check(!!stuck && stuck.gap >= 0 && stuck.gap <= 60, 'scrolled away from the end, the open request stays right above the message box', stuck);
        await chat.click('#subBtn');
        const subHidden = await until(async () => { const v = await subagentView(chat); return v.pressed === 'true' ? v : null; }, 5000);
        check(!quiet.button && !!subShown && subShown.folded.every((x) => x.card && x.child) && subShown.hidden.every(Boolean)
          && !!subHidden && subHidden.text === 'Subagents hidden (4)' && subHidden.folded.length === 1 && subHidden.folded.every((x) => x.card && !x.child)
          && subHidden.hidden.length === 3 && subHidden.hidden.every((x) => !x) && subHidden.waiting.length === 1 && subHidden.waiting.every(Boolean),
        "the Subagents button shows only once a subagent did something; pressed, it hides the subagents' boxes, calls and answered requests, folds the call that started each subagent, and leaves a subagent's request that still waits",
          { quiet, subShown, subHidden });
        await chat.evaluate(() => { const t = document.querySelector('#log [data-id="zz1"]'), l = document.getElementById('log'); if (t) l.scrollTop += t.getBoundingClientRect().top - l.getBoundingClientRect().top - 8; });
        await shot('04t-subagents-hidden', { features: ['subagent filter'],
          expect: 'In the row of buttons under the message box a pressed pill "Subagents hidden (4)". In the log, a task row "Look around the repository" with no Subagent box under it, then, right above the message box, the open permission box for "rm -rf build" tagged "#from subagent Look around" with its numbered Allow once, Allow in this project and Deny rows; no bash row, no answered permission row of the subagent\'s (the conversation\'s own answered edit_file row stays) and no "Second helper" box.',
          part: '#workbench\\.parts\\.editor' });
        /* Read elsewhere while they are hidden: the top of the log. */
        await chat.evaluate(() => { document.getElementById('log').scrollTop = 0; });
        await chat.click('#subBtn');
        const subBack = await until(async () => { const v = await subagentView(chat); return v.pressed === 'false' && v.hidden.every(Boolean) && v.folded.every((x) => x.child) ? v : null; }, 5000);
        check(!!subBack, 'pressed again, everything the subagents did shows again', subBack || await subagentView(chat));
        const placeAfter = await chat.evaluate(() => document.getElementById('log').scrollTop);
        check(placeBefore.room > 40 && Math.abs(placeAfter - placeBefore.top) <= 2,
          'and the log is back where it was in the whole log before the subagents were hidden, though it was scrolled to the top meanwhile', { placeBefore, placeAfter });
        /* The page's scroll to the end raises its scroll event in the next frame, before that frame's animation callbacks;
           a message dispatched before that event adds rows the log must still follow. */
        await chat.click('#railBottom');
        const raced = await chat.evaluate(() => new Promise((done) => {
          const log = document.getElementById('log');
          const now = Date.now();
          const send = (items) => window.dispatchEvent(new MessageEvent('message', { data: { type: 'update', now, items } }));
          const tool = (id) => ({ id, kind: 'tool', name: 'bash', summary: `echo ${id}`, input: `{"command":"echo ${id}"}`, state: 'done', result: id, at: now, doneAt: now });
          const frame = () => new Promise((r) => requestAnimationFrame(r));
          frame().then(frame).then(() => {
            send([tool('zz6')]);
            requestAnimationFrame(() => {
              const before = log.scrollHeight;
              send(['zz7', 'zz8', 'zz9', 'zza', 'zzb'].map(tool));
              const grew = log.scrollHeight - before;
              frame().then(frame).then(() => done({ grew, gap: Math.round(log.scrollHeight - log.scrollTop - log.clientHeight) }));
            });
          });
        }));
        check(raced.grew > 60 && raced.gap < 2,
          'a log at its end follows rows a message adds', raced);
        /* Those items were posted to the page only, one of them a request still open; reloaded, the page draws the
           conversation as the extension has it. */
        await call('await vscode.commands.executeCommand("workbench.action.webview.reloadWebviewAction"); return true;');
        chat = await until(async () => {
          const f = await gapCi.frameShowing(page, until, 'subtracted instead of adding', 5000);
          return f && await f.evaluate(() => !document.querySelector('#log [data-id^="zz"]')) ? f : null;
        }, 30000);
        check(!!chat, 'reloaded, the chat page shows the conversation again, without the items posted to it');
        /* The pointer is still on the rail's bottom button from an earlier click; the reloaded page would show that
           button's hover highlight. */
        if (chat) await chat.hover('#input').catch(() => {});
      }
    }

    if ((real || line >= 2) && step('opencode')) {
      // 3 (real model, and the fake backend from here on). A request that needs a tool: the tool call, the approval, the
      // answer.
      const figures = () => chat.evaluate(() => document.querySelectorAll('#log .figures').length);
      const status = () => chat.evaluate(() => document.body.dataset.status);
      /* Sends `text` and waits for its turn to end, answering Allow once to every permission request on the way. */
      const turn = async (text, name, tick, byKey) => {
        const before = await figures();
        await chat.fill('#input', text);
        await chat.press('#input', 'Enter');
        return waitTurn(before, name, tick, byKey);
      };
      let keyAnswer = null;
      const foldAndPressOne = async () => {
        const id = await chat.evaluate(() => { const p = document.querySelector('#log .permission:not(.settled)'); return p ? p.dataset.id : ''; });
        await chat.click(`#log [data-id="${id}"] .perm-fold`);
        const folded = await until(() => chat.evaluate((i) => { const p = document.querySelector(`#log [data-id="${i}"]`);
          return p && p.classList.contains('folded') && ![...p.querySelectorAll('button[data-decision]')].some((b) => b.getClientRects().length) ? true : null; }, id), 5000);
        await page.keyboard.press('1');
        const answered = await until(() => chat.evaluate((i) => { const p = document.querySelector(`#log [data-id="${i}"]`);
          return p && p.classList.contains('settled') ? (p.querySelector('.perm-result') || {}).textContent : null; }, id), 15000);
        keyAnswer = { id, folded: !!folded, answered };
        /* Off the fold button, so the rows that later move under that spot show no hover in the pictures. */
        await chat.hover('#input').catch(() => {});
      };
      /* Where the focus is after a request was answered, as { at, waiting }: read as soon as the message box has it or
         another request waits for an answer, else after 3 s. */
      const focusAfter = [];
      const focusOnceAnswered = async () => (await until(() => chat.evaluate(() => {
        const at = document.activeElement ? document.activeElement.id || document.activeElement.tagName : '';
        const waiting = [...document.querySelectorAll('#log .permission:not(.settled) button[data-decision]')].some((b) => !b.disabled && b.getClientRects().length > 0);
        return at === 'input' || waiting ? { at, waiting } : null;
      }), 3000, 100)) || { at: await chat.evaluate(() => (document.activeElement ? document.activeElement.id || document.activeElement.tagName : '')).catch(() => '?'), waiting: false };
      /* Waits until the turn that started after the page had `before` figures lines has ended, answering Allow once on
         the way; `tick` runs on each check. */
      const waitIcons = [];
      const waitTurn = async (before, name, tick, byKey) => {
        await until(async () => (await status()) !== 'idle' || (await figures()) > before, 60000, 200);
        let approved = 0;
        const end = Date.now() + 300000;
        while (Date.now() < end) {
          if (tick) await tick();
          /* An answered card keeps its buttons, hidden. */
          let button = null;
          for (const b of await chat.$$('button[data-decision="allowOnce"]')) if (await b.isVisible()) { button = b; break; }
          if (button) {
            if (!approved) {
              /* OpenCode may name the conversation just then, between reading the tab's label and finding it drawn. */
              const icon = await until(async () => { const t = await tabOf(sessionId); const i = t ? await iconOf(t.label) : 'no such tab'; return i === 'no such tab' ? null : i; }, 3000, 200);
              waitIcons.push(icon || 'no such tab');
              await shot(`${name}-permission`, { features: ['tool call', 'permission request'],
                expect: 'The user message, a tool row, and the permission box right above the message box (the plan bar may sit between them): "Allow <tool>?", the call it asks about on a line of its own (a command in a monospaced font; an edit\'s summary, such as "Edit notes.txt", in the page\'s font), then the numbered rows 1 Allow once (highlighted), 2 Allow in this project and 3 Deny. An edit also has a View diff link under them.',
                part: '#workbench\\.parts\\.editor' });
            }
            const byOne = byKey && !approved && !keyAnswer;
            if (byOne) await foldAndPressOne();
            else await button.click();
            approved++;
            focusAfter.push({ by: byOne ? 'key 1' : 'click', ...(await focusOnceAnswered()) });
            await sleep(800);
            continue;
          }
          if ((await status()) === 'idle' && (await figures()) > before) break;
          await sleep(500);
        }
        return approved;
      };
      const menuItems = () => chat.evaluate(() => {
        const m = document.getElementById('menu');
        return m && !m.hidden ? [...m.querySelectorAll('.menu-item .menu-name')].map((e) => e.textContent) : [];
      });
      const lastReply = () => chat.evaluate(() => { const r = [...document.querySelectorAll('#log .msg.reply')].pop(); return r ? r.textContent : ''; });
      const lastUserChips = () => chat.evaluate(() => { const u = [...document.querySelectorAll('#log .msg.user')].pop(); return u ? [...u.querySelectorAll('.att')].map((e) => e.textContent) : []; });
      /* What OpenCode itself recorded for the session: its /api session.list, with a private server; what the fake
         backend recorded, with that one. */
      const recorded = () => {
        if (!real) return gapCi.fakeRecord(p.agentHome, sessionId);
        const r = cp.spawnSync(OPENCODE, ['api', 'session.list', '--param', 'limit=50', '--standalone'],
          { env: { ...process.env, ...xdgEnv, OPENCODE_DISABLE_AUTOUPDATE: '1' }, encoding: 'utf8', timeout: 60000 });
        try { return (JSON.parse(r.stdout).data || []).find((s) => s.id === sessionId) || null; } catch (_) { return null; }
      };
      if (chat) {
        if (!firstSentAt) firstSentAt = Date.now();
        let approved = await turn('列出工作目录下的文件', real ? '03' : '03c', null, true);
        const tools = await chat.evaluate(() => [...document.querySelectorAll('#log .tool')].map((e) => e.textContent.replace(/\s+/g, ' ').slice(0, 80)));
        check(tools.length > 0, 'the model called a tool for the request', tools);
        if (!approved) {
          console.log('  note  the first request asked for no approval (the model used a tool that needs none); asking for bash');
          approved = await turn('Now run `ls -la` with the bash tool and tell me what it shows.', '03b', null, true);
        }
        check(approved > 0, 'a permission request was shown and approved with Allow once');
        check(!!keyAnswer && keyAnswer.folded && /Allowed once/.test(keyAnswer.answered || ''), 'the 1 key still answers a request folded to its title row', keyAnswer);
        check(focusAfter.length > 0 && focusAfter.every((f) => f.at === 'input' || f.waiting),
          'as in Claude Code, the message box has the focus again once the last waiting request is answered on the page, by a click or the 1 key', focusAfter);
        const answer = await chat.evaluate(() => document.getElementById('log').textContent);
        check(/README\.md|notes\.txt|sum\.js/.test(answer), 'the answer names files of the working folder');
        const idleIcon = await until(async () => { const t = await tabOf(sessionId); const i = t ? await iconOf(t.label) : ''; return /tab-stopped-dark-/.test(i) ? i : null; }, 10000);
        check(waitIcons.some((i) => /tab-waiting-dark-/.test(i)) && !!idleIcon, "the chat tab's icon has a red dot while the request waits, and is the plain logo once the turn is over", { waitIcons, idleIcon });
        await shot('04-answer', { features: ['answer', 'reply figures'],
          expect: `The tool row is done (a green dot) and the answered permission row says allowed; the model answer lists the files of the folder (README.md, notes.txt, src), and its row's time is followed by the figures: a duration, the ctx percentage, a cost if there is one, and the model name ${real ? 'grok' : 'fake-small'}.`,
          part: '#workbench\\.parts\\.editor' });
        const pin = await chat.evaluate(() => {
          const l = document.getElementById('log');
          const p = document.getElementById('pinned');
          const [u, v] = l.querySelectorAll('.msg.user .user-box');
          const b = u && u.querySelector('.bubble');
          const top = l.getBoundingClientRect().top;
          return { hidden: p.hidden, text: (p.querySelector('.pinned-text') || p).textContent.slice(0, 40), first: b ? b.textContent.slice(0, 40) : '',
            firstBottom: u ? u.getBoundingClientRect().bottom - top : null, nextTop: v ? v.getBoundingClientRect().top - top : null };
        });
        /* With the next message within 120 pixels of the top the pin makes way for it. */
        if (pin.firstBottom !== null && pin.firstBottom < 1 && pin.first && (pin.nextTop === null || pin.nextTop > 120)) {
          check(!pin.hidden && pin.text === pin.first, 'with the first message scrolled out above, even by a fraction of a pixel, it is pinned at the top of the log', pin);
        }

        if (line === 1 && step('opencode1')) {
          // 3z. On OpenCode 1 the / and @ lists, question forms and compaction line show only what it offers, and nothing
          // reports an error.
          await chat.fill('#input', '/');
          await sleep(1500);
          const slash = await menuItems();
          console.log(`  note  OpenCode 1 lists ${slash.length} slash commands: ${JSON.stringify(slash.slice(0, 8))}`);
          await chat.press('#input', 'Escape');
          await chat.fill('#input', '@');
          const at = await until(async () => { const l = await menuItems(); return l.length ? l : null; }, 10000);
          await chat.press('#input', 'Escape');
          await chat.fill('#input', '');
          const page1 = await chat.evaluate(() => ({ placeholder: document.getElementById('input').placeholder, errors: [...document.querySelectorAll('#log .notice.level-error')].map((e) => e.textContent),
            questions: document.querySelectorAll('#log .question').length, compactions: document.querySelectorAll('#log .compaction').length }));
          const told1 = ((await ext('return api.test.told();')) || []).filter((t) => /error|fail/i.test(t));
          check(!!at && at.includes('notes.txt') && !page1.errors.length && !told1.length && !page1.questions && !page1.compactions,
            'on OpenCode 1 the @ list works, the / list, question form and compaction line show only what it offers, and nothing reports an error', { at, page: page1, told: told1, slash });
          await shot('04z-v1-controls', { features: ['/ and @ lists, question form and compaction line on OpenCode 1'],
            expect: 'The chat page with the message box empty; its placeholder may add hints such as "@ to add a file"; no error notice, no question form, no compaction line.',
            part: '#workbench\\.parts\\.editor' });
          const v1Items = await tabMenu((await tabOf(sessionId) || {}).label || '');
          await page.keyboard.press('Escape');
          const v1Bar = await chat.evaluate(() => { const b = document.querySelector('[data-agent-plus-plan-bar]'); return !!b && b.style.display !== 'none'; });
          check(v1Items.length > 0 && !v1Items.includes('Rename Conversation') && !v1Bar, "on OpenCode 1 the chat tab's menu has no Rename, and the page has no plan bar", { items: v1Items, bar: v1Bar });
          const v1Rewind = await chat.evaluate(() => [...document.querySelectorAll('#log .msg.user button.rewind')].some((b) => !b.hidden));
          await chat.click('#infoBtn');
          const v1Info = await until(() => chat.evaluate(() => { const b = document.getElementById('infoBox'); return b && !b.hidden && b.querySelector('.info-row') ? b.textContent : null; }), 15000);
          await chat.press('#input', 'Escape');
          check(v1Items.includes('Fork Conversation') && !v1Rewind && /1\.19\.6, acp process \d+/.test(v1Info || ''),
            'on OpenCode 1 the tab offers Fork (its ACP has session/fork), the page offers no rewind, and the info box names 1.19.6', { items: v1Items, rewind: v1Rewind, info: v1Info });
          await shot('04z2-v1-info', { features: ['session info on OpenCode 1'],
            expect: 'The chat page of OpenCode 1.19.6 with no "Rewind to here" on the user messages; the info box may still be closing.',
            part: '#workbench\\.parts\\.editor' });
          // 3z3. On OpenCode 1 the outline and the Subagents button behave as on OpenCode 2.
          await outlineStep(chat, '04z3-v1-outline',
            'The chat page of OpenCode 1.19.6 with the framed list of its user messages open over the top right, each with its time, and its date only for another day; the middle button of the rail on the right edge is pressed; no "Subagents" pill under the message box.');
          const v1Subs = await subagentView(chat);
          check(!v1Subs.button, 'with no subagent in the conversation there is no Subagents button', v1Subs);
        }

        if (line >= 2) {
          if (step('modes')) {
            // 3e. Mode and effort, as OpenCode offers them: picked in the page, they take effect from the next turn. What
            // OpenCode itself recorded for the session says so (its /api session.list, with a private server).
            const pickers = () => chat.evaluate(() => ['mode', 'effort'].map((id) => {
              const s = document.getElementById(id);
              return { id, hidden: !s || s.hidden, value: s ? s.value : '', values: s ? [...s.options].map((o) => o.value) : [] };
            }));
            const shownPickers = await until(async () => { const o = await pickers(); return o.every((x) => !x.hidden && x.values.length > 1) ? o : null; }, 20000);
            check(!!shownPickers && shownPickers[0].values.includes('plan') && shownPickers[1].values.includes('low'), 'the mode and effort pickers show beside the model', shownPickers || await pickers());
            await chat.selectOption('#mode', 'plan');
            const planShown = await until(async () => (await pickers())[0].value === 'plan', 10000);
            await shot('04d-mode-plan', { features: ['mode picker', 'effort picker'],
              expect: 'In the row of buttons under the message box: the model pill with its effort after it in grey, and near the right end the mode, now Plan; the rest of the page is unchanged.',
              part: '#workbench\\.parts\\.editor' });
            await turn('Use the write tool to create a file named plan-test.txt containing the word hi. Then tell me in one line whether you could.', '04d');
            const planFile = path.join(p.folder, 'plan-test.txt');
            const inPlan = recorded();
            check(planShown && !fs.existsSync(planFile) && !!inPlan && inPlan.agent === 'plan', 'with Plan picked, the next turn runs as the plan agent and writes no file',
              { planShown, file: fs.existsSync(planFile), agent: inPlan && inPlan.agent });
            await chat.selectOption('#mode', 'build');
            await until(async () => (await pickers())[0].value === 'build', 10000);
            await chat.selectOption('#effort', 'low');
            const lowShown = await until(async () => (await pickers())[1].value === 'low', 10000);
            await turn('Reply with only the word four.', '04e');
            const fig = await chat.evaluate(() => { const f = [...document.querySelectorAll('#log .figures')].pop(); return f ? f.textContent : ''; });
            const inLow = recorded();
            check(lowShown && / low$/.test(fig) && !!inLow && inLow.agent === 'build' && !!inLow.model && inLow.model.variant === 'low',
              'with Build and effort Low picked, the next turn runs with both, and its figures name the effort', { fig, agent: inLow && inLow.agent, model: inLow && inLow.model });
            await shot('04e-effort-low', { features: ['effort in reply figures'],
              expect: 'The Plan turn says the file could not be written; then "Reply with only the word four." and the reply "four", whose figures end with the model name and "low"; under the message box the effort shows Low and the mode Ask before edits.',
              part: '#workbench\\.parts\\.editor' });
          }

          if (step('subagent')) {
            // 3f. A subagent: its session stays out of the list, and the turn OpenCode starts when it finishes shows here.
            const notices = () => chat.evaluate(() => [...document.querySelectorAll('#log .notice')].map((e) => e.textContent));
            const activities = new Set();
            let clicked = 0, wentOn = false, runningShot = false, subCard = null;
            /* The subagent's request may come before the parent's turn is over, and its whole run with it, so this looks
               while that turn is awaited too. */
            const watch = async () => {
              const c = ((await ext('return api.test.conversations();')) || []).find((x) => x.sessionId === sessionId);
              /* Recorded only after the parent's own turn is over: the turn that matters is the one OpenCode starts after it. */
              if (c && (await figures()) > beforeSub) activities.add(c.activity);
              /* The agent map's card, read without opening the dialog, which would cover the permission buttons. */
              if (!subCard) {
                subCard = await chat.evaluate(() => {
                  const it = document.querySelector('#background .map-agents .map-item');
                  const stop = it && it.querySelector('.map-stop');
                  return it && stop ? { text: it.querySelector('.map-card').textContent.replace(/\u00a0/g, ' '), off: stop.getAttribute('aria-disabled') === 'true', why: stop.title,
                    pill: document.querySelector('#background > summary').textContent } : null;
                });
              }
              if (!runningShot && await chat.$('#log .tool .child.state-running')) {
                runningShot = true;
                /* Once it has done something, so the box has a last line to show. */
                await until(() => chat.evaluate(() => { const l = document.querySelector('#log .tool .child.state-running .child-last'); return !!l && !!l.textContent; }), 5000);
                await shot('04f0-subagent-running', { features: ['subagent progress'],
                  expect: 'Under the subagent\'s task row a framed box: an IN row with the prompt it gave the subagent on one line (about running sleep 8), and an OUT row with the call\'s result (it started the subagent in the background). Below the box, not framed, "Subagent:" with the subagent\'s title, "Running…", and the last thing it did (such as a shell sleep command), maybe with "Its steps (n)"; a permission box for its shell command may be there too, tagged "#from subagent".',
                  part: '#workbench\\.parts\\.editor' });
              }
            };
            const beforeSub = await figures();
            await turn('Use the subagent tool to start one subagent whose task is: use the shell tool to run the command sleep 8, then reply finished. After launching it, end your response at once without waiting.', '04f', watch);
            const end = Date.now() + 150000;
            while (Date.now() < end) {
              await watch();
              for (const b of await chat.$$('button[data-decision="allowOnce"]')) if (await b.isVisible()) { await b.click(); clicked++; await sleep(500); }
              if ((await notices()).some((t) => /started this turn on its own/.test(t)) && (await status()) === 'idle') { wentOn = true; break; }
              await sleep(500);
            }
            check(wentOn && activities.has('working'), 'for the background subagent OpenCode went on without a message: the page says so, the conversation worked and went back to idle',
              { clicked, activities: [...activities], notices: await notices() });
            /* A turn that starts when background work ends counts as the user's, so Agent Plus announces its reply. */
            const told = await ext('return (await api.test.source.listConversations()).find((c) => c.sessionId === arg) || null;', sessionId);
            check(!!told && told.lastTurnByUser !== false, 'the source does not list this conversation with lastTurnByUser false', told);
            check(!!subCard && /\bsubagent\b/.test(subCard.pill) && /started /.test(subCard.text) && subCard.off && /cannot stop one subagent on its own/.test(subCard.why),
              'while it ran, the agent map\'s card for the subagent showed its start time, and its Stop was greyed out with the reason', subCard);
            let kinds = {};
            if (!real) kinds = gapCi.fakeParents(p.agentHome);
            else try { kinds = JSON.parse(fs.readFileSync(path.join(p.agentHome, 'opencode-sessions.json'), 'utf8')).parents || {}; } catch (_) { /* none */ }
            const children = Object.keys(kinds).filter((k) => kinds[k] === sessionId);
            const rowsNow = ((await ext('return api.test.sessions();')) || []).map((r) => r.id);
            check(children.length > 0 && rowsNow.includes(sessionId) && !children.some((k) => rowsNow.includes(k)), "the subagent's session is known as a child and left out of the conversations a page can link to",
              { children, rows: rowsNow });
            if (real) {
              const given = (await ext('return api.test.source.listSessions({ folders: [arg] });', p.folder)) || { sessions: [] };
              const kids = given.sessions.filter((x) => children.includes(x.sessionId));
              check(kids.length > 0 && kids.every((x) => x.kind === 'subagent' && x.parentId === sessionId),
                "Agent Plus's session list gets the subagent's session as a child of the conversation, hidden while background conversations are hidden", kids);
            }
            /* Its steps are drawn when the list is opened (a toggle event), so this looks again until they are there. */
            const card = await until(() => chat.evaluate(() => {
              const c = [...document.querySelectorAll('#log .tool .child')].pop();
              if (!c || !c.classList.contains('ended')) return null;
              const steps = c.querySelector('.child-steps');
              if (steps && !steps.open) { steps.open = true; return null; }
              const tools = [...c.querySelectorAll('.child-list .tool-name')].map((e) => e.textContent);
              const end = c.querySelector('.child-end'), body = document.querySelector('#log .msg.reply .md');
              const time = c.querySelector('.child-time');
              return tools.length ? { state: c.querySelector('.child-end-state').textContent, time: time && !time.hidden ? time.textContent : '',
                head: !!c.querySelector('.child-head'), stepsInLine: !!steps && steps.parentElement === end, steps: steps.querySelector('summary').textContent,
                hover: end.title, endSize: parseFloat(getComputedStyle(end).fontSize), textSize: body ? parseFloat(getComputedStyle(body).fontSize) : 0,
                endColor: getComputedStyle(end).color, textColor: body ? getComputedStyle(body).color : '',
                listBelow: c.querySelector('.child-list').getBoundingClientRect().top >= end.getBoundingClientRect().bottom - 1,
                lastShown: c.querySelector('.child-last').getClientRects().length > 0, tools } : null;
            }), 20000);
            const fromSub = await chat.evaluate(() => [...document.querySelectorAll('#log .permission .from-sub')].filter((e) => !e.hidden).map((e) => e.textContent));
            check(runningShot && !!card && card.tools.length > 0 && fromSub.length > 0,
              "the subagent's box showed it running and then done with its steps, and its request said it came from the subagent", { runningShot, card, fromSub });
            check(!!card && card.state === 'Finished' && /\d\d:\d\d:\d\d→\d\d:\d\d:\d\d/.test(card.time) && !card.head && card.stepsInLine && /^Its steps \(\d+\)$/.test(card.steps)
              && /^Subagent: ./.test(card.hover) && card.endSize < card.textSize && card.endColor !== card.textColor && card.listBelow && !card.lastShown,
            'ended, the subagent is a line of its start and end times and a smaller, lighter "Finished" line with Its steps after it, its steps listed right below (its last step not shown again); its title is on that line\'s hover', card);
            const promptBox = () => chat.evaluate(() => {
              const t = [...document.querySelectorAll('#log .tool.has-prompt')].pop();
              const pre = t && t.querySelector('.tool-body > .tool-in pre');
              const out = t && t.querySelector('.tool-body > .tool-out');
              return pre ? { prompt: pre.textContent, wrap: getComputedStyle(pre).whiteSpace, open: t.classList.contains('open'),
                shown: t.querySelector('.tool-body').getClientRects().length > 0, result: out.hidden ? '' : out.textContent } : null;
            });
            const folded = await promptBox();
            await chat.evaluate(() => { const t = [...document.querySelectorAll('#log .tool.has-prompt')].pop(); if (t) t.querySelector('.tool-body > .tool-in').click(); });
            const unfolded = await until(async () => { const v = await promptBox(); return v && v.open ? v : null; }, 5000);
            await chat.evaluate(() => { const t = [...document.querySelectorAll('#log .tool.has-prompt')].pop(); if (t) t.querySelector('.tool-head').click(); });
            const refolded = await until(async () => { const v = await promptBox(); return v && !v.open ? v : null; }, 5000);
            check(!!folded && !!folded.prompt && folded.wrap === 'nowrap' && !folded.open && folded.shown && !!folded.result
              && (real || (/sleep 8/.test(folded.prompt) && /Started the subagent/.test(folded.result))) && !!unfolded && unfolded.wrap === 'pre-wrap' && !!refolded && refolded.wrap === 'nowrap',
            "the subagent's call shows its prompt, folded to one line until clicked, and its result", { folded, unfolded, refolded });
            /* Opening the steps lengthens the log above its end and pushes the end below the view, so this takes two pictures. */
            await chat.evaluate(() => {
              const c = [...document.querySelectorAll('#log .tool .child')].pop();
              const log = document.getElementById('log');
              if (c) log.scrollTop += c.closest('.tool').getBoundingClientRect().top - log.getBoundingClientRect().top - 8;
            });
            await shot('04f-subagent', { features: ['subagent progress'],
              expect: 'The log scrolled up toward the subagent\'s task row, as far as it goes. The row\'s framed box shows the prompt after IN, on one line, and the call\'s result after OUT; below the box, not framed and with no "Subagent:" title line, the subagent\'s start and end times in small grey monospace, then a smaller, lighter line with a grey dot, "Finished ·" and "Its steps (n)" opened, its steps listed right below that line (a shell sleep command among them). Below it the short reply of that turn, then possibly the notice that OpenCode started a turn on its own and, in that turn, a shell row or an answered permission row (allowed once) tagged "#from subagent …".',
              part: '#workbench\\.parts\\.editor' });
            await chat.evaluate(() => { const log = document.getElementById('log'); log.scrollTop = log.scrollHeight; });
            await shot('04f2-subagent-reply', { features: ['turn OpenCode started itself'],
              expect: 'The end of the conversation: the notice "OpenCode started this turn on its own, for a background subagent or command.", then the reply that the subagent has finished, its time followed by the figures; no Working line above the message box.',
              part: '#workbench\\.parts\\.editor' });

            // 3f2. The subagent filter: only this conversation's own output, the subagent's progress folded away.
            const subOn = await subagentView(chat);
            await chat.click('#subBtn').catch(() => {});
            const subOff = await until(async () => { const v = await subagentView(chat); return v.pressed === 'true' ? v : null; }, 5000);
            check(subOn.button && subOn.folded.length + subOn.cards.length > 0 && !!subOff && /^Subagents hidden \(\d+\)$/.test(subOff.text)
              && subOff.folded.every((x) => x.card && !x.child) && subOff.cards.every((x) => !x) && subOff.hidden.every((x) => !x),
            "the Subagents button hides what the subagent did and folds the row of the call that started it, which stays", { subOn, subOff });
            const hiddenLines = await chat.evaluate(() => {
              const px = (v) => parseFloat(v) || 0;
              const runs = [];
              let run = [];
              for (const n of document.getElementById('log').children) {
                if (!n.getClientRects().length) continue;
                if (n.classList.contains('tl')) run.push(n); else { if (run.length) runs.push(run); run = []; }
              }
              if (run.length) runs.push(run);
              const bad = [];
              for (const r of runs) {
                const a = getComputedStyle(r[0], '::after'), z = getComputedStyle(r[r.length - 1], '::after');
                const dot = (e) => { const b = getComputedStyle(e, '::before'); return px(b.top) + px(b.height) / 2; };
                if (r.length === 1) { if (a.display !== 'none') bad.push({ id: r[0].dataset.id, one: a.display }); continue; }
                if (Math.abs(px(a.top) - dot(r[0])) > 1) bad.push({ id: r[0].dataset.id, start: px(a.top), dot: dot(r[0]) });
                if (Math.abs(px(z.top) + px(z.height) - dot(r[r.length - 1])) > 1) bad.push({ id: r[r.length - 1].dataset.id, end: px(z.top) + px(z.height), dot: dot(r[r.length - 1]) });
              }
              return { runs: runs.length, bad };
            });
            check(hiddenLines.runs > 0 && !hiddenLines.bad.length, "with the subagents' rows hidden, each reply's line still runs from its first shown dot to its last", hiddenLines);
            /* With the subagents hidden, a folded call's row ends with its box. */
            const foldGaps = await chat.evaluate(() => [...document.querySelectorAll('#log .tool.sub-fold')].filter((t) => t.getClientRects().length).map((t) => {
              let n = t.nextElementSibling;
              while (n && !n.getClientRects().length) n = n.nextElementSibling;
              if (!n || !n.classList.contains('tl')) return null;
              const dot = n.getBoundingClientRect().top + (parseFloat(getComputedStyle(n, '::before').top) || 0) + 3.5;
              return { next: n.classList.contains('reply') ? 'reply' : 'row', gap: dot - t.querySelector('.tool-body').getBoundingClientRect().bottom };
            }).filter(Boolean));
            if (!foldGaps.length) console.log('  note  no folded subagent call is followed by a row here, so the gap below its box is not checked');
            else check(foldGaps.every((g) => Math.abs(g.gap - (g.next === 'reply' ? 50.5 : 34.5)) <= 1.5),
              "below a folded subagent call's box the next reply's dot is 50.5px down and another row's 34.5px, as below an open call's box", foldGaps);
            await chat.evaluate(() => { const t = document.querySelector('#log .tool.sub-fold') || document.querySelector('#log .tool'), l = document.getElementById('log'); if (t) l.scrollTop += t.getBoundingClientRect().top - l.getBoundingClientRect().top - 8; });
            await shot('04f3-subagents-hidden', { features: ['subagent filter'],
              expect: 'Under the message box a pressed pill "Subagents hidden (n)". The log scrolled up toward the subagent\'s task row, as far as it goes: the row keeps its framed IN and OUT box, with no times, "Finished" line or steps under it; the subagent\'s shell row and its permission row are gone; the parent\'s own messages, replies and notice are there.',
              part: '#workbench\\.parts\\.editor' });
            await chat.click('#subBtn').catch(() => {});
            const subAgain = await until(async () => { const v = await subagentView(chat); return v.pressed === 'false' && v.folded.every((x) => x.child) && v.hidden.every(Boolean) ? v : null; }, 5000);
            check(!!subAgain, 'pressed again, what the subagent did shows again', subAgain || await subagentView(chat));
            await chat.evaluate(() => { const log = document.getElementById('log'); log.scrollTop = log.scrollHeight; });
          }
        }

        if (line >= 2) {
          if (step('plan')) {
            // 3c. The work plan: a row added with the plugin's tool, shown by Agent Plus's Work plan view.
            const planFile = path.join(plansDir, `${sessionId}.json`);
            const rows = () => {
              let plan = null;
              try { plan = JSON.parse(fs.readFileSync(planFile, 'utf8')); } catch (_) { return []; }
              const out = [];
              const walk = (ns) => { for (const n of ns || []) { out.push(n); walk(n.children); } };
              walk(plan && plan.nodes);
              return out;
            };
            if (real) {
              await turn("Call the add_row tool once, with state doing and title 'list the files'. Do nothing else, then reply with only ok.", '04b');
              const row = await until(() => rows().find((n) => n.title === 'list the files'), 20000);
              const tools = await chat.evaluate(() => [...document.querySelectorAll('#log .tool')].map((e) => e.textContent.replace(/\s+/g, ' ').slice(0, 60)));
              check(!!row, "the model added a row to the conversation's work plan with the add_row tool", { rows: rows(), tools: tools.slice(-3) });
              await shot('04b-plan-row', { features: ['plan tool call'],
                expect: 'The chat shows the request to call add_row, an add_row tool row (folded to one line; its result "row 1 added: doing" shows only when opened), and the reply "ok".',
                part: '#workbench\\.parts\\.editor' });
            } else {
              /* The fake backend has no plugin, so this writes the row the model would add to the plan. */
              gapCi.writePlan(planFile, [{ title: 'list the files', state: 'doing' }]);
            }

            // 3c0. The plan bar: Agent Plus's summary of the plan right above the input box; a click opens its Work plan view.
            const barNow = () => chat.evaluate(() => {
              const b = document.querySelector('[data-agent-plus-plan-bar]');
              if (!b || b.style.display === 'none') return null;
              const r = b.getBoundingClientRect(), f = document.getElementById('composer').getBoundingClientRect();
              return { text: b.textContent, label: b.getAttribute('aria-label'), gap: Math.round(f.top - r.bottom), width: Math.round(r.width), box: Math.round(f.width),
                bubbles: [...b.querySelectorAll('.apb-b')].map((x) => `${x.dataset.state} ${x.textContent}`) };
            });
            const bar = await until(barNow, 45000);
            check(!!bar && (bar.bubbles.join() === 'doing 1' || /All rows done/.test(bar.text)) && bar.gap >= 0 && bar.gap <= 12 && Math.abs(bar.width - bar.box) <= 2,
              'once the plan has a row, the plan bar counts it right above the input box, the same width as the box', bar);
            await shot('04b2-plan-bar', { features: ['plan bar'],
              expect: 'Right above the message box and the same width, a one-line bar: a list icon and "Plan", one small rounded bubble with a blue triangle and "1" on a light blue tint (or a green check and "All rows done"), and an arrow at the right end.',
              part: '#workbench\\.parts\\.editor' });
            /* Rows in every state the bar counts, two of them waiting for the user's answer. The bar is shot in each kind
               of theme, at a narrow width and with a bubble's list open; Agent Plus's status bar entry, which then says a
               conversation needs the user, is shot on a dark, a light and a blue status bar. */
            if (!real) {
              /* Agent Plus says a conversation needs the user only for a question asked after the user's last message. */
              const asked = new Date().toISOString();
              gapCi.writePlan(planFile, [{ title: 'list the files', state: 'doing' },
                { title: 'Wait for the build', state: 'waiting', waitingOn: 'build' },
                { title: 'Pick a name', state: 'waiting', waitingOn: 'user', question: 'Which name should the export command take?', asked },
                { title: 'Which month to default to', state: 'discussing' },
                { title: 'Colours', state: 'discussing', waitingOn: 'user', question: 'Amber or yellow for the warnings?', asked },
                { title: 'Docs', state: 'todo' }, { title: 'Tests', state: 'todo' }, { title: 'Refunds later', state: 'parked' }]);
              const parts = () => chat.evaluate(() => {
                const b = document.querySelector('[data-agent-plus-plan-bar]');
                const q = b && b.querySelector('.apb-q');
                return b ? { compact: b.getAttribute('data-compact'), plan: !!b.querySelector('.apb-name'), chevron: !!b.querySelector('.apb-chev'),
                  bubbles: [...b.querySelectorAll('.apb-b')].map((x) => `${x.dataset.state} ${x.textContent}`), ask: q ? q.textContent : '' } : null;
              });
              const counted = await until(async () => { const p = await parts(); return p && p.ask === '2 to decide' && p.bubbles.length === 4 ? p : null; }, 20000);
              check(!!counted && counted.bubbles.join() === 'doing 1,waiting 1,discussing 1,todo 2' && counted.plan && counted.chevron,
                'the plan bar counts the two rows waiting for the answer only in "2 to decide", and the other doing, waiting, discussing and todo rows in a bubble per state', counted);
              const tabIcon = async (re) => (await until(async () => { const t = await tabOf(sessionId); const i = t ? await iconOf(t.label) : ''; return re.test(i) ? i : null; }, 10000))
                || `not ${re}: ${await iconOf((await tabOf(sessionId) || {}).label || '')}`;
              const askIcon = await tabIcon(/tab-waiting-dark-/);
              check(/tab-waiting-dark-/.test(askIcon), "the chat tab's icon has a red dot when no turn runs and the plan has a question asked after the user's last message, as in Claude Code Plus", askIcon);
              /* The colours as drawn: for each bubble, how far its icon is from its state's theme colour, whether the
                 icon is grey, and its tint over the bar; how far "to decide"'s fill is from the amber of discussing, and
                 the contrast of its words. */
              const colours = () => chat.evaluate(() => {
                const parse = (c) => {
                  const n = (String(c).match(/[\d.]+/g) || []).map(Number);
                  const rgb = /^color\(/.test(c) ? n.slice(0, 3).map((x) => x * 255) : n.slice(0, 3);
                  return [...rgb, n.length > 3 ? n[3] : 1];
                };
                const probe = (css) => { const e = document.createElement('span'); e.style.color = css; document.body.appendChild(e); const c = getComputedStyle(e).color; e.remove(); return parse(c); };
                const over = (top, under) => top.slice(0, 3).map((x, i) => x * top[3] + under[i] * (1 - top[3]));
                /* The distance of two parsed colours, alpha included on the same 0 to 255 scale. */
                const off = (a, b) => Math.round(Math.hypot(...a.map((v, i) => (i === 3 ? 255 : 1) * (v - b[i]))));
                const lum = (c) => { const v = c.map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
                const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return Math.round(((x + 0.05) / (y + 0.05)) * 10) / 10; };
                const bar = document.querySelector('[data-agent-plus-plan-bar]');
                const under = parse(getComputedStyle(bar).backgroundColor);
                const theme = { doing: 'charts-blue', waiting: 'descriptionForeground', discussing: 'charts-yellow', todo: 'charts-purple' };
                const bubbles = {};
                for (const x of bar.querySelectorAll('.apb-b')) {
                  const s = x.dataset.state;
                  const fill = over(parse(getComputedStyle(x).backgroundColor), under);
                  const glyph = x.querySelector('.apb-icon');
                  const icon = parse(getComputedStyle(glyph).color);
                  const drawn = over(icon, under);
                  /* In a light theme the plan bar mixes black into some icons, the percentage it sets in
                     --apb-deep-<state>. */
                  const deep = getComputedStyle(glyph).getPropertyValue(`--apb-deep-${s}`).trim() || '0%';
                  bubbles[s] = { icon: drawn.map(Math.round), off: off(icon, probe(`color-mix(in srgb, var(--vscode-${theme[s]}), black ${deep})`)), deep,
                    grey: Math.max(...drawn) - Math.min(...drawn) <= 16,
                    fill: fill.map(Math.round), apart: Math.round(Math.hypot(...fill.map((v, i) => v - under[i]))) };
                }
                const q = bar.querySelector('.apb-q');
                const qFill = parse(getComputedStyle(q).backgroundColor);
                const w = bubbles.waiting.fill, d = bubbles.discussing.fill;
                return { bubbles, ask: { off: off(qFill, probe('var(--vscode-charts-yellow)')), words: contrast(parse(getComputedStyle(q).color), qFill) },
                  waitingVsDiscussing: Math.round(Math.hypot(w[0] - d[0], w[1] - d[1], w[2] - d[2])) };
              });
              /* The contrast of Agent Plus's status bar entry with the status bar while a conversation needs the user. */
              const entry = () => page.evaluate(() => {
                const parse = (c) => (String(c).match(/[\d.]+/g) || []).map(Number).slice(0, 3);
                const lum = (c) => { const v = c.map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
                const item = [...document.querySelectorAll('.statusbar-item')].find((e) => /needs? you/.test(e.textContent));
                if (!item) return null;
                const label = item.querySelector('.statusbar-item-label') || item;
                const words = parse(getComputedStyle(label).color), under = parse(getComputedStyle(document.getElementById('workbench.parts.statusbar')).backgroundColor);
                const [x, y] = [lum(words), lum(under)].sort((p, q) => q - p);
                return { text: item.textContent.trim(), words, under, background: getComputedStyle(item).backgroundColor, contrast: Math.round(((x + 0.05) / (y + 0.05)) * 10) / 10 };
              });
              const looks = [];
              for (const [theme, cls, name, words, status] of [['Default Dark Modern', 'vs-dark', '04b3-plan-bar-bubbles-dark', 'the dark theme', true],
                ['Default Light Modern', 'vs', '04b4-plan-bar-bubbles-light', 'the light theme', true],
                ['Default High Contrast', 'hc-black', '04b5-plan-bar-bubbles-hc', 'the dark high contrast theme', false],
                ['Default High Contrast Light', 'hc-light', '04b6-plan-bar-bubbles-hc-light', 'the light high contrast theme', false],
                ['Default Dark+', 'vs-dark', '', 'Dark+, whose status bar is blue', true]]) {
                const themed = await setTheme(theme, cls);
                await sleep(800);
                const c = await colours();
                const e = status ? await until(entry, 10000) : null;
                const send = await chat.evaluate(() => { const s = getComputedStyle(document.getElementById('send')); return { width: s.borderTopWidth, colour: s.borderTopColor }; });
                /* The context ring's track and arc, with the text and page colours they are read against. */
                const ring = await chat.evaluate(() => {
                  const probe = (prop, v) => { const t = document.createElement('span'); t.style[prop] = v; document.body.append(t); const out = getComputedStyle(t)[prop]; t.remove(); return out; };
                  const r = document.getElementById('ring');
                  return { track: getComputedStyle(r.querySelector('.track')).stroke, fill: getComputedStyle(r.querySelector('.fill')).stroke,
                    text: probe('color', 'var(--vscode-foreground)'), page: probe('backgroundColor', 'var(--page-bg)'), high: r.classList.contains('high') };
                });
                looks.push({ theme, themed: !!themed, colours: c, entry: e, send, ring });
                if (name) {
                  const hc = /High Contrast/.test(theme);
                  await shot(name, { features: ['plan bar', 'plan bar bubbles', ...(hc ? ['context ring in high contrast'] : [])],
                    expect: `In ${words}, the one-line bar right above the message box: a list icon, "Plan", then four small rounded bubbles, each with a state's icon and a number on a light tint of the icon's colour: a blue triangle 1, a grey clock 1, an amber speech bubble 1 and a purple circle 2; the grey clock's tint is the palest of the four. Far right a solid pill in the amber of the speech bubble, with a question mark and "2 to decide" in dark words (white in the light high contrast theme), then an arrow. In the light high contrast theme the amber of the speech bubble and of "to decide" is a deep brown; the other bubbles keep the theme's own colours, as in the light theme. The four bubbles must be easy to tell apart, and only the speech bubble and "to decide" share the amber. In the tab row the chat tab's OpenCode mark has a red dot at its top right, for the plan's question to the user.${hc ? ' In the row of buttons under the message box, the context ring\'s used part, a short arc, is in the theme\'s own text colour; the rest of the circle is a mix of that colour, clearly fainter than the arc.' : ''}`,
                    part: '#workbench\\.parts\\.editor' });
                }
                if (status) {
                  await shot(`04b7-status-entry-${cls === 'vs' ? 'light' : theme === 'Default Dark+' ? 'dark-plus' : 'dark'}`, { features: ['status bar entry'],
                    expect: `In ${words}, at the right of the status bar Agent Plus's entry "1 conversation needs you" with a speech-bubble icon, in the status bar's own colours like the entries beside it: no yellow or red block behind it, and readable.`,
                    part: '#workbench\\.parts\\.statusbar' });
                }
              }
              await setTheme('Default Dark Modern', 'vs-dark');
              const good = (l) => l.themed && l.colours && Object.values(l.colours.bubbles).every((b) => b.off <= 2 && b.apart >= 12)
                && l.colours.bubbles.waiting.grey && !l.colours.bubbles.doing.grey && !l.colours.bubbles.discussing.grey
                && l.colours.ask.off <= 2 && l.colours.ask.words >= 4.5;
              check(looks.every((l) => !/High Contrast/.test(l.theme) || good(l)) && looks.filter((l) => !/High Contrast/.test(l.theme)).every(good),
                "each bubble's icon has its state's theme colour, darkened by the plan bar's share of black in a light theme (waiting's is a neutral grey), and its tint stands out from the bar, and \"to decide\" is the amber of discussing with text at a contrast of 4.5:1 or more, in every theme", looks.map((l) => [l.theme, l.colours]));
              check(looks.filter((l) => /High Contrast/.test(l.theme)).every((l) => parseFloat(l.send.width) > 0 && !/rgba\(0, 0, 0, 0\)|transparent/.test(l.send.colour)),
                'in the high contrast themes the send button has an outline, like VS Code\'s own buttons', looks.map((l) => [l.theme, l.send]));
              /* rgb() has channels of 0 to 255; color(srgb …), which color-mix() resolves to, has them from 0 to 1. */
              const lumOf = (col) => {
                const unit = /^color\(srgb /.test(String(col)) ? 1 : 255;
                const v = (String(col).replace(/^color\(srgb /, '').match(/[\d.]+/g) || []).map(Number).slice(0, 3).map((x) => { x /= unit; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
                return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
              };
              const ratioOf = (a, b) => { const [x, y] = [lumOf(a), lumOf(b)].sort((p, q) => q - p); return Math.round(((x + 0.05) / (y + 0.05)) * 10) / 10; };
              const hcRings = looks.filter((l) => /High Contrast/.test(l.theme)).map((l) => ({ theme: l.theme, ...l.ring,
                arcOnTrack: ratioOf(l.ring.fill, l.ring.track), arcOnPage: ratioOf(l.ring.fill, l.ring.page), trackOnPage: ratioOf(l.ring.track, l.ring.page) }));
              check(hcRings.length === 2 && hcRings.every((r) => (r.high || r.fill === r.text) && r.arcOnTrack >= 3 && r.arcOnPage > r.trackOnPage),
                'in the high contrast themes the context ring\'s arc is in the text colour and stands out from a fainter track', hcRings);
              const light = looks.find((l) => l.theme === 'Default Light Modern');
              check(!!light && light.colours.waitingVsDiscussing >= 10, 'in the light theme the waiting and the discussing bubbles have clearly different tints', light && light.colours);
              check(looks.filter((l) => l.entry).length === 3 && looks.filter((l) => l.entry).every((l) => /rgba\(0, 0, 0, 0\)|transparent/.test(l.entry.background) && l.entry.contrast >= 4.5),
                "Agent Plus's entry for a conversation that needs the user keeps the status bar's own colours and is readable on dark, light and blue status bars", looks.map((l) => [l.theme, l.entry]));
              await chat.evaluate(() => { document.querySelector('[data-agent-plus-plan-bar]').style.maxWidth = '340px'; });
              const narrow = await until(async () => { const p = await parts(); return p && p.compact === '1' ? p : null; }, 10000);
              check(!!narrow && !narrow.plan && !narrow.chevron && narrow.bubbles.length === 4 && narrow.ask === '2',
                'narrower than 400 pixels the bar drops Plan and the arrow, keeps its bubbles, and "to decide" keeps only its number', narrow);
              await shot('04b8-plan-bar-bubbles-narrow', { features: ['plan bar', 'plan bar bubbles'],
                expect: 'The bar above the message box, here only about 340 pixels wide: a list icon, then the four bubbles (blue 1, grey 1, amber 1, purple 2) and at the right a solid amber pill with a question mark and "2"; no "Plan" and no arrow.',
                part: '#workbench\\.parts\\.editor' });
              await chat.evaluate(() => { document.querySelector('[data-agent-plus-plan-bar]').style.maxWidth = ''; });
              await until(async () => { const p = await parts(); return p && p.compact === '0' ? p : null; }, 10000);
              await chat.hover('[data-agent-plus-plan-bar] .apb-b[data-state="waiting"]');
              const hovered = await until(() => chat.evaluate(() => { const l = document.querySelector('[data-agent-plus-plan-bar-list]'); return l ? l.textContent : null; }), 5000);
              check(!!hovered && /1 waiting/.test(hovered) && /Wait for the build/.test(hovered) && !/Pick a name/.test(hovered),
                "hovering a bubble lists that state's rows, without those waiting for the answer", hovered);
              await shot('04b9-plan-bar-bubble-hover', { features: ['plan bar', 'plan bar hover'],
                expect: 'Above the plan bar, a small framed list with "1 waiting" and under it one row, a grey clock and "2 Wait for the build"; while the pointer is on the bar, the bar\'s outline is in the focus colour (the picture does not show the pointer itself).',
                part: '#workbench\\.parts\\.editor' });

              await page.mouse.move(5, 5);
              await call('return vscode.commands.executeCommand("opencodeAgentPlus.newConversation");');
              const waitedId = await until(async () => {
                const u = await call('const t = vscode.window.tabGroups.activeTabGroup.activeTab; return t && t.input instanceof vscode.TabInputCustom ? t.input.uri.path.split("/")[1] : null;');
                return u && u !== sessionId ? u : null;
              }, 30000);
              const toFront = async (id) => {
                await call('return vscode.commands.executeCommand("opencodeAgentPlus.openConversation", arg);', id);
                return until(async () => { const t = await tabOf(id); return t && t.active ? t : null; }, 15000);
              };
              await toFront(sessionId);
              gapCi.writePlan(planFile, [{ title: 'list the files', state: 'doing' },
                { title: 'Ship it', state: 'waiting', waitingOn: 'other', awaits: { row: '1' } },
                { title: 'Merge the docs', state: 'waiting', waitingOn: 'session', awaits: { session: `opencode-plus:${waitedId}`, title: 'Keeps a brief' } }]);
              await until(async () => { const p = await parts(); return p && p.bubbles.join() === 'doing 1,waiting 2' ? p : null; }, 20000);
              /* The page gets no event when the pointer leaves it, so the pointer moves to the input box first. */
              const waitWords = async () => {
                await chat.hover('#input');
                await chat.hover('[data-agent-plus-plan-bar] .apb-b[data-state="waiting"]');
                return until(() => chat.evaluate(() => {
                  const ws = [...document.querySelectorAll('[data-agent-plus-plan-bar-list] .apb-wait')];
                  return ws.length === 2 ? ws.map((e) => ({ text: e.textContent, role: e.getAttribute('role'), row: e.getAttribute('data-row'), session: e.getAttribute('data-session'), lang: e.lang })) : null;
                }), 5000);
              };
              const en = await waitWords();
              const toRow = en && en.find((w) => w.row), toConv = en && en.find((w) => w.session);
              check(!!toRow && toRow.text === 'waiting for row 1 "list the files"' && toRow.role === 'link' && toRow.row === '1'
                && !!toConv && toConv.session === waitedId && /^waiting for ".+"$/.test(toConv.text) && toConv.role === 'link',
                "the waiting bubble's list links what each row waits for", en);
              await shot('04b10-plan-bar-waits-for', { features: ['plan bar', 'plan bar hover', 'what a row waits for'],
                expect: `Above the plan bar, a small framed list with "2 waiting", then "2 Ship it" and "3 Merge the docs", each with a grey clock. Under each title, on its own line and aligned with the title, words in the link colour: under the first ${toRow ? toRow.text : 'waiting for row 1 "list the files"'}, under the second ${toConv ? toConv.text : 'waiting for "<the other conversation>"'}.`,
                part: '#workbench\\.parts\\.editor' });
              await call('await vscode.commands.executeCommand("workbench.view.explorer"); return true;').catch(() => {});
              await until(() => page.evaluate(() => !/Work plan/i.test(document.getElementById('workbench.parts.sidebar').textContent)), 5000);
              await chat.click('[data-agent-plus-plan-bar-list] .apb-wait[data-row="1"]', { timeout: 5000 }).catch(() => {});
              await chat.hover('#input');
              const selectedRow = () => page.evaluate(() => {
                const r = document.querySelector('[id="workbench.parts.sidebar"] .monaco-list-row.selected');
                return r ? r.textContent.replace(/\s+/g, ' ').trim() : '';
              });
              const rowShown = await until(async () => { const t = await selectedRow(); return /list the files/.test(t) ? t : null; }, 20000);
              check(!!rowShown, "a click on the row it waits for opens Agent Plus's Work plan view with that row selected", await selectedRow());
              await shot('04b11-plan-bar-waits-for-row', { features: ['what a row waits for', 'Agent Plus work plan'],
                expect: 'The side bar shows Agent Plus\'s Work plan view for this conversation with three rows, "1. list the files" (doing) selected, and the two waiting rows "2. Ship it" and "3. Merge the docs" with grey clocks.',
                part: '#workbench\\.parts\\.sidebar' });
              await waitWords();
              await chat.click(`[data-agent-plus-plan-bar-list] .apb-wait[data-session="${waitedId}"]`, { timeout: 5000 }).catch(() => {});
              const broughtUp = await until(async () => { const t = await tabOf(waitedId); return t && t.active ? t : null; }, 15000);
              check(!!broughtUp, "a click on the conversation's line brings its tab to the front", broughtUp || await tabOf(waitedId));
              await toFront(sessionId);
              const LANG = 'supervisorBadgeLanguage';
              const langWas = await call('return vscode.workspace.getConfiguration("opencodeAgentPlus").inspect(arg).globalValue;', LANG);
              const setLang = (value) => call('await vscode.workspace.getConfiguration("opencodeAgentPlus").update(arg.key, arg.value, vscode.ConfigurationTarget.Global); return true;', { key: LANG, value });
              await setLang('chinese');
              const zh = await until(async () => { const w = await waitWords(); return w && w.every((x) => /^在等/.test(x.text)) ? w : null; }, 15000);
              const zhRow = zh && zh.find((w) => w.row), zhConv = zh && zh.find((w) => w.session);
              check(!!zhRow && zhRow.text === '在等第 1 行「list the files」' && zhRow.lang === 'zh-CN'
                && !!zhConv && /^在等「.+」$/.test(zhConv.text) && zhConv.role === 'link',
                'with supervisorBadgeLanguage set to chinese, the lines under the waiting rows are in Chinese', zh);
              await shot('04b12-plan-bar-waits-for-zh', { features: ['plan bar', 'plan bar hover', 'what a row waits for'],
                expect: `The same list in Chinese, in a CJK font: "2 waiting" and the two rows as before, and under them, in the link colour, ${zhRow ? zhRow.text : '在等第 1 行「list the files」'} and ${zhConv ? zhConv.text : '在等「<the other conversation>」'}. The count above the rows stays in English.`,
                part: '#workbench\\.parts\\.editor' });
              await chat.hover('#input');
              await setLang(langWas);
              await call(`const tabs = vscode.window.tabGroups.all.flatMap((g) => g.tabs).filter((t) => t.input instanceof vscode.TabInputCustom && t.input.uri.path.split("/")[1] === arg);
                await vscode.window.tabGroups.close(tabs); return true;`, waitedId).catch(() => {});
              await until(async () => { const t = await tabOf(sessionId); return t && t.active ? t : null; }, 15000);
              await page.mouse.move(5, 5);
              gapCi.writePlan(planFile, [{ title: 'list the files', state: 'doing' }]);
              await until(async () => { const p = await parts(); return p && !p.ask && p.bubbles.join() === 'doing 1' ? p : null; }, 20000);
              const plainIcon = await tabIcon(/tab-stopped-dark-/);
              check(/tab-stopped-dark-/.test(plainIcon), "once the plan has no question for the user, the chat tab's icon is the plain logo again", plainIcon);
            }
            await call('await vscode.commands.executeCommand("workbench.view.explorer"); return true;').catch(() => {});
            await until(() => page.evaluate(() => !/Work plan/i.test(document.getElementById('workbench.parts.sidebar').textContent)), 5000);
            await chat.click('[data-agent-plus-plan-bar]');
            /* The page hears nothing of the pointer leaving it, so the pointer moves off the bar inside it, or the bar
               keeps its hover outline in the picture. */
            await chat.hover('#input');
            const barOpened = await until(() => page.evaluate(() => {
              const side = document.getElementById('workbench.parts.sidebar');
              return !!side && /Work plan/i.test(side.textContent) && side.textContent.includes('list the files');
            }), 20000);
            check(barOpened, "clicking the plan bar opens Agent Plus's Work plan view at this conversation");
            await call('await vscode.commands.executeCommand("agentPlus.workPlan.focus"); return true;').catch(() => {});
            const inView = await until(() => page.evaluate(() => {
              const side = document.getElementById('workbench.parts.sidebar');
              return !!side && /Work plan/i.test(side.textContent) && side.textContent.includes('list the files');
            }), 30000);
            check(inView, "Agent Plus's Work plan view shows that row for this conversation");
            await shot('04c-work-plan-view', { features: ['Agent Plus work plan'],
              expect: 'The side bar shows Agent Plus\'s Work plan view for this conversation, with the row "list the files" (doing, or done if the model has already closed it), while the chat tab stays in the editor.',
              part: '#workbench\\.parts\\.sidebar' });

            // 3d. Token mode Interface: the plugin adds nothing and registers no tool from the next message. Behind the fake
            // backend no plugin runs, so only the switch is checked there.
            const plugin = () => {
              try { return fs.readFileSync(planLog, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch (_) { return {}; } }); } catch (_) { return []; }
            };
            const injected = path.join(plansDir, `${sessionId}.injected`);
            const mtime = (f) => { try { return fs.statSync(f).mtimeMs; } catch (_) { return 0; } };
            /* First a message the plan is injected into, which also leaves .injected beside the plan. */
            if (real) {
              await turn('Reply with only the word two.', '07b');
              const shown = plugin().filter((l) => l.kind === 'prompt' && l.sessionID === sessionId).pop();
              check(!!shown && shown.chars > 0 && mtime(injected) > 0, 'with the plan open, the next message gets the plan injected', { last: shown, injected: mtime(injected) });
            }
            await call('await vscode.workspace.getConfiguration("agentPlus").update("tokenMode", "interface", vscode.ConfigurationTarget.Global); return true;');
            const off = await until(() => { try { const c = JSON.parse(fs.readFileSync(path.join(plansDir, 'config.json'), 'utf8')); return c.enabled === false && c.unloaded === true; } catch (_) { return false; } }, 10000);
            check(off, 'switching the token mode to Interface writes enabled: false and unloaded: true for the plugin at once');
            if (real) {
              const promptsBefore = plugin().filter((l) => l.kind === 'prompt' && l.sessionID === sessionId);
              const injectedBefore = mtime(injected);
              await turn('Reply with only the word three.', '08');
              await sleep(1500);
              const promptsAfter = plugin().filter((l) => l.kind === 'prompt' && l.sessionID === sessionId);
              const lastTools = plugin().filter((l) => l.kind === 'tools').pop();
              const withdrawn = !!lastTools && lastTools.registered === false && lastTools.quiet === true;
              const reply = await chat.evaluate(() => document.getElementById('log').textContent);
              /* The plugin still sees the message, and adds nothing to it. */
              const added = promptsAfter.slice(promptsBefore.length).filter((l) => l.chars > 0);
              check(promptsBefore.length > 0 && promptsAfter.length > promptsBefore.length && !added.length && injectedBefore > 0 && mtime(injected) === injectedBefore && withdrawn && /three/i.test(reply),
                'in Interface the plugin adds nothing to the next message and registers no tool, and the reply still comes',
                { promptsBefore: promptsBefore.length, promptsAfter: promptsAfter.length, added, injectedBefore, injectedAfter: mtime(injected), withdrawn });
              await shot('08-interface-mode', { features: ['token mode Interface'],
                expect: 'The chat shows "Reply with only the word three." and the reply "three", with no plan tool row in that turn.',
                part: '#workbench\\.parts\\.editor' });
            }
            await call('await vscode.workspace.getConfiguration("agentPlus").update("tokenMode", undefined, vscode.ConfigurationTarget.Global); return true;').catch(() => {});
          }

          /* How far the log is from its end, in pixels. */
          const logGap = () => chat.evaluate(() => { const l = document.getElementById('log'); return Math.round(l.scrollHeight - l.scrollTop - l.clientHeight); });
          if (step('input')) {
            // 3h. An image pasted into the box goes with the message; Claude Haiku 4.5 reads it, and the fake backend the
            // colour of its first pixel.
            const SEEING = real ? { id: HAIKU, name: 'Claude Haiku 4.5' } : { id: 'fake/fake-large', name: 'Fake Large' };
            await pickModel(chat, SEEING.id);
            const onHaiku = await until(() => chat.evaluate((id) => document.getElementById('model').dataset.current === id, SEEING.id), 15000);
            await chat.evaluate((b64) => {
              const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
              const dt = new DataTransfer();
              dt.items.add(new File([bytes], 'square.png', { type: 'image/png' }));
              const box = document.getElementById('input');
              box.focus();
              box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
            }, solidPng(30, 80, 230).toString('base64'));
            const thumbs = await until(() => chat.evaluate(() => document.querySelectorAll('#attachments .att-image img').length), 10000);
            check(onHaiku && thumbs === 1, `with ${SEEING.name} picked, a pasted image shows as a thumbnail in the box`, { onHaiku, thumbs });
            /* Drags over the conversation, a third of the way down the log, far from the message box: the whole page
               takes a drop, as the Claude Code panel does. Shift is held as VS Code wants for a drop into a page in an
               editor tab. VS Code's page around the webview reports each dragover of files to the window, which then
               keeps pointer events from the webview until a real drag ends, so the events made here stop at the
               document, after the page's own listeners. */
            await chat.evaluate((b64) => {
              const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
              const log = document.getElementById('log').getBoundingClientRect();
              const x = Math.round(log.left + log.width / 2), y = Math.round(log.top + log.height / 3);
              const stop = (e) => e.stopPropagation();
              window.testDrag = (type, { shift = true, image = false, uri = '' } = {}) => {
                const dt = new DataTransfer();
                if (image) dt.items.add(new File([bytes], 'dropped.png', { type: 'image/png' }));
                if (uri) dt.setData('application/vnd.code.uri-list', uri);
                const at = document.elementFromPoint(x, y);
                const ev = new DragEvent(type, { dataTransfer: dt, clientX: x, clientY: y, shiftKey: shift, bubbles: true, cancelable: true });
                document.addEventListener(type, stop);
                (at || document.body).dispatchEvent(ev);
                document.removeEventListener(type, stop);
                return { target: at ? (at.id || at.className || at.tagName) : '', inBottom: !!at && !!at.closest('#bottom'), allowed: ev.defaultPrevented };
              };
              window.testCover = () => {
                const c = document.getElementById('dropCover');
                const s = getComputedStyle(c);
                const r = c.getBoundingClientRect();
                const top = document.elementFromPoint(x, y);
                return { shown: !c.hidden && s.display !== 'none', pointer: s.pointerEvents, whole: r.width >= innerWidth - 1 && r.height >= innerHeight - 1,
                  through: !!top && !c.contains(top), label: c.textContent };
              };
            }, solidPng(30, 80, 230).toString('base64'));
            const unheld = await chat.evaluate(() => { window.testDrag('dragenter', { image: true, shift: false }); window.testDrag('dragover', { image: true, shift: false }); return window.testCover(); });
            const covered = await chat.evaluate(() => { window.testDrag('dragenter', { image: true }); window.testDrag('dragover', { image: true }); return window.testCover(); });
            check(!unheld.shown && covered.shown && covered.whole && covered.pointer === 'none' && covered.through && covered.label === 'Drop to attach as context',
              'an image dragged over the page with Shift held covers the whole page with "Drop to attach as context", which lets the pointer through; without Shift VS Code keeps the drag, and nothing covers the page', { unheld, covered });
            await shot('10a-drop-cover', { features: ['drop cover'],
              expect: 'The whole chat tab is tinted with the theme\'s focus colour (a blue in Dark Modern) and framed by a dashed line of that colour; in the middle, a small rounded label "Drop to attach as context" on the page background. Under the tint the conversation and the message box, with its square.png thumbnail, still show.',
              part: '#workbench\\.parts\\.editor' });
            const ends = await chat.evaluate(() => {
              window.testDrag('dragleave', { image: true });
              const left = window.testCover().shown;
              window.testDrag('dragenter', { image: true });
              const again = window.testCover().shown;
              document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 10, clientY: 10 }));
              return { left, again, moved: window.testCover().shown };
            });
            check(!ends.left && ends.again && !ends.moved, 'the cover hides when the drag leaves the window, and at the first pointer move after a cancelled drag', ends);
            const onLog = await chat.evaluate(() => {
              const over = window.testDrag('dragover', { image: true });
              const shown = window.testCover().shown;
              window.testDrag('drop', { image: true });
              return { over, shown, after: window.testCover().shown };
            });
            const dropped = await until(() => chat.evaluate(() => (document.querySelectorAll('#attachments .att-image img').length === 2 ? 2 : 0)), 10000);
            check(!!onLog.over.target && !onLog.over.inBottom && onLog.over.allowed && onLog.shown && !onLog.after && dropped === 2,
              'an image dropped on the conversation is attached to the message, and the cover hides', { onLog, dropped });
            const notesUri = require('url').pathToFileURL(path.join(p.folder, 'notes.txt')).href;
            const fromExplorer = await chat.evaluate((uri) => { const over = window.testDrag('dragover', { uri }); window.testDrag('drop', { uri }); return over; }, notesUri);
            const named = await until(() => chat.evaluate(() => { const v = document.getElementById('input').value; return /(^|\s)@notes\.txt\s/.test(v) ? v : null; }), 10000);
            check(fromExplorer.allowed && !!named, 'a file dragged from the Explorer and dropped on the conversation goes into the box as @notes.txt', { fromExplorer, named, box: await chat.inputValue('#input') });
            await chat.fill('#input', '');
            await chat.evaluate(() => { delete window.testDrag; delete window.testCover; });
            await chat.evaluate(() => { const x = [...document.querySelectorAll('#attachments button[data-remove^="img:"]')].pop(); if (x) x.click(); });
            await until(() => chat.evaluate(() => document.querySelectorAll('#attachments .att-image img').length === 1), 5000);
            await shot('10-pasted-image', { features: ['pasted image'],
              expect: `Inside the message box, above the empty text area, a chip with a small blue square thumbnail, the name square.png and a × button; the model pill under the box shows ${SEEING.name}.`,
              part: '#workbench\\.parts\\.editor' });
            await turn('What colour is this image? Answer with one word and do not use any tool.', '10b');
            const colour = await lastReply();
            const imgChips = await lastUserChips();
            check(/blue/i.test(colour) && imgChips.includes('Image'), 'the model answers the colour of the pasted image, and the message shows it had one', { colour, imgChips });
            await pickModel(chat, MODEL);
            await until(() => chat.evaluate((id) => document.getElementById('model').dataset.current === id, MODEL), 15000);

            // 3i. @ lists the workspace's files; the one picked goes with the message.
            await chat.fill('#input', 'What is the code word in @codew');
            const atList = await until(async () => { const l = await menuItems(); return l.includes('codeword.txt') ? l : null; }, 20000);
            check(!!atList, 'typing @ lists the workspace files that match', atList || await menuItems());
            await shot('11-at-menu', { features: ['@ file list'],
              expect: 'Above the message box, which holds "What is the code word in @codew", a list with codeword.txt highlighted (a file at the top of the folder has no folder written after its name).',
              part: '#workbench\\.parts\\.editor' });
            await chat.press('#input', 'Enter');
            const withFile = await chat.inputValue('#input');
            await chat.type('#input', '? Answer with the code word only and do not use any tool.');
            const beforeFile = await figures();
            await chat.press('#input', 'Enter');
            await waitTurn(beforeFile, '11b');
            const word = await lastReply();
            const fileChips = await lastUserChips();
            check(withFile === 'What is the code word in @codeword.txt ' && /KIWI-93/.test(word) && fileChips.includes('codeword.txt'),
              'picking it puts @codeword.txt in the box, and the model answers from that file', { withFile, word, fileChips });

            /* The box is as tall as its text, from one line up to 200 pixels, past which it scrolls. */
            const boxSizes = [];
            for (const text of ['one line', 'line 1\nline 2\nline 3', Array.from({ length: 30 }, (_, i) => `line ${i + 1}`).join('\n'), '']) {
              await chat.fill('#input', text);
              boxSizes.push(await chat.evaluate(() => { const b = document.getElementById('input'); return { height: Math.round(b.getBoundingClientRect().height), scrolls: b.scrollHeight > b.clientHeight + 1 }; }));
            }
            check(boxSizes[0].height >= 40 && boxSizes[1].height > boxSizes[0].height && boxSizes[2].height === 200 && boxSizes[2].scrolls && boxSizes[3].height === boxSizes[0].height,
              'the message box is as high with no text as with one line, higher with three, and 200 pixels high and scrolling with thirty', boxSizes);

            // 3j. A selection in an editor: the page offers it, and it goes with the message.
            const gapBeforeSplit = await logGap();
            const colours = path.join(p.folder, 'colours.txt');
            await call(`const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(${JSON.stringify(colours)}));
              const ed = await vscode.window.showTextDocument(doc, { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true });
              ed.selection = new vscode.Selection(1, 0, 1, 33); return true;`);
            /* The button may name the file before the selection's lines reach the page. */
            const selLabel = await until(() => chat.evaluate(() => { const b = document.getElementById('addSelection'); return b && !b.hidden && /:\d/.test(b.textContent) ? b.textContent : ''; }), 15000)
              || await chat.evaluate(() => { const b = document.getElementById('addSelection'); return b && !b.hidden ? b.textContent : ''; });
            if (selLabel) await chat.click('#addSelection');
            const selChip = await until(() => chat.evaluate(() => [...document.querySelectorAll('#attachments .att-selection')].map((e) => e.textContent).join(' | ')), 10000);
            check(/colours\.txt:2/.test(selLabel || '') && /colours\.txt:2/.test(selChip || ''), 'with text selected in an editor the page offers it, and adding it shows it in the box', { selLabel, selChip });
            if (gapBeforeSplit < 40) {
              const gapAfterSplit = await until(async () => { const g = await logGap(); return g < 40 ? g : null; }, 3000);
              check(gapAfterSplit !== null, 'a log at its end stays there when an editor opened beside the chat narrows it', { gapBeforeSplit, now: await logGap() });
            }
            /* With the editor beside it the log is narrow, so each message shows its time on a line of its own. */
            const pinNarrow = await chat.evaluate(() => {
              const p = document.getElementById('pinned');
              const meta = document.querySelector('#log .msg.user .meta');
              if (!p || p.hidden || !meta) return null;
              const t = p.querySelector('.time').getBoundingClientRect(), x = p.querySelector('.pinned-text').getBoundingClientRect();
              return { narrow: getComputedStyle(meta).float === 'none', logWidth: document.getElementById('log').clientWidth, timeBottom: Math.round(t.bottom), textTop: Math.round(x.top),
                timeLeft: Math.round(t.left), textLeft: Math.round(x.left) };
            });
            if (!pinNarrow || !pinNarrow.narrow) console.log(`  note  no pinned copy over a narrow log at 11c (${JSON.stringify(pinNarrow)}), so its narrow layout is not checked`);
            else check(pinNarrow.timeBottom <= pinNarrow.textTop + 1 && Math.abs(pinNarrow.timeLeft - pinNarrow.textLeft) <= 1,
              "over a narrow log the pinned copy of your message has its time on a line above its text, as the log's own messages do", pinNarrow);
            /* An answered request that wraps puts its answer at the start of a line, where its dot falls in the strip
               the row cuts away left of its text. */
            const permWrap = await chat.evaluate(() => [...document.querySelectorAll('#log .permission.settled')].map((p) => {
              const r = p.querySelector('.perm-result'), t = p.querySelector('.perm-title');
              if (!r || !t || !r.textContent || !r.getClientRects().length) return null;
              const s = getComputedStyle(p), d = getComputedStyle(r, '::before');
              const rr = r.getBoundingClientRect(), textLeft = p.getBoundingClientRect().left + parseFloat(s.paddingLeft);
              return { wrapped: rr.top >= t.getBoundingClientRect().bottom - 1, fromStart: Math.round((rr.left - textLeft) * 10) / 10,
                dot: d.position, dotWidth: parseFloat(d.width), gap: parseFloat(s.columnGap), cut: s.clipPath !== 'none' };
            }).filter(Boolean));
            const wrapped = permWrap.filter((x) => x.wrapped);
            if (!wrapped.length) console.log(`  note  no answered request wraps in the narrow log at 11c (${JSON.stringify(permWrap)}), so its dot there is not checked`);
            else check(wrapped.every((x) => Math.abs(x.fromStart) <= 1 && x.dot === 'absolute' && Math.abs(x.dotWidth - x.gap) <= 0.5 && x.cut),
              'in a narrow log an answered request that wraps starts its next line with the answer, with no dot in front of it', wrapped);
            await shot('11c-selection', { features: ['selection button', 'pinned message in a narrow log'],
              expect: 'The editor is split: colours.txt on the right with line 2 selected. In the chat, the row of buttons under the message box has a pill for colours.txt:2 with a selection icon, and the box holds a chip "Selection colours.txt:2" with a × button. In a narrow chat the pill and the mode pill may be cut short with an ellipsis, such as "colours.t…" and "Ask…", and the mode pill and the send button may sit at the right end of a second row. If a copy of your message is pinned at the top of the log, its time is on a line of its own above its text, as on the messages in the log. Where an answered permission row too long for the log shows, it goes on with "Allowed once" at the start of the next line, with no dot in front of it and none at the end of the line above; the pinned copy may cover part of it.',
              part: '#workbench\\.parts\\.editor' });
            /* The row of buttons, with the selection pill in it, can wrap at these widths. The side bar is closed meanwhile,
               so that the chat beside the editor is wide enough for the widest box. */
            const sideShown = await page.evaluate(() => { const s = document.getElementById('workbench.parts.sidebar'); return !!s && s.offsetWidth > 0; });
            if (sideShown) await call('await vscode.commands.executeCommand("workbench.action.closeSidebar"); return true;').catch(() => {});
            const sendEnds = [];
            for (const width of [400, 500, 600]) {
              await chat.evaluate((px) => document.documentElement.style.setProperty('--dock', `${px}px`), width);
              await sleep(400);
              sendEnds.push(await chat.evaluate((px) => {
                const at = (el) => el.getBoundingClientRect();
                const box = at(document.getElementById('composer')), tools = at(document.getElementById('tools'));
                const send = at(document.getElementById('send')), mode = at(document.querySelector('.mode-pick'));
                return { width: px, box: Math.round(box.width), fromRight: Math.round(box.right - send.right), fromBottom: Math.round(tools.bottom - send.bottom),
                  afterMode: Math.round(send.left - mode.right), rowHeight: Math.round(tools.height) };
              }, width));
            }
            await chat.evaluate(() => document.documentElement.style.removeProperty('--dock'));
            if (sideShown) await call('await vscode.commands.executeCommand("workbench.action.toggleSidebarVisibility"); return true;').catch(() => {});
            check(sendEnds.every((e) => Math.abs(e.box - e.width) <= 4 && e.fromRight <= 8 && e.fromBottom <= 8 && e.afterMode >= 0 && e.afterMode <= 8),
              'in a message box 400, 500 and 600px wide the send button is at the right end of the row of buttons, after the mode pill', sendEnds);
            await turn('What colour of the day does the attached selection name? One word, no tools.', '11d');
            const dayColour = await lastReply();
            check(/magenta/i.test(dayColour) && (await lastUserChips()).some((c) => /colours\.txt:2/.test(c)), 'the model answers from the selection sent with the message', { dayColour });
            await call(`const tabs = vscode.window.tabGroups.all.flatMap((g) => g.tabs).filter((t) => t.input instanceof vscode.TabInputText && t.input.uri.toString() === vscode.Uri.file(${JSON.stringify(colours)}).toString());
              await vscode.window.tabGroups.close(tabs); return true;`).catch(() => {});

            // 3k. The question tool asks with a form in the page; the answer reaches the model.
            const beforeQuestion = await figures();
            await chat.fill('#input', 'Use the question tool to ask me whether I prefer red or blue (two options). Then reply with only the colour I chose.');
            await chat.press('#input', 'Enter');
            let form = null;
            const qEnd = Date.now() + 120000;
            while (!form && Date.now() < qEnd) {
              for (const b of await chat.$$('button[data-decision="allowOnce"]')) if (await b.isVisible()) { await b.click(); await sleep(500); }
              form = await chat.$('#log .question:not(.settled) input[type="radio"]');
              if (!form) await sleep(500);
            }
            const qWaiting = ((await ext('return api.test.conversations();')) || []).find((x) => x.sessionId === sessionId);
            const listedQ = ((await ext('return api.test.source.listConversations();')) || []).find((x) => x.sessionId === sessionId);
            check(!!form && !!qWaiting && qWaiting.activity === 'waiting' && !!listedQ && !!listedQ.waitingFor && listedQ.waitingFor.kind === 'question',
              "the question tool's form shows in the page, and the conversation waits for an answer to a question", { form: !!form, activity: qWaiting && qWaiting.activity, waitingFor: listedQ && listedQ.waitingFor });
            const askingRow = await chat.evaluate(() => {
              const seen = (e) => !!e && e.getClientRects().length > 0;
              const card = [...document.querySelectorAll('#log .question:not(.settled)')].pop();
              const rows = [...document.querySelectorAll('#log .tool.asking')].filter(seen);
              const r = rows[rows.length - 1];
              const reply = document.querySelector('#log .msg.reply.tl');
              const submit = card && card.querySelector('.q-submit'), other = card && card.querySelector('.q-other');
              return { rows: rows.length, name: r ? r.querySelector('.tool-name').textContent : '', time: r ? r.querySelector('.meta .time').textContent : '',
                above: !!r && !!card && !!(r.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING),
                rest: r ? [r.querySelector('.tool-summary'), r.querySelector('.tool-state'), r.querySelector('.tool-body')].filter(seen).length : -1,
                dot: r ? getComputedStyle(r, '::before').backgroundColor : '', replyDot: reply ? getComputedStyle(reply, '::before').backgroundColor : '',
                submit: submit ? Math.round(submit.getBoundingClientRect().width) : 0, other: other ? Math.round(other.getBoundingClientRect().width) : 0,
                idle: !!submit && submit.classList.contains('idle') };
            });
            check(askingRow.rows === 1 && askingRow.name === 'Question' && /\d\d:\d\d:\d\d/.test(askingRow.time) && askingRow.above && askingRow.rest === 0
              && !!askingRow.dot && askingRow.dot === askingRow.replyDot && askingRow.idle && askingRow.submit > 0 && askingRow.submit < askingRow.other / 3,
            'while the question waits, the log keeps one row for it, its time and "Question" with a grey dot, above the question box; Submit is a button, not a row as wide as the own-answer box', askingRow);
            const askingGap = await logGap();
            check(askingGap < 2, 'while the question waits, the log stays at its end', { askingGap });
            await shot('12-question', { features: ['question form', 'question row in the log'],
              expect: 'In the log, above the question box, a row with a grey dot, its small time and "Question" in bold, and nothing after it; it is the turn\'s only row, so no line runs down from its dot, as in Claude Code. Above the message box (the plan bar may sit between them), a framed question box: a tab-like heading with the question\'s short name, the question about red or blue, each choice a row with a round button (Red, Blue), an own-answer box as wide as the question box, then a small faded grey Submit button with a Cancel button beside it, and a hint about Esc.',
              part: '#workbench\\.parts\\.editor' });
            if (form) {
              await chat.evaluate(() => {
                const card = [...document.querySelectorAll('#log .question:not(.settled)')].pop();
                const blue = [...card.querySelectorAll('label.q-option')].find((l) => /blue/i.test(l.textContent));
                if (blue) blue.querySelector('input').click();
                card.querySelector('.q-submit').click();
              });
              await waitTurn(beforeQuestion, '12b');
            }
            const chosen = await lastReply();
            const settledQ = await chat.evaluate(() => { const c = [...document.querySelectorAll('#log .question')].pop(); return c ? c.querySelector('.perm-result').textContent : ''; });
            check(/blue/i.test(chosen) && /^Answered: .*Blue/i.test(settledQ), 'after Submit the model gets the answer: it replies with the colour chosen, and the answered question shows the answer', { chosen, settledQ });
            const askedOnce = await chat.evaluate(() => {
              const c = [...document.querySelectorAll('#log .question')].pop();
              const calls = [...document.querySelectorAll('#log .tool')].filter((t) => t.getClientRects().length && /^question$/i.test((t.querySelector('.tool-name') || {}).textContent));
              return { calls: calls.length, asked: c ? c.querySelector('.perm-title .perm-summary').textContent : '', time: c ? c.querySelector('.meta .time').textContent : '' };
            });
            check(askedOnce.calls === 0 && /red|blue/i.test(askedOnce.asked) && /→/.test(askedOnce.time),
              "the question shows once, in place of the question tool's row, which goes once it is answered", askedOnce);
            /* The answered question's row ends with its framed form, so the reply sits as far below it as below an open
               call's box. */
            const formGap = await chat.evaluate(() => {
              const c = [...document.querySelectorAll('#log .question.settled')].pop();
              let n = c && c.nextElementSibling;
              while (n && !n.getClientRects().length) n = n.nextElementSibling;
              return n && n.classList.contains('tl') ? { next: n.classList.contains('reply') ? 'reply' : 'row',
                gap: n.getBoundingClientRect().top + (parseFloat(getComputedStyle(n, '::before').top) || 0) + 3.5 - c.querySelector('.q-form').getBoundingClientRect().bottom } : null;
            });
            if (!formGap) console.log('  note  no row follows the answered question, so the gap below its form is not checked');
            else check(Math.abs(formGap.gap - (formGap.next === 'reply' ? 50.5 : 34.5)) <= 1.5,
              "below the answered question's form, the next reply's dot is 50.5px down and another row's dot 34.5px, as below an open call's box", formGap);
            const answeredGap = await logGap();
            check(answeredGap < 2, 'once the question is answered, the log is at its end and shows the reply', { answeredGap });
            await shot('12b-answered', { features: ['question answered'],
              expect: 'The answered question appears once in the log, with no question tool row above it: its time on a line of its own (a start and an end time), then "Question" in bold with the question about red or blue in grey, "Answered: … Blue" under that, then a framed copy of the form: Blue\'s choice is checked and in bold, the other choice is faded (an empty box for your own answer may be missing), and there are no buttons; below it the reply "Blue" (or "blue"), its time followed by the figures.',
              part: '#workbench\\.parts\\.editor' });
          }

          if (step('rename')) {
            // 3l. Rename from the chat tab's menu: the tab, the page, the Conversations list, Agent Plus and OpenCode all show the
            // new title.
            const NEW_TITLE = 'Renamed by the window test';
            const r = await renameFromTab((await tabOf(sessionId) || {}).label || '', NEW_TITLE, '13-tab-menu');
            const renamed = await until(async () => {
              const t = await tabOf(sessionId);
              const pageTitle = await chat.evaluate(() => document.title);
              const rows = (await ext('return api.test.sessions();')) || [];
              const apRows = (await ext('return api.test.source.listConversations();')) || [];
              const inOc = recorded();
              const out = { tab: t && t.label, pageTitle, list: (rows.find((x) => x.id === sessionId) || {}).title,
                agentPlus: (apRows.find((x) => x.sessionId === sessionId) || {}).title, opencode: inOc && inOc.title };
              return Object.values(out).every((v) => v === NEW_TITLE) ? out : null;
            }, 20000);
            check(r.renamed && !!renamed, "Rename in the chat tab's menu renames the conversation: the tab, the page, the Conversations list, Agent Plus's list and OpenCode's own record follow", { r, renamed });
            let titleRecord = null;
            try { titleRecord = JSON.parse(fs.readFileSync(path.join(plansDir, `${sessionId}.title.json`), 'utf8')); } catch (_) { /* none */ }
            check(!!titleRecord && titleRecord.format === 1 && titleRecord.title === NEW_TITLE && titleRecord.by === 'user' && titleRecord.at > 0,
              'the rename is recorded beside the plan as set by the user', titleRecord);
            const gapBeforePanel = await logGap();
            await call('await vscode.commands.executeCommand("agentPlus.conversations.focus"); return true;').catch(() => {});
            const apView = await until(() => page.evaluate((t) => { const e = document.getElementById('workbench.parts.panel'); return !!e && e.textContent.includes(t); }, NEW_TITLE), 30000);
            check(apView, "Agent Plus's Conversations view shows the new title");
            if (gapBeforePanel < 40) {
              const gapAfterPanel = await until(async () => { const g = await logGap(); return g < 40 ? g : null; }, 3000);
              check(gapAfterPanel !== null, 'a log at its end stays there when the bottom panel opens under the chat', { gapBeforePanel, now: await logGap() });
            }
            await shot('13b-renamed', { features: ['renamed conversation'],
              expect: `The chat tab reads "${NEW_TITLE}"; the panel below shows Agent Plus's Conversations view with a row of that title.` });
            await call('await vscode.commands.executeCommand("workbench.action.closePanel"); return true;').catch(() => {});

            // 3m. While it waits for an approval, a delivery through the source is refused with the reason; when the turn
            // ends, the latest reply is written beside the plan.
            let refused = null;
            const askText = 'Run the command `echo waiting-check` with the shell tool, then reply with only the word done.';
            const beforeAsk = await figures();
            await chat.fill('#input', askText);
            await chat.press('#input', 'Enter');
            /* Sent before waitTurn, which answers the request the moment it sees it. A model may think for minutes first. */
            const asked = await until(async () => {
              for (const b of await chat.$$('button[data-decision="allowOnce"]')) if (await b.isVisible()) return true;
              return null;
            }, 300000, 200);
            if (asked) refused = await ext('return api.test.source.deliverAnswer(arg, "a message from the steward", { deliveryId: "window-test-1" });', sessionId);
            await waitTurn(beforeAsk, '14');
            check(!!refused && refused.outcome === 'notReceived' && /^\S+ is waiting for approval in its window$/.test(refused.reason || ''),
              "while the conversation waits for an approval, the source's deliverAnswer refuses the message and names what it waits for", refused);
            const replyFile = path.join(plansDir, `${sessionId}.reply.json`);
            let latest = null;
            try { latest = JSON.parse(fs.readFileSync(replyFile, 'utf8')); } catch (_) { /* none */ }
            check(!!latest && latest.format === 1 && latest.said.length > 0 && latest.said[latest.said.length - 1].text === askText && /done/i.test(latest.reply)
              && !/a message from the steward/.test(JSON.stringify(latest)),
            'when the turn ends, the latest reply is written beside the plan: the message just sent and the reply to it, and not the refused one', { latest, shown: await lastReply() });

            // 3m2. A message delivered through the source while the user has typed text and not sent it.
            const draft = 'A note the user has typed but not sent';
            await chat.fill('#input', draft);
            const beforeDraft = await figures();
            const withDraft = await ext('return api.test.source.deliverAnswer(arg, "Reply with only the word four.", { deliveryId: "window-test-draft" });', sessionId);
            await waitTurn(beforeDraft, '14b');
            const kept = await chat.inputValue('#input');
            check(!!withDraft && withDraft.outcome === 'submitted' && (await figures()) > beforeDraft && kept === draft,
              'a message delivered through the source while the user has typed something runs as its own turn and leaves the message box as it was', { withDraft, kept });
            await chat.fill('#input', '');

            // 3n. A reply in a tab not in front: an envelope after its title, gone once the tab comes to the front.
            await call('return vscode.commands.executeCommand("opencodeAgentPlus.newConversation");');
            const secondId = await until(async () => {
              const u = await call('const t = vscode.window.tabGroups.activeTabGroup.activeTab; return t && t.input instanceof vscode.TabInputCustom ? "opencodeagentplus-session:/" + t.input.uri.path.split("/")[1] : null;');
              return u && u !== `opencodeagentplus-session:/${sessionId}` ? u.replace(/^opencodeagentplus-session:\//, '') : null;
            }, 30000);
            const delivered = await ext('return api.test.source.deliverAnswer(arg, "Reply with only the word five.", { deliveryId: "window-test-2" });', sessionId);
            const unread = await until(async () => {
              const sn = await ext('return api.test.snapshot(arg);', sessionId);
              const t = await tabOf(sessionId);
              return sn && sn.activity === 'stopped' && sn.unseen && t && t.label.endsWith('\u{1F4E9}') ? { label: t.label, active: t.active } : null;
            }, 180000);
            const apUnseen = ((await ext('return api.test.source.listConversations();')) || []).find((x) => x.sessionId === sessionId);
            check(!!secondId && !!delivered && delivered.outcome === 'submitted' && !!unread && !unread.active && !!apUnseen && apUnseen.unseen === true,
              'a reply in a tab not in front puts an envelope after its title, and Agent Plus hears it is unseen', { secondId, delivered, unread, apUnseen });
            await shot('15-unread-envelope', { features: ['unread envelope', 'tab state dot'],
              expect: `Two chat tabs, each with the OpenCode mark as its icon and no dot (neither conversation is working or waiting): the one in front is a new, empty conversation; the other reads "${NEW_TITLE} 📩", the envelope after its title. The mark is an upright rectangular frame, fainter in the lower half inside.`,
              part: '#workbench\\.parts\\.editor' });
            const all = (await ext('return api.test.source.listAllConversations();')) || [];
            let windowFile = null;
            try { windowFile = JSON.parse(fs.readFileSync(await ext('return api.test.windowFile;'), 'utf8')); } catch (_) { /* none */ }
            check(all.some((c) => c.sessionId === sessionId) && all.some((c) => c.sessionId === secondId) && !!windowFile && windowFile.conversations.some((c) => c.sessionId === sessionId),
              "listAllConversations gives both conversations, and this window's file holds them for the other windows",
              { all: all.map((c) => c.sessionId), file: windowFile && windowFile.conversations.map((c) => c.sessionId) });
            await call('return vscode.commands.executeCommand("opencodeAgentPlus.openConversation", arg);', sessionId);
            const seen = await until(async () => { const t = await tabOf(sessionId); return t && t.active && t.label === NEW_TITLE ? t : null; }, 15000);
            check(!!seen, 'once that tab comes to the front, the envelope is gone', seen || await tabOf(sessionId));
            await call(`const tabs = vscode.window.tabGroups.all.flatMap((g) => g.tabs).filter((t) => t.input instanceof vscode.TabInputCustom && t.input.uri.path.split("/")[1] === arg);
              await vscode.window.tabGroups.close(tabs); return true;`, secondId).catch(() => {});
            await sleep(1000);
            chat = await frameWith(page, '#input', 30000);
            await shot('15b-envelope-gone', { features: ['unread envelope'],
              expect: `One chat tab, "${NEW_TITLE}", in front with no envelope; its page ends with the reply "five".`,
              part: '#workbench\\.parts\\.editor' });
          }

          if (step('rewind')) {
            // 3o. A permission request answered from its diff's title bar; step 3p rewinds the files this turn changes.
            const notes = path.join(p.folder, 'notes.txt');
            const rewound = path.join(p.folder, 'rewind-me.txt');
            const REWIND_TEXT = 'Use the write tool to create a file named rewind-me.txt containing exactly v1, then use the edit tool to change notes.txt so that it contains exactly: Changed notes. Then reply with only the word done.';
            const beforeEdit = await figures();
            await chat.fill('#input', REWIND_TEXT);
            await chat.press('#input', 'Enter');
            let titled = null, viaTitle = false;
            await waitTurn(beforeEdit, '16', async () => {
              if (titled) return;
              const card = await chat.$('#log .permission:not(.settled) button.diff:not([hidden])');
              if (!card) return;
              titled = 'opened';
              await card.click();
              const allow = await page.waitForSelector('.editor-actions [aria-label="Allow Once"]', { timeout: 15000 }).catch(() => null);
              if (!allow) return;
              await shot('16-diff-title-bar', { features: ['diff title bar answers'],
                expect: 'A diff editor "… (proposed change)" for rewind-me.txt or notes.txt is open; at the right end of the tab row, before the usual editor actions, a check, a double check and a cross icon (Allow Once, Allow in This Project, Deny).' });
              /* VS Code redraws the title bar as context keys change, so the button is looked up at the moment it is clicked. */
              await page.locator('.editor-actions [aria-label="Allow Once"]').first().click();
              viaTitle = await until(() => call('return !vscode.window.tabGroups.all.flatMap((g) => g.tabs).some((t) => /proposed change/.test(t.label));'), 10000);
              /* The chat page was hidden behind the diff, so VS Code drew it again when the diff closed. */
              chat = await frameWith(page, '#input', 30000);
              titled = 'answered';
            });
            const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch (_) { return null; } };
            const settledWords = await chat.evaluate(() => [...document.querySelectorAll('#log .permission .perm-result')].map((e) => e.textContent).filter(Boolean));
            check(titled === 'answered' && viaTitle && settledWords.includes('Allowed once'), "Allow Once in a diff's title bar answers the request it shows, and the diff closes", { titled, viaTitle, settledWords });
            const endGap = () => chat.evaluate(() => { const l = document.getElementById('log'); return l.scrollHeight - l.scrollTop - l.clientHeight; }).catch(() => null);
            const atEnd = await until(async () => { const g = await endGap(); return g !== null && g < 40 ? { gap: g } : null; }, 5000);
            check(!!atEnd, 'the diff hid the page while the turn went on, and once it shows again the log still follows the turn to its last row', atEnd || { gap: await endGap() });
            check(read(rewound) === 'v1' && /^Changed notes\.?\s*$/.test(read(notes) || ''), 'the turn wrote rewind-me.txt and changed notes.txt', { rewound: read(rewound), notes: read(notes) });

            // 3p. Rewind to before that message: cancelled first (the files come back), then confirmed.
            const rewindOn = () => chat.evaluate((t) => {
              const msg = [...document.querySelectorAll('#log .msg.user')].reverse().find((m) => m.querySelector('.bubble').textContent === t);
              const b = msg && msg.querySelector('button.rewind');
              if (!b || b.hidden) return false;
              b.click();
              return true;
            }, REWIND_TEXT);
            const dialog = () => page.evaluate(() => { const d = document.querySelector('.monaco-dialog-box'); return d ? d.textContent : ''; });
            const clickDialog = (label) => page.locator('.monaco-dialog-box .dialog-buttons a, .monaco-dialog-box .dialog-buttons button', { hasText: label }).first().click();
            const offered = await rewindOn();
            const asking = await until(dialog, 20000);
            const midway = { rewound: read(rewound), notes: read(notes) };
            check(offered && /Rewind the conversation to before this message\?/.test(asking || '') && /rewind-me\.txt: removed/.test(asking || '') && /notes\.txt: changed back/.test(asking || ''),
              'Rewind to here asks first, listing the files that go back', { offered, asking, midway });
            await shot('17-rewind-confirm', { features: ['rewind confirmation'],
              expect: 'A dialog over the window: "Rewind the conversation to before this message?", saying the message and all messages after it will be removed from the conversation, listing rewind-me.txt (removed) and notes.txt (changed back), that Cancel undoes it, and that rewinding is experimental; buttons Rewind and Cancel.' });
            if (asking) await clickDialog('Cancel');
            const restored = await until(() => (read(rewound) === 'v1' && /^Changed notes/.test(read(notes) || '') ? { rewound: read(rewound), notes: read(notes) } : null), 20000);
            const stillThere = await chat.evaluate((t) => [...document.querySelectorAll('#log .msg.user .bubble')].some((b) => b.textContent === t), REWIND_TEXT);
            check(!!restored && stillThere, 'Cancel puts the files back as the turn left them, and the conversation is unchanged', { restored, stillThere });
            await sleep(1000);
            await rewindOn();
            const again = await until(dialog, 20000);
            if (again) await clickDialog('Rewind');
            let lastSeen = null;
            const after = await until(async () => {
              const gone = await chat.evaluate((t) => ![...document.querySelectorAll('#log .msg.user .bubble')].some((b) => b.textContent === t), REWIND_TEXT);
              const box = await chat.inputValue('#input');
              lastSeen = { gone, box };
              return gone && read(rewound) === null && read(notes) === 'Some notes.\n' && box === REWIND_TEXT ? { box } : null;
            }, 30000);
            let stored = null;
            if (!real) stored = gapCi.fakeUserTexts(p.agentHome, sessionId);
            else {
              const exported = cp.spawnSync(OPENCODE, ['session', 'export', sessionId, '--standalone'], { env: { ...process.env, ...xdgEnv, OPENCODE_DISABLE_AUTOUPDATE: '1' }, encoding: 'utf8', timeout: 60000, maxBuffer: 64 << 20 });
              try { stored = JSON.parse(exported.stdout).messages.filter((m) => m.type === 'user').map((m) => m.text); } catch (_) { /* below */ }
            }
            check(!!after && after.box === REWIND_TEXT && !!stored && !stored.includes(REWIND_TEXT) && stored.length > 0,
              'after Rewind the files are as before the message, the page and OpenCode no longer have it, and its text is back in the box', { after, lastSeen, stored: stored && stored.slice(-3), files: { rewound: read(rewound), notes: read(notes) } });
            const rewoundFigures = await chat.evaluate(() => [...document.querySelectorAll('#log .figures')].map((x) => x.textContent));
            check(rewoundFigures.some((x) => /ctx \d+%/.test(x)) && rewoundFigures.some((x) => /\$\d/.test(x)), 'after Rewind the turns drawn again show their context use and cost', rewoundFigures.slice(-4));
            const keptCtx = /ctx (\d+)%/.exec(rewoundFigures[rewoundFigures.length - 1] || '');
            const ringAfter = await chat.evaluate(() => { const r = document.getElementById('ring'); return { empty: r.classList.contains('empty'), label: r.querySelector('.ring-label').textContent }; });
            check(!!keptCtx && !ringAfter.empty && ringAfter.label === `${keptCtx[1]}%`, 'after Rewind the context ring shows the ctx percentage of the last turn kept', { ringAfter, last: rewoundFigures.slice(-1) });
            const keptAnswers = await chat.evaluate(() => [...document.querySelectorAll('#log .question.settled.decision-answered')]
              .map((q) => ({ result: q.querySelector('.perm-result').textContent, picked: [...q.querySelectorAll('input:checked')].map((i) => i.value) })));
            if (keptAnswers.length) {
              check(keptAnswers.every((q) => /^Answered: /.test(q.result) && q.picked.length > 0), 'after Rewind an earlier answered question still shows its answer and the choice picked', keptAnswers);
            }
            await shot('17b-rewound', { features: ['rewound conversation'],
              expect: 'The conversation ends with the turn before the rewound message, the reply "five", and the turns above it are all there; the message box holds the rewound request ("Use the write tool to create a file named…"); the ring left of the model is filled to the last reply\'s ctx share.',
              part: '#workbench\\.parts\\.editor' });
            await chat.fill('#input', '');
          }

          if (step('replies')) {
            // 3q. A reply that links a local image shows the image.
            const square = path.join(p.folder, 'red-square.png');
            fs.writeFileSync(square, solidPng(220, 40, 40, 48));
            await turn('Reply with exactly the following line and nothing else, and do not use any tool: ![red square](' + square + ')', '18');
            const img = await until(() => chat.evaluate(() => {
              const i = [...document.querySelectorAll('#log .msg.reply img.reply-image')].pop();
              return i && /^data:image\/png;base64,/.test(i.getAttribute('src') || '') && i.naturalWidth > 0 ? { w: i.naturalWidth, title: i.title } : null;
            }), 20000);
            check(!!img && img.w === 48, 'a reply that links a local image shows the image', img || await lastReply());
            await shot('18-reply-image', { features: ['images in replies'],
              expect: 'The last reply shows a red square image (48 by 48 pixels) instead of the markdown text; that row\'s time is followed by the figures.',
              part: '#workbench\\.parts\\.editor' });

            // 3r. A background shell command: the pill counts it while it runs, and its card in the agent map has a
            // Stop button.
            await turn('Use the shell tool to start the command "sleep 25; echo bg-done" in the background, without waiting for it to finish. Then reply with only the word started and end your response at once.', '19');
            const bgLine = await until(() => chat.evaluate(() => { const b = document.getElementById('background'); return b && !b.hidden ? b.querySelector('summary').textContent : null; }), 20000);
            if (bgLine) await chat.click('#background summary');
            const bgRows = bgLine && await chat.evaluate(() => [...document.querySelectorAll('#background .map-work .map-item')].map((r) => {
              const stop = r.querySelector('.map-stop');
              return { text: r.querySelector('.map-card').textContent.replace(/\u00a0/g, ' '), stop: stop ? (stop.getAttribute('aria-disabled') === 'true' ? 'off' : 'on') : 'none' };
            }));
            check(/^1 command$/.test(bgLine || '') && !!bgRows && bgRows.some((r) => /sleep 25/.test(r.text) && /background command · pid \d+ · started /.test(r.text)),
              'a command moved to the background shows on the background pill under the input box, and in its agent map with what it runs, its pid and when it started', { bgLine, bgRows });
            check(!!bgRows && bgRows.length > 0 && bgRows.every((r) => r.stop === (process.platform === 'linux' ? 'on' : 'off')),
              'the card has a Stop button under it, usable where /proc tells this conversation\'s processes apart (Linux) and greyed out elsewhere', bgRows);
            await shot('19-background', { features: ['background pill', 'agent map'],
              expect: 'A dialog titled "Agent map" over the darkened page, with a × at its top right. Under the heading THIS CONVERSATION, a card with the conversation\'s title. Under a thin line, the heading WORK LEFT RUNNING with a badge "1", then a framed card with a green dot and "sleep 25; echo bg-done", and below that title a grey line "background command · pid <n> · started <time>, just now" (or "<n>m ago"), which, if it does not fit the card, wraps between its parts with no "·" at either end of a line; under the card a small framed "Stop" button. Under the message box, behind the dark cover, the pill reads "1 command".',
              part: '#workbench\\.parts\\.editor' });
            /* The dialog covers the permission buttons clicked below. */
            if (bgLine) await chat.click('#background .map-close');
            const bgGone = await until(async () => {
              for (const b of await chat.$$('button[data-decision="allowOnce"]')) if (await b.isVisible()) await b.click();
              return chat.evaluate(() => document.getElementById('background').hidden && document.body.dataset.status === 'idle');
            }, 120000, 1000);
            check(bgGone, 'once the command has ended (OpenCode goes on by itself), the background pill is gone');

            // 3s. Esc stops a turn.
            const beforeEsc = await figures();
            await chat.fill('#input', 'Use the shell tool to run the command "sleep 45" in the foreground (not in the background), then reply with only the word slept.');
            await chat.press('#input', 'Enter');
            const sleeping = (after) => until(async () => {
              for (const b of await chat.$$('button[data-decision="allowOnce"]')) if (await b.isVisible()) await b.click();
              if (await chat.evaluate(() => !!document.querySelector('#log .tool.state-running') && document.body.dataset.status === 'working')) return 'running';
              return (await status()) === 'idle' && (await figures()) > after ? 'answered' : null;
            }, 90000, 500);
            let running = (await sleeping(beforeEsc)) === 'running';
            /* A model may answer without running the command; it is asked once more. */
            if (!running) {
              console.log(`  note  the model answered without running sleep 45: ${JSON.stringify((await lastReply()).slice(0, 120))}; asking again`);
              const again = await figures();
              await chat.fill('#input', 'You did not run it. Call the shell tool now with the command "sleep 45", in the foreground, and wait for it to finish before you reply.');
              await chat.press('#input', 'Enter');
              running = (await sleeping(again)) === 'running';
            }
            await chat.focus('#input');
            await chat.press('#input', 'Escape');
            const stopped = await until(() => chat.evaluate(() => document.body.dataset.status === 'idle' && [...document.querySelectorAll('#log .notice')].some((n) => /^Stopped\.$/.test(n.textContent))), 20000);
            check(running && stopped && (await figures()) > beforeEsc, 'Esc stops the running turn', { running, stopped });
            await shot('20-esc-stopped', { features: ['Esc stops'],
              expect: real
                ? 'The shell row for "sleep 45" ends in an error OpenCode gave it (a red dot; opened, its OUT says the command was interrupted by the user); after its answered permission row (allowed once), a "Stopped." notice and the figures on a line of their own; the square stop button under the message box is back to the send arrow.'
                : 'The shell row for "sleep 45" ends with the word "Stopped" in a faded row; after it a "Stopped." notice and the figures on a line of their own; the square stop button under the message box is back to the send arrow.',
              part: '#workbench\\.parts\\.editor' });

            // 3t. The info box.
            await chat.click('#infoBtn');
            const info = await until(() => chat.evaluate(() => { const b = document.getElementById('infoBox'); return b && !b.hidden && b.querySelector('.info-row') ? [...b.querySelectorAll('.info-row')].map((r) => [r.querySelector('.info-label').textContent, r.querySelector('.info-value').textContent]) : null; }), 15000);
            const infoOf = Object.fromEntries(info || []);
            const runs = real ? { version: '2.4.1', db: path.join(xdgEnv.XDG_DATA_HOME, 'opencode', 'opencode.db') } : { version: '2.0.0-fake', db: path.join(p.agentHome, 'fake-backend.json') };
            /* On Windows the folder's drive letter can come back upper or lower case. */
            const samePath = (a, b) => (process.platform === 'win32' ? String(a).toLowerCase() === String(b).toLowerCase() : a === b);
            const versionRow = new RegExp(`^${runs.version.replace(/\./g, '\\.')}, acp process \\d+$`);
            check(!!info && infoOf.Session === sessionId && versionRow.test(infoOf.OpenCode || '') && samePath(infoOf.Folder, p.folder)
              && samePath(infoOf['Session database'] || '', runs.db) && infoOf['Token mode'] === 'All features',
            'the info box shows the session, the folder, OpenCode and its acp process, the session database and the token mode', infoOf);
            await shot('21-info', { features: ['session info'],
              expect: `A box with no heading, opened from the "ℹ" button under the message box and drawn above it, with Session, Folder, OpenCode ("${runs.version}, acp process <n>"), Session database (a path ending ${path.basename(runs.db)}) and Token mode (All features), and a Copy all button.`,
              part: '#workbench\\.parts\\.editor' });
            await chat.press('#input', 'Escape');

            // 3u. The MCP servers, in an output channel.
            const mcp = await ext('return api.test.mcp();');
            /* The output view draws spaces as no-break spaces. */
            const mcpShown = await until(() => page.evaluate(() => { const e = document.getElementById('workbench.parts.panel'); return !!e && /No MCP servers configured/.test(e.textContent.replace(/\u00a0/g, ' ')); }), 20000);
            check(/No MCP servers configured/.test(mcp || '') && mcpShown, 'Show MCP Servers puts the output of opencode mcp list in an output channel', { mcp, mcpShown });
            await shot('22-mcp', { features: ['MCP servers'],
              expect: 'The panel at the bottom shows the output channel "OpenCode Agent Plus: MCP Servers": a line "$ opencode mcp list (…)", "No MCP servers configured" and a line on adding a server with opencode mcp add.',
              part: '#workbench\\.parts\\.panel' });
            await call('await vscode.commands.executeCommand("workbench.action.closePanel"); return true;').catch(() => {});
          }

          if (step('fork')) {
            // 3v. Fork from the chat tab's menu; Agent Plus's session list has both, open here.
            const items = await tabMenu((await tabOf(sessionId) || {}).label || '');
            let forked = '';
            if (items.includes('Fork Conversation')) {
              /* A menu ignores a click that comes right after it opened. */
              await sleep(700);
              await page.locator('.monaco-menu .action-label', { hasText: 'Fork Conversation' }).first().click();
              forked = await until(async () => {
                const u = await call('const t = vscode.window.tabGroups.activeTabGroup.activeTab; return t && t.input instanceof vscode.TabInputCustom ? "opencodeagentplus-session:/" + t.input.uri.path.split("/")[1] : null;');
                return u && u !== 'opencodeagentplus-session:/' + sessionId ? u.replace(/^opencodeagentplus-session:\//, '') : null;
              }, 30000);
            } else await page.keyboard.press('Escape');
            const forkPage = forked && await frameWith(page, '#input', 30000);
            const copied = forkPage && await until(() => forkPage.evaluate(() => /列出工作目录下的文件/.test(document.getElementById('log').textContent) && /red square/.test(document.getElementById('log').textContent)), 30000);
            check(!!forked && !!copied, "Fork Conversation in the chat tab's menu opens a copy of the whole conversation in a new tab", { items, forked, copied });
            if (copied) {
              const forkFigures = await forkPage.evaluate(() => [...document.querySelectorAll('#log .figures')].map((x) => x.textContent));
              check(forkFigures.some((x) => /ctx \d+%/.test(x)) && forkFigures.some((x) => /\$\d/.test(x)), "the fork's replayed turns show their context use and cost", forkFigures.slice(-4));
            }
            const slh = sessionList.create({ page, call, until, sleep });
            await slh.show();
            const both = slh.sl && forked && await slh.wait((r) => [sessionId, forked].every((id) => (slh.find(r, id, 'ungrouped') || {}).stripe === 'here'), 20000);
            check(!!both, "Agent Plus's session list has the conversation and its fork in Ungrouped, both open here with the solid stripe", both || (slh.sl && await slh.rows()));
            await shot('23-fork-rows', { features: ['fork', 'session list'],
              expect: 'The editor shows the fork in a new tab (the same conversation); Agent Plus\'s session list in the side bar has the conversation and its fork in UNGROUPED, each starting with a solid dark blue stripe and the OpenCode mark (an upright rectangular frame with the lower two thirds of its inside filled faintly).' });
            if (forked) {
              await call('const tabs = vscode.window.tabGroups.all.flatMap((g) => g.tabs).filter((t) => t.input instanceof vscode.TabInputCustom && t.input.uri.path.split("/")[1] === arg); await vscode.window.tabGroups.close(tabs); return true;', forked).catch(() => {});
              await sleep(1000);
            }
            chat = await frameWith(page, '#input', 30000);

            // 3w. Links: the model names the fork by its session id; the page links it, and a click opens the fork.
            if (forked) {
              await turn(`Reply with exactly this line and nothing else: The copy is session ${forked}.`, '23b');
              const l = await until(async () => { const x = await convLinks(chat); return x.some((y) => y.session === forked) ? x : null; }, 20000);
              const own = await ownSource();
              check(!!l && l.every((y) => y.session !== sessionId && y.source === own), "a reply naming another conversation by its session id links it, and the page's own id is never linked",
                { links: l || await convLinks(chat), reply: await lastReply() });
              await shot('23b-conversation-link', { features: ['links to other conversations'],
                expect: 'The last reply reads "The copy is session ses_…" with the id drawn as a link (link colour, dotted underline); the rail of five small buttons on the right edge is there; no list is open over the log.',
                part: '#workbench\\.parts\\.editor' });
              const went = await followLink(chat, forked);
              check(!!went, 'a click on the link opens that conversation in its tab', { went, active: await activeUri() });
              await closeChat(forked);
              await sleep(1000);
              chat = await frameWith(page, '#input', 30000);
            }

            // 3x. After its tab closes, the fork is in Recently closed in Agent Plus's list.
            if (forked) {
              await slh.show();
              check(!!slh.sl && !!await slh.wait((r) => slh.find(r, forked, 'closed') && (slh.find(r, forked, 'ungrouped') || {}).stripe === 'closed', 15000),
                "after its tab closes, the fork is in Agent Plus's Recently closed section and has the grey stripe in Ungrouped", slh.sl && await slh.rows());
            }
          }

          // 3z. The outline of the messages so far; the fake run went through it in its own steps.
          if (real && step('outline')) {
            await outlineStep(chat, '23e-outline',
              'Over the top right of the conversation a framed list lists every user message with its time, and its date only for another day ("列出工作目录下的文件" first), each cut to one line; the log is scrolled to the first message, which has a thin focus-coloured outline; the middle button of the rail on the right edge is pressed.');
          }

          if (step('compact')) {
            /* Last of these: the first message after compacting carries the work plan's reminder again, and a model may
               answer that instead of the message. */
            // 3g. Slash commands: / lists OpenCode's commands; /compact, picked from the list and sent, compacts the conversation.
            await chat.fill('#input', '/');
            const listedCmds = await until(async () => { const l = await menuItems(); return l.length ? l : null; }, 15000);
            check(!!listedCmds && listedCmds.includes('/compact'), 'typing / lists the slash commands OpenCode offers', listedCmds || []);
            const order = await chat.evaluate(() => {
              const r = (el) => (el ? el.getBoundingClientRect() : null);
              const bar = r(document.querySelector('[data-agent-plus-plan-bar]')), menu = r(document.getElementById('menu')), box = r(document.getElementById('composer'));
              return bar && menu && box ? { barBottom: Math.round(bar.bottom), menuTop: Math.round(menu.top), menuBottom: Math.round(menu.bottom), boxTop: Math.round(box.top) } : null;
            });
            check(!!order && order.barBottom <= order.menuTop && order.boxTop - order.menuBottom >= 0 && order.boxTop - order.menuBottom <= 12,
              'the / list sits right above the input box, and the plan bar above the list', order);
            await shot('09-slash-menu', { features: ['slash command list'],
              expect: 'Right above the message box, which holds "/", a list of commands such as /init, /review, /compact, each with a short description; the first is highlighted. The plan bar is above the list, not between the list and the box.',
              part: '#workbench\\.parts\\.editor' });
            await chat.type('#input', 'comp');
            const narrowed = await until(async () => { const l = await menuItems(); return l[0] === '/compact' ? l : null; }, 5000);
            await chat.press('#input', 'Enter');
            const typed = await chat.inputValue('#input');
            check(!!narrowed && typed === '/compact ', 'typing narrows the list, and Enter puts the command in the box', { narrowed, typed });
            const beforeCompact = await figures();
            await chat.press('#input', 'Enter');
            await waitTurn(beforeCompact, '09b');
            const compaction = await until(() => chat.evaluate(() => {
              const c = [...document.querySelectorAll('#log .compaction')].pop();
              return c && c.classList.contains('status-completed') ? { label: c.querySelector('.compaction-label').textContent, summary: !c.querySelector('.compaction-summary').hidden } : null;
            }), 60000);
            check(!!compaction && compaction.summary, 'after /compact the page shows the compaction line, with the summary to unfold', compaction);
            // The outline step left the list closed, and the page fills it only when it opens.
            if (!(await outlineOf(chat)).shown) await chat.click('#navBtn').catch(() => {});
            const marked = await until(async () => { const x = await outlineOf(chat); return x.shown && x.rows.some((r) => r.kind === 'compaction' && /Compacted/.test(r.text)) ? x : null; }, 10000);
            check(!!marked, 'the outline marks where the conversation was compacted', marked || await outlineOf(chat));
            if ((await outlineOf(chat)).shown) await chat.click('#navBtn').catch(() => {});
            await until(async () => !(await outlineOf(chat)).shown, 5000);
            // The clicks left hover and focus on the outline button; move both to the message box before the picture.
            await chat.hover('#input').catch(() => {});
            await chat.focus('#input').catch(() => {});
            await chat.evaluate(() => {
              const d = [...document.querySelectorAll('#log .compaction-summary')].pop();
              const log = document.getElementById('log');
              if (d) { d.open = true; log.scrollTop = d.closest('.compaction').offsetTop - log.offsetTop; }
            });
            await shot('09b-compacted', { features: ['compaction divider'],
              expect: 'A horizontal line labelled "Conversation compacted", scrolled as near the top as the log goes, with a "Summary" below it, unfolded to show the summary OpenCode wrote (headings such as Objective); the figures line of the /compact turn follows the summary, possibly below the visible part. The rail of five small buttons is on the right edge.',
              part: '#workbench\\.parts\\.editor' });
          }
        }
      }

    }

    if (step('agent-plus')) {
      // 4. Agent Plus took the source, and lists the conversation.
      const apState = await ext('await api.test.registered; return api.test.agentPlus;');
      check(apState && apState.accepted === true, 'Agent Plus accepted the source', apState);
      const listed = await ext('return api.test.source.listConversations();');
      check(Array.isArray(listed) && listed.some((c) => c.sessionId === sessionId && c.running === true), 'the conversation is in the list given to Agent Plus', listed);
      const apTab = await call(`const t = vscode.window.tabGroups.activeTabGroup.activeTab; const e = vscode.extensions.getExtension(${JSON.stringify(ID)}).exports; return e.test.source.sessionForTab(t);`);
      check(apTab === sessionId, 'sessionForTab names the conversation of the chat tab', apTab);
      await call('await vscode.commands.executeCommand("agentPlus.conversations.focus"); return true;').catch(() => {});
      const firstWords = real ? '列出工作目录' : 'Hello there';
      const titleNow = async () => ((await ext('return (api.test.conversations()[0] || {}).title || "";')) || firstWords).slice(0, 20);
      const inAp = await until(async () => page.evaluate((t) => { const e = document.getElementById('workbench.parts.panel'); return !!e && e.textContent.includes(t); }, await titleNow()), 30000);
      check(inAp, "the conversation shows in Agent Plus's Conversations view");
      await shot('05-agent-plus', { features: ['Agent Plus conversations'],
        expect: 'The panel at the bottom shows Agent Plus\'s Conversations view, which lists this conversation by its title (possibly cut short) with no icon in front of it (Agent Plus draws a source\'s logo only once more than one source is registered) and no activity dot, since the conversation has stopped.',
        part: '#workbench\\.parts\\.panel' });

      // 4b. With a second source registered, Agent Plus draws this source's logo on its rows, in each theme.
      const second = await call(`const ap = vscode.extensions.getExtension('xnervwang.agent-plus').exports.agentPlus;
        const r = ap.registerSource({ protocol: 1, id: 'look-second', label: 'Second source', listConversations: async () => [] });
        global.__lookSecond = r.registration; return r.accepted;`);
      const logoShown = () => until(() => page.evaluate(() => {
        const panel = document.getElementById('workbench.parts.panel');
        return !!panel && [...panel.querySelectorAll('.monaco-list-row *')].some((e) => /conversation-icons/.test(e.style.backgroundImage || ''));
      }), 30000);
      check(second === true && await logoShown(), "with a second source registered, Agent Plus's rows of this source show the OpenCode Agent Plus logo", { second });
      await page.mouse.move(800, 300);
      await shot('05b-agent-plus-logo-dark', { features: ['Agent Plus logo'],
        expect: 'Agent Plus\'s Conversations view in the dark theme: this conversation\'s row starts with the OpenCode Agent Plus logo, the OpenCode mark: an upright rectangular frame with the lower two thirds of its inside filled in a fainter tone of the same colour, in light grey, readable against the dark panel, about the size of a tree icon, with no activity dot since the conversation has stopped.',
        part: '#workbench\\.parts\\.panel' });
      check(await setTheme('Default Light Modern', 'vs'), 'the window switches to the light theme');
      await logoShown();
      await page.mouse.move(800, 300);
      await shot('05c-agent-plus-logo-light', { features: ['Agent Plus logo'],
        expect: 'The same Conversations view in the light theme: the row\'s OpenCode Agent Plus logo is now dark grey on the light panel (the OpenCode mark: an upright rectangular frame with the lower two thirds of its inside filled in a fainter tone of the same colour), readable, with no dot.',
        unchanged: 'The rows and their titles, apart from the colours of the theme.',
        part: '#workbench\\.parts\\.panel' });
      check(await setTheme('Default Dark Modern', 'vs-dark'), 'the window switches back to the dark theme');
      await call('if (global.__lookSecond) global.__lookSecond.dispose(); global.__lookSecond = null; return true;');
      await call('await vscode.commands.executeCommand("workbench.action.closePanel"); return true;').catch(() => {});
    }

    if (step('sessions')) {
      // 5. Agent Plus's session list: this extension's rows, their dots and stripes, the actions, Recently closed, Find
      //    Conversation, the New bar, Account & usage and the look (lib/session-list.js). With a real OpenCode, only that
      //    the conversation is there, open here.
      if (!real) {
        await sessionList.run({ page, call, ext, check, shot, until, sleep }, { sessionId, folder: p.folder, plans: plansDir, home: p.agentHome, setTheme });
        chat = await frameWith(page, '#input', 30000);
      } else {
        const slh = sessionList.create({ page, call, until, sleep });
        await slh.show();
        const mine = slh.sl && await slh.wait((r) => (slh.find(r, sessionId, 'ungrouped') || {}).stripe === 'here', 30000);
        check(!!mine, "Agent Plus's session list has the conversation in Ungrouped, open here", mine || (slh.sl && await slh.rows()));
        await page.mouse.move(5, 5);
        await shot('06-sessions', { features: ['session list'],
          expect: 'Agent Plus\'s session list in the side bar: this conversation in UNGROUPED with a solid dark blue stripe at its start, the OpenCode mark (an upright rectangular frame with the lower two thirds of its inside filled faintly) and its title, and a relative time at the right; above it a New bar and the chips All, Open, Running and Needs you.',
          part: '#workbench\\.parts\\.sidebar' });
      }
    }

    if (step('reload')) {
      // 6. A reload brings the tabs back with their history: this conversation's, one behind it and one in a split to the
      //    right (lib/gap-ci.js).
      const firstText = real ? '列出工作目录下的文件' : 'subtracted instead of adding';
      const reloadCtx = { page, call, ext, check, until };
      /* Opening a tab again under its conversation's title (extension.js retitleTab) is on for this check only: it replaces
         the page that the other steps hold, and takes the front while tabs open. Turned on, it looks at the tab in front,
         which has had a title since before its resource could carry one. */
      const DRAFT = 'A draft that goes along when the tab opens again';
      const firstPage = await gapCi.pageOf(reloadCtx, { id: sessionId, text: firstText });
      if (firstPage) await firstPage.fill('#input', DRAFT);
      await ext('return api.test.retitleTabs(true);');
      const named = await until(() => call(`const t = vscode.window.tabGroups.all.flatMap((g) => g.tabs).find((x) => x.input instanceof vscode.TabInputCustom && x.input.uri.path.split("/")[1] === arg);
        return t && t.input.uri.path.split("/").slice(2).join("/") === t.label ? { label: t.label, active: t.isActive, column: t.group.viewColumn } : null;`, sessionId), 20000);
      let boxNow = '';
      const carried = named ? await until(async () => {
        const f = await gapCi.pageOf(reloadCtx, { id: sessionId, text: firstText }).catch(() => null);
        boxNow = f ? await f.inputValue('#input').catch(() => '') : '';
        return f && boxNow === DRAFT ? f : null;
      }, 15000) : null;
      check(!!named && named.active && named.column === 1 && !!carried,
        "once its conversation has a title, the tab in front is reopened in place under that title: its resource carries the title and the draft in its message box is kept", { named, carried: !!carried, boxNow });
      if (carried) await carried.fill('#input', '');
      await ext('return api.test.retitleTabs(false);');
      const reloadTabs = await gapCi.openTabs(reloadCtx, { id: sessionId, text: firstText });
      /* Records the log's entries by kind, each turn's figures, each answered question's answer and the choices checked
         in its form, and the question tool rows in view, to compare with the page after the reload. */
      const logShape = (f) => f.evaluate(() => {
        const kinds = {};
        for (const e of document.querySelectorAll('#log [data-id]')) {
          if (/-row$/.test(e.dataset.id) || (e.parentElement && e.parentElement.closest('#log [data-id]'))) continue;
          const c = e.classList;
          const k = ['user', 'subagent', 'tool', 'permission', 'question', 'compaction', 'figures', 'notice', 'reasoning'].find((x) => c.contains(x)) || (c.contains('msg') ? 'reply' : c[0] || '?');
          kinds[k] = (kinds[k] || 0) + 1;
        }
        const answered = [...document.querySelectorAll('#log .question.settled.decision-answered')]
          .map((q) => ({ result: q.querySelector('.perm-result').textContent, picked: [...q.querySelectorAll('input:checked')].map((i) => i.value) }));
        const questionRows = [...document.querySelectorAll('#log .tool')].filter((t) => t.getClientRects().length && /^question$/i.test((t.querySelector('.tool-name') || {}).textContent || '')).length;
        return { kinds, figures: [...document.querySelectorAll('#log .figures')].map((x) => x.textContent), answered, questionRows };
      });
      const beforeReload = await gapCi.pageOf(reloadCtx, { id: sessionId, text: firstText }).then((f) => (f ? logShape(f) : null)).catch(() => null);
      /* Each chat tab's name, and whether it is its group's active tab. */
      const labelsOf = () => call(`return vscode.window.tabGroups.all.flatMap((g) => g.tabs).filter((t) => t.input instanceof vscode.TabInputCustom && t.input.viewType === "opencodeAgentPlus.chat")
        .map((t) => ({ id: t.input.uri.path.split("/")[1], label: t.label, active: t.isActive }));`);
      const labelsBefore = await labelsOf();
      await w.reload();
      await until(() => ext('return !!(api && api.test);'), 60000);
      /* Read before any tab is shown: VS Code does not load the page of a tab behind another until it is shown. */
      const labelsAfter = await labelsOf();
      const behind = (labelsAfter || []).filter((t) => !t.active);
      check(behind.length > 0 && behind.every((t) => { const b = (labelsBefore || []).find((x) => x.id === t.id); return !!b && t.label === b.label && !t.label.includes(t.id); }),
        "after a reload a chat tab behind another keeps its conversation's title, not its id, before it is shown", { before: labelsBefore, after: labelsAfter });
      const back = await until(() => call(`return vscode.window.tabGroups.all.flatMap((g) => g.tabs).filter((t) => t.input instanceof vscode.TabInputCustom && t.input.viewType === "opencodeAgentPlus.chat").map((t) => "opencodeagentplus-session:/" + t.input.uri.path.split("/")[1]);`), 30000);
      check(Array.isArray(back) && back.includes(`opencodeagentplus-session:/${sessionId}`), 'after a reload the chat tab is back for the same conversation', back);
      const again = await gapCi.pageOf(reloadCtx, { id: sessionId, text: firstText });
      const history = again && await until(() => again.evaluate((re) => new RegExp(re).test(document.getElementById('log').textContent), firstText), 30000);
      check(!!history, 'the restored tab shows the conversation so far');
      /* OpenCode's record of a session holds no requests and no stop reasons, so answered permission requests, a question
         left open when its turn stopped and notices such as "Stopped." are not replayed. Nor is a /compact the user typed:
         OpenCode records only the compaction. An answered or dismissed question comes back from its call; every other
         entry comes back too. */
      const afterReload = again ? await logShape(again).catch(() => null) : null;
      const lost = beforeReload && afterReload ? Object.keys({ ...beforeReload.kinds, ...afterReload.kinds })
        .filter((k) => (beforeReload.kinds[k] || 0) !== (afterReload.kinds[k] || 0)).map((k) => `${k} ${beforeReload.kinds[k] || 0}->${afterReload.kinds[k] || 0}`) : null;
      if (lost && lost.length) console.log(`  note  entries before and after the reload differ in: ${lost.join(', ')}`);
      const compacted = beforeReload ? beforeReload.kinds.compaction || 0 : 0;
      const users = beforeReload ? beforeReload.kinds.user || 0 : 0;
      check(!!lost && lost.every((d) => /^(permission|question|notice) /.test(d) || (real && compacted > 0 && d === `user ${users}->${users - compacted}`)),
        'after the reload the page has the same messages, replies, tool rows, subagent boxes and compaction lines as before', { before: beforeReload, after: afterReload && afterReload.kinds });
      if (beforeReload && beforeReload.answered.length) {
        check(!!afterReload && JSON.stringify(afterReload.answered) === JSON.stringify(beforeReload.answered) && afterReload.questionRows === beforeReload.questionRows,
          'after the reload each answered question shows the same card as before, with the answer and the checked choice, and no question tool row',
          { before: beforeReload.answered, after: afterReload && afterReload.answered, rows: [beforeReload.questionRows, afterReload && afterReload.questionRows] });
      }
      check(!!afterReload && afterReload.figures.some((x) => /ctx \d+%/.test(x)) && afterReload.figures.some((x) => /\$\d/.test(x)),
        "after the reload the replayed turns show their context use and cost", afterReload && afterReload.figures.slice(-4));
      const slr = sessionList.create({ page, call, until, sleep });
      await slr.show();
      const afterRows = slr.sl && await slr.wait((r) => !!slr.find(r, sessionId, 'ungrouped'), 30000);
      check(!!afterRows && !slr.find(afterRows, sessionId, 'closed'), "after the reload the conversation is listed again, and not in Recently closed: the reload did not count as closing its tab",
        afterRows && afterRows.filter((r) => r.id === sessionId));
      if (again && firstSentAt) {
        const reloadedAt = Date.now();
        const firstTime = await again.evaluate(() => { const t = document.querySelector('#log .msg.user .time'); return t ? t.textContent : ''; });
        const shownAt = pageTime(firstTime, firstSentAt);
        /* The page shows whole seconds; the reload comes well after the message on both OpenCode lines. */
        check(!!shownAt && Math.abs(shownAt - firstSentAt) <= 5000 && reloadedAt - shownAt >= 10000,
          'after the reload the first message keeps the time it was sent, from the export, not the moment of the reload',
          { firstTime, sent: new Date(firstSentAt).toISOString(), reloaded: new Date(reloadedAt).toISOString() });
      }
      if (real && line === 1) {
        await sleep(3000);
        const again2 = await toldV2();
        check(again2 === 0, 'after the reload the notice is not shown again', { told: again2 });
      }
      await gapCi.checkTabs(reloadCtx, reloadTabs);
      await shot('07-after-reload', { features: ['reload', 'restored history'],
        expect: 'After the reload the editor area is split in two again. On the left, two chat tabs; the one in front shows the same conversation as before: its messages, the tool rows on the line down the left and its last reply. A question answered before the reload, where it is in view, is the same card as before: "Question" with the question in grey, "Answered: …" and its framed form with the choice checked, and no plain "question" tool row. On the right, a third chat tab with "Reply with only the word charlie." and the reply "charlie".',
        part: '#workbench\\.parts\\.editor' });
      /* With opencodeAgentPlus.loadRestoredTabs on, a reload also loads the chat tab behind the first one, a few seconds
         after the start, and the first is in front again afterwards. */
      if (reloadTabs[1]) {
        const setLoad = (v) => call('await vscode.workspace.getConfiguration("opencodeAgentPlus").update("loadRestoredTabs", arg, vscode.ConfigurationTarget.Global); return true;', v);
        const behindId = reloadTabs[1].id;
        await setLoad(true);
        await w.reload();
        await until(() => ext('return !!(api && api.test);'), 60000);
        const early = ((await ext('return api.test.chatPages();')) || []).includes(behindId);
        const loaded = await until(async () => { const l = (await ext('return api.test.chatPages();')) || []; return l.includes(behindId) ? l : null; }, 40000, 500);
        /* The tab's page is built when the tab comes to the front, before loadRestoredTabs brings the first tab back. */
        let front = null;
        await until(async () => {
          front = await call(`const g = vscode.window.tabGroups.all.find((x) => x.viewColumn === 1); const t = g && g.activeTab;
            return t && t.input instanceof vscode.TabInputCustom ? t.input.uri.path.split("/")[1] : null;`);
          return front === sessionId || null;
        }, 10000, 300);
        check(!!loaded && front === sessionId,
          'with opencodeAgentPlus.loadRestoredTabs on, a reload loads the chat tab behind another without a click, and the first tab is back in front', { early, loaded, front });
        await setLoad(false);
      }
      // 7b. Messages delivered while a turn runs wait behind it: a supervisor's for the user, one from another
      // conversation and a hand-off. A reload stops the turn; once the window is back, each is sent once, in the order
      // delivered, and gets its own answer. Fake backend only: its turn runs until it is stopped.
      if (!real) {
        let page7 = await gapCi.pageOf(reloadCtx, { id: sessionId, text: firstText });
        const kinds = [
          { asks: 'Reply with only the word alpha.', head: 'Sent by the supervisor "Window test" for the user:\n', reply: 'alpha' },
          { asks: 'Reply with only the word bravo.', head: 'Message from "Window test peer" (opencode-plus:ses_windowtestpeer0000000001), not from the user:\n', reply: 'bravo' },
          { asks: 'Reply with only the word charlie.', head: 'Handoff from "Window test peer" (opencode-plus:ses_windowtestpeer0000000001), not a message from the user:\n', reply: 'Noted.' },
        ];
        if (page7) { await page7.fill('#input', 'Use the shell tool to run the command "sleep 600" in the foreground.'); await page7.press('#input', 'Enter'); }
        const running = await until(async () => { const sn = await ext('return api.test.snapshot(arg);', sessionId); return sn && sn.activity === 'working' ? sn.activity : null; }, 30000, 300);
        const queued = [];
        for (const [i, k] of kinds.entries()) {
          if (running) queued.push(await ext('return api.test.source.deliverAnswer(arg.id, arg.text, { deliveryId: arg.key });', { id: sessionId, text: k.head + k.asks, key: `window-test-reload-${i}` }, 20000));
        }
        /* And one in the conversation of the tab behind the first: with loadRestoredTabs off, the reload loads that tab
           without a click, for the message queued in it. */
        const behind7 = reloadTabs[1] ? reloadTabs[1].id : '';
        const behindAsks = 'Reply with only the word delta.';
        let behindQueued = null;
        if (running && behind7) {
          await ext('await api.test.send(arg.id, arg.text); return true;', { id: behind7, text: 'Use the shell tool to run the command "sleep 600" in the foreground.' });
          const busy = await until(async () => { const sn = await ext('return api.test.snapshot(arg);', behind7); return sn && sn.activity === 'working' ? true : null; }, 30000, 300);
          if (busy) behindQueued = await ext('return api.test.source.deliverAnswer(arg.id, arg.text, { deliveryId: "window-test-reload-behind" });', { id: behind7, text: `Sent by the supervisor "Window test" for the user:\n${behindAsks}` }, 20000);
        }
        await w.reload();
        await until(() => ext('return !!(api && api.test);'), 60000);
        const behindLoaded = behindQueued ? await until(async () => (((await ext('return api.test.chatPages();')) || []).includes(behind7) || null), 40000, 500) : null;
        await until(async () => (await call(`const g = vscode.window.tabGroups.all.find((x) => x.viewColumn === 1); const t = g && g.activeTab;
          return t && t.input instanceof vscode.TabInputCustom ? t.input.uri.path.split("/")[1] : null;`)) === sessionId || null, 10000, 300);
        page7 = await gapCi.pageOf(reloadCtx, { id: sessionId, text: firstText });
        /* The page's messages and replies after the first of these, in order, once the conversation is idle again. */
        const answered = !!page7 && await until(() => page7.evaluate((asks) => {
          if (document.body.dataset.status !== 'idle') return null;
          const rows = [...document.querySelectorAll('#log .msg.user, #log .msg.reply')].map((e) => ({ user: e.classList.contains('user'), text: e.textContent }));
          const from = rows.findIndex((r) => r.user && r.text.includes(asks[0]));
          const after = from < 0 ? [] : rows.slice(from);
          return after.length >= asks.length * 2 ? after.map((r) => (r.user ? `> ${asks.findIndex((a) => r.text.includes(a))}` : r.text.trim())) : null;
        }, kinds.map((k) => k.asks)), 60000, 500);
        const want = kinds.flatMap((k, i) => [`> ${i}`, k.reply]);
        check(!!running && queued.length === kinds.length && queued.every((q) => q && q.outcome === 'submitted')
          && Array.isArray(answered) && answered.length === want.length && want.every((x, i) => answered[i] === x || (!x.startsWith('>') && answered[i].includes(x))),
        'messages delivered while a turn runs (a supervisor\'s, another conversation\'s, a hand-off) are each sent once after a reload stops that turn, in their order, and each gets its answer', { running, queued, answered, want });
        if (behind7) {
          const bp = behindLoaded ? await gapCi.pageOf(reloadCtx, { id: behind7, text: behindAsks }) : null;
          const behindAnswered = !!bp && await until(() => bp.evaluate((q) => {
            const log = document.getElementById('log').textContent;
            return document.body.dataset.status === 'idle' && log.includes(q) && /delta/.test(log.split(q).pop()) ? true : null;
          }, behindAsks), 60000, 500);
          check(!!behindQueued && behindQueued.outcome === 'submitted' && !!behindLoaded && !!behindAnswered,
            'with opencodeAgentPlus.loadRestoredTabs off, a tab behind another whose conversation had a message queued still loads after a reload without a click, and the message is sent and answered',
            { behindQueued, behindLoaded: !!behindLoaded, behindAnswered });
        }
      }
      await gapCi.closeTabs(call, reloadTabs.slice(1));
      await sleep(800);

      // 6b. A reload while a turn waits on a permission request.
      await gapCi.pageOf(reloadCtx, { id: sessionId, text: firstText });
      await ext('await api.test.send(arg, "Run the command `echo held` with the shell tool, then reply with only the word held."); return true;', sessionId);
      const held = await until(async () => { const s = await ext('return api.test.snapshot(arg);', sessionId); return s && s.activity === 'waiting' ? s.activity : null; }, 30000);
      check(!!held, 'before the reload, the conversation in front has a turn waiting on a permission request', held);
      if (held) {
        await w.reload();
        await until(() => ext('return !!(api && api.test);'), 60000);
        const STOPPED = /Closing or reloading the window stopped a turn that was running in this conversation\. Send your message again to continue\./;
        const told = await until(async () => { const t = ((await ext('return api.test.told();')) || []).filter((x) => STOPPED.test(x)); return t.length ? t : null; }, 30000);
        const toast = await until(() => page.evaluate((re) => [...document.querySelectorAll('.notification-toast')].map((e) => e.textContent).find((t) => new RegExp(re).test(t)) || null, STOPPED.source), 10000);
        await sleep(2000);
        const toldOnce = ((await ext('return api.test.told();')) || []).filter((x) => STOPPED.test(x)).length;
        const after = await ext('return api.test.snapshot(arg);', sessionId);
        const idle = await until(async () => { const f = await frameWith(page, '#input', 5000); return f && await f.evaluate(() => document.body.dataset.status === 'idle').catch(() => false) ? true : null; }, 10000);
        check(!!told && toldOnce === 1 && !!toast && !!after && after.activity === 'stopped' && !!idle,
          'one notification says the reload stopped the running turn, and the conversation is idle', { told, toldOnce, toast, activity: after && after.activity, idle });
        await page.mouse.move(800, 600);
        if (toast) {
          await shot('07d-reload-stopped-turn', { features: ['turn stopped by a reload'],
            expect: 'A notification at the bottom right, with an information icon, starts "[<time>] Closing or reloading the window stopped a turn that" (the rest of the sentence may be cut off with an ellipsis). Behind it the chat tab is back with the conversation; its last message asks to run `echo held`. The only rows that may follow it are that command\'s tool row, which is not running, and the turn\'s figures (ctx, cost, model) on a line of their own. There is no Working line and no permission request above the message box, whose placeholder starts "Ask OpenCode", not "Queue another message…".' });
        }
        await call('await vscode.commands.executeCommand("notifications.clearAll"); return true;').catch(() => {});
      }
    }

    if (step('title-mark')) {
      // 7. Every editor's title bar has the OpenCode mark, which starts another conversation.
      const markAt = '.editor-actions [aria-label^="OpenCode Agent Plus: New Conversation"]';
      const mark = await page.waitForSelector(markAt, { timeout: 15000 }).catch(() => null);
      check(!!mark, 'the editor title bar has the OpenCode mark that starts a new conversation');
      await page.mouse.move(800, 600);
      await shot('07b-editor-title-mark-dark', { features: ['new conversation from the editor title bar'],
        expect: 'At the right end of the chat tab\'s title bar, beside the split editor and "..." buttons, is a small light grey OpenCode mark (an upright rectangular frame with the lower two thirds of its inside filled faintly), the same size and tone as the buttons next to it.',
        part: '#workbench\\.parts\\.editor' });
      check(await setTheme('Default Light Modern', 'vs'), 'the window switches to the light theme for the title bar shots');
      await page.mouse.move(800, 600);
      await shot('07c-editor-title-mark-light', { features: ['new conversation from the editor title bar'],
        expect: 'The same title bar in the light theme: the OpenCode mark is dark grey like the buttons beside it and readable on the light bar.',
        unchanged: 'The buttons and their order, apart from the colours of the theme.',
        part: '#workbench\\.parts\\.editor' });
      check(await setTheme('Default Dark Modern', 'vs-dark'), 'the window switches back to the dark theme');
      if (mark) {
        await page.locator(markAt).first().click();
        const other = await until(() => call(`const t = vscode.window.tabGroups.activeTabGroup.activeTab;
          return t && t.input instanceof vscode.TabInputCustom && t.input.viewType === "opencodeAgentPlus.chat" ? "opencodeagentplus-session:/" + t.input.uri.path.split("/")[1] : null;`)
          .then((u) => (u && u !== `opencodeagentplus-session:/${sessionId}` ? u : null)), 30000);
        check(!!other, 'clicking the mark opens a new conversation in its own tab', other);
      }
    }

    if (step('split')) {
      // 8. With a split to the right in front, a new conversation still opens in the main editor area.
      await call(`const chats = vscode.window.tabGroups.all.flatMap((g) => g.tabs).filter((t) => t.input instanceof vscode.TabInputCustom && t.input.viewType === "opencodeAgentPlus.chat");
        if (chats.length) await vscode.window.tabGroups.close(chats);
        global.__splitLeft = await vscode.workspace.openTextDocument({ content: "" });
        await vscode.window.showTextDocument(global.__splitLeft, { viewColumn: vscode.ViewColumn.One, preview: false });
        global.__splitRight = await vscode.workspace.openTextDocument({ content: "" });
        await vscode.window.showTextDocument(global.__splitRight, { viewColumn: vscode.ViewColumn.Two, preview: false });
        return true;`);
      const layout = () => call(`return { groups: vscode.window.tabGroups.all.length, active: vscode.window.tabGroups.activeTabGroup.viewColumn,
        chat: vscode.window.tabGroups.all.flatMap((g) => g.tabs.filter((t) => t.isActive && t.input instanceof vscode.TabInputCustom && t.input.viewType === "opencodeAgentPlus.chat").map(() => g.viewColumn)) };`);
      const before8 = await layout();
      check(before8.groups === 2 && before8.active === 2, 'the window has a split to the right, and it is the active group', before8);
      await call('return vscode.commands.executeCommand("opencodeAgentPlus.newConversation");');
      const first8 = await until(async () => { const l = await layout(); return l.chat.length ? l : null; }, 30000);
      check(!!first8 && first8.groups === 2 && first8.chat[0] === 1, 'a new conversation opens in the main editor area, and no split is added', first8);
      await call('await vscode.window.showTextDocument(global.__splitRight, { viewColumn: vscode.ViewColumn.Two, preview: false }); return true;');
      await call('return vscode.commands.executeCommand("opencodeAgentPlus.newConversation");');
      const chatsLeft = () => call(`return vscode.window.tabGroups.all.find((g) => g.viewColumn === 1).tabs.filter((t) => t.input instanceof vscode.TabInputCustom && t.input.viewType === "opencodeAgentPlus.chat").length;`);
      const second8 = await until(async () => { const n = await chatsLeft(); return n === 2 ? n : null; }, 30000);
      const after8 = await layout();
      check(second8 === 2 && after8.groups === 2, 'with the split in front again, the next conversation joins the first one in the main editor area', { second8, after8 });
      await page.mouse.move(800, 600);
      await shot('08-main-editor-area', { features: ['conversations open in the main editor area'],
        expect: 'Two editor groups side by side. The left one is the main editor area, with an untitled text tab and two chat tabs; the chat tab in front shows an empty conversation. The right one has only an untitled text tab.',
        part: '#workbench\\.parts\\.editor' });
    }

    if (step('tab-switch')) {
      // 9. No frame shows a black disc while chat tabs are switched or a new one opens.
      const editorBox = await page.evaluate(() => { const r = document.querySelector('#workbench\\.parts\\.editor').getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height, page: window.innerWidth }; });
      const cdp = await page.context().newCDPSession(page);
      /* Captures the frames the window draws from just before `action` until `ms` after it. */
      const record = async (action, ms = 2000) => {
        const frames = [];
        const onFrame = (f) => { frames.push({ data: f.data, at: f.metadata.timestamp }); cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {}); };
        cdp.on('Page.screencastFrame', onFrame);
        await cdp.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 });
        await sleep(500);
        const from = frames.length;
        await action();
        await sleep(ms);
        await cdp.send('Page.stopScreencast').catch(() => {});
        cdp.off('Page.screencastFrame', onFrame);
        return frames.slice(from);
      };
      /* Counts the black or nearly black pixels in each frame's editor area. The dark theme paints that area #1f1f1f. It also
         counts the pixels in that area's lowest quarter that differ from the background: the page's input box is drawn there. */
      const paintOf = (frames) => page.evaluate(async ({ frames, box }) => {
        const counts = [];
        for (const { data } of frames) {
          const img = new Image();
          img.src = `data:image/png;base64,${data}`;
          await img.decode();
          const k = img.naturalWidth / box.page;
          const c = document.createElement('canvas');
          c.width = Math.round(box.width * k); c.height = Math.round(box.height * k);
          const g = c.getContext('2d');
          g.drawImage(img, box.x * k, box.y * k, c.width, c.height, 0, 0, c.width, c.height);
          const px = g.getImageData(0, 0, c.width, c.height).data;
          let black = 0, drawn = 0;
          const low = Math.floor(c.height * 0.75) * c.width * 4;
          for (let i = 0; i < px.length; i += 4) {
            if (px[i] <= 10 && px[i + 1] <= 10 && px[i + 2] <= 10) black++;
            if (i >= low && (Math.abs(px[i] - 31) > 12 || Math.abs(px[i + 1] - 31) > 12 || Math.abs(px[i + 2] - 31) > 12)) drawn++;
          }
          counts.push({ black: Math.round(black / (k * k)), drawn: Math.round(drawn / (k * k)) });
        }
        return counts;
      }, { frames, box: editorBox });
      /* A frame as a screenshot in look.json, like shot() makes. */
      const keepFrame = (name, data, entry) => {
        const full = path.join(shots, `${name}-full.png`);
        fs.writeFileSync(full, Buffer.from(data, 'base64'));
        const head = fs.readFileSync(full);
        steps.push({ name, features: entry.features, expect: entry.expect, unchanged: null, image: path.basename(full), full: path.basename(full),
          previous: previous ? path.basename(previous) : null, width: head.readUInt32BE(16), height: head.readUInt32BE(20), log: [] });
        previous = full;
        fs.writeFileSync(path.join(shots, 'look.json'), JSON.stringify(steps, null, 2));
      };
      /* The unstyled ring fills the page's width, some 200,000 black pixels here. */
      const DISC = 1500;
      const uris9 = await chatUris();
      check(uris9.length === 2, 'two chat tabs are open', uris9);
      if (uris9.length === 2) {
        await front(uris9[1]);
        let chat9 = await frameWith(page, '#input', 20000);
        check(!!chat9 && await chat9.evaluate(() => { window.__tabSwitchMark = 9; return true; }), 'a mark is set on the chat page in front');
        const bare = chat9 ? await chat9.evaluate(() => {
          const sheets = [...document.styleSheets];
          for (const s of sheets) s.disabled = true;
          const size = (el) => { const r = el.getBoundingClientRect(); return `${Math.round(r.width)}x${Math.round(r.height)}`; };
          const ring = document.querySelector('#ring svg');
          const out = { ring: ring ? size(ring) : 'none', fills: ring ? [...ring.querySelectorAll('circle')].map((c) => getComputedStyle(c).fill) : [],
            oversized: [...document.querySelectorAll('svg')].filter((v) => {
              const r = v.getBoundingClientRect();
              const w = Number(v.getAttribute('width')), h = Number(v.getAttribute('height'));
              return !(w && h) || Math.round(r.width) > w || Math.round(r.height) > h;
            }).map(size) };
          for (const s of sheets) s.disabled = false;
          return out;
        }) : null;
        check(!!bare && bare.ring === '16x16' && bare.fills.length === 2 && bare.fills.every((f) => f === 'none') && !bare.oversized.length,
          'with the stylesheet off, the ring stays 16 by 16 and unfilled, and every svg keeps the size written on it', bare);
        await front(uris9[0]);
        await sleep(1000);
        const back = await record(() => front(uris9[1]));
        const backPaint = await paintOf(back);
        const backBlack = backPaint.map((x) => x.black);
        check(back.length > 0 && Math.max(...backBlack) < DISC, 'while switching back to a chat tab, no frame shows a black disc in the editor area', { frames: back.length, black: backBlack });
        const shownAt = backPaint.findIndex((x) => x.drawn > 500);
        console.log(`  note  switching back: ${back.length} frames; the page shows in frame ${shownAt + 1}${shownAt >= 0 ? `, ${Math.round((back[shownAt].at - back[0].at) * 1000)} ms after the first` : ''}`);
        chat9 = await frameWith(page, '#input', 20000);
        const kept = chat9 ? await chat9.evaluate(() => window.__tabSwitchMark === 9) : false;
        check(kept, 'switching back shows the same page, mark and all');
        if (back.length) keepFrame('09-tab-switch-first-frame', back[0].data, { features: ['switching chat tabs'],
          expect: 'The first frame after switching back to an empty conversation: its tab is in front, and the chat area may still be the plain editor background. No black disc anywhere.' });
        if (shownAt >= 0) keepFrame('09b-tab-switch-page-shown', back[shownAt].data, { features: ['switching chat tabs'],
          expect: 'The first frame that shows the conversation\'s page: the empty-page hint in the middle and the message box at the bottom, with the model pill and the small ring in the row of buttons under its text. No unstyled controls.' });
        const hiddenText = 'Written while this tab was hidden.';
        await front(uris9[0]);
        await sleep(800);
        const hiddenId = uris9[1].replace(/^opencodeagentplus-session:\//, '');
        const activity = async () => (((await ext('return api.test.conversations();')) || []).find((x) => x.sessionId === hiddenId) || {}).activity;
        await ext('await api.test.send(arg.id, arg.text); return true;', { id: hiddenId, text: `Say: ${hiddenText}` });
        await until(async () => ((await activity()) !== 'stopped' ? true : null), 10000);
        const endedHidden = await until(async () => ((await activity()) === 'stopped' ? true : null), 120000);
        check(!!endedHidden, 'the turn in the hidden tab ends before the tab is shown again');
        await front(uris9[1]);
        chat9 = await frameWith(page, '#input', 20000);
        /* Once in the user message and once in the reply. */
        const late = chat9 ? await until(() => chat9.evaluate((t) => (document.querySelector('#log').textContent.split(t).length - 1 >= 2) || null, hiddenText), 10000) : null;
        check(!!late, 'the hidden tab\'s reply shows when the tab is back in front');
        const opened = await record(() => call('return vscode.commands.executeCommand("opencodeAgentPlus.newConversation");'), 3000);
        const openedBlack = (await paintOf(opened)).map((x) => x.black);
        check(opened.length > 0 && Math.max(...openedBlack) < DISC, 'a new conversation opens without a black disc in any frame', { frames: opened.length, black: openedBlack });
      }
      await cdp.detach().catch(() => {});
    }

    if (step('show-logs')) {
      // 10. Show Logs, saving edited files before a message goes, the new-conversation key in a chat tab, and VS Code
      //     reopening a closed chat tab.
      await call('return vscode.commands.executeCommand("opencodeAgentPlus.showLogs");');
      const logShown = await until(() => call(`return vscode.workspace.textDocuments.some((d) => d.uri.scheme === "output" && decodeURIComponent(d.uri.toString()).includes(arg)) || null;`, ID), 10000);
      check(!!logShown, "Show Logs opens the extension's log in the Output panel");
      /* The panel would take a third of the window from the pictures of the steps that follow. */
      await call('await vscode.commands.executeCommand("workbench.action.closePanel"); return true;').catch(() => {});
      const chats10 = await chatUris();
      const folder10 = await call('return vscode.workspace.workspaceFolders[0].uri.fsPath;');
      const unsaved = path.join(folder10, 'autosave-me.txt');
      fs.writeFileSync(unsaved, 'as on disk\n');
      const dirty = await call(`const d = await vscode.workspace.openTextDocument(arg);
        const e = await vscode.window.showTextDocument(d, { viewColumn: vscode.ViewColumn.Two, preview: false });
        await e.edit((b) => b.replace(new vscode.Range(0, 0, d.lineCount, 0), "as in the editor\\n"));
        return d.isDirty;`, unsaved);
      check(dirty === true, 'a file edited in the editor is not saved yet', dirty);
      if (chats10.length) {
        await front(chats10[chats10.length - 1]);
        const chat10 = await frameWith(page, '#input', 20000);
        if (chat10) {
          await chat10.fill('#input', 'Reply with only the words: Sent once the files were saved. Use no tool.');
          await chat10.press('#input', 'Enter');
          await until(() => chat10.evaluate(() => document.querySelector('#log').textContent.includes('Sent once the files were saved.') || null), 20000);
          /* Lets the turn end, denying any request it makes, so that no conversation is still waiting during the later steps. */
          await until(async () => {
            const deny = await chat10.$('#log .permission:not(.settled) button[data-decision="deny"]');
            if (deny && await deny.isVisible()) await deny.click().catch(() => {});
            return (await chat10.evaluate(() => document.body.dataset.status)) === 'idle' ? true : null;
          }, real ? 180000 : 30000, 500);
        }
        const after = await call('const d = vscode.workspace.textDocuments.find((x) => x.uri.fsPath === arg); return { dirty: !!d && d.isDirty };', unsaved);
        check(!after.dirty && fs.readFileSync(unsaved, 'utf8') === 'as in the editor\n', 'sending a message saves the edited file first, so OpenCode reads what the editor shows', after);
        if (process.platform !== 'win32') {
          await front(chats10[chats10.length - 1]);
          await sleep(500);
          const before = (await chatUris()).length;
          await page.keyboard.press('Meta+Shift+Escape');
          const more = await until(async () => ((await chatUris()).length > before ? true : null), 15000);
          check(!!more, 'Meta+Shift+Esc in a chat tab starts a new conversation', { before, after: (await chatUris()).length });
        } else {
          console.log('  note  the new-conversation key is not pressed on Windows, where the Windows key belongs to the system');
        }
        const reopen = chats10[0];
        await call(`const t = vscode.window.tabGroups.all.flatMap((g) => g.tabs).find((x) => x.input instanceof vscode.TabInputCustom && "opencodeagentplus-session:/" + x.input.uri.path.split("/")[1] === arg);
          await vscode.window.tabGroups.close(t); return true;`, reopen);
        await until(async () => (!(await chatUris()).includes(reopen) ? true : null), 10000);
        await call('await vscode.commands.executeCommand("workbench.action.reopenClosedEditor"); return true;');
        const back10 = await until(async () => ((await chatUris()).includes(reopen) ? true : null), 15000);
        const page10 = back10 ? await frameWith(page, '#input', 20000) : null;
        check(!!back10 && !!page10, "VS Code's Reopen Closed Editor brings a closed chat tab back with its page", { back: !!back10, page: !!page10 });
      }
    }
    if (step('gap-page')) await require('./lib/gap-page').run({ page, call, ext, check, shot, until, sleep, frameWith, real, line });
    if (step('retry')) await require('./lib/retry').run({ page, call, check, shot, until, sleep, frameWith, real });
    if (step('gap-host')) await require('./lib/gap-host').run({ page, call, ext, check, shot, until, sleep, frameWith, real, line, folder: p.folder, out: OUT, chatUris, front, home: p.agentHome });
    if (step('model-groups')) await require('./lib/model-groups').run({ page, call, check, until, sleep, shot, frameWith, real });
    if (step('prefill')) await require('./lib/prefill').run({ page, call, ext, check, shot, until, sleep, frameWith, chatUris, front, real });
    if (step('supervisor-message')) await require('./lib/supervisor-message').run({ page, call, ext, check, shot, until, sleep, frameWith, chatUris, front, real });
    if (!real && step('unwatched-wait')) await require('./lib/unwatched').run({ page, call, ext, check, shot, until, sleep, frameWith, folder: p.folder, root, plans: plansDir });
    if (step('temp-conversation')) await require('./lib/temporary').run({ page, call, ext, check, shot, until, sleep });
    if (step('page-rebuild')) await require('./lib/page-rebuild').run({ page, call, ext, check, shot, until, sleep, exts: p.exts, logs: path.join(p.user, 'logs') });
    if (!real && step('messages')) await require('./lib/messages').run({ page, call, ext, check, shot, until, sleep, frameWith, front, folder: p.folder, home: p.agentHome });
    if (!real && step('supervisors')) await require('./lib/supervisors').run({ page, call, ext, check, shot, until, sleep, frameWith, front, folder: p.folder, home: p.agentHome });
    if (!real && step('conversation-actions')) await require('./lib/conversation-actions').run({ page, call, ext, check, shot, until, sleep, frameWith, chatUris, front });
    if (!real && step('supervisor-model')) await require('./lib/supervisor-model').run({ page, call, ext, check, shot, until, sleep, frameWith });
    if (step('update-notice')) await require('./lib/update-notice').run({ page, call, ext, check, shot, until, sleep, code, env, exts: p.exts, user: p.user, vsix, dir: root,
      reload: w.reload, hostUp: w.hostUp });
  } catch (e) {
    check(false, 'the window steps ran to their end', (e && e.stack) || String(e));
    try { await shot('99-failure', { expect: 'The window as it was when the run failed.', note: String(e && e.message) }); } catch (_) { /* no window */ }
  } finally {
    await closeWindow();
    if (real) console.log(`  note  ${stopLeftovers(xdgEnv.XDG_STATE_HOME)}`);
    /* Each run's folders, VS Code's profile among them, take tens of megabytes; a failed run's stay for its logs. */
    if (failed) console.log(`  note  the temporary root is kept for its logs: ${root}`);
    else { try { fs.rmSync(root, { recursive: true, force: true }); } catch (e) { console.log(`  note  the temporary root was not removed: ${e.message}`); } }
  }
  console.log(`\nVS Code window: ${passed} passed, ${failed} failed; screenshots in ${shots}`);
  process.exitCode = failed ? 1 : 0;
}

main().catch((e) => { console.error((e && e.stack) || e); process.exitCode = 1; });

// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The extension's side of the work plan on OpenCode: copies the OpenCode plugin (opencode-plugin/agent-work-plan) and
 * the shared Python scripts to a fixed folder, and says what to add to OpenCode's launch.
 * No vscode API here.
 *
 * Copies go under paths.root() rather than being used from the extension's folder: that folder is named by version
 * and removed on update, while an OpenCode another window started before the update still loads the plugin and runs
 * the scripts from where it was told. (OpenCode 2's `acp` runs a private server that ends with it; it does not use the
 * shared background service.)
 */
const fs = require('fs');
const path = require('path');
const url = require('url');
const paths = require('../paths');
const ownId = require('../host/source-id');

const PLUGIN_ID = 'agent-work-plan';
/* An OpenCode session id, on 1.x and 2.x alike; the plugin and the shared scripts name plans by it. */
const SESSION_ID = /^ses_[0-9A-Za-z]{8,64}$/;
const NEEDS_V2 = 'The work plan needs OpenCode 2';
/* What the shared hooks keep for one conversation in the plans folder, <session id><suffix>: the plan and the *_SUFFIX
   files of plan_common.py. */
const SIDE_SUFFIXES = Object.freeze(['.json', '.turn', '.nudged', '.settled', '.offered', '.watermark', '.tz', '.images-told',
  '.compacted', '.briefed', '.injected', '.skills', '.skills-seen', '.skill-search-told']);
/* Beside a plan this extension also keeps the latest reply (src/host/reply-file.js), the conversation's lead
   supervisor (src/host/steward.js), its title records (src/host/title-record.js) and its model
   (src/host/model-file.js). */
const OWN_SUFFIXES = Object.freeze(['.reply.json', '.steward.json', '.title.json', '.titling.json', '.model.json']);
/* The plugin's records in stewards-told/: <session id>.json holds the lead supervisor it last named to the
   conversation, as Claude Code Plus's steward.py keeps its own, and <session id>.supervisor.json the version of the
   supervisor skill a conversation that supervises was given. */
const TOLD_DIR = 'stewards-told';
const TOLD_SUFFIXES = Object.freeze(['.json', '.supervisor.json']);
/* The handoffs to the steward, their results and their temporary files: <session id>.handoff-<key>.json and so on. */
const HANDOFF = /^\.handoff-[0-9A-Za-z]{8,64}(\.result\.json|\.json|\.taken-\d+|\.\d+\.tmp|\.tmp)$/;

/* The plugin as it ships in this extension. */
function sourceFile() {
  return path.join(__dirname, '..', '..', 'opencode-plugin', PLUGIN_ID, 'index.js');
}

/* The folder OpenCode is told to load the plugin from. */
function pluginDir(root = paths.root()) {
  return path.join(root, 'opencode-plugin', PLUGIN_ID);
}

/* The skills' folder beside the plugin, one <name>/SKILL.md each, which the plugin reads (set_title's description). */
function skillsDir(root = paths.root()) {
  return path.join(root, 'opencode-plugin', 'skills');
}

/* The shared scripts' folder beside the plugin: what OPENCODE_AGENT_PLUS_HOOKS_DIR names. */
function scriptsDir(root = paths.root()) {
  return path.join(pluginDir(root), 'hooks');
}

/* Third-party code as released, beside hooks/: skill-search.py imports skillfind from vendor/skillfind. */
function vendorDir(root = paths.root()) {
  return path.join(pluginDir(root), 'vendor');
}

/* Writes `data` to `file` unless it already holds exactly that; true when it wrote. */
function writeIfDifferent(file, data) {
  try {
    if (fs.readFileSync(file).equals(data)) return false;
  } catch (_) { /* absent */ }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmp, data);
    fs.renameSync(tmp, file);
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch (_) { /* never written */ }
    throw e;
  }
  return true;
}

/* Copies the plugin into pluginDir(root). Returns { dir, file, changed }. Throws when it cannot write. */
function installPlugin({ root = paths.root(), source = sourceFile() } = {}) {
  const dir = pluginDir(root);
  const file = path.join(dir, 'index.js');
  const changed = writeIfDifferent(file, fs.readFileSync(source));
  return { dir, file, changed };
}

/*
 * Copies the shared scripts (every *.py file directly in `source`) into scriptsDir(root). Files only there are left:
 * the plugin runs scripts by name, and launcher.json there is written by whoever finds Python. Returns
 * { dir, changed: [names written] }.
 */
function installScripts({ root = paths.root(), source }) {
  const dir = scriptsDir(root);
  const changed = [];
  for (const name of fs.readdirSync(source).sort()) {
    const from = path.join(source, name);
    if (!name.endsWith('.py') || !fs.statSync(from).isFile()) continue;
    if (writeIfDifferent(path.join(dir, name), fs.readFileSync(from))) changed.push(name);
  }
  return { dir, changed };
}

/*
 * Copies every file under `source` (the plugin's vendor/ folder) into vendorDir(root), skipping Python's __pycache__
 * folders. Returns { dir, changed: [paths written, relative] }.
 */
function installVendor({ root = paths.root(), source }) {
  const dir = vendorDir(root);
  const changed = [];
  const walk = (rel) => {
    for (const e of fs.readdirSync(path.join(source, rel), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const sub = path.join(rel, e.name);
      if (e.isDirectory()) { if (e.name !== '__pycache__') walk(sub); continue; }
      if (e.isFile() && writeIfDifferent(path.join(dir, sub), fs.readFileSync(path.join(source, sub)))) changed.push(sub.split(path.sep).join('/'));
    }
  };
  walk('');
  return { dir, changed };
}

/* Copies every <name>/SKILL.md in `source` into skillsDir(root). Returns { dir, changed: [names written] }. */
function installSkills({ root = paths.root(), source }) {
  const dir = skillsDir(root);
  const changed = [];
  for (const name of fs.readdirSync(source).sort()) {
    const from = path.join(source, name, 'SKILL.md');
    if (!fs.existsSync(from)) continue;
    if (writeIfDifferent(path.join(dir, name, 'SKILL.md'), fs.readFileSync(from))) changed.push(name);
  }
  return { dir, changed };
}

function majorOf(version) {
  if (typeof version === 'number') return version;
  return version && typeof version.major === 'number' ? version.major : 0;
}

/* `dir`, and its real path when a symbolic link leads to it, for a folder that may not exist yet. */
function spellings(dir) {
  let at = dir;
  let rest = '';
  for (;;) {
    try {
      const real = path.join(fs.realpathSync(at), rest);
      return real === dir ? [dir] : [dir, real];
    } catch (_) {
      const up = path.dirname(at);
      if (up === at) return [dir];
      rest = path.join(path.basename(at), rest);
      at = up;
    }
  }
}

/*
 * The inline OpenCode configuration the work plan needs for OpenCode `version` ({ major } or a number). It is merged
 * over the launch's own (src/opencode acpLaunch `config`), where arrays are appended, so these rules come last and win.
 * OpenCode 2 takes the plugin's folder under `plugins`, and two rules that let the model read the plans folder, which
 * is outside every project, without asking: the plan text tells it to read the plan after a compaction. Writing there
 * still asks; the plan tools write without going through a permission. OpenCode matches these rules against canonical
 * paths, so a folder reached through a symbolic link is listed under both names. OpenCode 1 gets a file URL under
 * `plugin`, where the plugin only logs that it needs OpenCode 2.
 */
function configFor(version, { dir = pluginDir(), plans = planDir() } = {}) {
  if (majorOf(version) >= 2) {
    const permissions = [];
    for (const p of spellings(plans)) {
      permissions.push({ action: 'external_directory', resource: `${p}/*`, effect: 'allow' },
        { action: 'read', resource: `${p}/*`, effect: 'allow' });
    }
    return { plugins: [dir], permissions };
  }
  return { plugin: [url.pathToFileURL(path.join(dir, 'index.js')).href] };
}

/* What the plugin reads from its environment, and the shared scripts it runs: AGENT_PLUS_OPENCODE_ID is the source id
   this window registered (src/host/source-id.js). */
function pluginEnv({ hooksDir = scriptsDir(), home = paths.root() } = {}) {
  return { OPENCODE_AGENT_PLUS_HOOKS_DIR: hooksDir, OPENCODE_AGENT_PLUS_HOME: home, [ownId.ENV]: ownId.current() };
}

/* Whether conversations on OpenCode `version` keep a work plan; `message` is what to tell the user when they do not. */
function support(version) {
  const major = majorOf(version);
  if (major >= 2) return { workPlan: true, message: '' };
  const named = version && version.text ? `, and this is OpenCode ${version.text}` : '';
  return { workPlan: false, message: `${NEEDS_V2}${named}. Update OpenCode to keep a work plan in these conversations.` };
}

/* For the Agent Plus source: the folder of plan files, and one conversation's plan (null when the id is not an OpenCode
   session id). */
function planDir() {
  return paths.plansDir();
}

function planPath(sessionId) {
  return typeof sessionId === 'string' && SESSION_ID.test(sessionId) ? path.join(planDir(), `${sessionId}.json`) : null;
}

/*
 * Removes a deleted conversation's plan, the files the hooks and this extension keep beside it, any handoff to its steward
 * left behind, its rows moved to closed/ and the plugin's record in stewards-told/. Agent Plus only reads the plans folder, so nothing else clears them. Only
 * names built from a session id of OpenCode's shape are touched. Returns the names removed, relative to `dir`.
 */
function removePlan(sessionId, dir = planDir()) {
  if (typeof sessionId !== 'string' || !SESSION_ID.test(sessionId)) return [];
  let handoffs = [];
  try { handoffs = fs.readdirSync(dir).filter((n) => n.startsWith(sessionId) && HANDOFF.test(n.slice(sessionId.length))).sort(); } catch (_) { /* no folder */ }
  const names = [...SIDE_SUFFIXES, ...OWN_SUFFIXES].map((s) => `${sessionId}${s}`)
    .concat(handoffs, path.join('closed', `${sessionId}.json`), ...TOLD_SUFFIXES.map((s) => path.join(TOLD_DIR, `${sessionId}${s}`)));
  const removed = [];
  for (const name of names) {
    try { fs.unlinkSync(path.join(dir, name)); removed.push(name); } catch (_) { /* not there */ }
  }
  return removed;
}

/*
 * One conversation's image folder, as the shared hooks name it (plan_agent.py scratch_dir: <root>/scratch/<id>), or
 * null unless `sessionId` matches SESSION_ID. Nothing creates it here; the model does when it first saves an image.
 */
function scratchDir(sessionId, root = paths.root()) {
  return typeof sessionId === 'string' && SESSION_ID.test(sessionId) ? path.join(root, 'scratch', sessionId) : null;
}

/*
 * Removes a deleted conversation's scratch folder and everything in it. A symbolic link there is removed, not
 * followed. Returns whether there was something to remove.
 */
function removeScratch(sessionId, root = paths.root()) {
  const dir = scratchDir(sessionId, root);
  if (!dir) return false;
  try { fs.lstatSync(dir); } catch (_) { return false; }
  fs.rmSync(dir, { recursive: true, force: true });
  return true;
}

/*
 * Tells the plugin which Python to start, in launcher.json beside the scripts: `python` is the result of findPython in
 * src/shared/python-runtime.js. Its full path is written, since OpenCode starts it without a shell. Returns whether the
 * file changed.
 */
function writeLauncher(python, dir = scriptsDir()) {
  if (!python || !python.executable) return false;
  return writeIfDifferent(path.join(dir, 'launcher.json'), Buffer.from(`${JSON.stringify({ row: [python.executable] })}\n`));
}

module.exports = {
  PLUGIN_ID,
  SESSION_ID,
  sourceFile,
  pluginDir,
  scriptsDir,
  vendorDir,
  skillsDir,
  installPlugin,
  installScripts,
  installVendor,
  installSkills,
  configFor,
  pluginEnv,
  support,
  planDir,
  planPath,
  writeLauncher,
  removePlan,
  scratchDir,
  removeScratch,
  SIDE_SUFFIXES,
  OWN_SUFFIXES,
};

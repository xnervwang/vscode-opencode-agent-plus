// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The work plan on OpenCode 2. The OpenCode Agent Plus extension copies this file to <OPENCODE_AGENT_PLUS_HOME>/opencode-plugin/
 * agent-work-plan/ and names that folder in OPENCODE_CONFIG_CONTENT (src/workplan). OpenCode 2 reads `id` and calls
 * setup(ctx); OpenCode 1 calls server(), which only says the plan needs OpenCode 2.
 *
 * What the model is told each turn and at the end of one, and every change to a plan, comes from the shared Python
 * scripts in OPENCODE_AGENT_PLUS_HOOKS_DIR, run as Claude Code runs its hooks: the plans folder as the first argument, the
 * event as JSON on standard input. Without Python or those scripts nothing is injected and the tools say why.
 *
 *   prompt       the text inject-work-plan.py gives for this turn, with the notes from tell-time-zone.py and
 *                tell-reply-images.py (which run by their own settings in config.json, whether or not the plan is on)
 *                and from tell-message-from.py (on a message another conversation sent through Agent Plus), kept in
 *                the user message's metadata; run-hooks.py runs them in one Python process
 *   context      the text kept with each user message is added back to every request, so the request prefix never
 *                changes
 *   compaction   the same, plus the plan file, in the summary request
 *   tools        set_row, add_row, and set_summary and set_status while the brief is on, each one run of plan-row.py;
 *                steward_handoff too while a session this instance has seen has a steward; set_title, plans on or off,
 *                which writes a retitle request for the extension (Agent Plus docs/protocol.md "Retitle requests") and
 *                waits for its answer
 *   unloaded     while config.json says so (the token mode's Interface features), none of the above or below: no tool,
 *                and nothing added to a user message; the text kept with earlier messages still goes back with them
 *   steward      while <plans>/<session id>.steward.json exists (the extension writes it with the conversation's lead
 *                supervisor in Claude Code Plus, or with none while supervisors only observe it), each turn's text also
 *                names the lead, or says no supervisor watches it, and stewards-told/<session id>.json records the lead
 *                it named last;
 *                steward_handoff writes <session id>.handoff-<key>.json there, which the extension sends to the lead
 *                with Agent Plus's deliver(), and reads the .result.json it writes back (src/host/steward.js in the
 *                extension)
 *   messages     list_conversations and message_conversation, while Agent Plus takes messages between conversations
 *                on this machine: each one run of message-tool.py, which writes Agent Plus's request in its shared
 *                folder (AGENT_WORK_PLAN_HOME, ~/.agent-work-plan by default) and says what came of it
 *   supervisor   while one of this instance's sessions supervises other conversations (the user picked it in Claude
 *                Code Plus's Supervisor panel), the seven supervise_* tools, each one run of supervise-tool.py with the
 *                shared supervising.py, peeking.py and steward.py; each turn of such a session also carries the list
 *                steward.py --key prints of what it looks after, and the supervisor skill
 *                (../skills/supervisor/SKILL.md) on its first turn as one, after a compaction and when the skill
 *                changed (stewards-told/<session id>.supervisor.json records the version it was given)
 *   events       session.compaction.ended runs resume-work-plan.py and the two notes again; session.usage.updated is recorded;
 *                session.execution.succeeded runs nudge-work-plan.py and keeps what it says as a synthetic message
 *   skills       each user message writes the conversation's skill list, <plans>/<session id>.skills, from OpenCode's own
 *                (ctx.skill.list()), and the note from tell-skill-search.py goes with the others; the skill-search skill
 *                (../skills/skill-search/SKILL.md) is added to OpenCode's skills while config.json's skillSearch is on
 *                (Agent Plus docs/skill-search.md)
 *
 * Environment: OPENCODE_AGENT_PLUS_HOOKS_DIR (the scripts), OPENCODE_AGENT_PLUS_HOME (plans are in its plans/, ~/.opencode-agent-plus by default),
 * OPENCODE_AGENT_PLUS_PLAN_NUDGE ("note", the default, keeps the reminder for the next turn; "resume" also runs a turn for it;
 * "off"), OPENCODE_AGENT_PLUS_PLAN_LOG (a file to append a JSON line to for each thing done, for tests),
 * OPENCODE_AGENT_PLUS_HANDOFF_WAIT_MS (for tests: a wait for steward_handoff shorter than its usual 45000 ms),
 * OPENCODE_AGENT_PLUS_RETITLE_WAIT_MS (for tests: each of set_title's two waits, shorter than its usual 15000 and 10000 ms),
 * CLAUDE_CONFIG_DIR (~/.claude by default; Claude Code Plus's data folder is in <CLAUDE_CONFIG_DIR>/plugins/data, see
 * claudeDataDir()).
 */
const childProcess = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ID = 'agent-work-plan';
const SESSION = /^ses_[0-9A-Za-z]{8,64}$/;
/* Longer than plan_common.LOCK_WAIT, so a run waiting for the plan's lock is not cut off first. */
const PYTHON_TIMEOUT_MS = 15000;
const OUTPUT_LIMIT = 1024 * 1024;
const META_KEY = 'agentWorkPlan';
/* At most this many characters of the plan file go into a summary request; inject-work-plan.py uses the same limit
   for its own text. */
const PLAN_IN_SUMMARY_CHARS = 6000;
/* How much of a tool call's input is copied into the turn record that nudge-work-plan.py reads. */
const INPUT_CHARS = 4000;
const MAX_SESSIONS = 64;
const EVENTS = ['session.compaction.ended', 'session.usage.updated', 'session.execution.succeeded'];
/* Runs several scripts on one event in one Python process; without it each runs in its own. */
const RUNNER = 'run-hooks.py';
/* Notes that run on a user message and after a compaction, besides the plan. The first two have their own settings;
   tell-message-from.py has none, since it says nothing unless the message came from another conversation.
   tell-skill-search.py runs after every compaction even while skill search is off, to forget the note the summary
   dropped. */
const SKILL_NOTE = 'tell-skill-search.py';
const NOTES = ['tell-time-zone.py', 'tell-reply-images.py', 'tell-message-from.py', SKILL_NOTE];

const home = () => process.env.OPENCODE_AGENT_PLUS_HOME || path.join(os.homedir(), '.opencode-agent-plus');
const plansDir = () => path.join(home(), 'plans');
const planPath = (sessionID) => path.join(plansDir(), `${sessionID}.json`);
const stewardPath = (sessionID) => path.join(plansDir(), `${sessionID}.steward.json`);
const hooksDir = () => {
  const d = process.env.OPENCODE_AGENT_PLUS_HOOKS_DIR || '';
  return d && path.isAbsolute(d) ? d : '';
};

function log(kind, data) {
  const file = process.env.OPENCODE_AGENT_PLUS_PLAN_LOG;
  if (!file) return;
  try { fs.appendFileSync(file, JSON.stringify({ at: new Date().toISOString(), kind, ...data }) + '\n'); } catch (_) { /* never breaks a turn */ }
}

/* What config.json in the plans folder says about `enabled`, read the way plan_common.settings reads it. */
function enabled() {
  let given;
  try { given = JSON.parse(fs.readFileSync(path.join(plansDir(), 'config.json'), 'utf8')); } catch (_) { return true; }
  if (!given || typeof given !== 'object') return true;
  const markers = Array.isArray(given.extensionMarkers) ? given.extensionMarkers.filter((m) => typeof m === 'string' && path.isAbsolute(m)) : [];
  if (markers.length && !markers.some((m) => { try { return fs.statSync(m).isDirectory(); } catch (_) { return false; } })) return false;
  return typeof given.enabled === 'boolean' ? given.enabled : true;
}

/* Everything a user message needs from the shared files, read once: config.json's settings, whether the extension is
   installed, which of plans, the brief and unloading are on (plans as enabled() decides, the brief as
   plan_common.settings reads it), and Claude Code Plus's table of supervisors. */
function snapshotNow() {
  const snap = settingsNow();
  const { given, installed } = snap;
  return { given, installed, on: installed && (typeof given.enabled === 'boolean' ? given.enabled : true),
    brief: typeof given.brief === 'boolean' ? given.brief : true, quiet: unloaded(snap), table: stewardTable() };
}

/* Whether the token mode is Interface features (config.json `unloaded`): the plugin then registers no tool and adds
   nothing to any request, which is what unloading it would do without restarting OpenCode. */
const unloaded = ({ given, installed } = settingsNow()) => installed && given.unloaded === true;

/* config.json's settings, {} when it is missing, and whether the extension is still installed somewhere (as
   plan_common.settings decides by its markers). */
function settingsNow() {
  let given;
  try { given = JSON.parse(fs.readFileSync(path.join(plansDir(), 'config.json'), 'utf8')); } catch (_) { given = {}; }
  if (!given || typeof given !== 'object') given = {};
  const markers = Array.isArray(given.extensionMarkers) ? given.extensionMarkers.filter((m) => typeof m === 'string' && path.isAbsolute(m)) : [];
  const installed = !markers.length || markers.some((m) => { try { return fs.statSync(m).isDirectory(); } catch (_) { return false; } });
  return { given, installed };
}

function notesOn(snap = settingsNow(), { sessionID = '', compacted = false } = {}) {
  const { given, installed } = snap;
  if (!installed) return [];
  return NOTES.filter((n) => (n === NOTES[0] ? given.tellTimeZone !== false : n === NOTES[1] ? given.replyImages === true
    : n === SKILL_NOTE ? compacted || skillSearchOn(given, sessionID) : true));
}

/* How Python is started: launcher.json beside the scripts (the full path of the Python the extension found), else
 * python3. */
function launcher(dir) {
  try {
    const words = JSON.parse(fs.readFileSync(path.join(dir, 'launcher.json'), 'utf8')).row;
    if (Array.isArray(words) && words.length && words.every((w) => typeof w === 'string' && w)) return words;
  } catch (_) { /* absent */ }
  return ['python3'];
}

const MISSING_SCRIPTS = 'The work plan\'s scripts folder is missing here, so nothing was written.';
const MISSING_PYTHON = 'The work plan needs Python 3, which was not found on this machine, so nothing was written.';

/* One run of a shared script, stopped after `timeout` ms or when `signal` aborts. Resolves { stdout, stderr, code,
 * killed } or { missing } and never rejects. */
function runScript(script, args, input, { timeout = PYTHON_TIMEOUT_MS, signal = null } = {}) {
  const dir = hooksDir();
  const file = dir ? path.join(dir, script) : '';
  if (!file || !fs.existsSync(file)) return Promise.resolve({ missing: MISSING_SCRIPTS });
  const words = launcher(dir);
  const env = { ...process.env, OPENCODE_AGENT_PLUS_PLAN_TOOLS: 'tools', PYTHONIOENCODING: 'utf-8', PYTHONDONTWRITEBYTECODE: '1' };
  return new Promise((resolve) => {
    let child;
    try {
      child = childProcess.execFile(words[0], [...words.slice(1), file, ...args],
        { env, timeout, maxBuffer: OUTPUT_LIMIT, windowsHide: true, encoding: 'utf8' },
        (err, stdout, stderr) => {
          if (err && err.code === 'ENOENT') return resolve({ missing: MISSING_PYTHON });
          const code = err ? (typeof err.code === 'number' ? err.code : 1) : 0;
          resolve({ stdout: String(stdout || ''), stderr: String(stderr || ''), code, killed: !!(err && err.killed) });
        });
    } catch (e) {
      return resolve({ missing: MISSING_PYTHON });
    }
    if (signal && typeof signal.addEventListener === 'function') {
      const stop = () => { try { child.kill(); } catch (_) { /* gone */ } };
      if (signal.aborted) stop(); else signal.addEventListener('abort', stop, { once: true });
    }
    child.on('error', () => { /* reported through the callback */ });
    if (child.stdin) {
      child.stdin.on('error', () => { /* the script may exit without reading */ });
      child.stdin.end(input == null ? '' : input);
    }
  });
}

/* A hook script's additionalContext for `payload`, or ''. */
async function hookText(script, payload) {
  const r = await runScript(script, [plansDir()], JSON.stringify(payload));
  if (r.missing || r.code !== 0 || !r.stdout.trim()) {
    log('hook', { script, missing: r.missing, code: r.code, stderr: r.stderr && r.stderr.slice(-400) });
    return '';
  }
  try {
    const out = JSON.parse(r.stdout);
    const text = out && out.hookSpecificOutput && out.hookSpecificOutput.additionalContext;
    log('hook', { script, chars: typeof text === 'string' ? text.length : 0 });
    return typeof text === 'string' ? text : '';
  } catch (_) {
    log('hook', { script, unparsed: r.stdout.slice(0, 200) });
    return '';
  }
}

/* The additionalContext of each script in `scripts` for `payload`, as { name: text }. With `key`, steward.py among
   them runs as `steward.py --key <key>`, which prints plain text rather than a hook answer. */
async function hookTexts(scripts, payload, key = '') {
  const dir = hooksDir();
  if (dir && fs.existsSync(path.join(dir, RUNNER))) {
    const r = await runScript(RUNNER, [plansDir(), ...(key ? ['--key', key] : []), ...scripts], JSON.stringify(payload));
    let texts = null;
    if (!r.missing && r.code === 0) {
      try { const v = JSON.parse(r.stdout); if (v && v.texts && typeof v.texts === 'object') texts = v.texts; } catch (_) { /* below */ }
    }
    if (texts) {
      const out = {};
      for (const name of scripts) {
        out[name] = typeof texts[name] === 'string' ? texts[name] : '';
        log('hook', { script: name, chars: out[name].length, via: RUNNER });
      }
      return out;
    }
    log('hook', { script: RUNNER, missing: r.missing, code: r.code, killed: r.killed, stderr: r.stderr && r.stderr.slice(-400) });
    /* Without Python, or once the runner has timed out, running each script on its own would only add to the wait. */
    if (r.missing || r.killed) return Object.fromEntries(scripts.map((n) => [n, '']));
  }
  const out = {};
  for (const name of scripts) out[name] = name === STEWARD_SCRIPT ? await stewardText(key) : await hookText(name, payload);
  return out;
}

const STEWARD_SCRIPT = 'steward.py';
/* steward.py --key for supervisor `key` when run-hooks.py cannot run it; '' when it fails too. */
async function stewardText(key) {
  if (!key) return '';
  const r = await runScript(STEWARD_SCRIPT, ['--key', key, plansDir()], '');
  log('hook', { script: STEWARD_SCRIPT, missing: r.missing, code: r.code, chars: (r.stdout || '').trim().length });
  return !r.missing && r.code === 0 ? String(r.stdout || '').trim() : '';
}

/* OpenCode's harness prompt tells the model that a system-update block is from the harness, not from the user. */
const wrap = (text) => `<system-update>\n${text}\n</system-update>`;

/* The plan tools: Codex Plus's plan-mcp.py definitions, without `plan`, since a call names its own session. */
const STATES = ['discussing', 'todo', 'doing', 'waiting', 'parked', 'done', 'dropped'];
const WAITING_ON = ['user', 'build', 'someone', 'session', 'other'];
const BRIEF_WIDTH = { summary: 400, doing: 80, progress: 100, next: 60 };
const COMMON = {
  note: { type: 'string', description: "Replace the row's note; an empty string removes it." },
  waiting_on: { type: 'string', enum: [...WAITING_ON, ''], description: 'For a row in the waiting state: who or what it is waiting for (user, build, someone, session or other); an empty string removes it.' },
  question: { type: 'string', description: 'With waiting_on user: the one question the user has to answer.' },
  awaits: { type: 'string', description: "The conversation or the row of this plan that a waiting row waits for. Give a conversation by its key (a Claude Code session id, codex:<thread id> or opencode:<session id>) and a row by its number; an empty string removes it. If waiting_on is left out, the tool sets it to session for a key and to other for a row number." },
  awaits_title: { type: 'string', description: 'The title of the conversation given in awaits, for when no Agent Plus window lists that conversation.' },
};
const TOOLS = [
  {
    name: 'set_row',
    description: "Set the state of a row in this conversation's work plan, or change its note, description, or who it waits on. The tool timestamps each change, so do not supply a time.",
    input: { type: 'object', required: ['row'], additionalProperties: false, properties: {
      row: { type: 'string', description: 'The number in front of the row, such as 3 or 2.1.' },
      state: { type: 'string', enum: STATES, description: "Leave it out to keep the row's state." },
      detail: { type: 'string', description: "Replace the row's description; an empty string removes it." },
      ...COMMON } },
    argv: (a) => ['set', ...opts(a, ['note', 'detail', 'waiting_on', 'question', 'awaits', 'awaits_title']), '--', str(a.row), ...(a.state ? [str(a.state)] : [])],
  },
  {
    name: 'add_row',
    description: "Add a row to this conversation's work plan, at the end or under another row. Creates the plan file when the conversation has none.",
    input: { type: 'object', required: ['state', 'title'], additionalProperties: false, properties: {
      state: { type: 'string', enum: STATES },
      title: { type: 'string' },
      under: { type: 'string', description: 'The row to add it under, such as 2.' },
      ...COMMON } },
    argv: (a) => ['add', ...opts(a, ['under', 'note', 'waiting_on', 'question', 'awaits', 'awaits_title']), '--', str(a.state), str(a.title)],
  },
  {
    name: 'set_summary',
    description: "Write this conversation's summary: its purpose, how far it has got, and the decisions that later work must follow. Agent Plus shows it when the conversation's row is clicked. Write it for someone returning to the conversation later, in its language, without names you made up along the way. "
      + `At most ${BRIEF_WIDTH.summary} wide, a CJK character counting 2 and any other 1; a longer one is refused. The tool timestamps each change, so do not supply a time.`,
    input: { type: 'object', required: ['text'], additionalProperties: false, properties: { text: { type: 'string', description: 'The summary.' } } },
    argv: (a) => ['summary', '--', str(a.text)],
  },
  {
    name: 'set_status',
    description: 'Write where this conversation stands now, in three parts (doing, progress, next), for someone who stepped away and has to pick up at once. In the conversation\'s language; write none in a part with nothing to say. Widths count a CJK character as 2 and any other as 1, and a part past its limit is refused. The tool timestamps each change, so do not supply a time.',
    input: { type: 'object', required: ['doing', 'progress', 'next'], additionalProperties: false, properties: {
      doing: { type: 'string', description: `What you are doing, at most ${BRIEF_WIDTH.doing} wide.` },
      progress: { type: 'string', description: `The latest progress, at most ${BRIEF_WIDTH.progress} wide.` },
      next: { type: 'string', description: `Who it waits on, or the next step, at most ${BRIEF_WIDTH.next} wide.` } } },
    argv: (a) => ['status', ...opts(a, ['doing', 'progress', 'next'])],
  },
];
const TOOL_NAMES = TOOLS.map((t) => t.name);
/* The tools that write the brief, registered only while the brief is on. */
const BRIEF_TOOLS = ['set_summary', 'set_status'];

/* The same limit as the extension's src/host/steward.js. */
const MAX_TITLE = 200;
/* In every line naming the lead; the plugin's log counts the messages that carry it. */
const WATCHED_MARK = 'Your lead supervisor is ';
/* The same naming as Claude Code Plus's steward_table.py name_of(). */
const nameOf = (s) => (s.title && s.title !== s.sessionId ? `"${s.title}" (${s.sessionId})` : s.sessionId);

/* Claude Code Plus's steward.py: FIRST_LINE, DECISIONS, NO_LEAD, and watched() and still_led(), with the
   steward_handoff tool in place of the relay command. */
const FIRST_LINE = '`Sent by the supervisor "<title>" (<session id>) for the user:`';
const DECISIONS = "Release, push a tag, approve, merge or speak for the user in public only on the user's own words: what the user "
  + "types here, or what your lead supervisor's messages say apart from sentences marked as the supervisor's arrangement.";
const NO_LEAD = 'No supervisor watches this conversation now; put questions for the user in your plan.';
function watchedText(lead) {
  return `Your lead supervisor is ${nameOf(lead)}. It watches this conversation for the user through Claude Code Plus: it reads your `
    + 'work plan and latest reply, and speaks for the user by typing messages here, which come as the user\'s own. '
    + `Each such message starts with the line ${FIRST_LINE}. ${DECISIONS} `
    + (lead.open ? 'Do not send it status messages; put questions for the user in your plan as rows waiting on the user, where it sees them. '
      + 'If a plan row is waiting on something only the user can do and you are about to ask again in a reply, call steward_handoff '
      + 'once with kind "user" instead. Give the row number, what is held up, and exactly what the user needs to do and where. This '
      + 'handoff is not a status message. Ask again only if the row is still waiting after the handoff.'
      : 'It is not open in a VS Code window now, so put questions for the user in your plan as rows waiting on the user for now.')
    + ' If a message plainly belongs elsewhere (meant for another conversation, unrelated to the work here, or better done by '
    + 'another one), do not start background work for it here: call the steward_handoff tool with the user\'s words, where it '
    + 'should go (a session id, or a folder for a new conversation) and why; it goes to your lead supervisor. Say in one sentence '
    + 'what it answered.';
}
const stillLed = (lead) => `Your lead supervisor is still ${nameOf(lead)}`
  + `${lead.open ? '' : '; it is not open in a VS Code window now, so put questions for the user in your plan'}. ${DECISIONS}`;
const STEWARD_TOOL = {
  name: 'steward_handoff',
  description: 'Hand the lead supervisor of this conversation a message that belongs elsewhere, or tell it once that a row of '
    + 'your plan waits on something only the user can do. It returns whether the supervisor got it; do not call it again for '
    + 'the same message.',
  input: { type: 'object', required: ['text'], additionalProperties: false, properties: {
    text: { type: 'string', description: "For a message that belongs elsewhere: the user's words, where it should go (a session id, "
      + 'or a folder for a new conversation) and why. For a row waiting on the user: the row number, what is held up, and exactly '
      + 'what the user needs to do and where.' },
    kind: { type: 'string', enum: ['elsewhere', 'user'], description: "'elsewhere' (the default) for a message that belongs elsewhere; "
      + "'user' for a row that waits on something only the user can do." } } },
};
/* deliver() settles within about 40 seconds once a window has the request. */
const HANDOFF_WAIT_MS = 45000;
const handoffWait = () => {
  const n = Number(process.env.OPENCODE_AGENT_PLUS_HANDOFF_WAIT_MS);
  return Number.isInteger(n) && n > 0 && n < HANDOFF_WAIT_MS ? n : HANDOFF_WAIT_MS;
};
const HANDOFF_POLL_MS = 250;
const LEAVE_IT = ' Say in your reply where it seems to belong, so the user decides.';
/* For a row that waits on the user, when the lead was not told. */
const ASK_USER = ' Ask the user in your reply instead.';
const NO_STEWARD = 'Not done: no supervisor leads this conversation now.';

/* set_title: the conversation's request to be renamed, sent to the window hosting it in the request and answer files of
   Agent Plus's docs/protocol.md "Retitle requests" (plan_common.request_retitle on the Python side), with `asked` or
   `suggest` when the call gave them. The extension (src/host/retitle.js) answers `done`, `suggested` (recorded,
   nothing renamed), `refused` or `failed`. */
/* The tool's description is the shared retitle skill, ../skills/retitle/SKILL.md beside the plugin. OpenCode sends a
   tool's description with every request, which a skill of this plugin's could not be counted on to reach. */
function titleGuide() {
  let text = '';
  try { text = fs.readFileSync(path.join(__dirname, '..', 'skills', 'retitle', 'SKILL.md'), 'utf8'); } catch (_) { return ''; }
  return text.replace(/^---\n[\s\S]*?\n---\n/, '').replace(/^<!--[^\n]*-->\n/m, '')
    .replace(/\n## How to rename\n[\s\S]*?(?=\n## )/, '\n').trim();
}
const TITLE_TOOL = {
  name: 'set_title',
  description: ("Rename this conversation: the title shown on its tab and in Agent Plus's conversation list. "
    + 'It returns whether the title was changed, and why not; do not call it again for the same title. '
    + 'It refuses a title wider than 32 or with a date, a percentage or a progress word. It also refuses to replace a title '
    + 'the user chose, and to rename again within a day of the last rename by this conversation or its supervisor.\n\n'
    + titleGuide()).trim(),
  input: { type: 'object', required: ['title'], additionalProperties: false, properties: {
    title: { type: 'string', description: "The new title, in the conversation's language: at most 32 wide, a CJK character counting 2 and any other 1." },
    asked: { type: 'boolean', description: 'True only when the user asked for this rename in the message they last typed, within the last 30 minutes. Only the width is then checked.' },
    suggest: { type: 'boolean', description: 'True to record the title as a suggestion for the user instead of renaming.' } } },
};
const RETITLE_DIR = 'retitle';
const RETITLE_MAX_CHARS = 500;
const RETITLE_WAIT_MS = 15000;
const RETITLE_CLAIMED_WAIT_MS = 10000;
const retitleWaits = () => {
  const n = Number(process.env.OPENCODE_AGENT_PLUS_RETITLE_WAIT_MS);
  return Number.isInteger(n) && n > 0 && n < RETITLE_WAIT_MS ? [n, n] : [RETITLE_WAIT_MS, RETITLE_CLAIMED_WAIT_MS];
};
const RETITLE_POLL_MS = 200;

async function retitle(sessionID, input, context) {
  if (!SESSION.test(String(sessionID || ''))) return `Not renamed: this conversation's id (${sessionID}) is not an OpenCode session id.`;
  const title = input && typeof input.title === 'string' ? input.title : '';
  if (!title.trim()) return 'Not renamed: the title is empty.';
  if (title.length > RETITLE_MAX_CHARS) return `Not renamed: the title is longer than ${RETITLE_MAX_CHARS} characters.`;
  const flags = { ...(input.asked === true ? { asked: true } : {}), ...(input.suggest === true ? { suggest: true } : {}) };
  const dir = path.join(plansDir(), RETITLE_DIR);
  const key = `${Date.now().toString(16)}${Math.random().toString(36).slice(2, 10)}`.replace(/[^0-9a-z]/g, '').slice(0, 40);
  const request = path.join(dir, `${key}.json`), answer = path.join(dir, `${key}.result.json`);
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(`${request}.${process.pid}.tmp`, JSON.stringify({ format: 1, key, agent: 'OpenCode', sessionId: sessionID, title, at: Date.now(), via: 'tool', ...flags }), { mode: 0o600 });
    fs.renameSync(`${request}.${process.pid}.tmp`, request);
  } catch (e) {
    try { fs.unlinkSync(`${request}.${process.pid}.tmp`); } catch (_) { /* never written */ }
    return `Not renamed: the request could not be written (${String(e && e.message || e)}).`;
  }
  const signal = context && context.abort && typeof context.abort.aborted === 'boolean' ? context.abort : null;
  const read = () => {
    let r = null;
    try { r = JSON.parse(fs.readFileSync(answer, 'utf8')); } catch (_) { return null; }
    try { fs.unlinkSync(answer); } catch (_) { /* gone */ }
    return r && typeof r === 'object' ? r : {};
  };
  const said = (r) => {
    log('retitle', { sessionID, outcome: r.outcome, reason: r.reason });
    if (r.outcome === 'done') return `Renamed: the conversation is now titled ${JSON.stringify(String(r.title || ''))}.`;
    if (r.outcome === 'suggested') {
      return `Not renamed: ${JSON.stringify(String(r.title || ''))} is kept as a suggestion. Put it to the user in your reply with the `
        + 'reason. If they agree, call set_title again with asked true.';
    }
    /* As retitle.py says it: a suggestion that was not recorded is "Not noted". */
    const not = flags.suggest && !flags.asked ? 'Not noted' : 'Not renamed';
    return `${not}: ${String(r.reason || r.outcome || 'no reason was given')}.`;
  };
  const [wait, claimedWait] = retitleWaits();
  const until = async (ms) => {
    const end = Date.now() + ms;
    while (Date.now() < end && !(signal && signal.aborted)) {
      const r = read();
      if (r) return r;
      await sleepMs(RETITLE_POLL_MS);
    }
    return null;
  };
  const first = await until(wait);
  if (first) return said(first);
  let untaken = false;
  try { fs.renameSync(request, path.join(dir, `${key}.withdrawn`)); untaken = true; fs.unlinkSync(path.join(dir, `${key}.withdrawn`)); } catch (_) { /* taken, or gone */ }
  if (untaken) {
    log('retitle', { sessionID, outcome: 'untaken' });
    return `Not renamed: no VS Code window took the request within ${Math.round(wait / 1000)} seconds.`;
  }
  const late = await until(claimedWait);
  if (late) return said(late);
  log('retitle', { sessionID, outcome: 'unclear' });
  return `Unclear whether it was renamed: a VS Code window took the request but gave no answer within ${Math.round((wait + claimedWait) / 1000)} seconds.`;
}

/* list_conversations and message_conversation: Agent Plus's messages between conversations (its docs/protocol.md,
   "Messages between conversations"). message-tool.py has the shared messaging.py write the request, naming this
   session as the sender, and prints what came of it. The tools are in the set while Agent Plus has made its messages
   folder on this machine, which it does once a window of it takes such requests. message_conversation's description
   is the shared messages skill, ../skills/messages/SKILL.md beside the plugin, as set_title's is the retitle skill. */
function messagesGuide() {
  let text = '';
  try { text = fs.readFileSync(path.join(__dirname, '..', 'skills', 'messages', 'SKILL.md'), 'utf8'); } catch (_) { return ''; }
  return text.replace(/^---\n[\s\S]*?\n---\n/, '').replace(/^<!--[^\n]*-->\n/m, '').trim();
}
const LIST_TOOL = {
  name: 'list_conversations',
  description: 'List the other conversations on this machine that this conversation can message through Agent Plus, each with its key. It takes no arguments.',
  input: { type: 'object', additionalProperties: false, properties: {} },
};
const MESSAGE_TOOL = {
  name: 'message_conversation',
  description: ('Send a message to another conversation on this machine through Agent Plus. It returns whether the message got '
    + 'there; do not call it again for the same message.\n\n' + messagesGuide()).trim(),
  input: { type: 'object', required: ['to', 'text'], additionalProperties: false, properties: {
    to: { type: 'string', description: 'The key of the conversation, <source id>:<session id>, as list_conversations gives it.' },
    text: { type: 'string', description: 'The message, at most 19000 characters.' } } },
};
const MESSAGE_SCRIPT = 'message-tool.py';
/* messaging.request_message() waits up to 15 seconds for a window to take the request and 50 more for its answer. */
const MESSAGE_TIMEOUT_MS = 75000;
const agentPlusHome = () => process.env.AGENT_WORK_PLAN_HOME || path.join(os.homedir(), '.agent-work-plan');
const messagesOn = () => {
  try { return fs.statSync(path.join(agentPlusHome(), 'messages')).isDirectory() && !!hooksDir() && fs.existsSync(path.join(hooksDir(), MESSAGE_SCRIPT)); } catch (_) { return false; }
};

/* What list_conversations (`kind` 'list') or message_conversation ('send') returns: message-tool.py's words, or why it
   could not run. Stopping the turn stops the wait; a request a window has already taken still goes. */
async function messageTool(kind, sessionID, input, context) {
  const not = kind === 'send' ? 'Not sent' : 'Not listed';
  if (!SESSION.test(String(sessionID || ''))) return `${not}: this conversation's id (${sessionID}) is not an OpenCode session id.`;
  const asked = { kind, session: sessionID };
  if (kind === 'send') {
    asked.to = input && typeof input.to === 'string' ? input.to : '';
    asked.text = input && typeof input.text === 'string' ? input.text : '';
  }
  const signal = context && context.abort && typeof context.abort.aborted === 'boolean' ? context.abort : null;
  const r = await runScript(MESSAGE_SCRIPT, [], JSON.stringify(asked), { timeout: MESSAGE_TIMEOUT_MS, signal });
  if (r.missing === MISSING_PYTHON) return `${not}: messages need Python 3, which was not found on this machine.`;
  if (r.missing) return `${not}: the plugin's scripts folder is missing here.`;
  const text = String(r.stdout || '').trim();
  log('message', { sessionID, kind, code: r.code, killed: !!r.killed, text: text.slice(0, 300) });
  if (signal && signal.aborted) {
    return kind === 'send' ? 'The turn was stopped while the tool waited; a window that has the request already may still deliver the message.'
      : 'The turn was stopped while the tool waited.';
  }
  if (r.killed) {
    return kind === 'send' ? `Unclear whether it was sent: the tool did not finish within ${MESSAGE_TIMEOUT_MS / 1000} seconds. Do not send it again.`
      : `Not listed: the tool did not finish within ${MESSAGE_TIMEOUT_MS / 1000} seconds.`;
  }
  return text || `${not}: the message command failed (exit ${r.code}).`;
}

/*
 * A supervisor (Agent Plus's docs/protocol.md, "Supervisors in any agent"). Claude Code Plus keeps the supervisors'
 * table, stewards.json in its data folder, and an OpenCode conversation it lists there under its key
 * "opencode:<session id>" (or "opencode-plus:<session id>", written before the move to "opencode") looks after the
 * conversations on its list. The shared Python does the work: the four
 * request functions of supervising.py, peeking.peek() and steward.py's list, all from supervise-tool.py, given the
 * caller's key. A request goes to a VS Code window running Claude Code Plus, which asks this extension, through Agent
 * Plus, whether this conversation made that call (src/host/supervise.js in the extension).
 *
 * One OpenCode process serves every conversation of its window and sends the tools' descriptions with every request,
 * so the tools are registered for all of them while any one supervises, and a session that does not supervise gets a
 * refusal instead. The skill is the model's guide to the role; it is too long for a tool description, so it
 * comes with the supervisor's turns instead (skillNote()).
 */
/* This extension's source id at Agent Plus (Agent Plus's docs/protocol.md, "Source ids"): what the extension that
   started this process picked, in AGENT_PLUS_OPENCODE_ID, else what source-ids.json in the shared folder names, else
   the earlier id. Read on each call, as the shared Python reads it on each run. */
const OPENCODE_IDS = ['opencode', 'opencode-plus'];
function sourceId() {
  const given = process.env.AGENT_PLUS_OPENCODE_ID;
  if (OPENCODE_IDS.includes(given)) return given;
  try {
    const d = JSON.parse(fs.readFileSync(path.join(agentPlusHome(), 'source-ids.json'), 'utf8'));
    if (d && d.format === 1 && OPENCODE_IDS.includes(d.opencode)) return d.opencode;
  } catch (_) { /* none yet, or unreadable */ }
  return 'opencode-plus';
}
const supervisorKey = (sessionID) => `${sourceId()}:${sessionID}`;

/*
 * The extension installs hooks/claude_data.py beside this file for the shared Python scripts. claudeDataDir() follows
 * its rule for choosing Claude Code Plus's plugin data folder. Each call reads the three names (NAME, EARLIER_NAME and
 * MARK) from the file, just as each Python script run imports it again. Each call also checks which folder is in use
 * because Claude Code Plus can move it while OpenCode runs. Null when the file cannot be read.
 */
const CLAUDE_RULE = path.join(__dirname, 'hooks', 'claude_data.py');
function claudeDataDir() {
  let text;
  try { text = fs.readFileSync(CLAUDE_RULE, 'utf8'); } catch (_) { return null; }
  const named = (constant) => { const m = new RegExp(`^${constant} = "([^"/\\\\]+)"\r?$`, 'm').exec(text); return m ? m[1] : ''; };
  const [name, earlier, mark] = ['NAME', 'EARLIER_NAME', 'MARK'].map(named);
  if (!name || !earlier || !mark) return null;
  const data = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'plugins', 'data');
  let moved = false;
  try { moved = fs.statSync(path.join(data, name, mark)).isFile(); } catch (_) { /* not moved */ }
  return path.join(data, moved ? name : earlier);
}

function stewardTable() {
  const dir = claudeDataDir();
  if (!dir) return null;
  try { return JSON.parse(fs.readFileSync(path.join(dir, 'stewards.json'), 'utf8')); } catch (_) { return null; }
}

/* The sessions among `ids` that the table names as supervisors (steward_table.is_steward). steward.py reads the
   table again and decides the rest. */
function supervisorsAmong(ids, table = stewardTable()) {
  const stewards = table && typeof table.stewards === 'object' && table.stewards ? table.stewards : {};
  const out = new Set();
  for (const id of ids) {
    if (!SESSION.test(String(id || ''))) continue;
    /* The table names the session with either id until Claude Code Plus rewrites the table's keys; the key with sourceId()
       wins. */
    const key = [supervisorKey(id), ...OPENCODE_IDS.map((x) => `${x}:${id}`)].find((k) => Object.prototype.hasOwnProperty.call(stewards, k));
    const e = key ? stewards[key] : null;
    if (!e || typeof e !== 'object') continue;
    const since = typeof e.newSince === 'number' && Number.isFinite(e.newSince) && e.newSince > 0;
    if ((Array.isArray(e.manages) && e.manages.length) || e.all === true || since) out.add(id);
  }
  return out;
}
const supervises = (sessionID) => supervisorsAmong([sessionID]).has(sessionID);

const SUPERVISE_SCRIPT = 'supervise-tool.py';
/* supervising.py waits up to 15 seconds for a window to take a request and then 50 more for a relay's answer, 35 for
   a model change's and 25 for the others'. */
const SUPERVISE_TIMEOUT_MS = { relay: 75000, manage: 50000, 'take-lead': 50000, 'hand-over': 50000, model: 60000 };
const NOT_SUPERVISOR = 'Not done: this conversation is not a supervisor now. To make it one, the user picks it as the '
  + 'supervisor in Claude Code Plus\'s Supervisor panel and ticks conversations for it.';
const KEY_PARAM = { type: 'string', description: 'The conversation\'s key, <source id>:<session id>, or a Claude Code session id, exactly as supervise_list gives it.' };
const SUPERVISE_TOOLS = [
  {
    name: 'supervise_list', kind: 'list',
    description: 'List the conversations you look after as a supervisor, with whether you lead or observe each one and its current state. It takes no arguments and changes nothing.',
    input: { type: 'object', additionalProperties: false, properties: {} },
    fields: [],
  },
  {
    name: 'supervise_peek', kind: 'peek',
    description: "Read one conversation you look after: its title, state, model, open plan rows and latest reply. Set said to true to read the user's latest messages there instead.",
    input: { type: 'object', required: ['key'], additionalProperties: false, properties: {
      key: KEY_PARAM,
      said: { type: 'boolean' } } },
    fields: ['key', 'said'],
  },
  {
    name: 'supervise_relay', kind: 'relay',
    description: "Pass the user's words on to a conversation you lead, where they arrive as the user's own message; with action rename, rename it instead. The result says whether it was done; do not call the tool again for the same message.",
    input: { type: 'object', required: ['to', 'text'], additionalProperties: false, properties: {
      to: KEY_PARAM,
      text: { type: 'string', description: 'The words to pass on; for action rename, the new title.' },
      action: { type: 'string', enum: ['send', 'rename'], description: "'send' (the default) or 'rename'." },
      asked: { type: 'boolean', description: 'With action rename: true only when the user asked for this rename.' } } },
    fields: ['to', 'text', 'action', 'asked'],
  },
  {
    name: 'supervise_manage', kind: 'manage',
    description: 'Change your own list when the user asks you to: take or drop a conversation, or turn All or New conversations on or off.',
    input: { type: 'object', required: ['op'], additionalProperties: false, properties: {
      op: { type: 'string', enum: ['take', 'drop', 'all', 'new'] },
      key: { type: 'string', description: "For take and drop: the conversation's key, session id or exact title." },
      value: { type: 'string', enum: ['on', 'off'], description: 'For all and new.' } } },
    fields: ['op', 'key', 'value'],
  },
  {
    name: 'supervise_take_lead', kind: 'take-lead',
    description: 'Take over a conversation another supervisor leads. Call it with ask true first to get the question for the user, then again without ask once the user has said yes.',
    input: { type: 'object', required: ['key'], additionalProperties: false, properties: {
      key: KEY_PARAM,
      ask: { type: 'boolean' } } },
    fields: ['key', 'ask'],
  },
  {
    name: 'supervise_hand_over', kind: 'hand-over',
    description: 'When a notice asks you to hand over a conversation you lead, pass its lead to the new supervisor with a short note for the conversation.',
    input: { type: 'object', required: ['key', 'text'], additionalProperties: false, properties: {
      key: KEY_PARAM,
      text: { type: 'string', description: 'A short note sent to the conversation before it moves to the other supervisor.' } } },
    fields: ['key', 'text'],
  },
  {
    name: 'supervise_model', kind: 'model',
    description: "Change the model, the effort or both that a conversation you lead uses from its next message, only when the user asked for that model or effort. Take the model id from the \"It can switch to:\" line that supervise_peek shows; when it shows none, use the <provider>/<model> id the user gave. Leave model or effort empty to keep it.",
    input: { type: 'object', required: ['key'], additionalProperties: false, properties: {
      key: KEY_PARAM,
      model: { type: 'string', description: 'The model id, such as <provider>/<model>; empty keeps the model.' },
      effort: { type: 'string', description: 'The effort; empty keeps it, or uses the new model\'s default when it does not take the current one.' } } },
    fields: ['key', 'model', 'effort'],
  },
];

/* Only the parameters given in the call go to supervise-tool.py; it fills in the defaults of the others. */
async function superviseTool(tool, sessionID, input, context) {
  if (!SESSION.test(String(sessionID || ''))) return `Not done: this conversation's id (${sessionID}) is not an OpenCode session id.`;
  if (!supervises(sessionID)) return NOT_SUPERVISOR;
  const asked = { kind: tool.kind, session: sessionID };
  const given = input && typeof input === 'object' ? input : {};
  for (const name of tool.fields) if (given[name] !== undefined && given[name] !== null) asked[name] = given[name];
  const signal = context && context.abort && typeof context.abort.aborted === 'boolean' ? context.abort : null;
  const timeout = SUPERVISE_TIMEOUT_MS[tool.kind] || PYTHON_TIMEOUT_MS;
  const r = await runScript(SUPERVISE_SCRIPT, [plansDir()], JSON.stringify(asked), { timeout, signal });
  if (r.missing === MISSING_PYTHON) return 'Not done: the supervisor tools need Python 3, which was not found on this machine.';
  if (r.missing) return "Not done: the plugin's scripts folder is missing here.";
  const text = String(r.stdout || '').trim();
  log('supervise', { sessionID, tool: tool.name, code: r.code, killed: !!r.killed, text: text.slice(0, 300) });
  /* supervise_list and supervise_peek write no request. */
  const reads = tool.kind === 'list' || tool.kind === 'peek';
  if (signal && signal.aborted) {
    return reads ? 'The turn was stopped while the tool waited.'
      : 'The turn was stopped while the tool waited; a window that already took the request may still carry it out.';
  }
  if (r.killed) {
    return reads ? `Not done: the tool did not finish within ${Math.round(timeout / 1000)} seconds.`
      : `Unclear whether it was done: the tool did not finish within ${Math.round(timeout / 1000)} seconds. Do not call it again for the same thing.`;
  }
  return text || `Not done: the supervisor command failed (exit ${r.code}).`;
}

/* The supervisor skill, ../skills/supervisor/SKILL.md beside the plugin, without its frontmatter and source line, and
   its version as steward.py names it. Read again only when the file's size or modification time has changed. */
let skillKept = null;
function supervisorSkill() {
  const file = path.join(__dirname, '..', 'skills', 'supervisor', 'SKILL.md');
  let st;
  try { st = fs.statSync(file); } catch (_) { return null; }
  const key = `${st.size}:${st.mtimeMs}`;
  if (skillKept && skillKept.key === key) return skillKept.skill;
  let bytes;
  try { bytes = fs.readFileSync(file); } catch (_) { return null; }
  const text = bytes.toString('utf8').replace(/^---\n[\s\S]*?\n---\n/, '').replace(/^<!--[^\n]*-->\n/m, '').trim();
  const skill = text ? { text, version: crypto.createHash('sha1').update(bytes).digest('hex').slice(0, 8) } : null;
  skillKept = { key, skill };
  return skill;
}
const skillToldPath = (sessionID) => path.join(plansDir(), 'stewards-told', `${sessionID}.supervisor.json`);

/*
 * Skill search. The conversation's skill list (plan_common.read_skills) is built from ctx.skill.list(), keeping the
 * skills OpenCode lists to the model whose SKILL.md is on disk; one at a skill:// address has no file and is left out.
 * OpenCode lists each of them with its whole description, so the list always fits, and with auto tell-skill-search.py
 * never gives its note. The list is the instance's: OpenCode drops the skills a session's permissions refuse only from
 * what it sends that session, which a plugin cannot see.
 */
const SKILLS_SUFFIX = '.skills';
const SKILL_SEARCH = 'skill-search';
const SKILLS_WHY = 'OpenCode lists every skill with its whole description';
const SKILL_SEARCH_VALUES = ['auto', 'on', 'off'];
const skillsPath = (sessionID) => path.join(plansDir(), `${sessionID}${SKILLS_SUFFIX}`);

function skillEntries(all) {
  const out = [];
  for (const s of Array.isArray(all) ? all : []) {
    if (!s || typeof s !== 'object' || s.autoinvoke === false) continue;
    const name = typeof s.name === 'string' ? s.name.trim() : '';
    const id = typeof s.id === 'string' && s.id ? s.id : name;
    const file = typeof s.path === 'string' ? s.path : '';
    if (!name || id === SKILL_SEARCH || typeof s.description !== 'string' || !s.description.trim()) continue;
    if (!path.isAbsolute(file) || path.basename(file) !== 'SKILL.md') continue;
    try { if (!fs.statSync(file).isFile()) continue; } catch (_) { continue; }
    out.push(id === name ? { name, path: file } : { name, path: file, invoke: id });
  }
  return out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

function readSkills(sessionID) {
  try {
    const v = JSON.parse(fs.readFileSync(skillsPath(sessionID), 'utf8'));
    return v && typeof v === 'object' ? v : null;
  } catch (_) { return null; }
}

/* Writes the skill list of `sessionID` unless it already says the same; true when it wrote. */
function writeSkills(sessionID, skills) {
  const body = { format: 1, agent: 'opencode', fits: true, why: SKILLS_WHY, skills };
  const was = readSkills(sessionID);
  if (was && JSON.stringify({ format: was.format, agent: was.agent, fits: was.fits, why: was.why, skills: was.skills }) === JSON.stringify(body)) return false;
  const file = skillsPath(sessionID);
  const tmp = `${file}.${process.pid}.tmp`;
  const record = { format: 1, agent: 'opencode', writtenAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'), fits: true, why: SKILLS_WHY, skills };
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(tmp, JSON.stringify(record, null, 2) + '\n', { mode: 0o600 });
    fs.renameSync(tmp, file);
    return true;
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch (_) { /* never written */ }
    log('skills', { sessionID, error: String((e && e.message) || e) });
    return false;
  }
}

/* Whether skill search can be on for `sessionID`, as tell-skill-search.py decides: config.json's skillSearch is on,
   or it is auto (an unknown value counts as auto) and the skill list does not fit. */
function skillSearchOn(given, sessionID) {
  const value = SKILL_SEARCH_VALUES.includes(given.skillSearch) ? given.skillSearch : 'auto';
  if (value !== 'auto') return value === 'on';
  const listed = sessionID ? readSkills(sessionID) : null;
  return !!listed && listed.fits === false;
}

let searchKept = null;
function searchSkill() {
  const file = path.join(__dirname, '..', 'skills', SKILL_SEARCH, 'SKILL.md');
  let st;
  try { st = fs.statSync(file); } catch (_) { return null; }
  const key = `${st.size}:${st.mtimeMs}`;
  if (searchKept && searchKept.key === key) return searchKept.skill;
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch (_) { return null; }
  const front = /^---\n([\s\S]*?)\n---\n/.exec(text);
  const described = front && /^description:[ \t]*(.+)$/m.exec(front[1]);
  const content = text.slice(front ? front[0].length : 0).replace(/^<!--[^\n]*-->\n/m, '').trim();
  const skill = described && content ? { id: SKILL_SEARCH, name: SKILL_SEARCH, description: described[1].trim(), content, path: file } : null;
  searchKept = { key, skill };
  return skill;
}

/* The supervisor skill for this turn of supervisor `sessionID`, or '' when it has had this version since its last
   compaction. */
function skillNote(sessionID) {
  const skill = supervisorSkill();
  if (!skill) return '';
  let compacted = '';
  try { compacted = fs.readFileSync(path.join(plansDir(), `${sessionID}.compacted`), 'utf8').trim(); } catch (_) { /* none yet */ }
  const file = skillToldPath(sessionID);
  let told = null;
  try { told = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { told = null; }
  if (told && told.skill === skill.version && (told.compacted || '') === compacted) return '';
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    fs.writeFileSync(tmp, JSON.stringify({ skill: skill.version, compacted }), { mode: 0o600 });
    fs.renameSync(tmp, file);
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch (_) { /* never written */ }
    log('told', { sessionID, error: String((e && e.message) || e) });
  }
  return `You are a supervisor: follow the supervisor skill below (version ${skill.version}).\n\n${skill.text}`;
}

const usable = (s) => !!s && typeof s === 'object' && typeof s.sourceId === 'string' && !!s.sourceId && typeof s.sessionId === 'string' && !!s.sessionId;
const titleOf = (t) => (typeof t === 'string' ? t.replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE) : '');

/*
 * { watched, lead } from the conversation's steward file, read as the extension's readLead() reads it: whether any
 * supervisor looks after it, and its lead { sourceId, sessionId, title, open } or null. A file of an earlier release,
 * without `lead`, names its first supervisor.
 */
function leadOf(sessionID) {
  let s;
  try { s = JSON.parse(fs.readFileSync(stewardPath(sessionID), 'utf8')); } catch (_) { return { watched: false, lead: null }; }
  if (!s || s.format !== 1) return { watched: false, lead: null };
  const lead = (e, title = e.title) => ({ sourceId: e.sourceId, sessionId: e.sessionId, title: titleOf(title), open: e.open !== false });
  if ('lead' in s) return { watched: true, lead: usable(s.lead) ? lead(s.lead) : null };
  const first = Array.isArray(s.stewards) ? s.stewards.find(usable) : null;
  const found = first ? lead(first) : usable(s) ? lead(s, '') : null;
  return { watched: !!found, lead: found };
}

const hasSteward = (sessionID) => !!leadOf(sessionID).lead;

const toldPath = (sessionID) => path.join(plansDir(), 'stewards-told', `${sessionID}.json`);

/*
 * What the conversation is told this turn about its lead supervisor, as steward.py managed_note() tells a Claude Code
 * conversation: the whole note on the first turn, when the lead changed and after a compaction, otherwise one line; a
 * line once when the lead changed; NO_LEAD when supervisors observe it and none leads it. '' when none looks after it.
 * The lead named is kept in stewards-told/<session id>.json.
 */
function managedNote(sessionID) {
  const { watched, lead } = leadOf(sessionID);
  if (!watched) return '';
  const file = toldPath(sessionID);
  let told = {}, first = false;
  try {
    const got = JSON.parse(fs.readFileSync(file, 'utf8'));
    told = got && typeof got === 'object' ? got : {};
  } catch (_) { first = true; }
  let compacted = '';
  try { compacted = fs.readFileSync(path.join(plansDir(), `${sessionID}.compacted`), 'utf8').trim(); } catch (_) { /* none yet */ }
  const id = lead ? lead.sessionId : '';
  const title = lead ? lead.title || lead.sessionId : '';
  const changed = !first && told.lead !== id;
  const lines = [];
  if (changed && id && told.lead) lines.push(`Your lead supervisor is now "${title}" (was "${told.title || told.lead}").`);
  if (!lead) lines.push(NO_LEAD);
  else lines.push(first || changed || (told.compacted || '') !== compacted ? watchedText(lead) : stillLed(lead));
  const record = { lead: id, title, compacted };
  if (JSON.stringify(record) !== JSON.stringify({ lead: told.lead, title: told.title, compacted: told.compacted })) {
    const tmp = `${file}.${process.pid}.tmp`;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
      fs.writeFileSync(tmp, JSON.stringify(record), { mode: 0o600 });
      fs.renameSync(tmp, file);
    } catch (e) {
      try { fs.unlinkSync(tmp); } catch (_) { /* never written */ }
      log('told', { sessionID, error: String((e && e.message) || e) });
    }
  }
  return lines.join('\n');
}

function handedSaid(r, leave = LEAVE_IT) {
  const reason = r && typeof r.reason === 'string' && r.reason ? r.reason : '';
  const outcome = r && typeof r.outcome === 'string' ? r.outcome : '';
  if (outcome === 'submitted') {
    const who = r && typeof r.steward === 'string' && r.steward ? ` ${nameOf({ sessionId: r.steward, title: titleOf(r.title) })}` : '';
    return `Handed off to your lead supervisor${who}, marked as not from the user. Tell the user so in one sentence and leave the `
      + 'rest to the supervisor.';
  }
  if (outcome === 'uncertain') return `Unclear whether the supervisor was told: ${reason || 'no outcome came in time'}.`;
  if (outcome === 'drafted') return `Not done: it was put into the supervisor's message input, and not sent.${leave}`;
  return `Not done: ${reason || outcome || 'no reason was given'}.${leave}`;
}

const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));

/* Hands `input.text` to the lead supervisor through the extension, and says what came of it. Never retries. */
async function handoff(sessionID, input, context) {
  const kind = input && input.kind === 'user' ? 'user' : '';
  const leave = kind ? ASK_USER : LEAVE_IT;
  if (!SESSION.test(String(sessionID || '')) || !hasSteward(sessionID)) return NO_STEWARD + leave;
  const text = input && typeof input.text === 'string' ? input.text.trim() : '';
  if (!text) return "Not done: the text was empty. Give the user's words, where the message should go and why, or what the user has to do.";
  const key = `${process.pid.toString(36)}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`.replace(/[^0-9a-z]/g, '');
  const base = path.join(plansDir(), `${sessionID}.handoff-${key}`);
  const request = `${base}.json`, result = `${base}.result.json`;
  try {
    fs.writeFileSync(`${base}.tmp`, JSON.stringify({ format: 1, text, at: Date.now(), ...(kind ? { kind } : {}) }), { mode: 0o600 });
    fs.renameSync(`${base}.tmp`, request);
  } catch (e) {
    try { fs.unlinkSync(`${base}.tmp`); } catch (_) { /* never written */ }
    return `Not done: the handoff could not be written (${String(e && e.message || e)}).${leave}`;
  }
  const signal = context && context.abort && typeof context.abort.aborted === 'boolean' ? context.abort : null;
  const wait = handoffWait();
  const end = Date.now() + wait;
  while (Date.now() < end && !(signal && signal.aborted)) {
    let r = null;
    try { r = JSON.parse(fs.readFileSync(result, 'utf8')); } catch (_) { /* not yet */ }
    if (r) {
      try { fs.unlinkSync(result); } catch (_) { /* gone */ }
      log('handoff', { sessionID, outcome: r.outcome, reason: r.reason, steward: r.steward });
      return handedSaid(r, leave);
    }
    await sleepMs(HANDOFF_POLL_MS);
  }
  let untaken = false;
  try { fs.unlinkSync(request); untaken = true; } catch (_) { /* taken */ }
  log('handoff', { sessionID, outcome: untaken ? 'untaken' : 'unanswered', aborted: !!(signal && signal.aborted) });
  if (signal && signal.aborted && untaken) return 'Not done: the turn was stopped before a window took the handoff.';
  if (untaken) return `Not done: no VS Code window took the handoff within ${wait / 1000} seconds.${leave}`;
  return 'Unclear whether the supervisor was told: a window took the handoff, but no result came back in time.';
}

function str(v) { return v == null ? '' : String(v); }
/* --name=value, so that a value starting with a dash is never read as an option. */
function opts(a, names) {
  return names.filter((n) => a[n] != null).map((n) => `--${n.replace(/_/g, '-')}=${str(a[n])}`);
}

/* What a plan tool call returns to the model: plan-row.py's own words, or why it could not run. */
async function runTool(tool, sessionID, input) {
  if (!SESSION.test(String(sessionID || ''))) return `This conversation's id (${sessionID}) is not an OpenCode session id, so it has no work plan.`;
  const args = [planPath(sessionID), ...tool.argv(input && typeof input === 'object' ? input : {})];
  const r = await runScript('plan-row.py', args, '');
  if (r.missing) return r.missing;
  if (r.killed) return `The work plan command did not finish within ${PYTHON_TIMEOUT_MS / 1000} seconds, so the change may not have been made. Run it again.`;
  const text = (r.code === 0 ? r.stdout : (r.stderr || r.stdout)).trim();
  log('tool', { tool: tool.name, code: r.code, text: text.slice(0, 300) });
  return text || (r.code === 0 ? 'Done.' : `The work plan command failed (exit ${r.code}).`);
}

/* What the plugin remembers about each session between events, for the MAX_SESSIONS it saw most recently. */
function sessions() {
  const map = new Map();
  return {
    ids: () => [...map.keys()],
    get(id) {
      let s = map.get(id);
      if (s) { map.delete(id); } else { s = { turnId: '', turnFirst: '', turnAt: 0, turnOpen: false, resume: '', resumeNotes: '', nudgedTurn: '', model: null, usage: null }; }
      map.set(id, s);
      while (map.size > MAX_SESSIONS) map.delete(map.keys().next().value);
      return s;
    },
    peek: (id) => map.get(id),
  };
}

/* Adds the text kept in each user message's metadata back to its content. Requests are built afresh each time, so
 * this never doubles. Returns how many messages had such text. */
function attach(messages) {
  let n = 0;
  for (const m of Array.isArray(messages) ? messages : []) {
    const kept = m && m.role === 'user' && m.metadata && m.metadata[META_KEY];
    if (typeof kept === 'string' && kept && Array.isArray(m.content)) { m.content.push({ type: 'text', text: kept }); n++; }
  }
  return n;
}

function readPlanText(sessionID) {
  try { return fs.readFileSync(planPath(sessionID), 'utf8'); } catch (_) { return ''; }
}

/* An ISO time; `up` rounds up to the second, because the shared scripts compare times in whole seconds against a turn
 * start in fractions of one, and a call made in the turn's first second would otherwise fall before it. */
function stamp(ms, up) {
  const t = up ? Math.ceil(ms / 1000) * 1000 : ms;
  return new Date(Number.isFinite(t) ? t : Date.now()).toISOString();
}

function clip(value) {
  let text;
  try { text = JSON.stringify(value === undefined ? {} : value); } catch (_) { text = '{}'; }
  if (text.length <= INPUT_CHARS) return value === undefined ? {} : value;
  const command = value && typeof value === 'object' && typeof value.command === 'string' ? value.command.slice(0, INPUT_CHARS) : undefined;
  return command ? { command } : { cut: text.slice(0, INPUT_CHARS) };
}

/*
 * The turn record nudge-work-plan.py reads in place of a transcript (its shape is described in plan_agent.py):
 * the user's own messages in the session's context, the tool calls and reply texts of the turn, oldest first, and the
 * last usage. The turn began with message `turn.first`, or at `turn.at` when the context no longer has it; a message
 * the user types during the turn does not move its start. Without either, every call and reply is written. Returns
 * { lines, reply }, `reply` being the last reply text in the context.
 */
function turnRecord(messages, sessionID, s, turn = {}) {
  const plan = planPath(sessionID);
  const given = Array.isArray(messages) ? messages : (messages && (messages.items || messages.data)) || [];
  const list = (Array.isArray(given) ? given : []).slice()
    .sort((a, b) => ((a && a.time && a.time.created) || 0) - ((b && b.time && b.time.created) || 0));
  const first = turn.first ? list.find((m) => m && m.type === 'user' && m.id === turn.first) : null;
  const since = (first && first.time && first.time.created) || turn.at || 0;
  const lines = [];
  let reply = '';
  for (const m of list) {
    if (!m || typeof m !== 'object') continue;
    const at = (m.time && m.time.created) || 0;
    if (m.type === 'user') {
      lines.push({ type: 'user_message', timestamp: stamp(at, false), text: str(m.text) });
    } else if (m.type === 'assistant' && Array.isArray(m.content)) {
      let text = '';
      for (const p of m.content) {
        if (!p || typeof p !== 'object') continue;
        if (p.type === 'tool') {
          if (((p.time && p.time.created) || at) < since) continue;
          const input = p.state && p.state.input;
          const row = { type: 'tool_call', timestamp: stamp((p.time && p.time.created) || at, true), name: str(p.name), input: clip(input) };
          if (TOOL_NAMES.includes(row.name)) row.plan = plan;
          lines.push(row);
        } else if (p.type === 'text' && p.text) {
          text += p.text;
        }
      }
      if (text) {
        if (at >= since) lines.push({ type: 'assistant_text', timestamp: stamp((m.time && (m.time.completed || m.time.created)) || at, true), text });
        reply = text;
      }
    }
  }
  if (s && s.usage) lines.push({ type: 'usage', timestamp: stamp(s.usage.at, true), tokens: s.usage.tokens, ...(s.usage.window ? { window: s.usage.window } : {}) });
  return { lines: lines.map((l) => JSON.stringify(l)), reply };
}

async function withRecord(lines, fn) {
  let dir = '';
  try {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opencode-agent-plus-plan-'));
    const file = path.join(dir, 'turn.jsonl');
    fs.writeFileSync(file, lines.join('\n') + (lines.length ? '\n' : ''));
    return await fn(file);
  } finally {
    if (dir) { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) { /* left for the OS */ } }
  }
}

/* A turn record of the last usage alone, for the notes that read the context's size. */
const usageLines = (s) => (s && s.usage ? [JSON.stringify({ type: 'usage', timestamp: stamp(s.usage.at, true), tokens: s.usage.tokens, ...(s.usage.window ? { window: s.usage.window } : {}) })] : []);

const usageFields = (s) => (s && s.usage ? { context_tokens: s.usage.tokens, ...(s.usage.window ? { context_window: s.usage.window } : {}) } : {});

async function setup(ctx) {
  if (!ctx || !ctx.session || typeof ctx.session.hook !== 'function') {
    /* OpenCode 1.19 also calls setup() with a partial context before server(). */
    return undefined;
  }
  log('setup', { version: ctx.app && ctx.app.version, directory: ctx.location && ctx.location.directory, hooks: hooksDir(), plans: plansDir() });
  const state = sessions();
  const registrations = [];
  const windows = new Map();
  const nudgeMode = () => (['note', 'resume', 'off'].includes(process.env.OPENCODE_AGENT_PLUS_PLAN_NUDGE) ? process.env.OPENCODE_AGENT_PLUS_PLAN_NUDGE : 'note');

  /* The plan tools are there only while plans are on, set_summary and set_status only while the brief is on too;
     set_title always is. steward_handoff is in the set only while some session seen here has a steward file, so that
     its description is sent only while a session can use it, the two message tools only while Agent Plus takes
     messages on this machine (messagesOn), and the supervise_* tools only while some session seen here supervises,
     plans on or off. A change applies to the requests made after it and registers the whole set again. */
  let tools = null;
  let toolsSet = '';
  let toolsBusy = Promise.resolve();
  const syncTools = (snap = null) => {
    toolsBusy = toolsBusy.then(async () => {
      const now = snap || snapshotNow();
      const quiet = now.quiet;
      const on = now.on && !quiet;
      const brief = on && now.brief;
      const watched = on && state.ids().some(hasSteward);
      const messages = !quiet && messagesOn();
      const supervising = !quiet && now.installed && supervisorsAmong(state.ids(), now.table).size > 0;
      const want = quiet ? '' : [on && 'plan', brief && 'brief', watched && 'steward', 'title', messages && 'messages', supervising && 'supervise']
        .filter(Boolean).join('+');
      const canAdd = !!ctx.tool && typeof ctx.tool.transform === 'function';
      if (want === toolsSet || (want && !canAdd && !tools)) return;
      if (tools) {
        const t = tools;
        tools = null;
        toolsSet = '';
        await t.dispose();
      }
      if (want && canAdd) {
        tools = await ctx.tool.transform((editor) => {
          for (const t of on ? TOOLS.filter((x) => brief || !BRIEF_TOOLS.includes(x.name)) : []) {
            editor.add({ name: t.name, description: t.description, input: t.input, options: { codemode: false },
              execute: async (input, context) => ({ content: await runTool(t, context && context.sessionID, input) }) });
          }
          editor.add({ name: TITLE_TOOL.name, description: TITLE_TOOL.description, input: TITLE_TOOL.input, options: { codemode: false },
            execute: async (input, context) => ({ content: await retitle(context && context.sessionID, input, context) }) });
          if (watched) {
            editor.add({ name: STEWARD_TOOL.name, description: STEWARD_TOOL.description, input: STEWARD_TOOL.input, options: { codemode: false },
              execute: async (input, context) => ({ content: await handoff(context && context.sessionID, input, context) }) });
          }
          if (messages) {
            editor.add({ name: LIST_TOOL.name, description: LIST_TOOL.description, input: LIST_TOOL.input, options: { codemode: false },
              execute: async (input, context) => ({ content: await messageTool('list', context && context.sessionID, input, context) }) });
            editor.add({ name: MESSAGE_TOOL.name, description: MESSAGE_TOOL.description, input: MESSAGE_TOOL.input, options: { codemode: false },
              execute: async (input, context) => ({ content: await messageTool('send', context && context.sessionID, input, context) }) });
          }
          for (const t of supervising ? SUPERVISE_TOOLS : []) {
            editor.add({ name: t.name, description: t.description, input: t.input, options: { codemode: false },
              execute: async (input, context) => ({ content: await superviseTool(t, context && context.sessionID, input, context) }) });
          }
        });
        toolsSet = want;
      }
      log('tools', { registered: !!tools, plan: !!tools && on, brief: !!tools && brief, steward: !!tools && watched, messages: !!tools && messages,
        supervise: !!tools && supervising, quiet });
    }).catch((e) => log('tools-error', { error: String(e && e.message || e) }));
    return toolsBusy;
  };
  await syncTools();

  /* OpenCode 1 has no ctx.skill.transform and gets no skill-search skill. Adding or removing the skill affects only the
     requests OpenCode makes afterwards. */
  let searchReg = null;
  let searchBusy = Promise.resolve();
  const syncSearch = (snap = null) => {
    searchBusy = searchBusy.then(async () => {
      const now = snap || snapshotNow();
      const want = !now.quiet && now.installed && now.given.skillSearch === 'on';
      const canAdd = !!ctx.skill && typeof ctx.skill.transform === 'function';
      if (want === !!searchReg || (want && !canAdd)) return;
      if (searchReg) {
        const r = searchReg;
        searchReg = null;
        await r.dispose();
        log('skill-search', { registered: false });
        return;
      }
      const skill = searchSkill();
      if (!skill) { log('skill-search', { registered: false, missing: true }); return; }
      searchReg = await ctx.skill.transform((editor) => { editor.add({ ...skill }); });
      log('skill-search', { registered: !!searchReg });
    }).catch((e) => log('skill-search-error', { error: String(e && e.message || e) }));
    return searchBusy;
  };
  await syncSearch();

  /* Writes the skill list of `sessionID` from OpenCode's. */
  async function recordSkills(sessionID) {
    if (!ctx.skill || typeof ctx.skill.list !== 'function') return;
    let all;
    try { all = await ctx.skill.list(); } catch (e) { log('skills', { sessionID, error: String(e && e.message || e) }); return; }
    const skills = skillEntries(all);
    if (writeSkills(sessionID, skills)) log('skills', { sessionID, count: skills.length });
  }

  registrations.push(await ctx.session.hook('prompt', async (ev) => {
    const sessionID = ev && ev.sessionID;
    if (!SESSION.test(String(sessionID || ''))) return;
    const s = state.get(sessionID);
    const snap = snapshotNow();
    await syncTools(snap);
    await syncSearch(snap);
    const said = ev.prompt && typeof ev.prompt.text === 'string' ? ev.prompt.text : '';
    s.turnId = String(ev.messageID || `${sessionID}-${Date.now()}`);
    if (!s.turnOpen) { s.turnOpen = true; s.turnFirst = s.turnId; s.turnAt = Date.now(); }
    const pending = s.resume;
    const notesAfter = s.resumeNotes;
    s.resume = '';
    s.resumeNotes = '';
    if (snap.quiet) {
      log('prompt', { sessionID, turnId: s.turnId, chars: 0, quiet: true });
      return;
    }
    const on = snap.on;
    if (snap.installed) await recordSkills(sessionID);
    const supervisor = snap.installed && supervisorsAmong([sessionID], snap.table).has(sessionID);
    const scripts = [...(on ? ['inject-work-plan.py'] : []), ...notesOn(snap, { sessionID }), ...(supervisor ? [STEWARD_SCRIPT] : [])];
    /* Nothing on: no Python at all. */
    if (!scripts.length) {
      if (notesAfter) ev.metadata = { ...(ev.metadata || {}), [META_KEY]: wrap(notesAfter) };
      log('prompt', { sessionID, turnId: s.turnId, chars: notesAfter.length, resumed: !!pending, plan: on });
      return;
    }
    const texts = await withRecord(usageLines(s), (file) => hookTexts(scripts, {
      hook_event_name: 'UserPromptSubmit', session_id: sessionID, turn_id: s.turnId, prompt: said,
      cwd: (ctx.location && ctx.location.directory) || '', transcript_path: file, in_panel: true, ...usageFields(s) },
    supervisor ? supervisorKey(sessionID) : ''));
    const watched = on ? managedNote(sessionID) : '';
    const skill = supervisor ? skillNote(sessionID) : '';
    const all = [on ? pending : '', notesAfter, ...scripts.map((n) => texts[n]), watched, skill].filter(Boolean).join('\n\n');
    if (all) ev.metadata = { ...(ev.metadata || {}), [META_KEY]: wrap(all) };
    log('prompt', { sessionID, turnId: s.turnId, chars: all.length, resumed: !!pending, plan: on, steward: !!watched, watchedText: watched,
      supervisor, supervisorText: supervisor ? texts[STEWARD_SCRIPT] || '' : undefined, skill: skill ? skill.length : undefined });
  }));

  registrations.push(await ctx.session.hook('context', (ev) => {
    if (ev && ev.model && SESSION.test(String(ev.sessionID || ''))) {
      const s = state.peek(ev.sessionID);
      if (s) s.model = ev.model;
    }
    const kept = attach(ev && ev.messages);
    if (process.env.OPENCODE_AGENT_PLUS_PLAN_LOG) {
      const tools = (ev && ev.tools) || {};
      const shell = tools.shell && tools.shell.input && tools.shell.input.properties;
      const watched = ((ev && ev.messages) || []).filter((m) => m && m.role === 'user' && Array.isArray(m.content)
        && m.content.some((c) => c && typeof c.text === 'string' && c.text.includes(WATCHED_MARK))).length;
      log('context', { sessionID: ev && ev.sessionID, messages: ((ev && ev.messages) || []).length, kept, watched,
        tools: Object.keys(tools), shellInput: shell ? Object.keys(shell) : null });
    }
  }));

  registrations.push(await ctx.session.hook('compaction', (ev) => {
    const kept = attach(ev && ev.messages);
    log('compaction-request', { sessionID: ev && ev.sessionID, messages: ((ev && ev.messages) || []).length, kept });
    if (!ev || !SESSION.test(String(ev.sessionID || '')) || !Array.isArray(ev.system) || !enabled()) return;
    const text = readPlanText(ev.sessionID).trim();
    if (!text) return;
    const shown = text.length > PLAN_IN_SUMMARY_CHARS ? `${text.slice(0, PLAN_IN_SUMMARY_CHARS)}\n... (cut; the file has the rest)` : text;
    ev.system.push({ type: 'text', text: `This conversation keeps a work plan, one row per task, in ${planPath(ev.sessionID)}. `
      + 'Keep that path in the summary with the rows that are still open, and say that work resumes by reading that file. '
      + `The file as it is now:\n${shown}` });
    log('compaction', { sessionID: ev.sessionID, chars: shown.length });
  }));

  async function windowOf(model) {
    if (!model || !ctx.model || typeof ctx.model.list !== 'function') return 0;
    const key = `${model.providerID}/${model.id}`;
    if (windows.has(key)) return windows.get(key);
    let size = 0;
    try {
      const found = (await ctx.model.list()).find((m) => m && m.providerID === model.providerID && (m.id === model.id || m.modelID === model.id));
      size = (found && found.limit && found.limit.context) || 0;
    } catch (_) { /* unknown */ }
    windows.set(key, size);
    return size;
  }

  async function onCompacted(sessionID) {
    if (unloaded()) return;
    const s = state.get(sessionID);
    const scripts = ['resume-work-plan.py', ...notesOn(undefined, { compacted: true })];
    const texts = await withRecord(usageLines(s), (file) => hookTexts(scripts, { hook_event_name: 'SessionStart', source: 'compact',
      session_id: sessionID, transcript_path: file, in_panel: true }));
    s.resume = texts['resume-work-plan.py'] || '';
    s.resumeNotes = NOTES.map((n) => texts[n] || '').filter(Boolean).join('\n\n');
    log('compacted', { sessionID, chars: s.resume.length + s.resumeNotes.length });
  }

  async function onUsage(sessionID, tokens) {
    if (!tokens || typeof tokens !== 'object') return;
    const cache = tokens.cache || {};
    const used = [tokens.input, cache.read, cache.write].reduce((n, v) => n + (Number.isFinite(v) ? v : 0), 0);
    const s = state.peek(sessionID);
    if (!s) return;
    s.usage = { tokens: used, at: Date.now(), window: await windowOf(s.model) };
  }

  async function onTurnEnd(sessionID) {
    const s = state.peek(sessionID);
    /* Taken now: a message sent while the context is read below starts the next turn. */
    const turn = s ? { first: s.turnFirst, at: s.turnAt } : {};
    if (s) s.turnOpen = false;
    /* Only a turn this instance injected, and only once: the reminder's own message starts no turn, and a compaction's
     * execution ends with no new prompt. */
    if (!s || !s.turnId || s.nudgedTurn === s.turnId || nudgeMode() === 'off' || !enabled()) return;
    s.nudgedTurn = s.turnId;
    let messages = [];
    try { messages = await ctx.session.context({ sessionID }); } catch (e) { log('context-error', { error: String(e && e.message || e) }); }
    const { lines, reply } = turnRecord(messages, sessionID, s, turn);
    const text = await withRecord(lines, (file) => hookText('nudge-work-plan.py', {
      hook_event_name: 'Stop', session_id: sessionID, turn_id: s.turnId, transcript_path: file,
      last_assistant_message: reply, stop_hook_active: false, ...usageFields(s) }));
    log('turn-end', { sessionID, turnId: s.turnId, records: lines.length, chars: text.length });
    if (!text) return;
    await ctx.session.synthetic({ sessionID, text: wrap(text), description: 'Work plan reminder',
      metadata: { [META_KEY]: 'reminder' }, resume: nudgeMode() === 'resume' });
  }

  const controller = new AbortController();
  void (async () => {
    try {
      for await (const event of ctx.event.subscribe({ types: EVENTS, signal: controller.signal })) {
        const sessionID = event && event.data && event.data.sessionID;
        if (!SESSION.test(String(sessionID || ''))) continue;
        try {
          if (event.type === 'session.compaction.ended') await onCompacted(sessionID);
          else if (event.type === 'session.usage.updated') await onUsage(sessionID, event.data.tokens);
          else if (event.type === 'session.execution.succeeded') await onTurnEnd(sessionID);
        } catch (e) {
          log('event-error', { type: event.type, error: String(e && e.message || e) });
        }
      }
    } catch (e) {
      if (!controller.signal.aborted) log('events-error', { error: String(e && e.message || e) });
    }
  })();

  return async () => {
    controller.abort();
    for (const r of registrations.splice(0)) { try { await r.dispose(); } catch (_) { /* already gone */ } }
    if (tools) { const t = tools; tools = null; try { await t.dispose(); } catch (_) { /* already gone */ } }
    if (searchReg) { const r = searchReg; searchReg = null; try { await r.dispose(); } catch (_) { /* already gone */ } }
  };
}

/* OpenCode 1: no work plan. One line in its log says why. */
async function server(input) {
  const message = 'The work plan needs OpenCode 2; this plugin does nothing on OpenCode 1.';
  try {
    const app = input && input.client && input.client.app;
    if (app && typeof app.log === 'function') await app.log({ body: { service: ID, level: 'info', message } });
    else process.stderr.write(`[${ID}] ${message}\n`);
  } catch (_) { /* not logged */ }
  log('v1', { message });
  return {};
}

module.exports = { id: ID, setup, server };

// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Activation registers the commands, the chat editor, this extension's conversation source for Agent Plus, and the
 * listeners. The agent (OpenCode, through src/host/backend.js and src/opencode/) starts when the first conversation
 * needs it, and a conversation's history is read when its tab opens. In Restricted Mode not even that: start() waits until the
 * workspace is trusted (src/host/trust-gate.js).
 *
 *   src/host/chat-editor.js       a chat tab is the custom editor opencodeAgentPlus.chat of opencodeagentplus-session:/<session id>
 *   src/host/chat-group.js        the editor group a conversation opens in
 *   src/host/session-manager.js   the conversations open in this window, one window each (src/host/locks.js)
 *   src/host/provider-config.js   the settings OpenCode starts with, the Bedrock API key
 *   src/host/models.js            the models OpenCode offers, and the picker
 *   src/host/agentplus-source.js  the conversations as a source of Agent Plus
 *   src/host/work-plan.js         copies the work plan plugin for OpenCode, finds Python for it, writes its settings
 *   src/host/file-search.js       the workspace files the chat page's @ list offers
 *   src/host/selection.js         the editor selection the chat page can send along
 *   src/host/plan-bar.js          the plan bar above each chat page's input box, from Agent Plus's summary
 *   src/host/window-states.js     every window's open conversations, for Agent Plus's listAllConversations()
 *   src/host/reply-file.js        each conversation's latest reply beside its plan, for a steward to read
 *   src/host/model-file.js        each conversation's model beside its plan, for a supervisor to read
 *   src/host/set-model.js         a conversation's model changed at a supervisor's request (Agent Plus setModel)
 *   src/host/steward.js           which stewards look after each conversation, and the handoffs to them
 *   src/host/supervisor-marks.js  which conversations are supervisors, for the crown on their tabs and in Agent Plus
 *   src/host/unwatched.js         notices to a conversation's lead when a plan row waits on something outside it
 *   src/host/temporary.js         Agent Plus's temporary conversations: which tabs get an hourglass, and deleting them
 *   src/host/rewind.js            rewinding a conversation to before one of the user's messages (OpenCode 2)
 *   src/host/reply-images.js      reads the local image files a reply shows
 *   src/host/conversation-links.js   links to the conversations a reply names
 *   src/host/trust-gate.js        what the commands, the chat tabs and the view do before the workspace is trusted
 *   src/host/opencode-download.js    downloading OpenCode when none is found
 *   src/host/provider-login.js    OpenCode's sign-in wizard in a terminal, and the restart that follows it
 *   src/host/mentions.js          the @ references that editor commands put in a message box
 *   src/host/fix-actions.js       Fix with OpenCode Agent Plus among the editor's quick fixes
 *   src/host/auto-edit.js         the Edit automatically permission mode of each conversation
 *   src/host/detached.js          commands a conversation started that left OpenCode and are still running (Linux)
 *   src/host/agent-map.js         the chat tab's agent map: what a conversation started that still runs
 *   src/host/agent-stop.js        the agent map's Stop button for those processes (Linux)
 *   src/host/messages.js          whether a conversation open here made the request to message another one
 *   src/host/unsent.js            messages a window kept when it closed, sent once the conversation opens again
 *   src/host/update-notice.js     telling the window that a later version of the extension is installed
 *
 * OPENCODE_AGENT_PLUS_TEST_BACKEND, an absolute path to a module shaped like src/opencode/index.js, stands in for OpenCode in
 * the window tests; OPENCODE_AGENT_PLUS_TEST_CONTROL makes activate() return a few internals for them.
 */
const vscode = require('vscode');
const os = require('os');
const path = require('path');
const brand = require('./src/brand');
const paths = require('./src/paths');
const { createLocks, windowToken } = require('./src/host/locks');
const { createSessionManager } = require('./src/host/session-manager');
const { createUnsent } = require('./src/host/unsent');
const { chatColumn } = require('./src/host/chat-group');
const { createBackend } = require('./src/host/backend');
const { createModels, visibleModels } = require('./src/host/models');
const { withModelChoice } = require('./src/host/model-choice');
const { createProviderConfig } = require('./src/host/provider-config');
const { historyFor } = require('./src/host/history');
const { ChatEditorProvider } = require('./src/host/chat-editor');
const { createInterrupted } = require('./src/host/interrupted');
const { logoFiles, tabIcons } = require('./src/host/logo');
const marks = require('./src/shared/title-marks');
const envelope = require('./src/shared/envelope');
const ap = require('./src/host/agentplus-source');
const ownId = require('./src/host/source-id');
const temporary = require('./src/host/temporary');
const { createWorkPlan } = require('./src/host/work-plan');
const switchRecord = require('./src/shared/switch-record');
const { createFileSearch } = require('./src/host/file-search');
const { createSelectionTracker } = require('./src/host/selection');
const { createPlanBar } = require('./src/host/plan-bar');
const { createPlanAsks, dotOf } = require('./src/host/plan-asks');
const { createWindowStates } = require('./src/host/window-states');
const { createReplyFiles } = require('./src/host/reply-file');
const { createModelFiles } = require('./src/host/model-file');
const { createSetModel, languageOf } = require('./src/host/set-model');
const { createStewards } = require('./src/host/steward');
const { createSupervisorMarks } = require('./src/host/supervisor-marks');
const { createUnwatched } = require('./src/host/unwatched');
const { createRetitles } = require('./src/host/retitle');
const { createMessageChecks } = require('./src/host/messages');
const { createSuperviseChecks } = require('./src/host/supervise');
const { createTitleRecords, cleanTitle } = require('./src/host/title-record');
const workplan = require('./src/workplan');
const rewinding = require('./src/host/rewind');
const { loadImage } = require('./src/host/reply-images');
const { createConversationLinks } = require('./src/host/conversation-links');
const hookSettings = require('./src/shared/hook-settings');
const tokenMode = require('./src/shared/token-mode');
const { createTrustGate } = require('./src/host/trust-gate');
const { createOpenCodeDownload } = require('./src/host/opencode-download');
const { createProviderLogin, loginOutcome } = require('./src/host/provider-login');
const noticeTime = require('./src/shared/notice-time');
const updateNotice = require('./src/host/update-notice');
/* src/opencode/ is loaded only once OpenCode is needed (Restricted Mode loads none of it). */
const loginLaunch = (o) => require('./src/opencode/login').loginLaunch(o);
const mentions = require('./src/host/mentions');
const { registerFixActions, COMMAND: FIX_COMMAND } = require('./src/host/fix-actions');
const autoEditing = require('./src/host/auto-edit');
const detaching = require('./src/host/detached');
const agentStop = require('./src/host/agent-stop');
const loadTabs = require('./src/shared/load-tabs');
const fs = require('fs');
const childProcess = require('child_process');
const { createSessionIndex } = require('./src/opencode/session-index');
const { createElsewhere } = require('./src/opencode/elsewhere');
const { createSessionSource } = require('./src/host/session-source');
const { createGitInfo } = require('./src/host/git-info');
const windowEntries = require('./src/shared/window-entries');
const { writeAtomic } = require('./src/shared/files');
/* Display names of OpenCode's provider ids, for the Account & usage section. */
const PROVIDER_NAMES = Object.freeze({ 'amazon-bedrock': 'Amazon Bedrock', anthropic: 'Anthropic', openai: 'OpenAI', opencode: 'OpenCode', google: 'Google',
  openrouter: 'OpenRouter', 'github-copilot': 'GitHub Copilot', xai: 'xAI', mistral: 'Mistral', deepseek: 'DeepSeek' });
const COMMANDS = require('./package.json').contributes.commands.map((c) => c.command);

const CONTEXT_AGENT_PLUS = `${brand.prefix}.agentPlus`;
/* package.json shows the Rename entries when this is true: the OpenCode found can rename conversations (2.x). */
const CONTEXT_RENAME = `${brand.prefix}.canRename`;
const ZONE_KEY = `${brand.prefix}.timeZone`;
const CONTEXT_FORK = `${brand.prefix}.canFork`;
/* True while the Claude Code panel was in front after this extension's chat tab, so that Cmd+Esc and Alt+K in an
   editor go to that panel and not here (package.json keybindings). */
const CONTEXT_OTHER_CHAT = `${brand.prefix}.otherChatLast`;
const OTHER_CHAT = /claudeVSCodePanel/;
/* Whether the chat pages chime. The footer's button sets it, and it stays on until muted, as in Claude Code Plus. */
const SOUND_KEY = `${brand.prefix}.sound`;
/* The window entry's pageAt is rounded down to this. */
const PAGE_AT_STEP_MS = 30000;
/* The newest conversations a reply can link to on OpenCode 2, as many as listSessions() gives by default. */
const LINK_ROWS = 200;
/* The name of this window in the locks it takes (src/host/locks.js windowToken). */
const WINDOW_KEY = `${brand.prefix}.window`;
const REWIND = 'Rewind';
const TAKE_OVER = 'Take over here';
const TAKE_ANYWAY = 'Take over anyway';
const BUSY_TEXT = 'This conversation is open in another VS Code window, which may have lost its connection. '
  + 'Take it over to continue here. The other window stops any running turn and closes the conversation.';
const FORCE_TEXT = 'The other window did not release the conversation within 10 seconds. Take it over anyway? '
  + 'If that window is still running, both windows may change the conversation at the same time.';
let running = null;
/* Conversations whose tabs are closing for a takeover. The user did not close them, so Recently closed leaves them
   out. */
const quietClose = new Set();

function activate(context) {
  const channel = vscode.window.createOutputChannel(brand.displayName, { log: true });
  const log = (line) => channel.info(String(line));
  context.subscriptions.push(channel);
  const gate = createTrustGate({ vscode, viewType: ap.VIEW_TYPE, commands: COMMANDS, log });
  context.subscriptions.push(gate);
  /* The window tests' handle; its other members come with start(). */
  const api = process.env.OPENCODE_AGENT_PLUS_TEST_CONTROL ? { test: { restricted: () => !gate.started, waitingTabs: () => gate.waiting() } } : undefined;
  gate.whenTrusted(() => {
    const test = start(context, log, gate, channel);
    if (api && test) Object.assign(api.test, test);
  });
  return api;
}

function start(context, log, gate, channel) {
  const subs = context.subscriptions;

  /* The source id is picked first: the source registers under it, and OpenCode gets it in its environment. */
  const picked = ownId.decide(vscode.extensions, { log });
  log(picked.waitsOn.length ? `source id ${picked.id}: waits for ${picked.waitsOn.join(', ')} to read the new id` : `source id ${picked.id}`);

  /* Edited files are saved before a message goes and before a request is allowed (opencodeAgentPlus.autosave):
     OpenCode reads and writes the files on disk, not what the editor holds. */
  const saveEdited = () => {
    if (vscode.workspace.getConfiguration(brand.prefix).get('autosave') === false) return Promise.resolve();
    return Promise.resolve().then(() => vscode.workspace.saveAll(false)).catch((e) => log(`saving edited files failed: ${(e && e.message) || e}`));
  };

  const folder = () => {
    const f = vscode.workspace.workspaceFolders;
    return f && f.length && f[0].uri.scheme === 'file' ? f[0].uri.fsPath : os.homedir();
  };
  /* What this window told the user, for the window tests. */
  const told = [];
  const tell = (text) => {
    told.push(String(text));
    if (told.length > 50) told.shift();
    Promise.resolve(noticeTime.info(vscode, text)).catch(() => {});
  };
  /* The same with buttons; resolves with the one chosen, or undefined. */
  const ask = (text, ...buttons) => {
    told.push(String(text));
    if (told.length > 50) told.shift();
    return Promise.resolve(noticeTime.info(vscode, text, ...buttons)).catch(() => undefined);
  };
  if (context.globalStorageUri) {
    const running = String(require('./package.json').version);
    const reload = 'Reload Window';
    subs.push(updateNotice.create({
      file: updateNotice.listFile(context.extensionPath, context.globalStorageUri.fsPath), id: `${brand.publisher}.${brand.packageName}`, running,
      offer: (version) => ask(`${brand.displayName} ${version} is installed. Reload the window once to start it; until then this window runs ${running}.`, reload)
        .then((pick) => (pick === reload ? vscode.commands.executeCommand('workbench.action.reloadWindow') : undefined))
        .catch((e) => log(`reloading for ${version}: ${(e && e.message) || e}`)),
      log,
    }));
  }
  /* OpenCode's own errors (not installed, not found where the settings say) already say what to do. */
  const fail = (what, e) => {
    const own = e && (e.name === 'OpenCodeError' || e.code === 'notFound' || e.code === 'configuredNotFound');
    const text = own ? e.message : `${what}: ${(e && e.message) || e}`;
    log(text);
    Promise.resolve(noticeTime.error(vscode, text)).catch(() => {});
  };
  const named = () => String(vscode.workspace.getConfiguration(brand.prefix).get('model') || '').trim();

  /* Copies the plugin and its scripts where OpenCode loads them, before anything can start OpenCode. */
  /* Whether Agent Plus keeps OpenCode's part on this machine (its switch record), read again when the record changes. */
  let yielded = !switchRecord.isLegacy('opencode');
  if (yielded) log('Agent Plus keeps OpenCode\'s work plan, messages and supervisor requests on this machine; this extension leaves them to it');
  const plan = createWorkPlan({ vscode, extensionPath: context.extensionPath, storage: context.globalStorageUri.fsPath, memo: context.workspaceState, tell, log,
    yielded: () => yielded });
  subs.push(plan);
  plan.start().catch((e) => log(`work plan: ${(e && e.message) || e}`));

  let backend = null;
  const settings = createProviderConfig({ vscode, secrets: context.secrets, restart: (o) => backend.restart(plan.launch(o)), log });
  subs.push(settings);
  /* After a download the backend finds OpenCode on its next start; refound() then reads again what this window could
     not learn without it: whether Rename works, the version and the list. */
  const fetcher = createOpenCodeDownload({ vscode, ask, tell, log, done: (r) => refound(r) });
  backend = createBackend({ options: () => ({ ...plan.launch(settings.options()), root: paths.root(), log }), onError: (e) => { fetcher.offer(e); } });
  /* backend.canRename() is known once the conversation list or a conversation has started OpenCode; the Rename
     context key is set then. */
  let renameKnown = false;
  const noteRename = () => {
    noteFork();
    if (renameKnown) return;
    renameKnown = true;
    Promise.resolve().then(() => vscode.commands.executeCommand('setContext', CONTEXT_RENAME, backend.canRename())).catch(() => { renameKnown = false; });
  };
  /* backend.canFork() stays false until OpenCode has started and said what it offers, so each call asks again until it
     is true. */
  let forkKnown = false;
  function noteFork() {
    if (forkKnown || !backend.canFork()) return;
    forkKnown = true;
    Promise.resolve(vscode.commands.executeCommand('setContext', CONTEXT_FORK, true)).catch(() => { forkKnown = false; });
  }
  /* The version is known once a conversation has started OpenCode in this window. OpenCode 1 keeps no work plan, and
     plan.checkVersion() tells the user so once. */
  let versionKnown = false;
  const noteVersion = () => {
    noteRename();
    if (versionKnown) return;
    versionKnown = true;
    Promise.resolve().then(() => backend.detect()).then((found) => plan.checkVersion(found.version), () => { versionKnown = false; });
  };
  /* Set once the session list's source exists (sessionSource below). */
  let sessionListChanged = () => {};
  async function refound(r) {
    renameKnown = false;
    versionKnown = false;
    let found = null;
    try { found = await backend.detect(); } catch (e) { log(`looking for OpenCode after the download: ${(e && e.message) || e}`); }
    noteRename();
    nudge();
    sessionListChanged();
    if (found && path.resolve(found.path) !== path.resolve(r.path)) {
      tell(`The downloaded OpenCode is in ${r.path}, but the one at ${found.path} is still used because it is found first.`);
    } else {
      tell(`OpenCode${found && found.version ? ` ${found.version.text}` : ''} is ready for new conversations.`);
    }
  }
  const models = createModels({ vscode, listModels: () => backend.listModels(), defaultModel: () => backend.defaultModel() });
  const locks = createLocks({ dir: path.join(paths.root(), 'locks'), window: windowToken(context.workspaceState, WINDOW_KEY), log });
  subs.push(locks);
  /* `made` keeps a session this window has just created until its chat tab opens it. `folders` keeps the folder of each
     listed or forked session, so that opening it starts it there. */
  const made = new Map();
  const folders = new Map();

  let toldAuth = 0;
  const onAuth = (ev) => {
    if (!ev || ev.type !== 'turnEnd' || !ev.error || ev.error.kind !== 'auth' || Date.now() - toldAuth < 60000) return;
    toldAuth = Date.now();
    backend.bedrockStatus().then((status) => {
      if (status && status.state === 'authFailed') return settings.show(settings.describe({ status, models: [] }));
      return undefined;
    }).catch(() => {});
  };

  const replies = createReplyFiles({ dir: () => workplan.planDir(), log });
  /* Set once the session manager exists: changes a conversation's model for a supervisor. */
  let modelChanges = null;
  const modelFiles = createModelFiles({ dir: () => workplan.planDir(), models: (current) => models.shown(current),
    told: (id, change, rec) => { if (modelChanges) modelChanges.told(id, change, rec); }, log });
  /* The plugin's message_conversation calls, for Agent Plus's madeRequest(). */
  const messageChecks = createMessageChecks({ isOpen: (id) => !!manager && manager.has(id), log });
  subs.push(messageChecks);
  const superviseChecks = createSuperviseChecks({ isOpen: (id) => !!manager && manager.has(id), log });
  subs.push(superviseChecks);
  const temps = temporary.createTemporary({ sourceId: ap.ID, log });
  subs.push(temps);
  const crowns = createSupervisorMarks({ log });
  subs.push(crowns);
  crowns.check();
  const plainTitle = (title) => marks.withoutMarks(title);
  const autoEdit = autoEditing.createAutoEdit({ memo: context.workspaceState });
  const interrupted = createInterrupted({ store: () => path.join(context.globalStorageUri.fsPath, 'interrupted-turns'), log });
  const unsent = createUnsent({ store: () => path.join(context.globalStorageUri.fsPath, 'unsent-messages'), log });
  unsent.prune();
  let manager = null;
  manager = createSessionManager({
    locks,
    keepInterrupted: (id) => interrupted.save(id),
    keepUnsent: (id, items) => unsent.save(id, items),
    makeConversation: async ({ id }) => {
      const inner = made.get(id) || await backend.session(id, folders.has(id) ? { cwd: folders.get(id) } : {});
      made.delete(id);
      noteVersion();
      let events = [];
      try { events = await inner.history(); } catch (e) { log(`history of ${id}: ${(e && e.message) || e}`); }
      /* Loads the model list too: drawing a restored reply's context share needs the model's context window. */
      await models.list().catch(() => null);
      const conv = withModelChoice(inner, {
        needsChoice: !named() && !(Array.isArray(events) && events.length),
        choose: () => models.pick(),
        tell,
      });
      autoEditing.guard(conv, { enabled: () => autoEdit.get(id), folder: () => conv.cwd || (folders.get(id) || ''),
        answer: (requestId) => saveEdited().then(() => conv.respond(requestId, 'allowOnce')), log });
      conv.saved = historyFor(events);
      conv.on(onAuth);
      replies.track(id, conv, events);
      retitles.track(id, conv, events);
      messageChecks.track(id, conv);
      superviseChecks.track(id, conv);
      modelFiles.track(id, conv);
      return conv;
    },
    isLooking: (id) => {
      const p = manager.panelOf(id);
      return !!p && p.active && p.visible && vscode.window.state.focused;
    },
    log,
  });
  subs.push(manager);
  modelChanges = createSetModel({
    manager,
    models: () => models.list().then(() => models.shown()),
    files: modelFiles,
    keep: (id, choice) => backend.keepSupervisorChoice(id, choice),
    title: (id) => { const s = manager.snapshot(id); return s ? marks.withoutMarks(s.title) : ''; },
    notify: (text) => { Promise.resolve(noticeTime.info(vscode, text)).catch(() => {}); },
    language: () => languageOf(String(vscode.workspace.getConfiguration(brand.prefix).get('supervisorBadgeLanguage') || 'auto'), vscode.env.language),
    log,
  });

  /* Agent Plus feeds the plan bar on each chat page once this extension has registered with it. */
  const planBar = createPlanBar({
    on: () => vscode.workspace.getConfiguration(brand.prefix).get('planBar', true) !== false,
    run: (command, arg) => vscode.commands.executeCommand(command, arg),
    log,
  });
  subs.push(planBar, vscode.workspace.onDidChangeConfiguration((e) => { if (e.affectsConfiguration(`${brand.prefix}.planBar`)) planBar.settingChanged(); }));
  const planAsks = createPlanAsks({ dir: () => workplan.planDir() });

  /* The user's time zone, as the last chat page to load reported it. The plugin's time-zone hook reads it from
     client-time-zone.json in the plans folder. */
  const memo = context.globalState && typeof context.globalState.get === 'function' ? context.globalState : null;
  let timeZone = memo ? String(memo.get(ZONE_KEY, '') || '') : '';
  /* When a chat page in this window last sent anything. */
  let pageHeardAt = 0;
  noticeTime.setReaderZone(() => timeZone);
  const writeZone = (zone) => {
    if (!zone || vscode.workspace.isTrusted === false) return;
    try { if (hookSettings.writeClientZone(workplan.planDir(), zone)) log(`time zone written for the plugin: ${zone}`); } catch (e) { log(`writing the time zone failed: ${e.message}`); }
  };
  writeZone(timeZone);

  const chats = new Set();
  let soundOn = memo ? memo.get(SOUND_KEY, true) !== false : true;
  const sound = {
    on: () => soundOn,
    set(on) {
      soundOn = on === true;
      if (memo) Promise.resolve(memo.update(SOUND_KEY, soundOn)).catch(() => {});
      for (const c of chats) c.postSound();
    },
  };

  /* Focus view and the pinned prompt (opencodeAgentPlus.focusView, .pinPrompt) go to every chat page as they change. */
  const view = {
    focus: () => vscode.workspace.getConfiguration(brand.prefix).get('focusView', false) === true,
    pin: () => vscode.workspace.getConfiguration(brand.prefix).get('pinPrompt', true) !== false,
    setFocus: (on) => vscode.workspace.getConfiguration(brand.prefix).update('focusView', on === true, vscode.ConfigurationTarget.Global),
  };
  subs.push(vscode.workspace.onDidChangeConfiguration((e) => {
    if (e.affectsConfiguration(`${brand.prefix}.focusView`) || e.affectsConfiguration(`${brand.prefix}.pinPrompt`)) for (const c of chats) c.postView();
  }));

  const links = createConversationLinks({
    on: () => vscode.workspace.getConfiguration(brand.prefix).get('conversationLinks', true) !== false,
    active: () => chats.size > 0,
    own: () => linkRows(),
    openCore: (target) => vscode.commands.executeCommand('agentPlus.openConversation', target),
    openOwn: async (id, handOff) => {
      const p = manager.panelOf(id);
      if (p) { p.reveal(p.viewColumn); return true; }
      if (handOff && locks.holder(id) && !locks.ownWindow(id)) return false;
      return openSession(id);
    },
    log,
  });
  subs.push(links, vscode.workspace.onDidChangeConfiguration((e) => { if (e.affectsConfiguration(`${brand.prefix}.conversationLinks`)) links.settingChanged(); }));
  subs.push(vscode.workspace.onDidChangeConfiguration((e) => {
    if (e.affectsConfiguration(`${brand.prefix}.openCodeModels`)) for (const c of chats) c.postModels();
  }));

  /* For the badge on a supervisor's message: its language setting (opencodeAgentPlus.supervisorBadgeLanguage), and
     opening the supervisor's conversation. of() and onDidChange() give a conversation's supervisors, for drawing a
     message one of them sent; both work once createStewards() below has run. */
  let supervisorsOf = () => [];
  const supervisorsMoved = new Set();
  const supervisor = {
    badge: () => ({ mode: String(vscode.workspace.getConfiguration(brand.prefix).get('supervisorBadgeLanguage') || 'auto'), ui: vscode.env.language }),
    open: (sessionId, title, from, sourceId) => links.openSession(sessionId, { from, sourceId }),
    of: (id) => supervisorsOf(id),
    onDidChange: (fn) => { supervisorsMoved.add(fn); return { dispose: () => supervisorsMoved.delete(fn) }; },
  };
  subs.push(vscode.workspace.onDidChangeConfiguration((e) => {
    if (e.affectsConfiguration(`${brand.prefix}.supervisorBadgeLanguage`)) for (const c of chats) c.postSupervisorBadge();
    if (e.affectsConfiguration(`${brand.prefix}.foldedMessageLines`)) for (const c of chats) c.postFold();
  }));
  const foldLines = () => vscode.workspace.getConfiguration(brand.prefix).get('foldedMessageLines');
  const deliverHere = (id, text, extra) => {
    const e = manager.get(id);
    if (e) for (const c of chats) if (!c.disposed && c.conversation === e.conversation) c.delivered(text);
    manager.send(id, text, extra);
  };
  /* Sends the messages a closed window kept (src/host/unsent.js) in their order: the first starts a turn and the rest
     queue behind it, as they did in that window. */
  const resendUnsent = (id, items) => {
    log(`sending ${items.length} message(s) kept for ${id}`);
    for (const m of items) {
      try { deliverHere(id, m.text, m.extra); } catch (e) { log(`sending a queued message to ${id} failed: ${(e && e.message) || e}`); }
    }
  };

  /* Shared by the chat tabs. A tab lists files only while @ is being typed, and follows the selection only while it is
     open. */
  const files = createFileSearch({ vscode });
  const selection = createSelectionTracker({ vscode });
  subs.push(selection);

  function show(panel, entry) {
    const { ChatPanel } = require('./src/ui/chat-panel');
    const conv = entry.conversation;
    const infoOf = (name) => (name ? models.cached(name) || { id: name, providerId: name.includes('/') ? name.split('/')[0] : '', name, contextWindow: 0 } : undefined);
    const chat = new ChatPanel({
      panel,
      extensionUri: context.extensionUri,
      conversation: conv,
      listModels: () => models.list(),
      visibleModels: (list, current) => visibleModels(list, String(vscode.workspace.getConfiguration(brand.prefix).get('openCodeModels') || 'auto'), current),
      respond: (requestId, decision) => (decision === 'deny' ? conv.respond(requestId, decision) : saveEdited().then(() => conv.respond(requestId, decision))),
      beforeSend: saveEdited,
      history: conv.saved ? conv.saved.records : [],
      model: conv.model || infoOf(conv.modelName),
      modelInfo: (providerId, modelId) => models.cached(providerId ? `${providerId}/${modelId}` : modelId) || models.cached(modelId),
      findFiles: (vscode.workspace.workspaceFolders || []).some((f) => f.uri.scheme === 'file') ? (query) => files.search(query) : undefined,
      /* folderPaths is defined further down this function; a drop comes only once the page has loaded. */
      addFiles: (paths) => mentions.refsOfFiles(paths.map((p) => vscode.Uri.file(p).fsPath), { folders: folderPaths() }),
      selection,
      onPage: () => { pageHeardAt = Date.now(); },
      onTimeZone: (zone) => {
        if (zone === timeZone) return;
        timeZone = zone;
        if (memo) Promise.resolve(memo.update(ZONE_KEY, zone)).catch(() => {});
        writeZone(zone);
      },
      rewind: backend.canRewind() ? (target) => rewindTo(entry.id, chat, target) : undefined,
      info: () => infoRows(entry.id),
      sound,
      view,
      loadImage: (src) => loadImage(src),
      connectProvider: () => connectProvider(),
      composer: composerSettings,
      permissionMode: {
        get: () => autoEdit.get(entry.id),
        set: (on) => autoEdit.set(entry.id, on),
        /* runsUnasked is defined further down this function; a panel restored before that line runs reads false. */
        bypassed: () => { try { return runsUnasked(); } catch (_) { return false; } },
        onDidChange: (fn) => {
          const mine = autoEdit.onDidChange((id) => { if (id === entry.id) fn(); });
          const config = vscode.workspace.onDidChangeConfiguration((e) => { if (e.affectsConfiguration('opencodeAgentPlus.opencode')) fn(); });
          return { dispose: () => { mine.dispose(); config.dispose(); } };
        },
      },
      forkFrom: backend.canForkBefore() ? (target) => forkFromMessage(entry.id, target) : undefined,
      detached: detaching.supported() ? () => detachedOf(entry.id) : undefined,
      recheck: false,
      onDetached: (count) => { manager.setDetached(entry.id, count); scanner.noted(entry.id, count); },
      onHeld: (on) => manager.setHeld(entry.id, on),
      snapshot: () => { const s = manager.snapshot(entry.id); return s && planAsks.asks(s) ? { ...s, asks: true } : s; },
      stop: detaching.supported() ? (work) => stopWork(entry.id, work) : undefined,
      readRange: (file, from, to) => {
        const doc = (vscode.workspace.textDocuments || []).find((d) => d.uri.scheme === 'file' && d.uri.fsPath === file);
        return mentions.rangeText(file, from, to, { open: doc ? doc.getText() : null });
      },
      links,
      supervisor,
      foldLines,
      planBar: {
        summary: () => planBar.summaryOf(entry.id),
        onDidChange: (fn) => planBar.follow(entry.id, fn),
        open: (part, row) => planBar.open(entry.id, part, row),
        openConversation: (target) => planBar.openConversation(target),
      },
      log,
      vscode,
    });
    chats.add(chat);
    links.settingChanged();
    /* The chat tab in front is the one the editor's commands add to. */
    const noteFront = () => { if (panel.active) { frontId = entry.id; otherChatLast(false); } };
    noteFront();
    const offFront = panel.onDidChangeViewState(noteFront);
    const draft = drafts.get(entry.id);
    if (draft) { drafts.delete(entry.id); chat.compose({ draft }); }
    /* Another page of this conversation has the turns this window ran since it opened, which conv.saved lacks. */
    const twin = [...chats].find((c) => c !== chat && !c.disposed && c.conversation === conv);
    if (twin) chat.adopt(twin.state);
    else for (const ev of (conv.saved && conv.saved.events) || []) chat.dispatch(ev);
    /* Shows the model a turn runs on (turnStart.modelId) and, after the model's first call, the context window
       OpenCode has learned for it. */
    const follow = (name) => {
      const m = infoOf(name);
      const at = chat.state && chat.state.model;
      if (m && (!at || at.id !== m.id || (m.contextWindow && at.contextWindow !== m.contextWindow))) chat.dispatch({ type: 'ui.model', model: m });
    };
    const off = conv.on((ev) => {
      if (ev && ev.type === 'turnStart' && typeof ev.modelId === 'string' && ev.modelId) follow(ev.modelId);
      if (ev && ev.type === 'turnEnd') models.list().then(() => follow(conv.modelName), () => {});
    });
    panel.onDidDispose(() => { off(); offFront.dispose(); chats.delete(chat); links.settingChanged(); });
    return chat;
  }

  /* The message box settings that every chat page uses. */
  const cfg = () => vscode.workspace.getConfiguration(brand.prefix);
  const composerSettings = () => ({ ctrlEnter: cfg().get('useCtrlEnterToSend') === true, attachFile: cfg().get('attachOpenFile') !== false,
    attachSelection: cfg().get('attachSelection') !== false });
  subs.push(vscode.workspace.onDidChangeConfiguration((e) => {
    if (['useCtrlEnterToSend', 'attachOpenFile', 'attachSelection'].some((k) => e.affectsConfiguration(`${brand.prefix}.${k}`))) for (const c of chats) c.settingsChanged();
  }));

  /* The chat tab that was active last, and whether the Claude Code panel became active after it. */
  let frontId = '';
  let otherLast = null;
  function otherChatLast(on) {
    if (otherLast === on) return;
    otherLast = on;
    Promise.resolve(vscode.commands.executeCommand('setContext', CONTEXT_OTHER_CHAT, on)).catch(() => { otherLast = null; });
  }
  subs.push(vscode.window.tabGroups.onDidChangeTabs(() => {
    const t = activeTab();
    if (t && t.input instanceof vscode.TabInputWebview && OTHER_CHAT.test(String(t.input.viewType || ''))) otherChatLast(true);
  }));
  const frontChat = () => {
    const list = [...chats];
    return list.find((c) => c.conversation && c.conversation.id === frontId) || list[list.length - 1] || null;
  };
  /* Runs `fn` on the chat tab in front after bringing it forward and focusing it, or on a new conversation's tab when no
     chat tab is open. */
  async function toFrontChat(fn) {
    let chat = frontChat();
    if (!chat) {
      const id = await newConversationId();
      if (!id) return false;
      for (let i = 0; i < 150 && !chat; i++) {
        chat = [...chats].find((c) => c.conversation && c.conversation.id === id) || null;
        if (!chat) await new Promise((r) => setTimeout(r, 100));
      }
      if (!chat) return false;
    }
    chat.panel.reveal(chat.panel.viewColumn, false);
    fn(chat);
    return true;
  }
  const folderPaths = () => (vscode.workspace.workspaceFolders || []).filter((f) => f.uri.scheme === 'file').map((f) => f.uri.fsPath);
  const selectedIn = (file, editor) => (editor && editor.document && editor.document.uri.fsPath === file && editor.selection && !editor.selection.isEmpty ? mentions.linesOf(editor.selection) : {});
  /* The @ reference for a file, with the lines selected in `editor` when it shows that file. */
  const refOf = (file, editor) => mentions.refFor(file, { folders: folderPaths(), ...selectedIn(file, editor) });

  const drafts = new Map();

  /*
   * Agent Plus's prefill: brings conversation `id` to the front in this window, opening its tab as openSession() does.
   */
  async function prefill(id, text, deadline) {
    const chatOf = () => [...chats].find((c) => c.conversation && c.conversation.id === id) || null;
    let chat = chatOf();
    if (!chat) {
      const opened = await openSession(id).catch(() => false);
      if (!opened) return { outcome: 'notReceived', reason: 'the conversation could not be opened in this window' };
      while (!(chat = chatOf()) && Date.now() < deadline - 200) await new Promise((r) => setTimeout(r, 100));
      if (!chat) return { outcome: 'notReceived', reason: 'the tab opened, but its chat page was not ready in time' };
    }
    chat.panel.reveal(chat.panel.viewColumn, false);
    const ok = await chat.prefill(text, Math.max(0, deadline - Date.now()));
    if (ok === true) return { outcome: 'drafted' };
    if (ok === false) return { outcome: 'notReceived', reason: 'the chat page did not take the text' };
    return { outcome: 'uncertain', reason: 'the chat page did not answer within the deadline' };
  }

  /*
   * Puts a message from another conversation in the message box of `id`'s chat tab here, without sending it,
   * bringing the tab forward or taking the focus. A box that already holds text is left alone: the chat recognizes the
   * message's first line only at the top of the box.
   */
  async function draftMessage(id, text, deadline) {
    const chat = [...chats].find((c) => !c.disposed && c.conversation && c.conversation.id === id) || null;
    if (!chat) return { outcome: 'notReceived', reason: 'the conversation has no chat tab in this window' };
    const r = await chat.draftMessage(text, Math.max(0, deadline - Date.now()));
    if (r === 'drafted') return { outcome: 'drafted' };
    if (r === 'busy') return { outcome: 'notReceived', reason: 'its message box already has text in it' };
    if (r === null) return { outcome: 'uncertain', reason: 'the chat page did not answer within the deadline' };
    return { outcome: 'notReceived', reason: 'the chat page did not take the text' };
  }

  /*
   * Whether this window's conversations run tools without asking. They ask first only under this extension's rules
   * (opencodeAgentPlus.opencode.askPermissions, src/opencode/server.js asksFirst); Edit automatically still counts as
   * asking, since it allows only edits in the project folder and asks before commands. OpenCode's own policy is not
   * read here, and its built-in build agent runs tools unasked.
   */
  const runsUnasked = () => {
    const o = settings.options();
    return !require('./src/opencode/server').asksFirst({ permissions: o.permissions !== false, env: o.env });
  };

  /* Fork from here: OpenCode copies the history before the user message `target` into a new conversation, which opens
     in a tab of its own with that message in its box. */
  async function forkFromMessage(id, target) {
    const mid = rewinding.messageOf(target, target.messageId ? [] : await backend.userMessages(id));
    if (!mid) throw new Error('Cannot fork here: OpenCode\'s copy of the conversation does not have this message.');
    const f = await backend.forkBefore(id, mid);
    if (f.cwd) folders.set(f.id, f.cwd);
    if (target.text) drafts.set(f.id, target.text);
    log(`forked ${id} before ${mid} as ${f.id}`);
    return openSession(f.id);
  }

  /*
   * Rewinds conversation `id` to before the user message `target` points to (src/host/rewind.js): OpenCode puts the files
   * back and lists them, the user confirms, and the page is redrawn from the history OpenCode then returns. Cancelling puts the
   * files back as they were.
   */
  const rewindsRunning = new Set();
  async function rewindTo(id, chat, target) {
    const e = manager.get(id);
    if (!e || rewindsRunning.has(id)) return false;
    rewindsRunning.add(id);
    try {
      const mid = rewinding.messageOf(target, target.messageId ? [] : await backend.userMessages(id));
      if (!mid) throw new Error('OpenCode\'s copy of the conversation does not have this message, so nothing was rewound.');
      const staged = await backend.rewindStage(id, mid);
      log(`rewind of ${id} to before ${mid} staged: ${staged.files.length} files, tracked ${staged.tracked}`);
      const ask = rewinding.confirmation(staged);
      const pick = await Promise.resolve(vscode.window.showWarningMessage(ask.message, { modal: true, detail: ask.detail }, REWIND)).catch(() => undefined);
      if (pick !== REWIND) {
        await backend.rewindClear(id);
        log(`rewind of ${id} cancelled; files restored`);
        return false;
      }
      await backend.rewindCommit(id);
      const events = await e.conversation.reload();
      chat.rewindView(target.itemId, historyFor(events).events, target.text);
      log(`rewound ${id} to before ${mid}`);
      return true;
    } finally {
      rewindsRunning.delete(id);
    }
  }

  async function infoRows(id) {
    const e = manager.get(id);
    const info = backend.info();
    let db = '';
    try { db = (await backend.dataPaths()).db || 'not named by OpenCode'; } catch (err) { db = `unknown: ${(err && err.message) || err}`; }
    const version = info && info.version ? info.version.text || `${info.version.major}.${info.version.minor}.${info.version.patch}` : '';
    return [
      { label: 'Session', value: id },
      { label: 'Folder', value: e ? e.cwd : '' },
      { label: 'OpenCode', value: info ? `${version || 'version unknown'}, acp process ${info.pid}` : 'not running in this window' },
      { label: 'Session database', value: db },
      { label: 'Token mode', value: tokenMode.labelOf(tokenMode.modeNow(vscode)) || '' },
    ];
  }

  /* Connect a Model Provider. OpenCode is restarted only when no turn in this window is running, since a restart would
     end the turn. */
  /* Restarting OpenCode stops the background commands and subagents that run in it, but not a detached command. */
  /* A message held in the page's box is not in OpenCode, so a restart does not wait for it. */
  const asking = (s) => s.activity === 'waiting' && !(s.waitingFor && s.waitingFor.kind === 'heldMessage');
  const idleHere = () => manager.list().every((s) => s.activity !== 'working' && !asking(s) && !(s.background && s.background.length));
  const whenIdle = () => new Promise((resolve) => {
    if (idleHere()) { resolve(); return; }
    const d = manager.onDidChange(() => { if (idleHere()) { d.dispose(); resolve(); } });
  });
  let loginProgram = '';
  const logins = { opened: 0, refreshed: 0 };
  const login = createProviderLogin({
    vscode,
    launch: async () => {
      const found = await backend.detect();
      const info = backend.info();
      return loginLaunch({ found: loginProgram ? { ...found, path: loginProgram } : found, env: plan.launch(settings.options()).env, authMethods: info && info.authMethods });
    },
    done: async () => {
      const before = await models.list().catch(() => []);
      const credsBefore = await (credsAtStart || Promise.resolve(null));
      credsAtStart = null;
      if (!idleHere()) {
        tell('OpenCode will restart for the new provider when the turns running in this window have ended.');
        await whenIdle();
      }
      await backend.restart(plan.launch(settings.options()));
      let list = [];
      try { list = await backend.refreshModels(); } catch (e) { log(`listing the models after the sign-in failed: ${(e && e.message) || e}`); }
      await models.list().catch(() => null);
      for (const c of chats) c.reloadModels();
      logins.refreshed++;
      const said = loginOutcome({ before: credsBefore, after: await backend.credentials(), had: before, now: list });
      tell(manager.ids().length ? said : `${said} Open a conversation to see the updated model list.`);
    },
    fail,
    log,
  });
  subs.push(login);
  /* OpenCode's credentials as the terminal opens, to tell afterwards what the sign-in saved. The listing takes about a
     second, much less than signing in, so it is read while the terminal starts. */
  let credsAtStart = null;
  const connectProvider = () => {
    logins.opened++;
    if (!login.terminal) credsAtStart = backend.credentials();
    return login.run();
  };

  async function takeOver(id) {
    if (locks.ownWindow(id)) return takeBack(id);
    const choice = await ask(BUSY_TEXT, TAKE_OVER);
    if (choice !== TAKE_OVER) return false;
    const r = await locks.requestTakeover(id);
    log(`taking over ${id}: ${r}`);
    if (r !== 'timeout') return true;
    const force = await Promise.resolve(vscode.window.showWarningMessage(FORCE_TEXT, { modal: true }, TAKE_ANYWAY)).catch(() => undefined);
    if (force !== TAKE_ANYWAY) return false;
    const lock = locks.acquire(id, { force: true });
    if (!lock.ok) fail('The conversation could not be taken over', lock.error || 'the lock kept changing');
    return lock.ok;
  }
  /*
   * The extension host this window had before a reload still holds it, as over Remote-SSH when the old connection was
   * not closed: taken back without asking, and by force when that host does not answer, since no other window has it.
   */
  async function takeBack(id) {
    const r = await locks.requestTakeover(id);
    log(`taking back ${id} from this window's earlier extension host: ${r}`);
    if (r !== 'timeout') return true;
    const lock = locks.acquire(id, { force: true });
    if (!lock.ok) fail('The conversation could not be taken back', lock.error || 'the lock kept changing');
    return lock.ok;
  }
  /* The holder's side: the conversation stops here and its tabs go, also in a window whose client has gone. */
  locks.onTakeover((id) => {
    const e = manager.get(id);
    const panels = e ? [...e.panels] : [];
    quietClose.add(id);
    setTimeout(() => quietClose.delete(id), 3000);
    manager.close(id, { abort: true });
    for (const p of panels) { try { p.dispose(); } catch (_) { /* gone */ } }
    tell('This conversation was taken over by another VS Code window.');
  });

  /* Brings the conversation's tab in this window to the front, or opens a new one. Returns false when another window
     has it open and does not let go. */
  async function openSession(id) {
    const panel = manager.panelOf(id);
    if (panel) { panel.reveal(panel.viewColumn); return true; }
    if (locks.holder(id) && !(await takeOver(id))) return false;
    /* A tab restored after a reload and not shown since has no page yet, and its resource may carry an older title:
       that tab is brought to the front rather than a second one opened beside it. */
    const tab = chatTabs(id)[0];
    await vscode.commands.executeCommand('vscode.openWith', tab ? tab.input.uri : ap.uriOf(id, titleOf(id)), ap.VIEW_TYPE,
      { preview: false, viewColumn: tab ? tab.group.viewColumn : chatColumn(vscode, ap.isChatTab) });
    return true;
  }

  /*
   * Until its page loads, VS Code names a chat tab restored after a reload by the last part of its resource, so the
   * resource carries the title (agentplus-source uriOf). A conversation's title comes after its tab opened (OpenCode
   * names a new one after its first reply) or changes when it is renamed, so the tab is opened again under its title:
   * beside itself, where the old one closes, and only while it is in front and the conversation idle, which a page
   * reload then disturbs least. The draft in its box goes along; the conversation stays open throughout. The window
   * tests turn it on only where they check it, since it replaces the page the other steps hold.
   */
  let retitling = !process.env.OPENCODE_AGENT_PLUS_TEST_CONTROL;
  let loadingTabs = false;
  const renaming = new Set();
  async function retitleTab(id) {
    const title = titleOf(id);
    const tab = chatTabs(id).find((t) => t.isActive && t.group.isActive);
    const s = manager.snapshot(id);
    if (!retitling || loadingTabs || renaming.has(id) || !title || !tab || !s || s.activity === 'working' || s.activity === 'waiting') return;
    if (ap.nameOfUri(tab.input.uri) === ap.tabName(title)) return;
    renaming.add(id);
    try {
      const chat = [...chats].find((c) => c.conversation && c.conversation.id === id);
      const draft = chat ? await chat.draftText(1500) : '';
      if (draft) drafts.set(id, draft);
      await vscode.commands.executeCommand('vscode.openWith', ap.uriOf(id, title), ap.VIEW_TYPE, { viewColumn: tab.group.viewColumn, preview: false });
      await vscode.window.tabGroups.close(tab, true);
      log(`reopened the tab of ${id} under its title`);
    } catch (e) {
      log(`opening the tab of ${id} under its title failed: ${(e && e.message) || e}`);
    } finally {
      renaming.delete(id);
    }
  }
  const retitleSoon = (id) => setTimeout(() => { retitleTab(id).catch(() => {}); }, 300);
  subs.push(manager.onDidChange((e) => { if (e && e.sessionId) retitleSoon(e.sessionId); }));
  subs.push(vscode.window.tabGroups.onDidChangeTabs((e) => {
    for (const t of (e && e.changed) || []) if (ap.isChatTab(t) && t.isActive) retitleSoon(ap.sessionOfUri(t.input.uri));
  }));

  /*
   * opencodeAgentPlus.loadRestoredTabs: each chat tab VS Code restored behind another is shown for a moment, which
   * builds its page and opens its conversation (src/shared/load-tabs.js), a few seconds after the start so that the
   * window has settled. The tabs are not opened again under their titles meanwhile: that would move them under the
   * positions the loading goes through. With the setting off, only the tabs whose conversations have messages kept
   * from a window that closed (src/host/unsent.js) are loaded: those messages go once the page is built, and would
   * otherwise wait for a click, and after ten minutes not go at all.
   */
  async function loadRestored() {
    const all = vscode.workspace.getConfiguration(brand.prefix).get('loadRestoredTabs', false) === true;
    const waiting = (t) => ap.isChatTab(t) && unsent.has(ap.sessionOfUri(t.input.uri));
    if (!all && !vscode.window.tabGroups.all.some((g) => g.tabs.some((t) => !t.isActive && waiting(t)))) return 0;
    loadingTabs = true;
    let n = 0;
    try {
      n = await loadTabs.loadAll({ groups: vscode.window.tabGroups.all, front: vscode.window.tabGroups.activeTabGroup, isTab: all ? ap.isChatTab : waiting,
        exec: (...a) => vscode.commands.executeCommand(...a), sleep: (ms) => new Promise((r) => setTimeout(r, ms)) });
    } finally {
      loadingTabs = false;
    }
    if (n) log(`loaded ${n} restored chat tab(s) that were behind another tab${all ? '' : ', for the messages queued in them'}`);
    return n;
  }
  const loadTimer = setTimeout(() => { loadRestored().catch((e) => log(`loading the restored chat tabs failed: ${(e && e.message) || e}`)); }, 8000);
  subs.push({ dispose: () => clearTimeout(loadTimer) });

  /* Starts a conversation and opens its tab; resolves with its id, or '' when either failed. A temporary one's id is
     returned even if its tab did not open: Agent Plus registers it and later deletes it like any closed temporary
     conversation. */
  async function newConversationId({ temporary: temp = false } = {}) {
    let s;
    const model = named();
    try { s = await backend.createSession(folder(), model ? { model } : {}); } catch (e) { fail('A new conversation could not be started', e); return ''; }
    if (!s || !s.id) { fail('A new conversation could not be started', 'OpenCode returned no session'); return ''; }
    noteVersion();
    titleRecords.noteCreated(s.id);
    made.set(s.id, s);
    if (temp) temps.starting(s.id);
    return (await openSession(s.id)) || temp ? s.id : '';
  }
  const newConversation = () => newConversationId().then((id) => !!id);

  const activeTab = () => { const g = vscode.window.tabGroups.activeTabGroup; return g ? g.activeTab : undefined; };
  /* The conversation a command was run on: an id, a chat tab's URI, the chat page's own context menu (its argument
     names the webview), or the chat tab in front. */
  const conversationOf = (arg) => {
    if (typeof arg === 'string') return arg;
    if (arg instanceof vscode.Uri) return ap.sessionOfUri(arg);
    if (arg && typeof arg.id === 'string' && !arg.group) return arg.id;
    if (arg !== undefined && !(arg && arg.webview === ap.VIEW_TYPE)) return '';
    const tab = activeTab();
    return ap.isChatTab(tab) ? ap.sessionOfUri(tab.input.uri) : '';
  };
  const titleRecords = createTitleRecords({ dir: () => workplan.planDir(), log });
  /* Titles of conversations that are not open here: from OpenCode's session list, or the last one each had while open here. */
  const titles = new Map();
  subs.push(manager.onDidChange((e) => { const s = e && manager.snapshot(e.sessionId); if (s && s.named) titles.set(s.sessionId, s.title); }));
  const titleOf = (id) => { const s = manager.snapshot(id); return (s && s.named && s.title) || titles.get(id) || ''; };
  const chatTabs = (id) => vscode.window.tabGroups.all.flatMap((g) => g.tabs)
    .filter((t) => ap.isChatTab(t) && ap.sessionOfUri(t.input.uri) === id);


  /* A dot on a chat tab's icon shows what its conversation is doing, red too for a question in its plan
     (src/host/plan-asks.js), and an envelope after its title marks a reply the user has not read yet. */
  let icons;
  const iconFor = (activity, s) => {
    if (icons === undefined) {
      const files = tabIcons(context.extensionPath, context.globalStorageUri.fsPath);
      icons = files ? Object.fromEntries(Object.entries(files).map(([k, v]) => [k, { light: vscode.Uri.file(v.light), dark: vscode.Uri.file(v.dark) }])) : null;
    }
    if (!icons) return undefined;
    return icons[dotOf(activity, planAsks.asks(s))];
  };
  let link = null;
  const interruptedNotice = 'Closing or reloading the window stopped a turn that was running in this conversation. Send your message again to continue.';
  const editor = new ChatEditorProvider({
    manager,
    show,
    reopened: (id) => {
      if (interrupted.take(id)) tell(interruptedNotice);
      const left = unsent.take(id);
      /* The editor builds the tab's chat page right after this call, in the same task; sent after that, each message
         is on the page from the start of its turn. */
      if (left.length) setImmediate(() => { if (manager.has(id)) resendUnsent(id, left); });
    },
    focus: (id) => { if (link) link.focus(id); },
    busy: (id) => takeOver(id),
    ownWindow: (id) => locks.ownWindow(id),
    label: (s) => {
      const t = marks.withMarks(s.title, { steward: crowns.has(s.sessionId), unseen: s.unseen, envelope: envelope.envelope(vscode) });
      return temps.is(s.sessionId) ? marks.withTemporary(t) : t;
    },
    titleOf: (id) => {
      const t = titleOf(id);
      if (!t) return t;
      const crowned = crowns.has(id) ? marks.withMarks(t, { steward: true }) : t;
      return temps.is(id) ? marks.withTemporary(crowned) : crowned;
    },
    iconFor,
    /* While no turn runs, a change to the conversation's plan brings no event of the conversation; the plan bar's
       summary of it does, so the tab follows that too. */
    onDidChangeLook: (fn, id) => {
      const theme = envelope.onEnvelopeChange(vscode, fn), temp = temps.onDidChange(() => fn()), crown = crowns.onDidChange(() => fn());
      const plan = planBar.follow(id, () => fn());
      return { dispose: () => { theme.dispose(); temp.dispose(); crown.dispose(); plan.dispose(); } };
    },
    log,
  });
  gate.useEditor(editor);

  /* Deleting a session also removes its plan files and scratch folder, since Agent Plus only reads the plans folder and
     nothing else clears them. */
  const removeConversation = (id) => backend.deleteSession(id).then(() => {
    const gone = workplan.removePlan(id);
    if (gone.length) log(`deleted the plan files of ${id}: ${gone.join(', ')}`);
    unwatched.forget(id);
    interrupted.forget(id);
    unsent.forget(id);
    try {
      if (workplan.removeScratch(id)) log(`deleted the scratch folder of ${id}`);
    } catch (e) { log(`could not delete the scratch folder of ${id}: ${e.message}`); }
    nudge();
  });
  /* The conversations a reply can link to are read again when an open conversation or OpenCode's list changes. */
  const listChanged = new vscode.EventEmitter();
  let soon = null;
  const nudge = () => { if (!soon) soon = setTimeout(() => { soon = null; listChanged.fire(); }, 200); };
  subs.push(listChanged, { dispose: () => clearTimeout(soon) }, manager.onDidChange(nudge), backend.onDidChangeSessions(nudge));
  subs.push(listChanged.event(() => links.refresh()));
  /* Renames the conversation in OpenCode, and in this window at once when it is open here. */
  const renameConversation = async (id, title) => {
    const plain = plainTitle(title);
    if (!plain) throw new Error('the title has nothing but marks in it');
    await backend.renameSession(id, plain);
    if (manager.get(id)) manager.update([{ id, title: plain }]);
  };

  subs.push(
    vscode.commands.registerCommand(`${brand.prefix}.newConversation`, () => newConversation()),
    /* The same command with the OpenCode mark, for the editor title bar, where the view's plus sign would read as "new file". */
    vscode.commands.registerCommand(`${brand.prefix}.newConversationInEditor`, () => newConversation()),
    vscode.commands.registerCommand(`${brand.prefix}.openConversation`, (arg) => {
      const id = typeof arg === 'string' ? arg : arg && arg.id;
      return id ? openSession(id) : false;
    }),
    /* From a chat tab's editor title bar and its tab's context menu. */
    vscode.commands.registerCommand(`${brand.prefix}.renameConversation`, async (arg) => {
      const id = conversationOf(arg);
      if (!id) return false;
      const s = manager.snapshot(id);
      const title = await vscode.window.showInputBox({ prompt: 'New title for the conversation', value: plainTitle((s && s.named && s.title) || titleOf(id)),
        validateInput: (v) => (plainTitle(v).trim() ? null : 'Enter a title.') });
      if (title === undefined || !plainTitle(title).trim()) return false;
      try { await titleRecords.rename(id, cleanTitle(title), { by: 'user' }, renameConversation); } catch (e) { fail("Couldn't rename the conversation", e); return false; }
      return true;
    }),
    vscode.commands.registerCommand(`${brand.prefix}.forkConversation`, async (arg) => {
      const id = conversationOf(arg);
      if (!id) return false;
      let f;
      try { f = await backend.forkSession(id); } catch (e) { fail('The conversation could not be forked', e); return false; }
      titleRecords.noteCreated(f.id);
      folders.set(f.id, f.cwd);
      log(`forked ${id} as ${f.id}`);
      return openSession(f.id);
    }),
    vscode.commands.registerCommand(`${brand.prefix}.showMcpServers`, () => showMcp()),
    vscode.commands.registerCommand(`${brand.prefix}.showLogs`, () => { channel.show(true); return true; }),
    vscode.commands.registerCommand(`${brand.prefix}.toggleFocusView`, () => Promise.resolve(view.setFocus(!view.focus())).then(() => view.focus())),
    vscode.commands.registerCommand(`${brand.prefix}.connectProvider`, () => connectProvider()),
    vscode.commands.registerCommand(`${brand.prefix}.focusInput`, () => toFrontChat((c) => c.focusInput())),
    /* Back from the chat tab to the file editor last in front. */
    vscode.commands.registerCommand(`${brand.prefix}.blurInput`, async () => {
      const ed = selection.lastEditor() || (vscode.window.visibleTextEditors || []).find((x) => x.document && x.document.uri.scheme === 'file');
      if (!ed) return false;
      await vscode.window.showTextDocument(ed.document, { viewColumn: ed.viewColumn, preserveFocus: false });
      return true;
    }),
    vscode.commands.registerCommand(`${brand.prefix}.insertAtMention`, () => {
      const ed = vscode.window.activeTextEditor;
      if (!ed || !ed.document || ed.document.uri.scheme !== 'file') { tell('Open a file in the editor first.'); return false; }
      const ref = refOf(ed.document.uri.fsPath, ed);
      return ref ? toFrontChat((c) => c.compose({ refs: [ref] })) : false;
    }),
    /* Called from an editor's context menu with that editor's file and selection, or from the Explorer's with the
       files selected there. */
    vscode.commands.registerCommand(`${brand.prefix}.addToConversation`, (uri, uris) => {
      const ed = vscode.window.activeTextEditor;
      const list = Array.isArray(uris) && uris.length ? uris : uri instanceof vscode.Uri ? [uri] : ed ? [ed.document.uri] : [];
      const paths = list.filter((u) => u && u.scheme === 'file').map((u) => u.fsPath);
      const { refs, note } = mentions.refsOfFiles(paths, { folders: folderPaths(), linesIn: (file) => selectedIn(file, ed) });
      if (!refs.length) { tell(note); return false; }
      return toFrontChat((c) => c.compose({ refs }));
    }),
    vscode.commands.registerCommand(FIX_COMMAND, (uri, diagnostics) => {
      if (!(uri instanceof vscode.Uri) || uri.scheme !== 'file') return false;
      const list = Array.isArray(diagnostics) ? diagnostics : [];
      const lines = list.map((d) => d.line).filter((n) => n > 0);
      const from = lines.length ? Math.min(...lines) : 0;
      const to = Math.max(from, ...list.map((d) => d.endLine || d.line || 0));
      const ref = mentions.refFor(uri.fsPath, { folders: folderPaths(), startLine: from, endLine: Math.min(to, from + 199) });
      if (!ref) return false;
      return toFrontChat((c) => c.compose({ refs: [ref], draft: mentions.fixDraft(ref, list) }));
    }),
    vscode.commands.registerCommand(`${brand.prefix}.diffAllowOnce`, (arg) => answerDiff(arg, 'allowOnce')),
    vscode.commands.registerCommand(`${brand.prefix}.diffAllowInProject`, (arg) => answerDiff(arg, 'allowSession')),
    vscode.commands.registerCommand(`${brand.prefix}.diffDeny`, (arg) => answerDiff(arg, 'deny')),
    vscode.commands.registerCommand(`${brand.prefix}.chooseModel`, () => models.pick().catch((e) => fail('The models could not be listed', e))),
    vscode.commands.registerCommand(fetcher.COMMAND, () => fetcher.run()),
    vscode.commands.registerCommand(`${brand.prefix}.setBedrockApiKey`, () => settings.setApiKey()),
    vscode.commands.registerCommand(`${brand.prefix}.clearBedrockApiKey`, () => settings.clearApiKey()),
    vscode.commands.registerCommand(`${brand.prefix}.testConnection`, async () => {
      let found = null;
      try { found = await backend.detect(); } catch (e) { return settings.show(settings.describe({ error: e })); }
      plan.checkVersion(found.version);
      try {
        const [list, status] = await Promise.all([models.list(), backend.bedrockStatus()]);
        return settings.show(settings.describe({ status, models: list, found }));
      } catch (e) { return fail('The connection test failed', e); }
    }),
  );

  const fixes = registerFixActions({ vscode, enabled: () => cfg().get('showFixActions') !== false && vscode.workspace.isTrusted !== false });
  if (fixes) subs.push(fixes);

  /* `opencode mcp list` in an output channel of its own; servers are added and removed in OpenCode's configuration. */
  let mcpChannel = null;
  async function showMcp() {
    if (!mcpChannel) { mcpChannel = vscode.window.createOutputChannel(`${brand.displayName}: MCP Servers`); subs.push(mcpChannel); }
    let text;
    try { text = await backend.mcpList(); } catch (e) { text = `opencode mcp list failed: ${(e && e.message) || e}`; }
    mcpChannel.clear();
    mcpChannel.appendLine(`$ opencode mcp list (${new Date().toLocaleString()})`);
    mcpChannel.appendLine(text || '(no output)');
    mcpChannel.appendLine('');
    mcpChannel.appendLine('Add a server with `opencode mcp add` in a terminal, or in OpenCode\'s configuration file.');
    mcpChannel.show(true);
    return text;
  }

  /* The Allow and Deny buttons in the title bar of a permission request's diff answer the request and close the
     diff. */
  async function answerDiff(arg, decision) {
    const { answerFromDiff } = require('./src/ui/chat-panel');
    let uri = arg instanceof vscode.Uri ? arg : null;
    if (!uri) { const tab = activeTab(); const input = tab && tab.input; uri = input && (input.modified || input.uri) || null; }
    if (!uri || !answerFromDiff(uri, decision)) { tell('That permission request has already been answered.'); return false; }
    const key = uri.toString();
    const tabs = vscode.window.tabGroups.all.flatMap((g) => g.tabs).filter((t) => t.input && t.input.modified && t.input.modified.toString() === key);
    if (tabs.length) await Promise.resolve(vscode.window.tabGroups.close(tabs)).catch(() => {});
    return true;
  }

  /* On OpenCode 2 the rows are the roots among the records the session list read last, with the titles and the new
     conversations this window has; OpenCode 1 lists them over ACP. */
  async function linkRows() {
    const found = await backend.detect().catch(() => null);
    if (!found || !(found.line >= 2)) return backend.listSessions();
    let records;
    try { records = await sessionIndex.all(); } catch (e) {
      log(`reading OpenCode's records for the conversation links failed: ${(e && e.message) || e}`);
      return backend.listSessions();
    }
    const rows = records.filter((r) => !r.parentId).map((r) => ({ id: r.id, title: titleOf(r.id) || r.title, cwd: r.cwd, lastActiveAt: r.lastActiveAt }));
    const listed = new Set(rows.map((r) => r.id));
    for (const s of manager.list()) {
      if (listed.has(s.sessionId) || backend.isChild(s.sessionId)) continue;
      rows.push({ id: s.sessionId, title: s.named ? s.title : '', cwd: s.cwd || '', lastActiveAt: s.lastActiveAt || 0 });
    }
    return rows.sort((a, b) => b.lastActiveAt - a.lastActiveAt).slice(0, LINK_ROWS);
  }

  /* Agent Plus's session list (src/host/session-source.js): OpenCode's own records of this window's folders, and where
     else they are open. The sessions an `opencode run` created are kept in a file every window reads. */
  /* The conversation's detached commands and `opencode run`s; a run gets its session's id and title once that session
     is found. */
  const runSessions = new Map();
  const scanner = detaching.createScanner({
    isOpen: (id) => [...chats].some((c) => !c.disposed && c.conversation && c.conversation.id === id),
    look: (ids) => { for (const c of chats) if (!c.disposed && c.conversation && ids.includes(c.conversation.id)) c.lookForDetached(0); },
  });
  subs.push(scanner);
  async function detachedOf(id) {
    const found = scanner.of(id, { rootPid: (backend.info() || {}).pid || 0 });
    if (!found.runs.length) return found.detached;
    const records = await sessionIndex.all().catch(() => []);
    const runs = found.runs.map((r) => {
      const key = `${r.pid}:${r.startedAt}`;
      const known = runSessions.get(key) || detaching.runSession(r, records, id);
      if (known) runSessions.set(key, known);
      const now = known && records.find((x) => x.id === known.sessionId);
      return { pid: r.pid, command: r.command, startedAt: r.startedAt, sessionId: known ? known.sessionId : '', title: (now && now.title) || (known && known.title) || '' };
    });
    if (runSessions.size > 200) runSessions.clear();
    return { detached: found.detached, runs };
  }

  async function stopWork(id, work) {
    const r = await agentStop.stopEntry(work, { sessionId: id, protect: [(backend.info() || {}).pid || 0] });
    scanner.drop();
    log(`stop ${work.kind} ${work.pid || work.id} of ${id}: ${r.ok ? `signalled ${r.signalled.join(' ')}${r.killed.length ? `, killed ${r.killed.join(' ')}` : ''}` : r.said}`);
    return r;
  }

  const sessionIndex = createSessionIndex({ found: () => backend.detect(), paths: () => backend.dataPaths(), store: () => backend.sessionStore(), execFile: childProcess.execFile,
    env: () => require('./src/opencode/server').subcommandEnv(plan.launch(settings.options()).env), readsFile: path.join(paths.root(), 'opencode-reads.json'),
    rowsFile: path.join(paths.root(), 'opencode-rows.json'), statsFile: path.join(paths.root(), 'opencode-stats.json'), log });
  const runsFile = path.join(paths.root(), 'opencode-runs.json');
  const runs = {
    get: () => { try { const v = JSON.parse(fs.readFileSync(runsFile, 'utf8')); return v && v.runs && typeof v.runs === 'object' ? v.runs : {}; } catch (_) { return {}; } },
    set: (v) => {
      const kept = Object.fromEntries(Object.entries(v).sort((a, b) => b[1] - a[1]).slice(0, 2000));
      try { fs.mkdirSync(paths.root(), { recursive: true }); writeAtomic(runsFile, JSON.stringify({ format: 1, runs: kept })); } catch (e) { log(`saving the list of sessions started by opencode run failed: ${e.message}`); }
    },
  };
  const elsewhere = createElsewhere({ stateDir: async () => ((await backend.dataPaths()) || {}).state || '', active: () => sessionIndex.active(),
    execFile: childProcess.execFile, memory: runs, ours: (id) => manager.has(id) });
  const sessionSource = createSessionSource({
    index: sessionIndex, elsewhere, manager, git: createGitInfo(),
    ours: (id) => manager.has(id),
    holder: (id) => locks.holder(id),
    locked: () => locks.locked(),
    otherWindows: () => windows.readAll(),
    steward: (id) => crowns.has(id),
    onPoll: () => crowns.check(),
    open: (id) => openSession(id),
    create: (where, opts) => newConversationId(opts),
    canRename: () => backend.canRename(),
    rename: (id, title) => renameConversation(id, title),
    records: titleRecords,
    remove: (id) => removeConversation(id),
    temporary: temps,
    removeTemporary: temporary.remover({
      deleteSession: (id) => backend.deleteSession(id),
      removePlan: (id) => workplan.removePlan(id),
      removeScratch: (id) => workplan.removeScratch(id),
      lockFile: (id) => locks.file(id),
      held: (id) => !!locks.holder(id) || locks.held().includes(id),
      forget: (id) => { drafts.delete(id); made.delete(id); titles.delete(id); folders.delete(id); autoEdit.set(id, false); unwatched.forget(id); nudge(); },
      log,
    }),
    tabbed: (id) => chatTabs(id).length > 0,
    /* `true` keeps the focus where the user has it, for example in a supervisor's message box. */
    closeTabs: async (id) => (await vscode.window.tabGroups.close(chatTabs(id), true)) !== false,
    canFork: () => backend.canFork(),
    fork: async (id) => { const f = await backend.forkSession(id); titleRecords.noteCreated(f.id); folders.set(f.id, f.cwd); log(`forked ${id} as ${f.id}`); return openSession(f.id); },
    markViewed: (id, idle) => sessionIndex.view(id, idle),
    stats: (from, to, zone) => sessionIndex.stats(from, to, zone),
    models: () => models.state(),
    providerName: (id) => PROVIDER_NAMES[id] || id,
    timeZone: () => timeZone,
    canDownload: () => require('./src/opencode/download').available(),
    commands: { download: `${brand.prefix}.downloadOpenCode`, logs: `${brand.prefix}.showLogs` },
    /* What OpenCode's records say of each conversation: its folder, which opens it without asking OpenCode for it, its
       title, which names its tab after a reload, and for one open here a newer title or time. */
    noted: (records) => {
      noteRename();
      titleRecords.noteListed(records);
      for (const r of records) {
        if (r.cwd) folders.set(r.id, r.cwd);
        if (r.title) titles.set(r.id, r.title);
      }
      manager.update(records.map((r) => ({ id: r.id, title: r.title, lastReplyAt: r.lastReplyAt, lastActiveAt: r.lastActiveAt })));
    },
    log,
  });
  subs.push(sessionSource, manager.onDidChange((e) => sessionSource.touched(e && e.sessionId)),
    backend.onDidChangeSessions((e) => sessionSource.touched(e && e.sessionId)));
  sessionListChanged = () => sessionSource.changed();

  /* Agent Plus. Everything above works the same when Agent Plus is not installed or turns down this registration. */
  let logo;
  link = ap.createAgentPlusSource({
    manager,
    deliver: (id, text) => deliverHere(id, text),
    planDir: () => workplan.planDir(),
    planPath: (id) => workplan.planPath(id),
    brief: () => plan.brief(),
    planNotice: () => plan.planNotice(),
    logo: () => {
      if (logo === undefined) {
        const files = logoFiles(context.extensionPath, context.globalStorageUri.fsPath);
        logo = files ? { light: vscode.Uri.file(files.light), dark: vscode.Uri.file(files.dark) } : null;
      }
      return logo;
    },
    reveal: async (id) => { const p = manager.panelOf(id); if (!p) return false; p.reveal(p.viewColumn); return true; },
    openHere: (id) => openSession(id),
    prefill: (id, text, deadline) => prefill(id, text, deadline),
    trusted: () => vscode.workspace.isTrusted,
    hidden: (id) => backend.isChild(id),
    allConversations: () => windows.readAll(),
    timeZone: () => timeZone,
    sessions: sessionSource,
    messages: {
      madeRequest: (id, kind, text, details) => messageChecks.madeRequest(id, kind, text, details),
      bypasses: () => runsUnasked(),
      draft: (id, text, deadline) => draftMessage(id, text, deadline),
    },
    supervise: { madeRequest: (id, kind, text, details) => superviseChecks.madeRequest(id, kind, text, details) },
    setModel: (id, args) => modelChanges.setModel(id, args),
    steward: (id) => crowns.has(id),
    yielded: () => yielded,
    log,
  });
  subs.push(switchRecord.watch(() => {
    const now = !switchRecord.isLegacy('opencode');
    if (now === yielded) return;
    yielded = now;
    log(now ? 'Agent Plus now keeps OpenCode\'s work plan, messages and supervisor requests on this machine; the OpenCode running here keeps its plugin until it next starts'
      : 'OpenCode\'s work plan, messages and supervisor requests are this extension\'s again');
    link.changed();
  }));
  subs.push(link, manager.onDidChange(() => link.changed()), plan.onDidChangeNotice(() => link.noticeChanged()),
    manager.onDidChange(() => messageChecks.forget(manager.ids())), manager.onDidChange(() => superviseChecks.forget(manager.ids())));
  const stewards = createStewards({
    dir: () => workplan.planDir(),
    ids: () => manager.ids(),
    title: (id) => { const s = manager.snapshot(id); return s ? plainTitle(s.title) : ''; },
    log,
  });
  subs.push(stewards, manager.onDidChange(() => stewards.opened()));
  supervisorsOf = (id) => stewards.supervisorsOf(id);
  subs.push(stewards.onDidChange(() => { for (const fn of [...supervisorsMoved]) { try { fn(); } catch (_) { /* the others still run */ } } }));
  subs.push(stewards.onDidChange(() => crowns.check()),
    crowns.onDidChange(() => { link.changed(); sessionSource.changed(); stateChanged(); }));
  /* The notices already sent are kept in this extension's global storage, so a reload does not send them again. */
  const unwatched = createUnwatched({
    dir: () => workplan.planDir(),
    store: () => path.join(context.globalStorageUri.fsPath, 'unwatched-waits'),
    ids: () => manager.ids().filter((id) => manager.panelOf(id)),
    snapshot: (id) => manager.snapshot(id),
    title: (id) => { const s = manager.snapshot(id); return s ? plainTitle(s.title) : ''; },
    seesDetached: () => detaching.supported(),
    log,
  });
  subs.push(unwatched);
  /* set_title requests from conversations open here (src/host/retitle.js). */
  const retitles = createRetitles({
    dir: () => workplan.planDir(),
    ids: () => manager.ids(),
    rename: (id, title) => renameConversation(id, title),
    records: titleRecords,
    storedTitle: async (id) => { const r = await sessionIndex.find(id); return r ? r.title : null; },
    strip: (title) => plainTitle(title),
    log,
  });
  subs.push(retitles, manager.onDidChange(() => retitles.opened()));
  retitles.opened();
  /* What this window has open, for the other windows' listAllConversations(); rewritten a moment after it changes. */
  const windows = createWindowStates({ dir: path.join(paths.root(), 'windows'), list: () => link.conversations(), log });
  let stateSoon = null;
  const stateChanged = () => { if (!stateSoon) stateSoon = setTimeout(() => { stateSoon = null; windows.write(); }, 250); };
  subs.push(manager.onDidChange(stateChanged), { dispose: () => { clearTimeout(stateSoon); windows.dispose(); } });
  /* The window entry Agent Plus reads to see what other windows have open (src/shared/window-entries.js): this
     window's open conversations and, as pageAt, when a chat page last reported in, to the half minute: the readers
     allow five minutes, and a page that reports in again within the same half minute leaves the entry as it was. It
     is offered when the conversations or the tabs change and every half minute; the publisher writes it when it has
     changed, and otherwise once a minute. */
  const writeEntry = windowEntries.publisher(workplan.planDir(), () => ({ name: vscode.workspace.name || '',
    pageAt: pageHeardAt ? pageHeardAt - (pageHeardAt % PAGE_AT_STEP_MS) : undefined,
    folders: (vscode.workspace.workspaceFolders || []).map((f) => f.uri.fsPath), sessions: manager.ids().filter((id) => manager.panelOf(id)) }), { log });
  /* Also reads the supervisors' table, for a window whose session list never reads rows. */
  const entryTimer = setInterval(() => { writeEntry(); crowns.check(); }, 30000);
  if (entryTimer.unref) entryTimer.unref();
  subs.push(manager.onDidChange(() => writeEntry()), vscode.window.tabGroups.onDidChangeTabs(() => writeEntry()),
    { dispose: () => { clearInterval(entryTimer); windowEntries.withdraw(workplan.planDir()); } });
  writeEntry();
  /* The token mode decides whether the conversations keep a brief, which Agent Plus reads with their list. */
  subs.push(vscode.workspace.onDidChangeConfiguration((e) => { if (e.affectsConfiguration('agentPlus.tokenMode')) link.changed(); }));
  subs.push(vscode.window.tabGroups.onDidChangeTabs(() => link.tabsChanged(activeTab())));
  const agentPlus = { accepted: false, code: 'pending', reason: '' };
  const registered = ap.register(link.source, { log }).then((r) => {
    Object.assign(agentPlus, { accepted: r.accepted, code: r.code, reason: r.reason });
    if (r.registration) {
      if (running) running.registration = r.registration; else r.registration.dispose();
      link.refocus();
      planBar.attach(r.core);
      links.attach(r.core);
      stewards.attach(r.core);
      unwatched.attach(r.core);
      /* Agent Plus reads the features again with the next list it builds. */
      if (temps.attach(r.core)) sessionSource.changed();
    }
    return vscode.commands.executeCommand('setContext', CONTEXT_AGENT_PLUS, r.accepted);
  }).catch((e) => log(`Agent Plus registration failed: ${(e && e.message) || e}`));

  running = { manager, backend, registration: null };
  log(`activated ${context.extension ? context.extension.packageJSON.version : ''}`.trim());
  if (process.env.OPENCODE_AGENT_PLUS_TEST_CONTROL) {
    return { agentPlus, registered, conversations: () => manager.list(), sessions: () => backend.listSessions().then((rows) => rows.map((r) => { const here = manager.snapshot(r.id); return { ...r, title: (here && here.title) || r.title }; })), isChild: (id) => backend.isChild(id),
      source: link.source, locks: () => locks.held(), settings: () => settings.options(), ready: settings.ready, windowFile: windows.file,
      send: (id, text) => manager.send(id, text), rename: (id, title) => renameConversation(id, title).then(() => true), snapshot: (id) => manager.snapshot(id), replyFile: (id) => replies.fileOf(id),
      modelFile: (id) => modelFiles.fileOf(id),
      stewardFile: (id) => stewards.fileOf(id), stewardsWatching: () => stewards.watching(),
      supervisors: () => crowns.list(),
      unwatched: { check: (at) => unwatched.check(at), file: (id) => unwatched.recordFile(id), timing: () => unwatched.timing() },
      temporary: (id) => ({ supported: temps.supported(), marked: temps.is(id), registered: temps.registered(id) }),
      told: () => told.slice(), sound: () => soundOn, links: () => links.list(), infoRows: (id) => infoRows(id), mcp: () => showMcp(), chats: () => chats.size,
      zoneFile: () => path.join(workplan.planDir(), 'client-time-zone.json'), plan: () => ({ values: plan.values(), python: plan.python, notice: plan.planNotice(), dir: workplan.planDir(), launch: plan.launch(settings.options()).env }),
      backendInfo: () => backend.info(), downloadOffered: () => fetcher.offered,
      /* For tests: the program the sign-in terminal runs in place of the OpenCode found ('' to run that one), and how many
         times the sign-in ran. */
      loginProgram: (p) => { loginProgram = String(p || ''); return true; }, logins: () => ({ ...logins }),
      loadRestored: () => loadRestored(),
      chatPages: () => [...chats].map((c) => c.conversation && c.conversation.id).filter(Boolean),
      pageBuilds: () => [...chats].map((c) => ({ id: (c.conversation && c.conversation.id) || '', ...c.rebuilds() })),
      /* Tells the session list's source that what it reads changed, as a DB change or another window would. */
      sessionsChanged: () => { sessionSource.changed(); return true; },
      retitleTabs: (on) => {
        retitling = on !== false;
        if (retitling) for (const t of vscode.window.tabGroups.all.flatMap((g) => g.tabs)) if (ap.isChatTab(t) && t.isActive) retitleSoon(ap.sessionOfUri(t.input.uri));
        return retitling;
      },
      autoEdit: (id) => autoEdit.get(id), rescanDetached: () => { scanner.drop(); for (const c of chats) c.lookForDetached(0); return chats.size; },
      canForkBefore: () => backend.canForkBefore(), restartOpenCode: () => backend.restart(plan.launch(settings.options())).then(() => true),
      loginLaunch: async () => loginLaunch({ found: await backend.detect(), env: plan.launch(settings.options()).env, authMethods: (backend.info() || {}).authMethods }) };
  }
  return undefined;
}

/* Running turns are stopped: a window going away should not leave a turn waiting for an answer nobody can give. VS Code
   waits for the promise, so OpenCode's process is gone with the window. */
function deactivate() {
  if (!running) return undefined;
  const { manager, backend, registration } = running;
  running = null;
  try { manager.disposeAll({ abort: true }); } catch (_) { /* the window is going anyway */ }
  try { if (registration) registration.dispose(); } catch (_) { /* Agent Plus is going too */ }
  return backend.dispose();
}

module.exports = { activate, deactivate };

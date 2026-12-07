// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.
// Source: vscode-agent-plus shared/page/plan-bar.js; sync-shared.js copies it, so edit it there.

/*
 * The plan bar: one line above an agent's input box. Claude Code Plus draws it in Claude Code's panel, Codex Plus in the
 * Codex page and OpenCode Agent Plus in its chat page, each from the summary Agent Plus gives for the conversation
 * (planSummary in docs/protocol.md). Exported as one global, agentPlusPlanBar; under Node it is also a module, for the
 * tests. The source is ASCII and ES5, like the page scripts.
 *
 * Each state of BUBBLES (doing, waiting, discussing, todo) that has open rows gets a bubble counting them, except rows
 * waiting for the user's answer: they are counted in a solid "N to decide" part, so the numbers add up to the open rows
 * that are not parked. Narrower than COMPACT_BELOW (400 CSS pixels), the bar leaves out the word Plan at its start and
 * the arrow at its end, and "to decide" shows only its number.
 *
 * At the right end, before the arrow, the supervisor label names the conversation's lead supervisor or says it has
 * none. In a supervisor's own conversation it says how many conversations it leads and how many it observes instead.
 * It is a light grey capsule of the same shape as "to decide". The page's `lang` picks English, Simplified
 * Chinese or Traditional Chinese for the label and for "to decide". Compact or not, the label gives way before
 * anything else on the bar, in this order: its shorter words (the title without "Supervisor: ", or shorter counts),
 * then its text down to READABLE (3 ems) with an ellipsis, then the "not open" after a lead with no open window
 * (hovering the label still shows it), then all its words, leaving the compass icon in front of them, and last the
 * whole capsule.
 *
 * A waiting row that names what it waits for (`awaits` in the summary's `open`) is listed with it on a line of its own
 * under its title, in line with the title:
 * another conversation, which a click on the words opens (onConversation), or another row of the plan, which a click
 * shows in the work plan view (onOpen with the row's number). A hover list with such a link takes the pointer and stays
 * up while the pointer is on it, for LINGER_MS after the pointer leaves it or the bar.
 */
var agentPlusPlanBar = (function () {
  'use strict';
  /* In CSS pixels of the bar's measured width; four bubbles and "to decide" still fit below it. */
  var COMPACT_BELOW = 400;
  var HYSTERESIS = 24;
  /* A hover list shows at most this many rows, the same limit as the summary's. */
  var MAX_LIST = 30;
  var HOVER_MS = 350;
  var LINGER_MS = 300;
  var MARK = 'data-agent-plus-plan-bar';

  /* The states that get a bubble, in their order on the bar, from work under way to work not started. Parked and done
     rows have none. WORD names a state in the hover and the spoken label. */
  var BUBBLES = ['doing', 'waiting', 'discussing', 'todo'];
  var WORD = { doing: 'doing', waiting: 'waiting', discussing: 'discussing', todo: 'to do', parked: 'parked', done: 'done' };

  /* The colours of the work plan view's state icons (LOOK in src/workplan-view.js), as the page's theme variables:
     blue for work under way, amber for what the user decides, neutral grey for a row held up by someone else, and a
     fainter grey for a parked row. Light themes get the higher TINT because a pale tint barely shows on a light
     background. */
  var COLOR = {
    done: 'var(--vscode-charts-green, #89d185)',
    doing: 'var(--vscode-charts-blue, #3794ff)',
    waiting: 'var(--vscode-descriptionForeground, #9d9d9d)',
    discussing: 'var(--vscode-charts-yellow, #cca700)',
    todo: 'var(--vscode-charts-purple, #b180d7)',
    parked: 'var(--vscode-disabledForeground, rgba(204, 204, 204, .5))'
  };
  var TINT = { dark: 22, light: 45 };
  /* Tinted at half the others' strength, so the grey of waiting draws the eye less than the colours beside it. */
  var QUIET = { waiting: true };
  /* In a light theme, the percentage of black mixed into the icon of these states, in the bubbles and the hover list:
     without it the doing and discussing icons read at under 3:1 against their bubble's tint, and the discussing one at
     under 3:1 even on white. The question mark of a row waiting for the user's answer has the discussing colour, so it
     is darkened as much. */
  var DEEP = { doing: 25, discussing: 30 };
  /* "to decide" is filled with the amber that discussing and the work plan view's question mark use
     (src/workplan-view.js), with dark words on it; the light high contrast theme makes that amber a deep brown, where
     the words are white. Not the status bar's warning colour, which some themes make red. */
  var ASK = 'var(--vscode-charts-yellow, #cca700)';
  var ASK_TEXT = '#1f1f1f';
  var MUTED = 'var(--vscode-descriptionForeground, #8c8c8c)';
  /* The supervisor label's fill: a faint grey, so that the capsule shows on the bar but catches the eye less than
     the amber of "to decide". */
  var SUP_FILL = { dark: 'rgba(128,128,128,.18)', light: 'rgba(0,0,0,.06)' };
  /* The narrowest the label's text may get, in ems of its font: room for an ellipsis and about two Chinese characters
     or four Latin letters. */
  var READABLE = 3;

  /* 16 by 16 shapes in the spirit of the work plan view's icons; each takes the colour of the text around it. */
  var svg = function (body) { return '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false">' + body + '</svg>'; };
  var ICON = {
    list: svg('<g fill="currentColor"><rect x="1" y="2.5" width="2.5" height="2.5" rx=".5"/><rect x="1" y="6.75" width="2.5" height="2.5" rx=".5"/>'
      + '<rect x="1" y="11" width="2.5" height="2.5" rx=".5"/><rect x="5.5" y="3" width="9.5" height="1.5" rx=".75"/>'
      + '<rect x="5.5" y="7.25" width="9.5" height="1.5" rx=".75"/><rect x="5.5" y="11.5" width="9.5" height="1.5" rx=".75"/></g>'),
    doing: svg('<path fill="currentColor" d="M4 2.5v11l9.5-5.5z"/>'),
    waiting: svg('<g fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="8" cy="8" r="6.25"/><path d="M8 4.5V8l2.5 1.5"/></g>'),
    discussing: svg('<path fill="none" stroke="currentColor" stroke-width="1.4" d="M2 3h8.5a1 1 0 0 1 1 1v4.5a1 1 0 0 1-1 1H6L3.5 12V9.5H2'
      + 'a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM13.5 6H14a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1h-1V14l-2-2H8"/>'),
    todo: svg('<circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-width="1.5"/>'),
    parked: svg('<g fill="currentColor"><rect x="4" y="3" width="2.5" height="10" rx=".5"/><rect x="9.5" y="3" width="2.5" height="10" rx=".5"/></g>'),
    done: svg('<circle cx="8" cy="8" r="7" fill="currentColor"/><path d="M4.75 8.25l2.25 2.25 4.25-4.5" fill="none" stroke="var(--vscode-editor-background, #1e1e1e)" stroke-width="1.6"/>'),
    question: svg('<g fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="8" cy="8" r="6.25"/>'
      + '<path d="M6.1 6.2a1.95 1.95 0 1 1 2.9 1.7c-.6.35-1 .8-1 1.5v.4" stroke-linecap="round"/></g><circle cx="8" cy="11.6" r=".9" fill="currentColor"/>'),
    chevron: svg('<path d="M6 3.5L10.5 8 6 12.5" fill="none" stroke="currentColor" stroke-width="1.5"/>'),
    compass: svg('<circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" stroke-width="1.5"/>'
      + '<path fill="currentColor" d="M10.9 5.1L8.9 8.9 5.1 10.9 7.1 7.1z"/>')
  };

  /* `leads`, `observes` and their shorter forms make a supervisor's own label; `mine` heads its hover list and `more`
     ends a list cut at MAX_LIST. */
  var SAY = {
    en: {
      decide: function (n) { return n + ' to decide'; },
      lead: function (t) { return 'Supervisor: ' + t; },
      none: 'No lead supervisor',
      manages: function (n) { return 'Manages ' + plural(n, 'conversation', 'conversations'); },
      leads: function (n) { return 'Leads ' + n; }, observes: function (n) { return 'Observes ' + n; },
      leadsShort: function (n) { return 'Lead ' + n; }, observesShort: function (n) { return 'Obs ' + n; },
      leadsTiny: function (n) { return 'L' + n; }, observesTiny: function (n) { return 'O' + n; },
      notOpen: 'not open', leadMark: 'lead', watchMark: 'observing', head: 'Supervisors of this conversation',
      mine: 'Conversations this supervisor manages', more: function (n) { return 'and ' + n + ' more'; },
      open: function (t) { return 'Open the supervisor\'s conversation, ' + t; },
      choose: 'Choose the conversations this supervisor manages',
      waits: function (t) { return 'waiting for "' + t + '"'; },
      waitsRow: function (n, t, state) {
        return 'waiting for row ' + n + (t ? ' "' + t + '"' : '') + (state === null ? ' (no such row)' : state ? ' (' + state + ')' : '');
      },
      doing: function (t) { return 'It is doing: ' + t; }
    },
    zh: {
      decide: function (n) { return n + ' \u5f85\u4f60\u5b9a'; },
      lead: function (t) { return '\u4e3b\u7ba1\uff1a' + t; },
      none: '\u65e0\u4eba\u76d1\u7763',
      manages: function (n) { return '\u7ba1\u7740 ' + n + ' \u4e2a\u5bf9\u8bdd'; },
      leads: function (n) { return '\u76d1\u7763 ' + n; }, observes: function (n) { return '\u65c1\u89c2 ' + n; },
      leadsShort: function (n) { return '\u76d1 ' + n; }, observesShort: function (n) { return '\u65c1 ' + n; },
      leadsTiny: function (n) { return '\u76d1' + n; }, observesTiny: function (n) { return '\u65c1' + n; },
      notOpen: '\u672a\u6253\u5f00', leadMark: '\u76d1\u7763', watchMark: '\u65c1\u89c2', head: '\u8fd9\u4e2a\u5bf9\u8bdd\u7684\u4e3b\u7ba1',
      mine: '\u8fd9\u4e2a\u4e3b\u7ba1\u7ba1\u7740\u7684\u5bf9\u8bdd', more: function (n) { return '\u8fd8\u6709 ' + n + ' \u6761'; },
      open: function (t) { return '\u6253\u5f00\u4e3b\u7ba1\u5bf9\u8bdd\uff1a' + t; },
      choose: '\u9009\u62e9\u8fd9\u4e2a\u4e3b\u7ba1\u7ba1\u7740\u7684\u5bf9\u8bdd',
      waits: function (t) { return '\u5728\u7b49\u300c' + t + '\u300d'; },
      waitsRow: function (n, t, state) {
        return '\u5728\u7b49\u7b2c ' + n + ' \u884c' + (t ? '\u300c' + t + '\u300d' : '') + (state === null ? '\uff08\u6ca1\u6709\u8fd9\u4e00\u884c\uff09'
          : state === 'done' ? '\uff08\u5df2\u5b8c\u6210\uff09' : state === 'dropped' ? '\uff08\u5df2\u653e\u5f03\uff09' : state ? '\uff08' + state + '\uff09' : '');
      },
      doing: function (t) { return '\u5b83\u5728\u505a\uff1a' + t; }
    },
    'zh-tw': {
      decide: function (n) { return n + ' \u5f85\u4f60\u5b9a'; },
      lead: function (t) { return '\u4e3b\u7ba1\uff1a' + t; },
      none: '\u7121\u4eba\u76e3\u7763',
      manages: function (n) { return '\u7ba1\u8457 ' + n + ' \u500b\u5c0d\u8a71'; },
      leads: function (n) { return '\u76e3\u7763 ' + n; }, observes: function (n) { return '\u65c1\u89c0 ' + n; },
      leadsShort: function (n) { return '\u76e3 ' + n; }, observesShort: function (n) { return '\u65c1 ' + n; },
      leadsTiny: function (n) { return '\u76e3' + n; }, observesTiny: function (n) { return '\u65c1' + n; },
      notOpen: '\u672a\u6253\u958b', leadMark: '\u76e3\u7763', watchMark: '\u65c1\u89c0', head: '\u9019\u500b\u5c0d\u8a71\u7684\u4e3b\u7ba1',
      mine: '\u9019\u500b\u4e3b\u7ba1\u7ba1\u8457\u7684\u5c0d\u8a71', more: function (n) { return '\u9084\u6709 ' + n + ' \u689d'; },
      open: function (t) { return '\u6253\u958b\u4e3b\u7ba1\u5c0d\u8a71\uff1a' + t; },
      choose: '\u9078\u64c7\u9019\u500b\u4e3b\u7ba1\u7ba1\u8457\u7684\u5c0d\u8a71',
      waits: function (t) { return '\u5728\u7b49\u300c' + t + '\u300d'; },
      waitsRow: function (n, t, state) {
        return '\u5728\u7b49\u7b2c ' + n + ' \u884c' + (t ? '\u300c' + t + '\u300d' : '') + (state === null ? '\uff08\u6c92\u6709\u9019\u4e00\u884c\uff09'
          : state === 'done' ? '\uff08\u5df2\u5b8c\u6210\uff09' : state === 'dropped' ? '\uff08\u5df2\u653e\u68c4\uff09' : state ? '\uff08' + state + '\uff09' : '');
      },
      doing: function (t) { return '\u5b83\u5728\u505a\uff1a' + t; }
    }
  };
  var DOT = ' \u00b7 ';
  /* SAY's key for `lang`: Traditional Chinese for Taiwan, Hong Kong, Macau and zh-Hant, Simplified Chinese for any other
     Chinese, English otherwise. Agent Plus's src/supervisor-label.js picks its words the same way. */
  var langOf = function (lang) {
    var s = String(lang || '');
    if (!/^(zh|chinese)/i.test(s)) return 'en';
    return /^zh[-_](tw|hk|mo|hant)\b/i.test(s) ? 'zh-tw' : 'zh';
  };
  /* The `lang` attribute for each key of SAY, so that an English page still draws Chinese with Chinese glyphs. */
  var TAG = { en: 'en', zh: 'zh-CN', 'zh-tw': 'zh-TW' };

  var pill = 'display:flex;align-items:center;gap:4px;flex:none;box-sizing:border-box;height:18px;border-radius:9px;font-variant-numeric:tabular-nums;';
  var CSS = '[' + MARK + ']{display:flex;align-items:center;gap:6px;box-sizing:border-box;width:100%;min-width:0;height:26px;'
    + 'margin:0 0 6px;padding:0 8px 0 10px;overflow:hidden;cursor:pointer;user-select:none;font-size:12px;line-height:18px;'
    + 'white-space:nowrap;color:var(--vscode-foreground, #ccc);background:var(--vscode-input-background, #252526);'
    + 'border:1px solid var(--vscode-input-border, var(--vscode-widget-border, rgba(128,128,128,.35)));border-radius:6px;'
    + '--apb-tint:' + TINT.dark + '%;--apb-quiet:' + TINT.dark / 2 + '%;--apb-sup:' + SUP_FILL.dark + ';--apb-edge:0px}'
    + 'body.vscode-light [' + MARK + '],body.vscode-high-contrast-light [' + MARK + ']{--apb-tint:' + TINT.light + '%;--apb-quiet:' + TINT.light / 2 + '%;'
    + '--apb-sup:' + SUP_FILL.light + '}'
    + 'body.vscode-light [' + MARK + '],body.vscode-light [' + MARK + '-list],body.vscode-high-contrast-light [' + MARK + '],'
    + 'body.vscode-high-contrast-light [' + MARK + '-list]{--apb-deep-doing:' + DEEP.doing + '%;--apb-deep-discussing:' + DEEP.discussing + '%}'
    /* On the black or white of a high contrast theme a bubble's tint barely shows, and waiting's half-strength tint
       least of all, so each bubble there is outlined in the theme's contrast border, and so is the supervisor label's
       grey. The outline comes out of their padding, so it takes no room from the label's text. */
    + 'body.vscode-high-contrast [' + MARK + '],body.vscode-high-contrast-light [' + MARK + ']{--apb-edge:1px}'
    + 'body.vscode-high-contrast [' + MARK + '] .apb-b,body.vscode-high-contrast-light [' + MARK + '] .apb-b,'
    + 'body.vscode-high-contrast [' + MARK + '] .apb-sup,body.vscode-high-contrast-light [' + MARK + '] .apb-sup{border:var(--apb-edge) solid var(--vscode-contrastBorder, transparent)}'
    + '[' + MARK + ']:hover{border-color:var(--vscode-focusBorder, #007fd4)}'
    + '[' + MARK + ']:focus-visible{outline:1px solid var(--vscode-focusBorder, #007fd4);outline-offset:-1px}'
    + '[' + MARK + '] svg{display:block;flex:none}'
    + '.apb-icon{display:flex;flex:none;color:' + MUTED + '}'
    + '.apb-name{flex:none;font-weight:700}'
    + '.apb-b{' + pill + 'padding:0 calc(7px - var(--apb-edge)) 0 calc(5px - var(--apb-edge))}'
    + '.apb-text{flex:1 1 0;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
    + '.apb-dim{color:' + MUTED + '}'
    + '.apb-gap{flex:1 1 0;min-width:0}'
    + '.apb-q{' + pill + 'padding:0 8px 0 5px;font-weight:600;color:' + ASK_TEXT + ';background:' + ASK + '}'
    + 'body.vscode-high-contrast-light .apb-q{color:#fff}'
    + '.apb-q:hover{background:color-mix(in srgb, ' + ASK + ' 82%, white)}'
    + '.apb-q:focus-visible{outline:1px solid var(--vscode-focusBorder, #007fd4);outline-offset:1px}'
    + '.apb-q .apb-icon{color:inherit}'
    + '.apb-sup{' + pill + 'flex:0 1 auto;min-width:0;overflow:hidden;padding:0 calc(8px - var(--apb-edge)) 0 calc(5px - var(--apb-edge));background:var(--apb-sup)}'
    + '.apb-sup .apb-text{flex:0 1 auto}'
    + '.apb-sup-dim{flex:none;color:' + MUTED + '}'
    + '.apb-sup[data-fit=words] .apb-sup-dim,.apb-sup[data-fit=icon] .apb-sup-dim,.apb-sup[data-fit=icon] .apb-text{display:none}'
    + '.apb-sup[data-fit=icon]{padding:0 calc(5px - var(--apb-edge))}'
    + '.apb-sup[data-fit=none]{display:none}'
    + '.apb-sup[role=button]:hover .apb-text{text-decoration:underline}'
    + '.apb-sup[role=button]:focus-visible{outline:1px solid var(--vscode-focusBorder, #007fd4);outline-offset:1px}'
    + '.apb-chev{display:flex;flex:none;color:' + MUTED + '}'
    + '[' + MARK + ']:hover .apb-chev{color:var(--vscode-foreground, #ccc)}'
    + '[' + MARK + '-list]{position:fixed;z-index:1000;pointer-events:none;box-sizing:border-box;max-width:420px;padding:6px 8px;'
    + 'font-size:12px;line-height:18px;color:var(--vscode-foreground, #ccc);'
    + 'background:var(--vscode-editorHoverWidget-background, var(--vscode-editorWidget-background, #252526));'
    + 'border:1px solid var(--vscode-editorHoverWidget-border, var(--vscode-widget-border, #454545));border-radius:6px}'
    + '.apb-now{white-space:normal;overflow-wrap:anywhere;margin:0 0 4px}'
    + '.apb-li{display:flex;align-items:center;gap:5px;white-space:nowrap;overflow:hidden}'
    + '.apb-li .apb-text{flex:1;min-width:0}'
    + '.apb-li{flex-wrap:wrap;row-gap:0}'
    + '.apb-wait{flex:0 0 100%;box-sizing:border-box;min-width:0;padding-left:19px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:' + MUTED + '}'
    + '.apb-wait[role=link]{cursor:pointer;color:var(--vscode-textLink-foreground, #3794ff)}'
    + '.apb-wait[role=link]:hover{text-decoration:underline;color:var(--vscode-textLink-activeForeground, var(--vscode-textLink-foreground, #3794ff))}'
    + '.apb-head,.apb-more{color:' + MUTED + '}';

  var plural = function (n, one, many) { return n + ' ' + (n === 1 ? one : many); };

  /* The supervisor label for `sup` (supervisors in the summary), or null: { text, short, tiny, dim, target, self, list }.
     `short`, then `tiny`, take the place of `text` when it does not fit: the lead's title alone, or the shorter forms
     of a supervisor's own label. `target` is the lead to open, null for a label that names none; `self` is the
     supervisor's { sourceId, sessionId }, for onManaged. */
  function supervisorOf(sup, compact, lang) {
    if (!sup || typeof sup !== 'object') return null;
    var w = SAY[langOf(lang)], zh = langOf(lang) !== 'en';
    var manages = Math.max(0, Math.floor(+sup.manages || 0));
    var who = function (x) {
      if (!x || typeof x !== 'object' || !x.sessionId) return null;
      return { sourceId: String(x.sourceId || ''), sessionId: String(x.sessionId), title: String(x.title || '') || String(x.sessionId), open: x.open !== false };
    };
    var each = function (v) {
      var out = [], list = Array.isArray(v) ? v : [];
      for (var k = 0; k < list.length; k++) { var y = who(list[k]); if (y) out.push(y); }
      return out;
    };
    var mark = function (x, m) {
      var tail = x.open ? m : m + (zh ? '\uff0c' : ', ') + w.notOpen;
      return x.title + (zh ? '\uff08' + tail + '\uff09' : ' (' + tail + ')');
    };
    var lead = who(sup.lead), watching = each(sup.observers);
    var leading = each(sup.leading), observing = each(sup.observing);
    if (leading.length || observing.length) {
      var full = [], brief = [], least = [], mine = [];
      if (leading.length) { full.push(w.leads(leading.length)); brief.push(w.leadsShort(leading.length)); least.push(w.leadsTiny(leading.length)); }
      if (observing.length) { full.push(w.observes(observing.length)); brief.push(w.observesShort(observing.length)); least.push(w.observesTiny(observing.length)); }
      for (var a = 0; a < leading.length && mine.length < MAX_LIST; a++) mine.push({ state: 'compass', text: mark(leading[a], w.leadMark), depth: 1 });
      for (var o = 0; o < observing.length && mine.length < MAX_LIST; o++) mine.push({ state: 'compass', text: mark(observing[o], w.watchMark), depth: 1 });
      var rest = leading.length + observing.length - mine.length;
      var me = sup.self && typeof sup.self === 'object' && sup.self.sourceId && sup.self.sessionId
        ? { sourceId: String(sup.self.sourceId), sessionId: String(sup.self.sessionId) } : null;
      return { text: (compact ? brief : full).join(DOT), short: (compact ? least : brief).join(DOT), tiny: compact ? '' : least.join(DOT), dim: '', target: null,
        self: me, list: { now: '', head: w.mine, rows: mine, more: rest, tail: rest ? w.more(rest) : '' } };
    }
    /* A core without `leading` and `observing` gives only the count. */
    if (manages && !Array.isArray(sup.leading) && !Array.isArray(sup.observing)) {
      var all = w.manages(manages);
      return { text: compact ? String(manages) : all, short: '', dim: '', target: null, self: null, list: { now: '', head: all, rows: [], more: 0 } };
    }
    if (!lead && !watching.length) return null;
    var rows = [];
    if (lead) rows.push({ state: 'compass', text: mark(lead, w.leadMark), depth: 1 });
    for (var j = 0; j < watching.length && rows.length < MAX_LIST; j++) rows.push({ state: 'compass', text: mark(watching[j], w.watchMark), depth: 1 });
    var more = Math.max(0, (lead ? 1 : 0) + watching.length - rows.length);
    var list = { now: '', head: w.head, rows: rows, more: more };
    if (!lead) return { text: w.none, short: '', dim: '', target: null, self: null, list: list };
    return { text: compact ? lead.title : w.lead(lead.title), short: compact ? '' : lead.title, dim: lead.open ? '' : w.notOpen,
      target: { sourceId: lead.sourceId, sessionId: lead.sessionId, title: lead.title }, self: null, list: list };
  }

  /* What an `open` row's `awaits` adds to its line in a hover list, or null: { wait, link }. `wait` is the words, `link`
     what a click opens, { kind: 'session', sourceId, sessionId, title, doing } or { kind: 'row', row }. */
  function waitOf(a, lang) {
    if (!a || typeof a !== 'object') return null;
    var w = SAY[langOf(lang)];
    if (a.kind === 'row' && a.number) {
      var state = a.state === null ? null : typeof a.state === 'string' ? a.state : '';
      return { wait: w.waitsRow(String(a.number), String(a.title || ''), state), link: { kind: 'row', row: String(a.number) } };
    }
    if (a.kind === 'session' && a.sessionId) {
      var title = String(a.title || '') || String(a.sessionId);
      return { wait: w.waits(title), link: { kind: 'session', sourceId: String(a.sourceId || ''), sessionId: String(a.sessionId), title: title,
        doing: a.doing ? w.doing(String(a.doing)) : '' } };
    }
    return null;
  }

  /*
   * What the bar draws for `summary` at `width`, or null for no bar:
   *   { compact, bubbles: [{ state, n }], done, questions, supervisor, label, lists }
   * `lists` holds the hover list of each part, under the bubble's state, 'ask' for "to decide", 'sup' for the
   * supervisor label and '' for the rest of the bar, each { now, head, rows: [{ state, text, depth, wait, link }], more };
   * `wait` and `link` are on a row that names what it waits for (waitOf).
   * `wasCompact` is the form drawn last, for the hysteresis. A summary without `asking` (from a core older than the
   * bubbles) counts its asking rows in their states' bubbles too.
   */
  function model(summary, width, wasCompact, lang) {
    var s = summary;
    if (!s || typeof s !== 'object' || !(s.total > 0 || s.allDone)) return null;
    var counts = s.counts || {}, asking = s.asking || {};
    var compact = width > 0 && width < (wasCompact ? COMPACT_BELOW + HYSTERESIS : COMPACT_BELOW);
    var q = +s.questions || 0;
    var open = Array.isArray(s.open) ? s.open : [];
    var rows = [];
    for (var j = 0; j < open.length; j++) {
      var r = open[j];
      if (r && r.title) {
        var aim = waitOf(r.awaits, lang);
        rows.push({ state: r.state, text: (r.number ? r.number + ' ' : '') + r.title, depth: Math.max(1, +r.depth || 1), asks: !!r.asks,
          wait: aim ? aim.wait : '', link: aim ? aim.link : null });
      }
    }
    /* A row waiting for the user's answer is listed with the question mark, as the work plan view draws it. */
    var take = function (list) {
      var out = [];
      for (var k = 0; k < list.length && out.length < MAX_LIST; k++) {
        var it = { state: list[k].asks ? 'question' : list[k].state, text: list[k].text, depth: list[k].depth };
        if (list[k].wait) { it.wait = list[k].wait; it.link = list[k].link; }
        out.push(it);
      }
      return out;
    };
    var left = Math.max(0, (+s.total || 0) - (+s.done || 0));
    var now = s.current && s.current.title ? (s.current.number ? s.current.number + ' ' : '') + s.current.title : '';
    var lists = {};
    if (left) {
      var all = take(rows);
      lists[''] = { now: s.allDone ? '' : now, head: plural(left, 'row', 'rows') + ' not done', rows: all, more: Math.max(0, left - all.length) };
    }
    var bubbles = [], said = [];
    for (var i = 0; i < BUBBLES.length; i++) {
      var state = BUBBLES[i];
      var n = Math.max(0, (+counts[state] || 0) - (+asking[state] || 0));
      if (!n) continue;
      bubbles.push({ state: state, n: n });
      said.push(n + ' ' + WORD[state]);
      var mine = [];
      for (var m = 0; m < rows.length; m++) {
        if (rows[m].state === state && !rows[m].asks) mine.push({ state: state, text: rows[m].text, depth: 1, wait: rows[m].wait, link: rows[m].link });
      }
      var shown = take(mine);
      lists[state] = { now: '', head: n + ' ' + WORD[state], rows: shown, more: Math.max(0, n - shown.length) };
    }
    if (q) {
      var asks = Array.isArray(s.asks) ? s.asks : [], qs = [];
      for (var a = 0; a < asks.length; a++) {
        var x = asks[a];
        if (x && (x.question || x.title)) qs.push({ state: 'question', text: (x.number ? x.number + ' ' : '') + (x.question || x.title), depth: 1 });
      }
      var shownQ = take(qs);
      lists.ask = { now: '', head: plural(q, 'question', 'questions') + ' for you', rows: shownQ, more: Math.max(0, q - shownQ.length) };
    }
    var sup = supervisorOf(s.supervisors, compact, lang);
    if (sup) lists.sup = sup.list;
    var label = 'Work plan: ' + (s.allDone ? 'all rows done' : said.length ? said.join(', ') : plural(left, 'row', 'rows') + ' open')
      + (q ? '; ' + plural(q, 'question waits', 'questions wait') + ' for your answer' : '')
      + (sup ? '; ' + supervisorOf(s.supervisors, false, lang).text + (sup.dim ? ' ' + sup.dim : '') : '');
    return {
      compact: compact,
      bubbles: bubbles,
      done: !!s.allDone,
      questions: q ? (compact ? String(q) : SAY[langOf(lang)].decide(q)) : '',
      supervisor: sup ? { text: sup.text, short: sup.short, tiny: sup.tiny || '', dim: sup.dim, target: sup.target, self: sup.self } : null,
      label: label,
      lists: lists
    };
  }

  var styled = {};
  function ensureStyle(doc) {
    var head = doc.head || doc.documentElement;
    if (!head) return;
    if (styled.doc === doc && styled.el && styled.el.parentNode) return;
    var el = doc.createElement('style');
    el.setAttribute(MARK + '-style', '1');
    el.textContent = CSS;
    head.appendChild(el);
    styled = { doc: doc, el: el };
  }

  var part = function (doc, tag, cls, text) {
    var e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };
  var icon = function (doc, name, color) {
    var e = part(doc, 'span', 'apb-icon');
    if (color) e.style.color = color;
    e.innerHTML = ICON[name] || ICON.todo;
    return e;
  };
  /* The colour of a state's icon in a bubble or the hover list ('question' for a row waiting for the user's answer). */
  var ink = function (state) {
    var deep = state === 'question' ? 'discussing' : state, c = state === 'question' ? ASK : COLOR[state];
    return DEEP[deep] ? 'color-mix(in srgb, ' + c + ', black var(--apb-deep-' + deep + ', 0%))' : c;
  };

  /*
   * A bar for document `doc`. `opts.onOpen()` runs on a click on the bar or Enter on it, `opts.onAnswer()` on a click
   * on "to decide", `opts.onSupervisor({ sourceId, sessionId, title })` on a click on a supervisor label that names
   * the lead, and `opts.onManaged({ sourceId, sessionId })` on a click on a supervisor's own label, with that
   * supervisor's ids; `opts.onConversation({ sourceId, sessionId, title })` on a click on the conversation a row waits
   * for in a hover list, `opts.onSupervisor` in its place when the page gives no onConversation, and `opts.onOpen({ row })`
   * on a click on the row a row waits for; `opts.css` is added to the bar's own style, for a page that wants it closer to
   * its input box, and `opts.lang` is the language of the supervisor label, of "to decide" and of what a row waits for
   * (langOf). Returns { el, update(summary), fit(width), language(lang), model(), destroy() }.
   */
  function create(doc, opts) {
    var o = opts || {};
    ensureStyle(doc);
    var el = doc.createElement('div');
    el.setAttribute(MARK, '1');
    el.setAttribute('role', 'button');
    el.setAttribute('tabindex', '0');
    if (o.css) el.style.cssText = o.css;
    el.style.display = 'none';
    var shown = null, summary = null, width = 0, compact = false, drawn = '', list = null, timer = 0, hovering = false, key = '';
    var linger = 0;
    var paintedWidth = -1, lang = o.lang, supText = null;
    var win = doc.defaultView || (typeof window === 'object' ? window : null);
    var call = function (fn) { if (typeof fn === 'function') { try { fn(); } catch (e) { /* the page's own handler */ } } };

    function hideList() {
      if (timer) { clearTimeout(timer); timer = 0; }
      if (linger) { clearTimeout(linger); linger = 0; }
      if (list && list.parentNode) list.parentNode.removeChild(list);
      list = null;
    }
    /* The pointer left the bar or a list it can click in: the list goes, after LINGER_MS when it holds a link, so that
       the pointer can cross the gap to it. */
    function leave() {
      if (linger) { clearTimeout(linger); linger = 0; }
      var done = function () { linger = 0; hovering = false; key = ''; hideList(); };
      if (list && list.getAttribute(MARK + '-links') === '1') linger = setTimeout(done, LINGER_MS);
      else done();
    }
    /* What a click on the words of row `r` in a hover list calls, or null when the page gives no callback for it. */
    function follow(r) {
      var to = r.link;
      if (!to) return null;
      if (to.kind === 'row') {
        return typeof o.onOpen === 'function' ? function () { o.onOpen({ row: to.row }); } : null;
      }
      var fn = typeof o.onConversation === 'function' ? o.onConversation : typeof o.onSupervisor === 'function' ? o.onSupervisor : null;
      return fn ? function () { fn({ sourceId: to.sourceId, sessionId: to.sessionId, title: to.title }); } : null;
    }
    function showList() {
      timer = 0;
      var l = hovering && shown && shown.lists ? shown.lists[key] : null;
      if (!l || !el.parentNode || !doc.body) return;
      if (list && list.parentNode) list.parentNode.removeChild(list);
      var box = part(doc, 'div', '');
      box.setAttribute(MARK + '-list', '1');
      if (l.now) box.appendChild(part(doc, 'div', 'apb-now', l.now));
      box.appendChild(part(doc, 'div', 'apb-head', l.head));
      var links = false;
      for (var i = 0; i < l.rows.length; i++) {
        var r = l.rows[i], li = part(doc, 'div', 'apb-li');
        li.style.paddingLeft = ((r.depth - 1) * 12) + 'px';
        li.appendChild(icon(doc, r.state, ink(r.state)));
        li.appendChild(part(doc, 'span', 'apb-text', r.text));
        if (r.wait) {
          var wt = part(doc, 'span', 'apb-wait', r.wait), go = follow(r);
          wt.lang = TAG[langOf(lang)];
          if (r.link && r.link.doing) wt.title = r.link.doing;
          if (go) {
            links = true;
            wt.setAttribute('role', 'link');
            wt.setAttribute('data-' + r.link.kind, r.link.kind === 'row' ? r.link.row : r.link.sessionId);
            wt.addEventListener('click', (function (run) {
              return function (ev) { ev.preventDefault(); ev.stopPropagation(); hideList(); hovering = false; key = ''; call(run); };
            })(go));
          }
          li.appendChild(wt);
        }
        box.appendChild(li);
      }
      if (links) {
        box.setAttribute(MARK + '-links', '1');
        box.style.pointerEvents = 'auto';
        box.addEventListener('mouseenter', function () { if (linger) { clearTimeout(linger); linger = 0; } });
        box.addEventListener('mouseleave', leave);
      }
      if (l.more) box.appendChild(part(doc, 'div', 'apb-more', l.tail || 'and ' + l.more + ' more' + (key ? '' : ' open')));
      doc.body.appendChild(box);
      list = box;
      var at = null, size = null;
      try { at = el.getBoundingClientRect(); size = box.getBoundingClientRect(); } catch (e) { at = null; }
      if (!at || !size) return;
      var vw = (win && +win.innerWidth) || 0, vh = (win && +win.innerHeight) || 0;
      var left = Math.max(8, vw ? Math.min(vw - (size.width || 0) - 8, at.left || 0) : at.left || 0);
      var above = (at.top || 0) - (size.height || 0) - 6;
      box.style.left = Math.round(left) + 'px';
      box.style.top = Math.round(above >= 8 || !vh ? Math.max(8, above) : Math.min(vh - (size.height || 0) - 8, (at.bottom || 0) + 6)) + 'px';
    }

    function paint() {
      paintedWidth = width;
      var m = model(summary, width, compact, lang);
      shown = m;
      if (!m) {
        drawn = '';
        el.style.display = 'none';
        hideList();
        return;
      }
      compact = m.compact;
      if (el.style.display === 'none') el.style.display = '';
      var json = JSON.stringify(m);
      if (json === drawn) { fitLabel(); return; }
      drawn = json;
      supText = null;
      while (el.firstChild) el.removeChild(el.firstChild);
      el.setAttribute('aria-label', m.label);
      el.setAttribute('data-compact', m.compact ? '1' : '0');
      el.appendChild(icon(doc, 'list', ''));
      if (!m.compact) el.appendChild(part(doc, 'span', 'apb-name', 'Plan'));
      for (var i = 0; i < m.bubbles.length; i++) {
        var b = part(doc, 'span', 'apb-b');
        b.setAttribute('data-state', m.bubbles[i].state);
        b.setAttribute('data-key', m.bubbles[i].state);
        b.style.background = 'color-mix(in srgb, ' + COLOR[m.bubbles[i].state] + (QUIET[m.bubbles[i].state] ? ' var(--apb-quiet)' : ' var(--apb-tint)') + ', transparent)';
        b.appendChild(icon(doc, m.bubbles[i].state, ink(m.bubbles[i].state)));
        b.appendChild(part(doc, 'span', '', String(m.bubbles[i].n)));
        el.appendChild(b);
      }
      if (m.done) {
        el.appendChild(icon(doc, 'done', COLOR.done));
        if (!m.compact) el.appendChild(part(doc, 'span', 'apb-text apb-dim', 'All rows done'));
      }
      el.appendChild(part(doc, 'span', 'apb-gap'));
      if (m.questions) {
        var q = part(doc, 'span', 'apb-q');
        q.setAttribute('role', 'button');
        q.setAttribute('tabindex', '0');
        q.setAttribute('data-key', 'ask');
        q.setAttribute('aria-label', 'Answer the questions in the plan');
        q.lang = TAG[langOf(lang)];
        q.appendChild(icon(doc, 'question', ''));
        q.appendChild(part(doc, 'span', '', m.questions));
        q.addEventListener('click', function (ev) { ev.preventDefault(); ev.stopPropagation(); hideList(); call(o.onAnswer); });
        q.addEventListener('keydown', function (ev) {
          if (ev.key !== 'Enter' && ev.key !== ' ') return;
          ev.preventDefault(); ev.stopPropagation(); call(o.onAnswer);
        });
        el.appendChild(q);
      }
      if (m.supervisor) {
        var sp = part(doc, 'span', 'apb-sup');
        sp.setAttribute('data-key', 'sup');
        var target = m.supervisor.target, self = m.supervisor.self, go = null;
        if (target && typeof o.onSupervisor === 'function') {
          sp.setAttribute('aria-label', SAY[langOf(lang)].open(target.title));
          go = function () { var t = target; call(function () { o.onSupervisor({ sourceId: t.sourceId, sessionId: t.sessionId, title: t.title }); }); };
        } else if (self && typeof o.onManaged === 'function') {
          sp.setAttribute('aria-label', SAY[langOf(lang)].choose);
          go = function () { var t = self; call(function () { o.onManaged({ sourceId: t.sourceId, sessionId: t.sessionId }); }); };
        }
        if (go) {
          sp.setAttribute('role', 'button');
          sp.setAttribute('tabindex', '0');
          sp.addEventListener('click', function (ev) { ev.preventDefault(); ev.stopPropagation(); hideList(); go(); });
          sp.addEventListener('keydown', function (ev) {
            if (ev.key !== 'Enter' && ev.key !== ' ') return;
            ev.preventDefault(); ev.stopPropagation(); go();
          });
        }
        sp.lang = TAG[langOf(lang)];
        sp.appendChild(icon(doc, 'compass', ''));
        var words = part(doc, 'span', 'apb-text', m.supervisor.text);
        sp.appendChild(words);
        if (m.supervisor.dim) sp.appendChild(part(doc, 'span', 'apb-sup-dim', m.supervisor.dim));
        sp.setAttribute('data-fit', 'all');
        el.appendChild(sp);
        supText = { el: words, box: sp, dim: !!m.supervisor.dim, full: m.supervisor.text, short: m.supervisor.short, tiny: m.supervisor.tiny };
      }
      if (!m.compact) {
        var chev = icon(doc, 'chevron', '');
        chev.className = 'apb-chev';
        el.appendChild(chev);
      }
      if (list) showList();
      fitLabel();
    }
    /* Shows as much of the supervisor label as has room, in the order the header comment lists. A step is taken only
       while the words still overflow: each shorter form right away, and the rest only once the text is under
       READABLE. Runs on each paint; when the whole label fits, it measures the words and writes nothing. */
    function fitLabel() {
      if (!supText) return;
      var t = supText.el, box = supText.box;
      /* The words get a pixel of slack for their rounding; the capsule none, so that its right padding is never cut. */
      var over = function (e, slack) { try { return e.scrollWidth > e.clientWidth + slack; } catch (err) { return false; } };
      var least = 0;
      var cramped = function () {
        if (!over(t, 1)) return false;
        if (!least) {
          var size = 0;
          try { size = parseFloat(win.getComputedStyle(t).fontSize); } catch (e) { size = 0; }
          least = READABLE * (size > 0 ? size : 12);
        }
        return !(t.clientWidth >= least);
      };
      var fit = function (how) { if (box.getAttribute('data-fit') !== how) box.setAttribute('data-fit', how); };
      fit('all');
      if (t.textContent !== supText.full) t.textContent = supText.full;
      var forms = [supText.short, supText.tiny];
      for (var i = 0; i < forms.length && over(t, 1); i++) if (forms[i]) t.textContent = forms[i];
      if (!cramped()) return;
      if (supText.dim) {
        fit('words');
        if (!cramped()) return;
      }
      fit('icon');
      if (over(box, 0)) fit('none');
    }

    var keyOf = function (target) {
      for (var n = target; n && n !== el; n = n.parentNode) {
        var k = n.getAttribute ? n.getAttribute('data-key') : null;
        if (k) return k;
      }
      return '';
    };
    el.addEventListener('click', function (ev) { ev.preventDefault(); hideList(); call(o.onOpen); });
    el.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      ev.preventDefault(); call(o.onOpen);
    });
    el.addEventListener('mouseover', function (ev) {
      if (linger) { clearTimeout(linger); linger = 0; }
      var next = keyOf(ev.target);
      if (hovering && next === key && (list || timer)) return;
      var showing = !!list;
      hovering = true;
      key = next;
      hideList();
      if (showing) showList();
      else timer = setTimeout(showList, HOVER_MS);
    });
    el.addEventListener('mouseleave', leave);

    var watcher = null;
    if (win && typeof win.ResizeObserver === 'function') {
      try {
        watcher = new win.ResizeObserver(function () {
          var w = 0;
          try { w = el.getBoundingClientRect().width; } catch (e) { w = 0; }
          if (w > 0) bar.fit(w);
        });
        watcher.observe(el);
      } catch (e) { watcher = null; }
    }

    var bar = {
      el: el,
      /* The summary to draw, or null to hide the bar. */
      update: function (next) {
        var s = next && typeof next === 'object' ? next : null;
        /* The last paint drew this summary at this width; model() reads only those and the form that paint chose, so it
           would draw the same bar. */
        if (s === summary && width === paintedWidth) return;
        summary = s;
        paint();
      },
      /* For a page that knows the bar's width before the bar is laid out. */
      fit: function (w) {
        var next = +w > 0 ? +w : 0;
        if (!next || next === width) return;
        width = next;
        paint();
      },
      language: function (next) {
        if (next === lang) return;
        lang = next;
        paint();
      },
      model: function () { return shown; },
      destroy: function () {
        hideList();
        if (watcher) { try { watcher.disconnect(); } catch (e) { /* gone */ } watcher = null; }
        if (el.parentNode) el.parentNode.removeChild(el);
      }
    };
    return bar;
  }

  return { COMPACT_BELOW: COMPACT_BELOW, HYSTERESIS: HYSTERESIS, MAX_LIST: MAX_LIST, BUBBLES: BUBBLES, WORD: WORD, COLOR: COLOR, TINT: TINT, QUIET: QUIET,
    DEEP: DEEP, ASK: ASK, ASK_TEXT: ASK_TEXT, SUP_FILL: SUP_FILL, READABLE: READABLE, HOVER_MS: HOVER_MS, LINGER_MS: LINGER_MS, MARK: MARK, SAY: SAY,
    langOf: langOf, waitOf: waitOf, model: model, create: create };
})();
if (typeof module === 'object' && module) module['exports'] = agentPlusPlanBar;

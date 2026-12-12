# BSD 3-Clause License
# Copyright (c) 2026, Xnerv Wang
# All rights reserved.
# Source: vscode-agent-plus shared/plugin/hooks/supervising.py; sync-shared.js copies it, so edit it there.

"""A supervisor's requests for the conversations it looks after (Agent Plus's docs/protocol.md, "Supervisors in any
agent"): pass the user's words on to a conversation or rename it (request_relay), change the supervisor's own list
(request_manage), take a conversation over (request_take_lead), hand one over (request_hand_over) and change the model
or effort a conversation uses (request_model). steward-relay.py runs them for a Claude Code supervisor, with "command"
as `via`; Codex Plus's MCP tools and OpenCode Agent Plus's plugin tools call them with "tool" and the caller's key,
"codex:<thread>" or "opencode-plus:<session id>".

Each writes one request, <id>.v4.json in the relay folder of Claude Code Plus's plugin data directory
(steward_table.claude_data_dir()), which a Claude Code Plus window takes by renaming it and answers with
<id>.result.json. The request has the fields steward-relay.py writes, plus three: `caller`, the caller's key, the same
as `steward`; `via`; and `call`, the tool's or the command's parameters with their defaults filled in, which the window
passes to Agent Plus's confirmRequest() for a caller that is not a Claude Code conversation.

Before it writes a request, a function makes the same checks as steward-relay.py: a conversation another supervisor
leads, a title the rules refuse, a take-over the user was not asked about, a hand-over by anyone but the lead handing
the conversation over, a model or effort the conversation's model record does not offer. A check that fails gives
"refused" and writes nothing. Each result is a dict with "outcome" and "reason": the window's answer unchanged, or one
of "refused", "already" (nothing to do: this supervisor already leads the conversation, the conversation is being handed
over to this supervisor, or it uses that model and effort already), "untaken" (no window took the request within `wait`
seconds, which withdraws it), "unclear" (a window took it and gave no answer within `claimed_wait` seconds of taking it)
and "failed" (the request could not be written). "local" holds what describe() needs to say it: the kind, the action,
the conversation's key and name, `via`, the check that refused ("check") and any note to give first ("notes").

succeeded(result, kind) is true when steward-relay.py would exit 0 for that result.

The table is read here (steward_table.py) only to make those checks; the window reads it again before it acts.
"""
import json
import os
import time
import uuid

from plan_common import (check_title, listed, model_choice, model_name, note_renamed, read_model, read_title,
                         recent_titling, title_fault, title_rule, write_atomic)
import steward_table

RELAY_DIR = "relay"
# Windows of older builds take only <id>.json, so they never run a request that carries a lead term.
REQUEST_SUFFIX = ".v4.json"
RESULT_SUFFIX = ".result.json"
WAIT = 15.0
# A send to another agent's conversation waits for Agent Plus's deliver(), about 40 seconds, once the window has found
# the call.
RELAY_CLAIMED_WAIT = 50.0
CLAIMED_WAIT = 25.0
POLL = 0.25
TOOLS = {"relay": "supervise_relay", "manage": "supervise_manage", "take-lead": "supervise_take_lead",
         "hand-over": "supervise_hand_over", "model": "supervise_model"}
ACTIONS = ("send", "rename")
OPS = ("take", "drop", "all", "new")
SWITCH_VALUES = ("on", "off")

SAID = {
    "submitted": "Sent: it was typed into the conversation's message input and sent as the user's message.",
    "notReceived": "Not sent",
    "uncertain": "Unclear whether it was sent",
    "refused": "Not sent",
    # The panel did not answer, so Claude Code Plus keeps the message to send it once the panel does (its src/relay.js).
    "queued": "Queued, not sent yet",
}
DROPPED = "This message replaces your earlier one, which the panel had not taken yet: %s."
SENT_OTHER = "Sent: it reached the conversation as the user's message."
DRAFTED = "Not sent: the text was left in the conversation's message input as a draft."
TICKED = " It is now ticked for you in the Supervisor panel."
# Printed before a rename or a title suggestion that comes less than 30 minutes after this supervisor's last one.
SOON = ("Your last rename or title suggestion was %s ago. Within 30 minutes of one, rename or suggest another title "
        "only after the user agrees.")
# Added to a refusal while the user's title stands.
SUGGEST_FIRST = (" Record it first with steward-relay.py --suggest-title %s, the title on the first line and the reason "
                 "after it. Once the user agrees, rename with --rename %s --said-at <the time of their message>.")
SUGGEST_FIRST_TOOL = " Once the user agrees, rename it with supervise_relay, action rename and asked true."
# A window of an older build shows the conversation but leaves a <id>.v4.json request alone.
OLD_BUILD = (' The VS Code window "%s" shows it but took no request; it may run an older build of Claude Code Plus, which does '
             "not take requests from this one. Ask the user to reload that window.")
UNTAKEN_SHOWING = "no VS Code window that shows that conversation took the request."
UNTAKEN_RESUME = " If no window has it open, --resume opens it."
UNTAKEN_SUPERVISOR = "no VS Code window showing this supervisor conversation took the request."
# For a Codex or OpenCode supervisor (docs/protocol.md, "Codex and OpenCode supervisors").
UNTAKEN_ELSEWHERE = ("no VS Code window took the request within %s. A supervisor outside Claude Code acts "
                     "through Claude Code Plus, so it needs that extension installed on this machine and open in a "
                     "VS Code window.")
UNCLEAR = "a window took the request but gave no answer in time."
UNCLEAR_TOOL = "a VS Code window took the request but gave no answer within %s."

windows = steward_table.open_windows


def shows(w, sid):
    return sid in [str(s).lower() for s in listed(w.get("sessions"))]


def title(table, key):
    return steward_table.title_of(table, key) or key


def end(reason):
    """`reason` as the end of a sentence: the window's reasons end with their own full stop, older ones do not."""
    reason = str(reason).rstrip()
    return reason if reason.endswith((".", "?", "!")) else reason + "."


def _seconds(n):
    n = max(1, int(round(n)))
    return "1 second" if n == 1 else "%d seconds" % n


def _tool(via):
    return via == "tool"


def _ask_how(key, via):
    return ("call supervise_take_lead with key %s and ask true" % key if _tool(via)
            else "run steward-relay.py --take-lead %s --ask and ask the user" % key)


def not_lead(table, me, key, via="command"):
    """The window's reason for refusing what supervisor `me` asks of `key` when another supervisor leads it and `me`
    only observes it; "" when `me` leads it or does not manage it, or when the table as read now gives it no lead."""
    lead = steward_table.lead_of(table, key)
    if steward_table.role_of(table, me, key) != "observer" or not lead:
        return ""
    pending = (steward_table.lead_entry(table, key) or {}).get("pending") or {}
    old = steward_table.name_of(table, lead)
    if pending.get("to") == me:
        return '"%s" is being handed over from %s to you; send it nothing until a notice says you lead it.' % (title(table, key), old)
    return '"%s" is led by %s; you observe it. To act on it, %s.' % (title(table, key), old, _ask_how(key, via))


def take_lead_check(table, me, key, asking, via="command"):
    """(outcome, reason) when a take-over cannot go ahead with the table as it is now: "already" when there is nothing to
    do, "refused" otherwise; None when the window decides."""
    t = title(table, key)
    if steward_table.lead_of(table, key) == me:
        return "already", 'You already lead "%s"; act on it as the user asked.' % t
    if asking or getattr(table, "version", 0) < 4:
        return None
    again = (" Ask the user again with supervise_take_lead, key %s and ask true." % key if _tool(via)
             else " Ask the user again with --take-lead %s --ask." % key)
    pending = (steward_table.lead_entry(table, key) or {}).get("pending") or {}
    lead = steward_table.lead_of(table, key)
    if pending and lead:
        old = steward_table.name_of(table, lead)
        if pending.get("to") == me:
            return "already", '"%s" is being handed over from %s to you; send it nothing until a notice says you lead it.' % (t, old)
        return "refused", '"%s" is being handed over from %s to %s.' % (t, old, steward_table.name_of(table, pending.get("to")))
    ticket = getattr(table, "tickets", {}).get(me + " " + key)
    if not ticket:
        return "refused", 'you have not asked the user whether to take over "%s".%s' % (t, again)
    if time.time() * 1000 - ticket["at"] >= steward_table.TICKET_SECONDS * 1000:
        return "refused", 'you asked the user about taking over "%s" more than 30 minutes ago.%s' % (t, again)
    if ticket["term"] != steward_table.term_of(table, key):
        return "refused", 'the lead of "%s" changed after you asked the user.%s' % (t, again)
    return None


def hand_over_check(table, me, key, via="command"):
    """The window's reason for refusing a hand-over of `key` from `me`, when the table shows another supervisor is the
    lead handing it over, or ""."""
    e = steward_table.lead_entry(table, key) or {}
    lead = steward_table.lead_of(table, key)
    if not e.get("pending") or not lead or lead == me:
        return ""
    how = "call supervise_hand_over for it" if _tool(via) else "run --hand-over"
    return "Only %s, the lead handing \"%s\" over, can %s." % (steward_table.name_of(table, lead), title(table, key), how)


def plan_of(data, table, key):
    """The plan file of conversation `key`, beside which its title records are kept: in `data` for a Claude Code
    conversation, where the supervisors' table recorded it for another agent's, or "" when the table has none."""
    if steward_table.is_other(key):
        return next((t["paths"][key] for t in table.values() if t["paths"].get(key)), "")
    return os.path.join(data, key + ".json")


def titling_plan(data, caller):
    """Where supervisor `caller`'s titling record is kept: beside a plan named after it in `data`, through file_name()
    for another agent's supervisor."""
    return os.path.join(data, steward_table.file_name(caller) + ".json")


def title_refusal(plan, key, text, asked, via="command"):
    """Why `text` cannot be the new title of `key`, or "" when check_title passes it."""
    if plan:
        fault = check_title(os.path.basename(plan)[:-len(".json")], text, os.path.dirname(plan), asked)
    else:
        fault = title_fault(text, asked)
    if not fault:
        return ""
    rule = title_rule(read_title(plan)) if plan and not asked else None
    more = (SUGGEST_FIRST_TOOL if _tool(via) else SUGGEST_FIRST % (key, key)) if rule and rule[0] == "user" else ""
    return "%s.%s" % (fault, more)


def minutes(n):
    return "under a minute" if n < 1 else "1 minute" if n == 1 else "%d minutes" % n


def soon_note(mine):
    """SOON for the titling record beside plan `mine`, or "" when its last rename or suggestion is 30 minutes old or
    more."""
    n = recent_titling(mine)
    return SOON % minutes(n) if n is not None else ""


def next_seq(directory, target):
    """One more than the highest sequence number among the requests for `target` still in the relay folder, taken,
    being carried out or not. Best effort: a request written at the same moment can get the same number, and the window
    then orders by time."""
    top = 0
    try:
        names = os.listdir(directory)
    except OSError:
        return 1
    for name in names:
        if name.endswith(RESULT_SUFFIX) or name.endswith(".tmp") or not (name.endswith(".json") or ".taken-" in name or ".doing-" in name):
            continue
        try:
            with open(os.path.join(directory, name), encoding="utf-8") as fh:
                r = json.load(fh)
        except (OSError, ValueError):
            continue
        seq = r.get("seq") if isinstance(r, dict) and r.get("to") == target else None
        if isinstance(seq, int) and not isinstance(seq, bool) and seq > top:
            top = seq
    return top + 1


def write_request(directory, request):
    """Write `request` with its sequence number; (request file, result file)."""
    os.makedirs(directory, exist_ok=True)
    request["seq"] = next_seq(directory, request["to"])
    request_file = os.path.join(directory, request["id"] + REQUEST_SUFFIX)
    write_atomic(request_file, json.dumps(request, ensure_ascii=False))
    return request_file, os.path.join(directory, request["id"] + RESULT_SUFFIX)


def old_build(data, sid):
    """OLD_BUILD for the first window that shows `sid`, or "" when none does."""
    name = next((w.get("name") or "(untitled)" for w in windows(data) if shows(w, sid)), None)
    return OLD_BUILD % name if name is not None else ""


def _answer(path):
    """The window's answer at `path`, removed once read; None until a whole answer is there."""
    try:
        with open(path, encoding="utf-8") as fh:
            got = json.load(fh)
    except (OSError, ValueError):
        return None
    try:
        os.remove(path)
    except OSError:
        pass
    got = dict(got) if isinstance(got, dict) else {}
    got["outcome"] = str(got.get("outcome") or "")
    got["reason"] = str(got.get("reason") or "")
    return got


def wait_for(request_file, result_file, wait, claimed_wait):
    """A window that closes before it starts on a request puts it back under its name; one still there at the end is
    withdrawn too."""
    end_at = time.time() + wait
    taken_at = None
    while True:
        got = _answer(result_file)
        if got is not None:
            return got, "answered"
        now = time.time()
        if taken_at is None and not os.path.exists(request_file):
            taken_at = now
        if taken_at is not None:
            if now >= taken_at + claimed_wait:
                try:
                    os.remove(request_file)
                    return None, "untaken"
                except OSError:
                    return None, "unclear"
        elif now >= end_at:
            try:
                os.remove(request_file)
                return None, "untaken"
            except OSError:
                taken_at = now
                continue
        time.sleep(POLL)


def _result(outcome, reason, local, **more):
    out = {"outcome": outcome, "reason": reason}
    out.update(more)
    out["local"] = local
    return out


def _refused(local, check, reason):
    local["check"] = check
    return _result("refused", reason, local)


def _send(data, request, local, me, wait, claimed_wait, showing=""):
    """Writes `request` and waits; returns the window's answer with "local", or a result of our own. `showing` is
    the conversation whose window should take it, or "" for the window that shows the caller."""
    directory = os.path.join(data, RELAY_DIR)
    local["id"] = request["id"]
    try:
        request_file, result_file = write_request(directory, request)
    except OSError as e:
        return _result("failed", "the request could not be written (%s)." % e, local)
    got, how = wait_for(request_file, result_file, wait, claimed_wait)
    if got is not None:
        local["answered"] = True
        got["local"] = local
        return got
    tool = _tool(local.get("via"))
    if how == "untaken":
        if steward_table.is_other(me):
            reason = UNTAKEN_ELSEWHERE % _seconds(wait)
        elif showing:
            reason = UNTAKEN_SHOWING + (old_build(data, showing) or ("" if tool else UNTAKEN_RESUME))
        else:
            reason = UNTAKEN_SUPERVISOR + old_build(data, me)
        return _result("untaken", reason, local)
    return _result("unclear", UNCLEAR_TOOL % _seconds(claimed_wait) if tool or steward_table.is_other(me) else UNCLEAR, local)


def _start(kind, caller, via, data):
    """(the caller's key, the result's "local", the data directory), the key "" when `caller` names no conversation."""
    me = steward_table.managed_id(caller) if isinstance(caller, str) else ""
    local = {"kind": kind, "via": via if via in ("command", "tool") else "tool", "caller": me, "key": "", "name": "",
             "notes": []}
    return me, local, data or steward_table.claude_data_dir()


def _request(action, key, text, me, via, call, **more):
    request = {"id": str(uuid.uuid4()), "action": action, "to": key, "text": text, "at": int(time.time() * 1000),
               "steward": me}
    request.update(more)
    request.update({"caller": me, "via": via, "call": call})
    return request


def _target(local, to, table=None):
    """The conversation's key parsed from `to`, recorded in `local` with its name; "" when it is not a key."""
    key = steward_table.managed_id(to.strip()) if isinstance(to, str) else ""
    local["key"] = key
    local["name"] = (title(table, key) if table is not None else key) if key else ""
    return key


def _not_a_key(local, to):
    return _refused(local, "key", '%s is neither a Claude Code session id nor a key "<source id>:<session id>".' % (
        to if isinstance(to, str) and to else repr(to)))


def _no_caller(local, caller):
    return _refused(local, "caller", "%s is not a conversation's key, so the request cannot name the supervisor making it." % (
        caller if isinstance(caller, str) and caller else repr(caller)))


def _source_refused(local, key):
    if steward_table.is_other(key) and not steward_table.allowed(key):
        return _refused(local, "source", "a supervisor cannot send to conversations of %s." % steward_table.label_of(key))
    return None


def request_relay(caller, to, text, action="send", asked=False, via="tool", data=None, wait=WAIT,
                  claimed_wait=RELAY_CLAIMED_WAIT, said_at=None):
    """Asks for `text` to be passed on to conversation `to` as the user's message (`action` "send"), or to be its new
    title ("rename"). steward-relay.py also gives `said_at`, the time of the
    user's message in epoch milliseconds, which the window checks in the supervisor's transcript."""
    asked = bool(asked or said_at)
    call = {"tool": TOOLS["relay"], "text": text, "to": to, "action": action, "asked": asked}
    me, local, data = _start("relay", caller, via, data)
    local["action"] = action
    if not me:
        return _no_caller(local, caller)
    if action not in ACTIONS:
        return _refused(local, "action", "there is no action %r; use send or rename." % (action,))
    key = _target(local, to)
    if not key:
        return _not_a_key(local, to)
    refused = _source_refused(local, key)
    if refused:
        return refused
    body = text.strip() if isinstance(text, str) else ""
    if not body:
        return _refused(local, "text", "the title is empty." if action == "rename" else "the message is empty.")
    table = steward_table.read(data)
    local["name"] = title(table, key)
    why = not_lead(table, me, key, local["via"])
    if why:
        return _refused(local, "lead", why)
    mine = titling_plan(data, me)
    if action == "rename":
        why = title_refusal(plan_of(data, table, key), key, body, asked, local["via"])
        if why:
            return _refused(local, "title", why)
        soon = "" if asked else soon_note(mine)
        if soon:
            local["notes"].append(soon)
    more = {"term": steward_table.term_of(table, key)}
    if action == "rename" and asked:
        more["asked"] = True
        if said_at:
            more["saidAt"] = said_at
    if action == "rename" and steward_table.is_other(key):
        more["source"] = steward_table.parse(key)[0]
    request = _request(action, key, body, me, local["via"], call, **more)
    got = _send(data, request, local, me, wait, claimed_wait, "" if steward_table.is_other(key) else key)
    if action == "rename" and local.get("answered") and got.get("outcome") == "submitted" and not asked:
        try:
            note_renamed(mine, key)
        except OSError as e:
            local["recordError"] = str(e)
    return got


def request_manage(caller, op, key="", value="", via="tool", data=None, wait=WAIT, claimed_wait=CLAIMED_WAIT):
    """Asks for a change of the supervisor's own list: tick (`op` "take") or untick ("drop") conversation `key`, given as
    a key, a bare id or an exact title. It can also turn "All, including new ones" ("all") or "New conversations"
    ("new") on or off (`value`). The window changes the list only when the user asked for it in the supervisor
    conversation."""
    call = {"tool": TOOLS["manage"], "text": "", "op": op, "key": key, "value": value}
    me, local, data = _start("manage", caller, via, data)
    local["action"] = op
    if not me:
        return _no_caller(local, caller)
    if op not in OPS:
        return _refused(local, "op", "there is no op %r; use take, drop, all or new." % (op,))
    if op in ("take", "drop"):
        named = key.strip() if isinstance(key, str) else ""
        if not named:
            return _refused(local, "key", "no conversation was named.")
        local["key"] = steward_table.managed_id(named)
        local["name"] = named
        to = named
    else:
        if value not in SWITCH_VALUES:
            return _refused(local, "value", "%s takes on or off." % ("op %s" % op if _tool(local["via"]) else "--" + op))
        to = value
    return _send(data, _request(op, to, "", me, local["via"], call), local, me, wait, claimed_wait)


def request_take_lead(caller, key, ask=False, via="tool", data=None, wait=WAIT, claimed_wait=CLAIMED_WAIT):
    """Asks to take conversation `key` over. With `ask` the window records the question to put to the user and gives its
    words; without it, the window carries out the take-over the user agreed to."""
    ask = bool(ask)
    call = {"tool": TOOLS["take-lead"], "text": "", "key": key, "ask": ask}
    me, local, data = _start("take-lead", caller, via, data)
    local["action"] = "take-lead"
    if not me:
        return _no_caller(local, caller)
    k = _target(local, key)
    if not k:
        return _not_a_key(local, key)
    refused = _source_refused(local, k)
    if refused:
        return refused
    table = steward_table.read(data)
    local["name"] = title(table, k)
    said = take_lead_check(table, me, k, ask, local["via"])
    if said:
        if said[0] == "already":
            return _result("already", said[1], local)
        return _refused(local, "lead", said[1])
    request = _request("take-lead", k, "", me, local["via"], call, term=steward_table.term_of(table, k), ask=ask)
    got = _send(data, request, local, me, wait, claimed_wait)
    if local.get("answered"):
        lead = steward_table.steward_key(got.get("lead")) or str(got.get("lead") or "").lower()
        local["leadName"] = ('"%s" (%s)' % (got.get("leadTitle"), lead) if got.get("leadTitle")
                             else steward_table.name_of(table, lead) if lead else "its lead")
    return got


def request_hand_over(caller, key, text, via="tool", data=None, wait=WAIT, claimed_wait=CLAIMED_WAIT):
    """Asks to hand conversation `key` over to the supervisor the user agreed on. `text` is a short note the window
    sends the conversation first."""
    call = {"tool": TOOLS["hand-over"], "text": text, "key": key}
    me, local, data = _start("hand-over", caller, via, data)
    local["action"] = "hand-over"
    if not me:
        return _no_caller(local, caller)
    k = _target(local, key)
    if not k:
        return _not_a_key(local, key)
    refused = _source_refused(local, k)
    if refused:
        return refused
    body = text.strip() if isinstance(text, str) else ""
    if not body:
        return _refused(local, "text", "the note is empty.")
    table = steward_table.read(data)
    local["name"] = title(table, k)
    why = hand_over_check(table, me, k, local["via"])
    if why:
        return _refused(local, "hand-over", why)
    request = _request("hand-over", k, body, me, local["via"], call, term=steward_table.term_of(table, k))
    got = _send(data, request, local, me, wait, claimed_wait)
    if local.get("answered"):
        pending = ((steward_table.lead_entry(table, k) or {}).get("pending") or {}).get("to")
        raw = got.get("lead") or pending or ""
        to = steward_table.steward_key(raw) or str(raw).lower()
        local["leadName"] = ('"%s" (%s)' % (got.get("leadTitle"), to) if got.get("leadTitle")
                             else steward_table.name_of(table, to) if to else "the other supervisor")
    return got


MAX_MODEL_TEXT = 200
# Once a window has taken a model change, it checks the caller (up to 10 seconds) and Agent Plus's setModel() settles
# within about 20 seconds.
MODEL_CLAIMED_WAIT = 35.0
SAID_FIRST = ("change a conversation's model only once the user has asked for it: run it again with --said-at and the "
              "time of the user's message, as steward-peek.py --said <your session id> prints it.")


def _model_text(value, what):
    """Why `value` cannot be the `what` of a model request, or ""."""
    if not isinstance(value, str):
        return "the %s is not a string." % what
    if len(value) > MAX_MODEL_TEXT:
        return "the %s is longer than %d characters." % (what, MAX_MODEL_TEXT)
    if any(ord(ch) < 32 or ord(ch) == 127 for ch in value):
        return "the %s has a control character in it." % what
    return ""


def _effort_words(effort):
    return ", effort %s" % effort if effort else ""


def request_model(caller, key, model="", effort="", via="tool", data=None, wait=WAIT, claimed_wait=MODEL_CLAIMED_WAIT,
                  said_at=None):
    """Asks for conversation `key` to use `model` and `effort` from its next message, as the user asked: "" leaves that
    one as it is, and a new model that does not take the current effort gets its default one. steward-relay.py gives
    `said_at`, the time of the user's message in epoch milliseconds, which the window checks in the supervisor's
    transcript; the command is refused without it. Before it writes the request it checks the conversation's model
    record (plan_common.read_model): with `choices`, the model has to be one of them and the effort one that model
    lists, when it lists any, and a request for what the conversation uses already gives "already"."""
    call = {"tool": TOOLS["model"], "text": "", "key": key, "model": model, "effort": effort}
    me, local, data = _start("model", caller, via, data)
    local["action"] = "model"
    if not me:
        return _no_caller(local, caller)
    k = _target(local, key)
    if not k:
        return _not_a_key(local, key)
    refused = _source_refused(local, k)
    if refused:
        return refused
    for value, what in ((model, "model"), (effort, "effort")):
        why = _model_text(value, what)
        if why:
            return _refused(local, what, why)
    if not model and not effort:
        return _refused(local, "model", "name a model, an effort or both.")
    if local["via"] == "command" and not said_at:
        return _refused(local, "said", SAID_FIRST)
    table = steward_table.read(data)
    local["name"] = title(table, k)
    why = not_lead(table, me, k, local["via"])
    if why:
        return _refused(local, "lead", why)
    plan = plan_of(data, table, k)
    rec = read_model(plan) if plan else None
    if rec:
        local["was"] = {"model": rec["model"], "effort": rec["effort"], "label": rec["label"]}
        choices = rec["choices"]
        if choices:
            listing = "; it can switch to: %s." % ", ".join(model_choice(c) for c in choices)
            chosen = next((c for c in choices if c["model"] == (model or rec["model"])), None)
            if model and not chosen:
                return _refused(local, "choices", '"%s" cannot switch to %s%s' % (local["name"], model, listing))
            # A model listed with no efforts may be one whose efforts the extension does not know: the window judges.
            if effort and chosen and chosen["efforts"] and effort not in chosen["efforts"]:
                return _refused(local, "choices", "%s takes %s, not %s%s" % (
                    model_name(chosen["label"], chosen["model"]), ", ".join(chosen["efforts"]), effort, listing))
        if (not model or model == rec["model"]) and (not effort or effort == rec["effort"]):
            return _result("already", '"%s" uses %s%s already.' % (local["name"], model_name(rec["label"], rec["model"]),
                                                                   _effort_words(rec["effort"])), local)
    more = {"model": model, "effort": effort, "term": steward_table.term_of(table, k)}
    if said_at:
        more["saidAt"] = said_at
    if steward_table.is_other(k):
        more["source"] = steward_table.parse(k)[0]
    return _send(data, _request("model", k, "", me, local["via"], call, **more), local, me, wait, claimed_wait)


def _model_said(result, local, name):
    """(the lines describe() gives for a model change the window answered, whether it was done)."""
    outcome, reason = str(result.get("outcome") or ""), str(result.get("reason") or "")
    text = lambda k: result.get(k) if isinstance(result.get(k), str) else ""
    now = "%s%s" % (model_name(text("label"), text("model")), _effort_words(text("effort")))
    if outcome == "unchanged":
        return ['Already: "%s" uses %s.' % (name, now)], True
    if outcome != "set":
        return ["Not done: %s" % end(reason or outcome or "no answer")], False
    was = result.get("from") if isinstance(result.get("from"), dict) else {}
    old = was.get("model") if isinstance(was.get("model"), str) else ""
    known = local.get("was") or {}
    label = known.get("label") if known.get("model") == old else ""
    effort = was.get("effort") if isinstance(was.get("effort"), str) else ""
    then = "%s%s" % (model_name(text("label"), text("model")), _effort_words(text("effort")) + "," if text("effort") else "")
    return ['Set: "%s" uses %s from its next message (it used %s%s). A turn running now keeps the old one.'
            % (name, then, model_name(label, old), _effort_words(effort))], True


def _said_line(result):
    said = result.get("said") if isinstance(result.get("said"), dict) else {}
    if not said.get("text"):
        return ""
    return 'The user\'s message that asked for it: %s UTC, "%s"' % (
        time.strftime("%Y-%m-%d %H:%M:%S", time.gmtime((said.get("at") or 0) / 1000)), said["text"])


def _said(result, kind):
    """(the lines describe() gives, whether steward-relay.py exits 0 for it)."""
    local = result.get("local") if isinstance(result.get("local"), dict) else {}
    outcome, reason = str(result.get("outcome") or ""), str(result.get("reason") or "")
    lines = [n for n in local.get("notes") or [] if isinstance(n, str) and n]
    action, key, name = local.get("action") or "", local.get("key") or "", local.get("name") or local.get("key") or ""
    tool = _tool(local.get("via"))
    if not local.get("answered"):
        if outcome == "already":
            return lines + [reason], True
        if outcome == "unclear":
            return lines + ["Unclear whether it was done: " + reason], False
        head = "Not sent" if kind == "relay" and action == "send" and local.get("check") == "lead" else "Not done"
        return lines + ["%s: %s" % (head, reason)], False
    if kind == "relay":
        if action == "rename":
            said = _said_line(result)
            if said:
                lines.append(said)
            if local.get("recordError"):
                lines.append("Your titling record could not be written (%s)." % local["recordError"])
        if outcome == "submitted":
            head = "Renamed." if action == "rename" else SENT_OTHER if steward_table.is_other(key) else SAID["submitted"]
            lines.append(head + (TICKED if result.get("ticked") is True else ""))
            dropped = [d for d in result.get("dropped") or [] if isinstance(d, str)]
            if dropped:
                lines.append(DROPPED % ", ".join('"%s"' % d for d in dropped))
            return lines, True
        if outcome == "drafted" and action == "send":
            return lines + [DRAFTED], False
        if outcome == "queued" and action == "send":
            return lines + ["%s: %s" % (SAID["queued"], end(reason or outcome))], True
        line = SAID.get(outcome, "Not sent") if action == "send" else ("Not done" if outcome != "uncertain" else SAID["uncertain"])
        return lines + ["%s: %s" % (line, reason or outcome)], False
    if kind == "manage":
        return lines + ["%s: %s" % ("Done" if outcome == "submitted" else "Not done", end(reason or outcome))], outcome == "submitted"
    if kind == "take-lead":
        question = result.get("question")
        if outcome == "ask" and isinstance(question, str) and question.strip():
            then = ("call supervise_take_lead with key %s and ask false" % key if tool
                    else "run steward-relay.py --take-lead %s, without --ask" % key)
            return lines + ["Ask the user this, word for word, and end your turn without acting on the conversation:\n\n%s\n\n"
                            "Only a clear yes in the user's next message counts. Then %s. Otherwise take nothing over, and "
                            "say so in one line." % (question.strip(), then)], True
        if outcome == "pending":
            return lines + ['Agreed: %s is asked to hand "%s" over to you, and leads it until then, at most 10 minutes. A '
                            "notice tells you when you lead it; send it nothing before that."
                            % (local.get("leadName") or "its lead", name)], True
        if outcome == "lead":
            return lines + ['You lead "%s" now. A notice asks you to tell the conversation so; do that before you go on with '
                            "what the user asked." % name], True
        return lines + ["Not done: %s" % end(reason or outcome or "no answer")], False
    if kind == "model":
        said, done = _model_said(result, local, name)
        return lines + said, done
    if kind == "hand-over":
        who = local.get("leadName") or "the other supervisor"
        if outcome == "submitted":
            return lines + ['Handed over: the note was sent to "%s", and %s leads it now; you observe it.' % (name, who)], True
        if outcome == "kept":
            return lines + ['Handed over: "%s" is not open in a VS Code window, so it is shown the note at its next turn; %s '
                            "leads it now and you observe it." % (name, who)], True
        if outcome == "uncertain":
            return lines + ["Unclear whether it was handed over: %s" % end(reason or outcome)], False
        return lines + ["Not done: %s" % end(reason or outcome or "no answer")], False
    return lines + ["%s: %s" % (outcome or "Not done", reason)], False


def describe(result, kind):
    """`result` of the request function for `kind` ("relay", "manage", "take-lead", "hand-over" or "model") in the words
    the model is given: one or two sentences."""
    return "\n".join(_said(result if isinstance(result, dict) else {}, kind)[0])


def succeeded(result, kind):
    """Whether the request was carried out."""
    return _said(result if isinstance(result, dict) else {}, kind)[1]

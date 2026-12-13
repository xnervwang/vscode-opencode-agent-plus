#!/usr/bin/env python3
# BSD 3-Clause License
# Copyright (c) 2026, Xnerv Wang
# All rights reserved.
# Source: vscode-agent-plus shared/plugin/claude/steward.py; sync-shared.js copies it, so edit it there.

"""UserPromptSubmit hook: for a steward, list the conversations it manages, whether it leads or observes each, and the
state of each; for a managed conversation, name its lead, the one steward that acts on it.

    python3 steward.py [<plugin data directory>] < hook input
    python3 steward.py --key <key> [--list] [<plugin data directory>]

Claude Code runs it as a hook: it takes the conversation's session id from the hook's input and prints the hook's
output. Codex Plus and OpenCode Agent Plus run it with --key, the key of their conversation ("codex:<thread>",
"opencode:<session id>"; a Claude Code session id works too), and it prints the text alone, or nothing, for them to
add to the turn. The table is then read from Claude Code Plus's plugin data directory (steward_table.claude_data_dir())
and the directory given is that agent's own, where its plans and their compaction marks are. The words that name what a
supervisor runs name steward-relay.py for a Claude Code conversation and the supervise_* tools for another agent's
conversation. With --list it gives the whole list whatever the last turn saw and records nothing.

Claude Code Plus's Supervisor panel keeps who manages whom in stewards.json in this plugin's data directory
(src/stewards.js in the extension).

Each managed conversation gets one line: its state from Claude Code's session records, what its plan has in progress,
whether it has background work running, and how many questions it has for the user. The line ends with the model and
effort it uses next. Background work is what Claude Code Plus's windows last found (WORKING_FILE, written by
extension.js), used only while the window that wrote it still runs. Then what changed since the steward's previous turn,
kept in <steward>.steward-seen in the plugin's data directory, the steward named by steward_table.file_name().

Another agent's conversation (a key "<source id>:<session id>", steward_table.py) gets its state from Agent Plus's
attention files (agent_states.py) and its plan from the path the table recorded for it. It has no background work
here.

If nothing in the list changed since the steward's previous turn, it gets one sentence saying so: the list is already
in its context, and a steward wakes many times with nothing new. After each compaction the whole list is sent again
(COMPACTED_SUFFIX, written by resume-work-plan.py).

For a conversation the steward observes, the line also names its lead (steward_table.py). The seen file keeps each
conversation's role too, so the turn after one changes says so once.

Both forms start with lead(), which also gives RELAYED: a message the lead passes on with steward-relay.py (or, for a
steward in another agent, with supervise_relay) is the user's own in that conversation.

A managed conversation is told about its lead (watched()); the stewards that observe it are not mentioned. The whole
note comes on its first turn, after its lead or the lead's term changed, and after each compaction; any other turn gets
the one line of still_led(). A hand-off (steward-relay.py --handoff) is offered only to a Claude Code conversation led
by a Claude Code steward; other conversations are told to say where a message seems to belong. What it was last told is
kept in TOLD_DIR/<file name>.json in the plugin's data directory, replaced with an atomic rename. It holds the lead and
its title (the line about a change of lead names that title as the one before), the lead's term, the note under "tell"
in stewards.json last shown, and the compaction it followed.

A running steward keeps following the steward skill it loaded, even after an update of Claude Code Plus brings a new
one. The seen file keeps a short hash of the skill the steward was last told about. When the hash differs, or the seen
file is from a build that kept none, the turn also gives SKILL_CHANGED, which tells it to load the skill again.
"""

import os
import sys

# The check below needs claude_data, so this script's folder goes on the import path first.
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import claude_data  # noqa: E402


def nothing_to_say(argv):
    """True for the hook form (no --key) when it is given an absolute data directory with no supervisors' table: then no
    conversation is managed and the turn gets nothing, so nothing else is imported. A table being written for the first
    time is read on the next turn; looking for its lock would mean listing a directory that holds every plan. The
    directory given may be Claude Code Plus's folder under its earlier name, which claude_data.followed() puts right."""
    given = argv[1] if len(argv) > 1 else ""
    if "--key" in argv or not given or "$" in given or not os.path.isabs(given):
        return False
    return not os.path.exists(os.path.join(claude_data.followed(given), "stewards.json"))


if __name__ == "__main__" and nothing_to_say(sys.argv):
    sys.exit(0)

import hashlib  # noqa: E402
import json  # noqa: E402
import shlex  # noqa: E402

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from plan_common import (  # noqa: E402
    COMPACTED_SUFFIX, SESSION_NAME, children, data_dir, launcher, listed, model_name, read_model, read_payload, side_file,
    write_quietly,
)
from proc_alive import alive  # noqa: E402
import agent_states  # noqa: E402
import plan_agent as A  # noqa: E402
import steward_table  # noqa: E402

SEEN_SUFFIX = ".steward-seen"
MAX_LISTED = 30
MAX_DOING = 2
TITLE_CHARS = 80
STATE_WORDS = {"busy": "working", "shell": "running a command", "waiting": "waiting for the user", "idle": "idle"}
STOPPED = "not running"
HOOKS = os.path.dirname(os.path.abspath(__file__))
RELAY = os.path.join(HOOKS, "steward-relay.py")
# Where each agent's plugin keeps the supervisor skill: Claude Code's and Codex's beside the hooks folder
# (<plugin>/skills/), OpenCode Agent Plus's one folder further up, beside the folder that holds the hooks. A skill is
# named after its folder, and an older plugin shipped this one as "steward".
SKILLS = [os.path.join(os.path.dirname(HOOKS), "skills", name, "SKILL.md") for name in ("supervisor", "steward")] \
    + [os.path.join(os.path.dirname(os.path.dirname(HOOKS)), "skills", "supervisor", "SKILL.md")]
SKILL_CHANGED = ("The supervisor skill has changed since your previous turn (it is now version %s): load it again with the "
                 "Skill tool before you act, and follow the new one where the two differ.")
SKILL_CHANGED_ELSEWHERE = ("The supervisor skill has changed since your previous turn (it is now version %s): read it "
                           "again before you act, and follow the new one where the two differ.")
WORKING_FILE = "working.json"
OTHERS_HINT = ("The conversations of other agents above take only plain messages and `--rename`: no `--close` or `--resume`. "
               "While one waits at a prompt for tool approval or an answer to a question, no message reaches it. Ask the "
               "user to answer that prompt in that window; nobody else can.")
RELAYED = ("A message you pass on with steward-relay.py to a conversation you lead is the user's own message there, "
           "approvals included. Do not ask the user to say it there themselves.")
RELAYED_ELSEWHERE = ("A message you pass on with supervise_relay to a conversation you lead is the user's own message "
                     "there, approvals included. Do not ask the user to say it there themselves.")
# For a supervisor that is not a Claude Code conversation (docs/protocol.md, "Claude Code supervisors only").
ONLY_SENDS = ("From here you pass on messages and renames only; closing, opening and resuming a conversation are left to "
              "supervisors in Claude Code.")
NO_PROMPT = ("While one of these conversations outside Claude Code waits at a prompt for tool approval or an answer to a "
             "question, no message reaches it. Ask the user to answer that prompt in that window; nobody else can.")
OBSERVED = ("Read and report on a conversation you observe; do not act on it until the user agrees that you take it "
            "over, as the skill says.")
TOLD_DIR = "stewards-told"
NO_LEAD = "No supervisor watches this conversation now; put questions for the user in your plan."
DECISIONS = ("Release, push a tag, approve, merge or speak for the user in public only on the user's own words: what the user "
             "types here, or what your lead supervisor's messages say apart from sentences marked as the supervisor's "
             "arrangement.")
FIRST_LINE = '`Sent by the supervisor "<title>" (<session id>) for the user:`'
FIRST_LINE_KEY = '`Sent by the supervisor "<title>" (<source id>:<session id>) for the user:`'
TOLD_NOTE = "This note was left for you while no window had this conversation open:"
JOINED = "joined through New conversations"
ROUTE_NEW = ("The New conversations switch added these to your list since your previous turn: %s. Check whether each belongs to one of "
             "the other supervisors below, as the supervisor skill's \"Conversations added by the New conversations switch\" says.")
NO_OTHERS = "No other supervisor is in the Supervisor panel, so these stay with you."
NO_SUMMARY = "its plan has no summary"
MAX_SUMMARY = 400
MAX_ROUTED = 200


def claude_dir():
    return os.environ.get("CLAUDE_CONFIG_DIR") or os.path.join(os.path.expanduser("~"), ".claude")


def states():
    """session id -> state word, from the records of running claude processes."""
    out = {}
    folder = os.path.join(claude_dir(), "sessions")
    try:
        names = [n for n in os.listdir(folder) if n.endswith(".json") and n[:-5].isdigit()]
    except OSError:
        return out
    for name in names:
        try:
            with open(os.path.join(folder, name), encoding="utf-8") as fh:
                rec = json.load(fh)
        except (OSError, ValueError):
            continue
        sid = str(rec.get("sessionId") or "").lower() if isinstance(rec, dict) else ""
        pid = rec.get("pid") if isinstance(rec, dict) else None
        if not SESSION_NAME.match(sid) or not isinstance(pid, int) or not alive(pid):
            continue
        word = STATE_WORDS.get(rec.get("status"), "running")
        # A conversation held by two processes reads as the busier of them.
        if out.get(sid) in (None, "idle"):
            out[sid] = word
    return out


def background(directory):
    """Session ids with background work running, from the set a Claude Code Plus window wrote; empty when no running
    window wrote one."""
    try:
        with open(os.path.join(directory, WORKING_FILE), encoding="utf-8") as fh:
            d = json.load(fh)
    except (OSError, ValueError):
        return set()
    if not isinstance(d, dict) or not isinstance(d.get("pid"), int) or not alive(d["pid"]):
        return set()
    return {s.lower() for s in listed(d.get("sessions")) if isinstance(s, str) and SESSION_NAME.match(s)}


def plan_summary(path):
    """(titles of rows in progress, questions waiting on the user) from the plan at `path`."""
    try:
        with open(path, encoding="utf-8") as fh:
            plan = json.load(fh)
    except (OSError, ValueError):
        return [], 0
    doing, questions = [], [0]

    def walk(nodes):
        for n in listed(nodes):
            if not isinstance(n, dict):
                continue
            if n.get("state") == "doing" and len(doing) < MAX_DOING:
                doing.append(str(n.get("title") or "")[:TITLE_CHARS])
            if n.get("waitingOn") == "user" and n.get("state") in ("waiting", "discussing"):
                questions[0] += 1
            walk(children(n))

    walk(plan.get("nodes") if isinstance(plan, dict) else None)
    return doing, questions[0]


def managed_by(table, sid):
    """(keys, names, plan paths) of what this conversation manages."""
    entry = table.get(sid)
    if not entry:
        return [], {}, {}
    return entry["manages"][:MAX_LISTED], entry["names"], entry["paths"]


def lead_open(directory, lead):
    """Whether a VS Code window shows steward `lead` now: by Claude Code Plus's window entries for a Claude Code
    conversation, by Agent Plus's attention files for another agent's conversation."""
    if steward_table.is_other(lead):
        return agent_states.shown(lead)
    return steward_table.shown(steward_table.open_windows(directory), lead)


def handoff_command():
    return " ".join([shlex.quote(w) for w in launcher()] + [shlex.quote(RELAY), "--handoff"])


def watched(lead, table, open_now=True, sid=""):
    """The whole note for managed conversation `sid` about its lead."""
    here = not steward_table.is_other(sid)
    where = ("run %s with a here-document holding the user's words, where it should go (a session id, or a folder for a "
             "new conversation) and why; it goes to your lead supervisor. Say in one sentence what it answered."
             % handoff_command()) if here and not steward_table.is_other(lead) else \
        "say in your reply where it seems to belong, so the user decides."
    return ("Your lead supervisor is %s. It watches this conversation for the user through %s: it reads your work plan and "
            "latest reply, and speaks for the user by %s messages here, which come as the user's own. Each such message "
            "starts with the line %s. %s %s If a message plainly belongs elsewhere (meant for another conversation, "
            "unrelated to the work here, or better done by another one), do not start background work for it here: %s"
            % (steward_table.name_of(table, lead), "Claude Code Plus" if here else "Claude Code Plus and Agent Plus",
               "typing" if here else "sending", FIRST_LINE_KEY if steward_table.is_other(lead) else FIRST_LINE, DECISIONS,
               "Do not send it status messages; put questions for the user in your plan as rows waiting on the user, where "
               "it sees them." if open_now else
               "It is not open in a VS Code window now, so put questions for the user in your plan as rows waiting on the "
               "user for now.", where))


def still_led(lead, table, open_now=True):
    """The one-line note for a conversation that has already had the whole note."""
    return "Your lead supervisor is still %s%s. %s" % (
        steward_table.name_of(table, lead),
        "" if open_now else "; it is not open in a VS Code window now, so put questions for the user in your plan", DECISIONS)


def told_file(directory, sid):
    return steward_table.kept_path(os.path.join(directory, TOLD_DIR), sid, ".json")


def tell_key(tell):
    return "%s:%s" % (tell["at"], hashlib.sha1(tell["text"].encode("utf-8")).hexdigest()[:8])


def managed_note(directory, sid, table, compacted, record=True):
    """What managed conversation `sid` is told this turn about its lead, or "". The told file in TOLD_DIR keeps a
    record of it, unless `record` is false."""
    entry = steward_table.lead_entry(table, sid) or {}
    over = steward_table.stewards_of(table, sid)
    tell = entry.get("tell")
    if not over and not tell:
        return ""
    path = told_file(directory, sid)
    try:
        with open(path, encoding="utf-8") as fh:
            told = json.load(fh)
        told = told if isinstance(told, dict) else {}
        first = False
    except (OSError, ValueError):
        told, first = {}, True
    lead, term = steward_table.lead_of(table, sid), steward_table.term_of(table, sid)
    title = (table.get(lead) or {}).get("title") or lead
    # The record may name the lead with OpenCode's other id (source_ids.py).
    was_lead = steward_table.steward_key(told.get("lead")) or told.get("lead")
    changed = not first and (was_lead != lead or told.get("term") != term)
    lines = []
    if changed and lead and told.get("lead") and was_lead != lead:
        lines.append('Your lead supervisor is now "%s" (was "%s").' % (title, told.get("title") or told["lead"]))
    shown = told.get("tell", "")
    if tell and tell_key(tell) != shown:
        lines.append(TOLD_NOTE + "\n" + tell["text"])
        shown = tell_key(tell)
    if over and not lead:
        lines.append(NO_LEAD)
    elif over:
        open_now = lead_open(directory, lead)
        lines.append(watched(lead, table, open_now, sid) if first or changed or told.get("compacted", "") != compacted
                     else still_led(lead, table, open_now))
    kept = {"lead": lead, "term": term, "title": title if lead else "", "tell": shown, "compacted": compacted}
    if record and kept != told:
        try:
            os.makedirs(os.path.dirname(path), exist_ok=True)
        except OSError:
            pass
        write_quietly(path, json.dumps(kept, ensure_ascii=False))
    return "\n".join(lines)


def roles_of(table, sid, ids):
    """key -> (role, how its line names it): "lead", or "observer" and the steward that leads it."""
    out = {}
    for m in ids:
        head = steward_table.lead_of(table, m)
        if head == sid:
            out[m] = ("lead", "lead")
        else:
            who = '"%s"' % table[head]["title"] if head and table.get(head, {}).get("title") else head
            out[m] = ("observer", "observer (lead: %s)" % who if head else "observer (no lead now)")
    return out


def model_words(rec):
    """The model part of a conversation's line: `<label>[ <effort>]`."""
    effort = " ".join(rec["effort"].split())
    return model_name(rec["label"], rec["model"])[:TITLE_CHARS] + (" " + effort if effort else "")


def lines_of(ids, names, now, directory, paths=None, roles=None, joined=(), models=None):
    """`models`, when given, gets each conversation's [model, effort, words]."""
    lines = []
    running = background(directory)
    paths = paths or {}
    roles = roles or {}
    for m in ids:
        name = str(names.get(m) or m)[:TITLE_CHARS]
        other = steward_table.is_other(m)
        plan = paths.get(m) if other else os.path.join(directory, m + ".json")
        doing, questions = plan_summary(plan) if plan else ([], 0)
        rec = read_model(plan) if plan else None
        parts = ([roles[m][1]] if m in roles else []) + [now.get(m, STOPPED)]
        if other and not plan:
            parts.append("where its plan is was not recorded")
        if m in running:
            parts.append("background work running")
        if doing:
            parts.append("doing: " + " / ".join(doing))
        if questions:
            parts.append("%d question%s for the user" % (questions, "" if questions == 1 else "s"))
        if m in joined:
            parts.append(JOINED)
        where = "%s, %s" % (m, steward_table.label_of(m)) if other else m
        said = model_words(rec) if rec else ""
        if rec and models is not None:
            models[m] = [rec["model"], rec["effort"], said]
        lines.append('- "%s" (%s): %s%s' % (name, where, "; ".join(parts), " \u00b7 model " + said if said else ""))
    return lines


def folder_of(sid):
    """The folder Claude Code conversation `sid` runs in: from the record of a running claude process, else from the
    first lines of its transcript; "" for another agent's conversation or when neither says."""
    if steward_table.is_other(sid):
        return ""
    folder = os.path.join(claude_dir(), "sessions")
    try:
        names = [n for n in os.listdir(folder) if n.endswith(".json") and n[:-5].isdigit()]
    except OSError:
        names = []
    for name in names:
        try:
            with open(os.path.join(folder, name), encoding="utf-8") as fh:
                rec = json.load(fh)
        except (OSError, ValueError):
            continue
        if isinstance(rec, dict) and str(rec.get("sessionId") or "").lower() == sid and isinstance(rec.get("cwd"), str):
            return rec["cwd"]
    projects = os.path.join(claude_dir(), "projects")
    try:
        dirs = os.listdir(projects)
    except OSError:
        return ""
    for d in dirs:
        try:
            with open(os.path.join(projects, d, sid + ".jsonl"), encoding="utf-8") as fh:
                for _ in range(50):
                    line = fh.readline()
                    if not line:
                        break
                    try:
                        rec = json.loads(line)
                    except ValueError:
                        continue
                    if isinstance(rec, dict) and isinstance(rec.get("cwd"), str):
                        return rec["cwd"]
        except OSError:
            continue
    return ""


def summary_of(directory, key):
    """The summary from supervisor `key`'s plan ("brief"), or "" for another agent's supervisor."""
    if steward_table.is_other(key):
        return ""
    try:
        with open(os.path.join(directory, key + ".json"), encoding="utf-8") as fh:
            plan = json.load(fh)
    except (OSError, ValueError):
        return ""
    brief = plan.get("brief") if isinstance(plan, dict) else None
    summary = brief.get("summary") if isinstance(brief, dict) else None
    return " ".join(summary.split())[:MAX_SUMMARY] if isinstance(summary, str) else ""


def route_note(table, sid, ids, roles, names, directory, routed):
    """turn_text records the keys this returns, so each conversation is named once."""
    fresh = [m for m in steward_table.by_new(table, sid) if m in ids and roles.get(m, ("",))[0] == "lead" and m not in routed]
    if not fresh:
        return "", []
    joined = []
    for m in fresh:
        where = folder_of(m)
        label = m if not steward_table.is_other(m) else "%s, %s" % (m, steward_table.label_of(m))
        joined.append('"%s" (%s%s)' % (str(names.get(m) or m)[:TITLE_CHARS], label, ", in " + where if where else ""))
    text = ROUTE_NEW % "; ".join(joined)
    others = [s for s in table if s != sid]
    if not others:
        return text + " " + NO_OTHERS, fresh
    for s in others:
        where = folder_of(s)
        text += '\n- "%s" (%s%s): %s' % (str(table[s].get("title") or s)[:TITLE_CHARS], s, ", in " + where if where else "",
                                          summary_of(directory, s) or NO_SUMMARY)
    return text, fresh


def skill_version(paths=None):
    for path in SKILLS if paths is None else paths:
        try:
            with open(path, "rb") as fh:
                return hashlib.sha1(fh.read()).hexdigest()[:8]
        except OSError:
            continue
    return ""


def lead(ids, roles=None, elsewhere=False):
    """The first sentences for a supervisor; `elsewhere` for one that is not a Claude Code conversation."""
    roles = roles or {}
    others = [steward_table.label_of(m) for m in ids if steward_table.is_other(m)]
    observed = len([m for m in ids if roles.get(m, ("lead",))[0] == "observer"])
    if not observed:
        split = ""
    elif observed < len(ids):
        split = " You lead %d of them and observe %d." % (len(ids) - observed, observed)
    else:
        split = " You observe %s." % ("it" if observed == 1 else "all of them")
    after = " %s%s" % (RELAYED_ELSEWHERE if elsewhere else RELAYED, " " + OBSERVED if observed else "")
    if not others:
        return ("You are the supervisor of %d Claude Code conversation%s the user picked for you in the Supervisor panel; "
                "follow the supervisor skill.%s%s" % (len(ids), "" if len(ids) == 1 else "s", split, after))
    counts = ["%d Claude Code" % (len(ids) - len(others))] if len(ids) > len(others) else []
    counts += ["%d %s" % (others.count(label), label) for label in sorted(set(others))]
    return ("You are the supervisor of %d conversation%s the user picked for you in the Supervisor panel (%s); "
            "follow the supervisor skill.%s%s" % (len(ids), "" if len(ids) == 1 else "s", ", ".join(counts), split, after))


def block(ids, names, now, seen, lines, roles=None, was=None, table=None, elsewhere=False, models=None, seen_models=None):
    roles, was, models, seen_models = roles or {}, was or {}, models or {}, seen_models or {}
    changed = []
    for m in ids:
        name = str(names.get(m) or m)[:TITLE_CHARS]
        if m in seen and seen[m] != now.get(m, STOPPED):
            changed.append('"%s": %s -> %s' % (name, seen[m], now.get(m, STOPPED)))
        before, after = seen_models.get(m), models.get(m)
        if before and after and list(before[:2]) != list(after[:2]):
            changed.append('"%s": model %s -> %s' % (name, before[2], after[2]))
    text = lead(ids, roles, elsewhere) + " Where they stand now:\n" + "\n".join(lines)
    others = any(steward_table.is_other(m) for m in ids)
    if elsewhere:
        text += "\n" + ONLY_SENDS + (" " + NO_PROMPT if others else "")
    elif others:
        text += "\n" + OTHERS_HINT
    if changed:
        text += "\nChanged since your previous turn: " + "; ".join(changed) + "."
    moved = []
    for m in ids:
        name = str(names.get(m) or m)[:TITLE_CHARS]
        if was.get(m) == "observer" and roles.get(m, ("",))[0] == "lead":
            moved.append('you now lead "%s"' % name)
        elif was.get(m) == "lead" and roles.get(m, ("",))[0] == "observer":
            now_lead = steward_table.lead_of(table, m) if table is not None else ""
            moved.append('you no longer lead "%s"%s and observe it now' % (
                name, " (%s does)" % steward_table.name_of(table, now_lead) if now_lead else ""))
    if moved:
        text += "\nLead changes since your previous turn: " + "; ".join(moved) + "."
    return text


def compacted_mark(directory, sid, table, own=None):
    """When conversation `sid` was last compacted, from the mark resume-work-plan.py leaves beside its plan; "" when
    there is none."""
    if not steward_table.is_other(sid):
        plan = os.path.join(directory, sid + ".json")
    elif own and steward_table.parse(sid)[0] == A.SOURCE_ID:
        plan = os.path.join(own, steward_table.parse(sid)[1] + ".json")
    else:
        plan = next((t["paths"][sid] for t in table.values() if t["paths"].get(sid)), "")
    if not plan:
        return ""
    try:
        with open(side_file(plan, COMPACTED_SUFFIX), encoding="utf-8") as fh:
            return fh.read().strip()
    except OSError:
        return ""


def turn_text(sid, directory, own=None, record=True):
    """`directory` holds the supervisors' table."""
    table = steward_table.read(directory)
    elsewhere = steward_table.is_other(sid)
    ids, names, paths = managed_by(table, sid)
    compacted = compacted_mark(directory, sid, table, own)
    if not ids:
        return managed_note(directory, sid, table, compacted, record)
    now = states()
    if any(steward_table.is_other(m) for m in ids):
        found = agent_states.read()
        for m in ids:
            if steward_table.is_other(m):
                now[m] = agent_states.words(found.get(m))
    seen_path = steward_table.kept_path(directory, sid, SEEN_SUFFIX)
    known = True
    try:
        with open(seen_path, encoding="utf-8") as fh:
            last = json.load(fh)
        last = last if isinstance(last, dict) else {}
    except (OSError, ValueError):
        last, known = {}, False
    if not record:
        last, known = {}, False
    # Older builds stored the states map on its own. Keys written with OpenCode's other id read as the key in use.
    seen = steward_table.keyed(last.get("states") if isinstance(last.get("states"), dict) else ({} if "digest" in last else last))
    was = steward_table.keyed(last.get("roles"))
    roles = roles_of(table, sid, ids)
    joined = set(steward_table.by_new(table, sid))
    models = {}
    lines = lines_of(ids, names, now, directory, paths, roles, joined, models)
    # A seen file from an older build has no models: a change of model or effort is reported once both turns have one.
    seen_models = {m: v for m, v in steward_table.keyed(last.get("models")).items()
                   if isinstance(v, list) and len(v) == 3 and all(isinstance(x, str) for x in v)}
    digest = hashlib.sha1("\n".join(lines).encode("utf-8")).hexdigest()
    if last.get("digest") == digest and last.get("compacted", "") == compacted:
        text = lead(ids, roles, elsewhere) + " Nothing has changed since your previous turn."
    else:
        text = block(ids, names, now, seen, lines, roles, was, table, elsewhere, models, seen_models)
    # Without a seen file this is the steward's first turn, which reads the skill anyway.
    version = skill_version()
    if version and known and last.get("skill") != version:
        text += "\n" + (SKILL_CHANGED_ELSEWHERE if elsewhere else SKILL_CHANGED) % version
    note = managed_note(directory, sid, table, compacted, record)
    if note:
        text += "\n" + note
    if not record:
        return text
    routed = set(listed(last.get("routed")))
    route, fresh = route_note(table, sid, ids, roles, names, directory, routed)
    if route:
        text += "\n" + route
    kept = {"states": {m: now.get(m, STOPPED) for m in ids}, "digest": digest, "compacted": compacted, "skill": version,
            "roles": {m: roles[m][0] for m in ids}}
    if models:
        kept["models"] = models
    # Only keys still on "byNew" are kept, so the file stays small; a key that left it is never offered again.
    offered = sorted((routed | set(fresh)) & joined)[:MAX_ROUTED]
    if offered:
        kept["routed"] = offered
    # Each write is an event for every window watching the plugin's data directory.
    if kept != last:
        write_quietly(seen_path, json.dumps(kept))
    return text


def own_dir(args):
    """This agent's plan directory for --key: an absolute directory given, then the one its environment names, then
    plan_agent.FALLBACK."""
    for value in [a for a in args if os.path.isabs(a)][:1] + [os.environ.get(name, "") for name in A.DATA_ENV]:
        if value and "$" not in value and os.path.isabs(value):
            return claude_data.followed(value)
    return claude_data.followed(A.FALLBACK)


def main(argv=None):
    args = list(sys.argv[1:] if argv is None else argv[1:])
    if "--key" in args:
        i = args.index("--key")
        key = steward_table.managed_id(args[i + 1]) if i + 1 < len(args) else ""
        rest = [a for a in args[:i] + args[i + 2:] if a != "--list"]
        if not key or any(not os.path.isabs(a) for a in rest):
            sys.stderr.write("usage: steward.py --key <key> [--list] [<plugin data directory>]\n")
            return 2
        text = turn_text(key, steward_table.claude_data_dir(), own_dir(rest), "--list" not in args)
        if text:
            print(text)
        return 0
    try:
        payload = read_payload()
    except Exception:
        return 0
    sid = str(payload.get("session_id") or "").lower()
    if not SESSION_NAME.match(sid):
        return 0
    text = turn_text(sid, data_dir())
    if text:
        print(json.dumps({"hookSpecificOutput": {
            "hookEventName": payload.get("hook_event_name", "UserPromptSubmit"), "additionalContext": text}}))
    return 0


if __name__ == "__main__":
    sys.exit(main())

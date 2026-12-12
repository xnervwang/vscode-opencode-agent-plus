# BSD 3-Clause License
# Copyright (c) 2026, Xnerv Wang
# All rights reserved.
# Source: vscode-agent-plus shared/plugin/hooks/peeking.py; sync-shared.js copies it, so edit it there.

"""A supervisor's look at one conversation (Agent Plus's docs/protocol.md, "Shared functions"), for a supervisor of any
agent: steward-peek.py prints what peek() gives, and the supervise_peek tool of Codex Plus and OpenCode Agent Plus
returns it.

peek(caller, key) gives the conversation's title and who set it, from the title record beside its plan
(plan_common.read_title), its state, the model it uses next and what it can switch to, from the model record beside its
plan (plan_common.read_model), its plan's open rows with the questions it has for the user, and the text it
wrote after the user's last message, without tool calls, tool output or thinking. With `said`, it gives the user's
latest messages in that conversation instead, oldest first, each with its time: what was typed into it, also while a
turn ran, and not messages from other sessions or notices, nor a message another conversation sent through Agent Plus,
whose first line says so (messaging.is_message). A message a supervisor sent there is marked with the supervisor's
name: one sent for the user, whose first line Claude Code Plus writes (supervisor_line.py), and a lead's hand-over note
or a new lead's first message (LEAD_LINE). A supervisor checks a handoff against them. Nothing is written.

A Claude Code conversation's state comes from Claude Code's session records and the rest from its transcript. For
another agent's conversation, whose key is "<source id>:<session id>" (steward_table.py), the state comes from Agent
Plus's attention files (agent_states.py) and the plan from the path the Supervisor panel recorded in stewards.json. The
latest reply and the user's messages come from <session id>.reply.json, which its agent writes beside that plan at the
end of each turn: { format, at, lastUserAt, said: [{ text, at }], reply }, cut to the limits below already. It is read
there whether or not the plan has been written yet; only the recorded path counts.
"""

import glob
import json
import os
import re
import time

from plan_common import (OPEN_STATES, STEWARD_NOTICES, TITLE_EVERY, children, listed, model_choice, model_name, open_tail,
                         read_model, read_title, utc_minute)
from messaging import is_message
from proc_alive import alive
import agent_states
import steward_table

TAIL_BYTES = 4 * 1024 * 1024
MAX_REPLY_CHARS = 6000
MAX_SAID = 5
MAX_SAID_CHARS = 2000
# Text that reaches a conversation as a user message without the user typing it.
NOT_TYPED = ("<cross-session-message", "<task-notification") + STEWARD_NOTICES
STATE_WORDS = {"busy": "working", "shell": "running a command", "waiting": "waiting for the user", "idle": "idle"}
# A raw transcript line holding this has a tool result block: it is neither a message the user typed nor a reply.
# The quotes inside a JSON string are escaped, so the text can only be the line's own structure.
TOOL_RESULT = '"type":"tool_result"'
# How a hand-over note and a new lead's first message begin.
LEAD_LINE = re.compile(r'^From your (?:new )?lead supervisor "(.*)": ')
REPLY_SUFFIX = ".reply.json"
REPLY_FORMAT = 1
NOBODY_SAID = "No message from the user was found in that conversation."


def claude_dir():
    return os.environ.get("CLAUDE_CONFIG_DIR") or os.path.join(os.path.expanduser("~"), ".claude")


def records_of(sid):
    """Claude Code's session records for `sid` that name a process, as (pid, status, cwd)."""
    out = []
    for path in glob.glob(os.path.join(claude_dir(), "sessions", "*.json")):
        try:
            with open(path, encoding="utf-8") as fh:
                rec = json.load(fh)
        except (OSError, ValueError):
            continue
        if isinstance(rec, dict) and str(rec.get("sessionId") or "").lower() == sid and isinstance(rec.get("pid"), int):
            out.append((rec["pid"], rec.get("status"), rec.get("cwd") if isinstance(rec.get("cwd"), str) else ""))
    return out


def state_of(sid, records=None):
    """`records` is records_of(sid) when the caller has read it."""
    found = [STATE_WORDS.get(status, "running") for pid, status, _ in (records_of(sid) if records is None else records)
             if alive(pid)]
    if not found:
        return "not running"
    return next((w for w in found if w != "idle"), "idle")


def plan_lines(path):
    try:
        with open(path, encoding="utf-8") as fh:
            plan = json.load(fh)
    except (OSError, ValueError):
        return ["(no work plan)"]
    out = []

    def walk(nodes, prefix):
        for i, n in enumerate(listed(nodes), 1):
            if not isinstance(n, dict):
                continue
            num = "%s%d" % (prefix + "." if prefix else "", i)
            if n.get("state") in OPEN_STATES:
                line = "%s. [%s] %s" % (num, n.get("state"), n.get("title") or "")
                if n.get("waitingOn") == "user" and n.get("question"):
                    line += "\n     question for the user: " + str(n.get("question"))
                out.append(line)
            walk(children(n), num)

    walk(plan.get("nodes") if isinstance(plan, dict) else None, "")
    return out or ["(no open rows)"]


def title_line(plan, table, key, now_ms=None):
    """The title of conversation `key` and who set it, from the title record beside `plan`."""
    rec = read_title(plan) if plan else None
    if not rec or not rec["title"]:
        known = steward_table.title_of(table, key)
        return 'title: %swho set it is not recorded.' % ('"%s"; ' % known if known else "")
    at = " at %s" % utc_minute(rec["at"]) if rec["at"] else ""
    by = rec["by"]
    if by == "user":
        return 'title: "%s", set by the user%s; suggest a change instead of renaming it.' % (rec["title"], at)
    if by == "extension":
        return 'title: "%s", set automatically by its agent or extension%s.' % (rec["title"], at)
    steward = steward_table.steward_key(rec["steward"]) or rec["steward"]
    who = "the conversation itself" if by == "self" else "the supervisor %s" % steward_table.name_of(table, steward) \
        if steward else "a supervisor"
    now = now_ms if now_ms is not None else time.time() * 1000
    again = rec["at"] + TITLE_EVERY * 1000
    wait = "; not to be renamed again before %s unless the user asks" % utc_minute(again) if rec["at"] and now < again else ""
    return 'title: "%s", set by %s%s%s.' % (rec["title"], who, at, wait)


def model_lines(plan):
    """The model the conversation uses next, what it can switch to and the latest change a supervisor asked for, from
    the model record beside `plan` (plan_common.read_model); nothing when there is none."""
    rec = read_model(plan) if plan else None
    if not rec:
        return []
    name = model_name(rec["label"], rec["model"])
    line = "Model: " + name + (" (%s)" % rec["model"] if rec["model"] else "")
    out = [line + (", effort %s" % rec["effort"] if rec["effort"] else "")]
    if rec["choices"]:
        out.append("It can switch to: " + ", ".join(model_choice(c) for c in rec["choices"]))
    change = rec["change"]
    if change:
        was = change["from"]
        by = '"%s"' % change["byTitle"] if change["byTitle"] else change["by"] or "a supervisor"
        at = " at %s" % utc_minute(change["at"]) if change["at"] else ""
        out.append("Changed at a supervisor's request: by %s%s, from %s%s." % (
            by, at, was["model"] or "the agent's default model", " " + was["effort"] if was["effort"] else ""))
    return out


def project_folder(cwd):
    """The folder under projects/ where Claude Code keeps the conversations started in `cwd`: every character but an
    ASCII letter or digit turned into a hyphen. "" past 200 characters, where Claude Code adds a hash of its own
    (steward-relay.py filed_under)."""
    name = re.sub(r"[^a-zA-Z0-9]", "-", cwd) if isinstance(cwd, str) else ""
    return name if 0 < len(name) <= 200 else ""


def transcript(sid, cwds=()):
    """The newest transcript of `sid`, looked for first in the project folders of `cwds` (the folders its session
    records name), then in every project folder."""
    found = []
    for cwd in cwds:
        name = project_folder(cwd)
        path = os.path.join(claude_dir(), "projects", name, sid + ".jsonl") if name else ""
        try:
            found.append((os.path.getmtime(path), path))
        except OSError:
            pass
    if found:
        return max(found)[1]
    hits = glob.glob(os.path.join(claude_dir(), "projects", "*", sid + ".jsonl"))
    return max(hits, key=os.path.getmtime) if hits else ""


def is_prompt(row):
    """A message the user typed, as opposed to a tool result or something the client added."""
    if row.get("type") != "user" or row.get("isMeta") or row.get("isSidechain"):
        return False
    content = (row.get("message") or {}).get("content")
    if isinstance(content, str):
        return bool(content.strip())
    return any(isinstance(b, dict) and b.get("type") == "text" for b in listed(content)) and \
        not any(isinstance(b, dict) and b.get("type") == "tool_result" for b in listed(content))


def latest_reply(path):
    """The text of what the conversation said after the user's last message, oldest part first."""
    tail = open_tail(path)
    if tail is None:
        return ""
    texts = []
    for line in tail.lines(TAIL_BYTES):
        if TOOL_RESULT in line:
            continue
        try:
            row = json.loads(line)
        except ValueError:
            continue
        if not isinstance(row, dict):
            continue
        if is_prompt(row):
            break
        if row.get("type") == "assistant" and not row.get("isSidechain"):
            for b in reversed(listed((row.get("message") or {}).get("content"))):
                if isinstance(b, dict) and b.get("type") == "text" and str(b.get("text") or "").strip():
                    texts.append(str(b["text"]).strip())
    reply = "\n\n".join(reversed(texts))
    return reply if len(reply) <= MAX_REPLY_CHARS else "..." + reply[-MAX_REPLY_CHARS:]


def prompt_text(row):
    """What the user typed, on a row that is_prompt() accepts or that records a message typed while a turn ran."""
    att = row.get("attachment")
    if isinstance(att, dict) and att.get("type") == "queued_command" and isinstance(att.get("prompt"), str):
        return att["prompt"].strip()
    if not is_prompt(row):
        return ""
    content = (row.get("message") or {}).get("content")
    if isinstance(content, str):
        return content.strip()
    return "\n".join(str(b.get("text") or "") for b in listed(content) if isinstance(b, dict) and b.get("type") == "text").strip()


def user_said(path, limit=MAX_SAID):
    """The user's latest `limit` messages in a transcript, oldest first, as (time, text)."""
    tail = open_tail(path)
    if tail is None:
        return []
    out = []
    for line in tail.lines(TAIL_BYTES):
        if TOOL_RESULT in line:
            continue
        try:
            row = json.loads(line)
        except ValueError:
            continue
        if not isinstance(row, dict) or row.get("isSidechain"):
            continue
        text = prompt_text(row)
        if not text or text.startswith(NOT_TYPED) or is_message(text) or (out and out[-1][1] == text):
            continue
        out.append((str(row.get("timestamp") or "")[:19].replace("T", " "), text))
        if len(out) >= limit:
            break
    return list(reversed(out))


def recorded_plan(directory, key, table=None):
    for entry in (steward_table.read(directory) if table is None else table).values():
        if entry["paths"].get(key):
            return entry["paths"][key]
    return ""


def reply_file(plan):
    try:
        with open(os.path.splitext(plan)[0] + REPLY_SUFFIX, encoding="utf-8") as fh:
            d = json.load(fh)
    except (OSError, ValueError):
        return 0, None
    if not isinstance(d, dict) or not isinstance(d.get("format"), int) or isinstance(d.get("format"), bool):
        return 0, None
    return d["format"], d


def utc(ms):
    if not isinstance(ms, (int, float)) or isinstance(ms, bool) or ms <= 0:
        return ""
    try:
        return time.strftime("%Y-%m-%d %H:%M:%S", time.gmtime(ms / 1000))
    except (OverflowError, ValueError, OSError):
        return ""


def sent_by(text):
    """How the user's messages name the supervisor that sent `text`, or "" for a message the user typed."""
    sender = steward_table.sender_of(text)
    if sender:
        return '"%s" (%s)' % (sender[1], sender[0]) if sender[1] else sender[0]
    m = LEAD_LINE.match(str(text or "").lstrip())
    return '"%s"' % m.group(1).split('"', 1)[0] if m else ""


def said_lines(found):
    """(time, text) for each of the user's messages in `found`."""
    out = []
    for at, text in found:
        sender = sent_by(text)
        by = " (sent by the supervisor %s, not typed by the user there)" % sender if sender else ""
        out.append(("%s UTC" % at if at else "(no time)") + by + ":")
        out.append("  " + (text if len(text) <= MAX_SAID_CHARS else text[:MAX_SAID_CHARS] + "...").replace("\n", "\n  "))
    return out or [NOBODY_SAID]


def other_lines(key, directory, said):
    table = steward_table.read(directory)
    plan = recorded_plan(directory, key, table)
    fmt, body = reply_file(plan) if plan else (0, None)
    if said:
        found = [(utc(x.get("at")), x["text"].strip()) for x in listed(body.get("said"))
                 if isinstance(x, dict) and isinstance(x.get("text"), str) and x["text"].strip() and not is_message(x["text"])] \
            if fmt == REPLY_FORMAT else []
        return said_lines(found)
    lines = ["source: " + steward_table.label_of(key), title_line(plan, table, key),
             "state: " + agent_states.words(agent_states.read().get(key))] + model_lines(plan) + ["plan:"]
    lines += ["  " + line for line in (plan_lines(plan) if plan else [
        "(where its plan is was not recorded; the Supervisor panel records it when the conversation is ticked)"])]
    lines.append("latest reply:")
    if fmt > REPLY_FORMAT:
        lines.append("(written by a later version of %s, which this script does not read)" % steward_table.label_of(key))
    else:
        reply = body.get("reply") if fmt == REPLY_FORMAT else ""
        lines.append(reply.strip() if isinstance(reply, str) and reply.strip() else "(none found)")
    return lines


def peek(caller, key, said=False, data=None):
    """The text a supervisor gets about conversation `key` (another agent's key or a Claude Code session id). `data` is
    Claude Code Plus's plugin data directory, steward_table.claude_data_dir() by default, where stewards.json and Claude
    Code's plans are. `caller` is the key of the conversation asking, "" when it is not known; what is shown does not
    depend on it."""
    k = steward_table.managed_id(key) if isinstance(key, str) else ""
    if not k:
        return 'Not done: %s is neither a Claude Code session id nor a key "<source id>:<session id>".' % (
            key if isinstance(key, str) and key else repr(key))
    directory = data or steward_table.claude_data_dir()
    if steward_table.is_other(k):
        return "\n".join(other_lines(k, directory, said))
    records = records_of(k)
    path = transcript(k, [cwd for _, _, cwd in records])
    if said:
        return "\n".join(said_lines(user_said(path) if path else []))
    plan = os.path.join(directory, k + ".json")
    lines = [title_line(plan, steward_table.read(directory), k), "state: " + state_of(k, records)] + model_lines(plan) + ["plan:"]
    lines += ["  " + line for line in plan_lines(plan)]
    lines += ["latest reply:", (latest_reply(path) if path else "") or "(none found)"]
    return "\n".join(lines)

# BSD 3-Clause License
# Copyright (c) 2026, Xnerv Wang
# All rights reserved.
# Source: vscode-agent-plus shared/plugin/hooks/messaging.py; sync-shared.js copies it, so edit it there.

"""Messages between conversations through Agent Plus (its docs/protocol.md, "Messages between conversations"): the
first line Agent Plus puts before a message, the request a conversation writes to send one or to list the
conversations it can reach, and the count of messages each pair has sent in a row.

The first line is

    Message from "<title>" (<source id>:<session id>), not from the user:

and only the whole line counts. Agent Plus's src/message-line.js keeps the same rules, and the tests hold the two to
one set of examples: characters are counted as code points, and no regular expression class for white space is used,
since its members differ between Python and JavaScript.

request_message() writes <shared folder>/messages/<key>.json and waits for <key>.result.json, which the VS Code window
that takes the request writes. message.py runs it for an agent whose commands name the conversation in their
environment; an agent's own tool can call it the same way.
"""
import json
import os
import re
import time

import plan_agent as A
from plan_common import SESSION_NAME, write_atomic

PREFIX = 'Message from "'
MIDDLE = '" ('
SUFFIX = "), not from the user:"
MAX_TITLE = 200
MAX_ID = 200
# The longest text a message can carry: deliver() takes 20000 characters, and the first line goes before the text.
MAX_TEXT = 19000
SOURCE = re.compile(r"^[A-Za-z0-9._-]{1,64}$")
# The marks the extensions draw with a title, each with an optional variation selector.
MARKS = re.compile(u"(?:\U0001F451|\U0001F6CE|\U0001F4E9|\u2709|\u23F3)[\uFE0E\uFE0F]?")


def _breaks(c):
    """A control character, or one of the line and paragraph separators."""
    n = ord(c)
    return n < 0x20 or n == 0x7F or n == 0x85 or n == 0x2028 or n == 0x2029


def _usable_session(sid):
    return (isinstance(sid, str) and 0 < len(sid) <= MAX_ID and not any(_breaks(c) for c in sid)
            and sid[0] != " " and sid[-1] != " ")


def clean_title(title, session_id=""):
    """`title` as the first line carries it: marks taken out, control characters and line breaks made spaces, '"' made
    "'", runs of spaces made one, the ends trimmed, cut to MAX_TITLE code points. Empty gives `session_id` instead."""
    s = MARKS.sub(" ", title if isinstance(title, str) else "")
    s = "".join(" " if _breaks(c) else "'" if c == '"' else c for c in s)
    s = re.sub(" {2,}", " ", s).strip(" ")
    s = s[:MAX_TITLE].strip(" ")
    return s or (session_id or "")


def first_line(title, source_id, session_id):
    """The first line for a message from that conversation, or "" when either id cannot be named in it."""
    if not isinstance(source_id, str) or not SOURCE.match(source_id) or not _usable_session(session_id):
        return ""
    return "%s%s%s%s:%s%s" % (PREFIX, clean_title(title, session_id), MIDDLE, source_id, session_id, SUFFIX)


def compose(title, source_id, session_id, text):
    line = first_line(title, source_id, session_id)
    return "%s\n%s" % (line, text or "") if line else ""


def parse_line(line):
    """{"title", "sourceId", "sessionId", "key"} when `line` is a first line in full, else None. One carriage return at
    its end is let through, for text whose lines end in CR LF."""
    if not isinstance(line, str):
        return None
    s = line[:-1] if line.endswith("\r") else line
    if not s.startswith(PREFIX) or not s.endswith(SUFFIX) or len(s) < len(PREFIX) + len(SUFFIX):
        return None
    inner = s[len(PREFIX):len(s) - len(SUFFIX)]
    cut = inner.find(MIDDLE)
    if cut < 0:
        return None
    title, rest = inner[:cut], inner[cut + len(MIDDLE):]
    colon = rest.find(":")
    if colon < 0:
        return None
    source_id, session_id = rest[:colon], rest[colon + 1:]
    if len(title) > MAX_TITLE or any(_breaks(c) or c == '"' for c in title):
        return None
    if not SOURCE.match(source_id) or not _usable_session(session_id):
        return None
    return {"title": title, "sourceId": source_id, "sessionId": session_id, "key": "%s:%s" % (source_id, session_id)}


def message_from(text):
    """parse_line() of the first line of `text`, with "body", the rest after that line, or None."""
    if not isinstance(text, str):
        return None
    end = text.find("\n")
    got = parse_line(text if end < 0 else text[:end])
    if got:
        got["body"] = "" if end < 0 else text[end + 1:]
    return got


def is_message(text):
    """Whether `text` is a message another conversation sent, by its first line."""
    return message_from(text) is not None


def messages_in(text):
    """parse_line() of every line of `text` that is a first line."""
    if not isinstance(text, str):
        return []
    return [m for m in (parse_line(l) for l in text.split("\n")) if m]


"""Where requests and the count of each pair are kept: the folder every VS Code window of Agent Plus shares."""
MESSAGES_DIR = "messages"
PAIRS_FILE = "pairs.json"
FORMAT = 1
KEY = re.compile(r"^[0-9a-z]{12,40}$")
DEFAULT_MAX = 5
# How long a request waits for a window to take it, and how much longer once one has: that window checks with the
# sender's extension that this conversation made the request (up to about 10 seconds), then hands the message over,
# which settles within about 40 seconds.
MESSAGE_WAIT = 15.0
MESSAGE_CLAIMED_WAIT = 50.0
MESSAGE_POLL = 0.2


def shared_home():
    return os.environ.get("AGENT_WORK_PLAN_HOME") or os.path.join(os.path.expanduser("~"), ".agent-work-plan")


def messages_dir(home=None):
    return os.path.join(home or shared_home(), MESSAGES_DIR)


def _answer(path):
    try:
        with open(path, encoding="utf-8") as fh:
            got = json.load(fh)
    except (OSError, ValueError):
        return None
    try:
        os.remove(path)
    except OSError:
        pass
    got = got if isinstance(got, dict) else {}
    got["outcome"] = str(got.get("outcome") or "failed")
    got["reason"] = str(got.get("reason") or "")
    return got


def request_message(kind, session_id, to="", text="", home=None, via="command", wait=MESSAGE_WAIT,
                    claimed_wait=MESSAGE_CLAIMED_WAIT):
    """Asks Agent Plus to send `text` from conversation `session_id` to conversation `to` ("<source id>:<session id>"),
    with `kind` "send", or to list the conversations it can reach, with `kind` "list".

    Returns a dict with "outcome" and "reason". When a window answers, the outcome is its own: for "send", one of
    "submitted", "drafted", "notReceived" and "uncertain" as deliver() gives them, "native" when the two conversations
    share a channel of their own (with "channel" and "instruction", the way to send there), or "refused" (the request
    was not taken further, as when the pair has reached its limit); for "list", "listed" with "conversations". Before
    any request is written, a request that cannot be made is "refused". It is "untaken" when no window took the request
    within `wait` seconds, which withdraws it, and "unclear" when a window took it and gave no answer within
    `claimed_wait` seconds of taking it. "failed" means the request could not be written.
    """
    def refused(why):
        return {"outcome": "refused", "reason": why}
    if kind not in ("send", "list"):
        return refused("%r is not a kind of request" % (kind,))
    if not isinstance(session_id, str) or not SESSION_NAME.match(session_id):
        return refused("%r is not a %s conversation id" % (session_id, A.AGENT))
    asking = {"format": FORMAT, "kind": kind, "from": {"sourceId": A.SOURCE_ID, "sessionId": session_id}, "via": via}
    if kind == "send":
        target = to.strip() if isinstance(to, str) else ""
        if ":" not in target:
            return refused("say which conversation to send to as <source id>:<session id>, as the list gives it")
        body = text if isinstance(text, str) else ""
        if not body.strip():
            return refused("the message is empty")
        if len(body) > MAX_TEXT:
            return refused("the message is %d characters long; at most %d fit" % (len(body), MAX_TEXT))
        asking.update({"to": target, "text": body})
    folder = messages_dir(home)
    key = "%x%s" % (int(time.time() * 1000), os.urandom(6).hex())
    asking.update({"key": key, "at": int(time.time() * 1000)})
    request = os.path.join(folder, key + ".json")
    answer = os.path.join(folder, key + ".result.json")
    try:
        os.makedirs(folder, mode=0o700, exist_ok=True)
        write_atomic(request, json.dumps(asking, ensure_ascii=False))
    except OSError as e:
        return {"outcome": "failed", "reason": "the request could not be written (%s)" % e}
    end = time.time() + wait
    taken_at = None
    while True:
        got = _answer(answer)
        if got:
            return got
        now = time.time()
        if taken_at is None and not os.path.exists(request):
            taken_at = now
        if taken_at is not None:
            if now >= taken_at + claimed_wait:
                return {"outcome": "unclear", "reason": "a VS Code window took the request but gave no answer within %d "
                                                        "seconds" % int(claimed_wait)}
        elif now >= end:
            withdrawn = os.path.join(folder, key + ".withdrawn")
            try:
                os.rename(request, withdrawn)
            except OSError:
                taken_at = now
                continue
            try:
                os.remove(withdrawn)
            except OSError:
                pass
            return {"outcome": "untaken", "reason": "no VS Code window took the request within %d seconds" % int(wait)}
        time.sleep(MESSAGE_POLL)


"""How many messages each pair of conversations has sent each other since the user last wrote in either.

<shared folder>/messages/pairs.json, written whole under the lock <pairs.json>.lock (a directory, as plan_lock makes
one), by Agent Plus for its own channel and by steward-send-guard.py for Claude Code's SendMessage:

  {"format": 1, "max": N, "pairs": [{"a": KEY, "b": KEY, "n": N, "reset": TIME, "at": TIME}]}

`max` is the setting agentPlus.messages.maxInARow as a window last wrote it. A pair is the two keys in either order;
`n` counts its messages since `reset`, the latest user message of either conversation counted so far, and `at` is when
it last sent one. Times are epoch milliseconds.
"""
PAIRS_LOCK_STALE = 10.0
PAIRS_LOCK_WAIT = 2.0
PAIRS_KEEP = 7 * 24 * 3600 * 1000
MAX_PAIRS = 1000


def _pairs_path(home=None):
    return os.path.join(messages_dir(home), PAIRS_FILE)


def read_pairs(home=None):
    """{"max", "pairs"} as the file has them, with the default limit when it gives none."""
    try:
        with open(_pairs_path(home), encoding="utf-8") as fh:
            d = json.load(fh)
    except (OSError, ValueError):
        d = {}
    d = d if isinstance(d, dict) and d.get("format", FORMAT) == FORMAT else {}
    limit = d.get("max")
    limit = limit if isinstance(limit, int) and not isinstance(limit, bool) and limit >= 1 else DEFAULT_MAX
    pairs = []
    for p in d.get("pairs") if isinstance(d.get("pairs"), list) else []:
        if isinstance(p, dict) and isinstance(p.get("a"), str) and isinstance(p.get("b"), str):
            pairs.append({"a": p["a"], "b": p["b"], "n": _count(p.get("n")), "reset": _count(p.get("reset")),
                          "at": _count(p.get("at"))})
    return {"max": limit, "pairs": pairs}


def _count(v):
    return v if isinstance(v, (int, float)) and not isinstance(v, bool) and v >= 0 else 0


def _lock(home=None):
    """Takes the lock; True when held. A lock older than PAIRS_LOCK_STALE was left by a process that died."""
    lock = _pairs_path(home) + ".lock"
    end = time.time() + PAIRS_LOCK_WAIT
    while True:
        try:
            os.makedirs(os.path.dirname(lock), mode=0o700, exist_ok=True)
            os.mkdir(lock)
            return True
        except FileExistsError:
            try:
                if time.time() - os.stat(lock).st_mtime > PAIRS_LOCK_STALE:
                    os.rmdir(lock)
                    continue
            except OSError:
                pass
        except OSError:
            return False
        if time.time() >= end:
            return False
        time.sleep(0.02)


def _unlock(home=None):
    try:
        os.rmdir(_pairs_path(home) + ".lock")
    except OSError:
        pass


def count_message(a, b, user_at, now_ms=None, home=None):
    """Counts one message between conversations `a` and `b` (keys), unless the pair has reached its limit.

    `user_at` is the latest time the user wrote in either; one later than the pair's `reset` starts its count again.
    Returns (counted, n, limit): `n` the messages in a row with this one, or as many as there were when it was not
    counted."""
    now = int(time.time() * 1000) if now_ms is None else now_ms
    held = _lock(home)
    try:
        d = read_pairs(home)
        pairs = [p for p in d["pairs"] if now - p["at"] < PAIRS_KEEP]
        entry = next((p for p in pairs if {p["a"], p["b"]} == {a, b}), None)
        if entry is None:
            entry = {"a": a, "b": b, "n": 0, "reset": 0, "at": now}
            pairs.append(entry)
        if user_at > entry["reset"]:
            entry["n"], entry["reset"] = 0, user_at
        if entry["n"] >= d["max"]:
            return False, entry["n"], d["max"]
        entry["n"] += 1
        entry["at"] = now
        pairs = sorted(pairs, key=lambda p: p["at"])[-MAX_PAIRS:]
        try:
            write_atomic(_pairs_path(home), json.dumps({"format": FORMAT, "max": d["max"], "pairs": pairs}))
        except OSError:
            pass
        return True, entry["n"], d["max"]
    finally:
        if held:
            _unlock(home)


def limit_reason(n, limit, other):
    """Why a message to `other` (its title) was not sent: the pair is at its limit."""
    return ("this conversation and \"%s\" have sent each other %d message%s in a row since the user last wrote in "
            "either of them. Once the user writes in either conversation, messages can go again. The limit is the "
            "agentPlus.messages.maxInARow setting, now %d" % (other, n, "" if n == 1 else "s", limit))


def last_user_at(key, home=None, now_ms=None):
    """The latest lastUserAt any live window of Agent Plus reports for conversation `key` in its attention file, in
    epoch milliseconds, or 0."""
    now = time.time() * 1000 if now_ms is None else now_ms
    folder = os.path.join(home or shared_home(), "attention")
    best = 0
    try:
        names = os.listdir(folder)
    except OSError:
        return 0
    for name in names:
        if not name.endswith(".json"):
            continue
        try:
            with open(os.path.join(folder, name), encoding="utf-8") as fh:
                d = json.load(fh)
        except (OSError, ValueError):
            continue
        at = d.get("at") if isinstance(d, dict) else None
        if not isinstance(at, (int, float)) or isinstance(at, bool) or not now - at < 60000 \
                or not isinstance(d.get("items"), list):
            continue
        for it in d["items"][:200]:
            if isinstance(it, dict) and "%s:%s" % (it.get("sourceId"), it.get("sessionId")) == key:
                v = it.get("lastUserAt")
                if isinstance(v, (int, float)) and not isinstance(v, bool) and v > best:
                    best = v
    return best


"""What a conversation is told about the answer to its request: message.py prints it, and an agent's own tool can
return it. `how` is how this agent sends on Agent Plus's channel, with %s where the target's key goes."""


def _quote(s):
    return '"%s"' % s


def describe(result, how):
    """The text for `result`, as request_message() returns it."""
    outcome, reason = result.get("outcome"), result.get("reason") or ""
    title = result.get("title") or result.get("to") or "the conversation"
    key = result.get("to") or ""
    who = "%s (%s)" % (_quote(title), key) if key else _quote(title)
    count = result.get("count")
    limit = result.get("max")
    in_row = (" That is %d of the %d messages in a row the two of you may send before the user writes in either."
              % (count, limit)) if isinstance(count, int) and isinstance(limit, int) and count > 0 else ""
    if outcome == "listed":
        return _listing(result, how)
    if outcome == "submitted":
        return "Sent: %s has the message.%s" % (who, in_row)
    if outcome == "drafted":
        return ("Not sent yet: the message is in the input box of %s, and its user sends it from there or not at all.%s"
                % (who, in_row))
    if outcome == "native":
        return "Not sent: %s is reached on %s, not through Agent Plus. %s" % (who, result.get("channel") or "its own channel",
                                                                             result.get("instruction") or "")
    if outcome == "uncertain":
        return ("Unclear whether %s got the message: %s. Do not send it again; check with the user if it matters."
                % (who, reason or "no outcome came back in time"))
    if outcome == "untaken":
        return ("Not sent: %s. A message goes through a VS Code window running Agent Plus and %s's extension, and none "
                "took it." % (reason, A.AGENT))
    if outcome == "unclear":
        return "Unclear whether it was sent: %s. Do not send it again." % reason
    return "Not sent: %s." % (reason or "the request failed")


def _listing(result, how):
    found = [c for c in result.get("conversations") or [] if isinstance(c, dict) and c.get("key")]
    if not found:
        return "No other conversation on this machine can be messaged now."
    lines = ["Conversations this one can message (%d):" % len(found)]
    for c in found:
        head = "- %s (%s), %s" % (_quote(c.get("title") or c["key"]), c["key"], c.get("agent") or "another agent")
        channel = c.get("channel") or ""
        if channel == "agent-plus":
            where = "open in a VS Code window" if c.get("open") else "not seen open in a VS Code window, so a message may not reach it"
            lines.append("%s, %s: send with %s" % (head, where, how % c["key"]))
        elif channel:
            lines.append("%s: %s" % (head, c.get("instruction") or "send on %s" % channel))
        else:
            lines.append("%s: cannot be messaged (%s)" % (head, c.get("reason") or "no way to reach it"))
    limit = result.get("max")
    if isinstance(limit, int):
        lines.append("Two conversations may send each other at most %d messages in a row; the count starts again when the user "
                     "writes in either." % limit)
    return "\n".join(lines)

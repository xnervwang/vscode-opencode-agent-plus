# BSD 3-Clause License
# Copyright (c) 2026, Xnerv Wang
# All rights reserved.
# Source: vscode-agent-plus shared/plugin/hooks/messaging.py; sync-shared.js copies it, so edit it there.

"""Messages between conversations through Agent Plus, as its docs/protocol.md describes them: the first line Agent Plus
puts before a message, the requests a conversation writes, and the count of messages each pair has sent in a row.

The first line is

    Message from "<title>" (<source id>:<session id>), not from the user:

and only the whole line counts. Agent Plus's src/message-line.js keeps the same rules, and the tests check the two
against one set of examples. Both count code points and avoid regular expression classes for white space, whose members
differ between JavaScript and Python.

request_message() writes <shared folder>/messages/<key>.json and waits for <key>.result.json, which the VS Code window
that takes the request writes. message.py runs it for an agent whose commands name the conversation in their
environment; an agent's own tool can call it the same way.
"""
import json
import os
import re
import time

import plan_agent as A
import source_ids
from plan_common import LOCK_SUFFIX, SESSION_NAME, write_atomic

PREFIX = 'Message from "'
MIDDLE = '" ('
SUFFIX = "), not from the user:"
MAX_TITLE = 200
MAX_ID = 200
# The longest text a message can carry: deliver() takes 20000 characters, and the first line goes before the text.
MAX_TEXT = 19000
SOURCE = re.compile(r"^[A-Za-z0-9._-]{1,64}$")
# The marks of Agent Plus's src/title-marks.js, each with an optional variation selector.
MARKS = re.compile(u"(?:\U0001F451|\U0001F6CE|\U0001F4E9|\u2709|\u23F3)[\uFE0E\uFE0F]?")


def _breaks(c):
    """A control character, or one of the line and paragraph separators."""
    n = ord(c)
    return n < 0x20 or n == 0x7F or n == 0x85 or n == 0x2028 or n == 0x2029


def _usable_session(sid):
    return (isinstance(sid, str) and 0 < len(sid) <= MAX_ID and not any(_breaks(c) for c in sid)
            and sid[0] != " " and sid[-1] != " ")


def _plain(s):
    """Keeps a line break or a " in the text from ending the first line or its quoted title."""
    return "".join(" " if _breaks(c) else "'" if c == '"' else c for c in s)


def clean_title(title, session_id=""):
    s = _plain(MARKS.sub(" ", title if isinstance(title, str) else ""))
    s = re.sub(" {2,}", " ", s).strip(" ")
    s = s[:MAX_TITLE].strip(" ")
    return s or _plain(session_id if isinstance(session_id, str) else "")[:MAX_TITLE].strip(" ")


def first_line(title, source_id, session_id):
    """The first line for a message from that conversation, or "" when either id does not fit in it."""
    if not isinstance(source_id, str) or not SOURCE.match(source_id) or not _usable_session(session_id):
        return ""
    return "%s%s%s%s:%s%s" % (PREFIX, clean_title(title, session_id), MIDDLE, source_id, session_id, SUFFIX)


def compose(title, source_id, session_id, text):
    line = first_line(title, source_id, session_id)
    return "%s\n%s" % (line, text or "") if line else ""


def parse_line(line):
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
    if not isinstance(text, str):
        return None
    end = text.find("\n")
    got = parse_line(text if end < 0 else text[:end])
    if got:
        got["body"] = "" if end < 0 else text[end + 1:]
    return got


def is_message(text):
    return message_from(text) is not None


def messages_in(text):
    if not isinstance(text, str):
        return []
    return [m for m in (parse_line(l) for l in text.split("\n")) if m]


MESSAGES_DIR = "messages"
PAIRS_FILE = "pairs.json"
FORMAT = 1
KEY = re.compile(r"^[0-9a-z]{12,40}$")
DEFAULT_MAX = 5
# The window that takes a request checks with the sender's extension that this conversation made it (up to about 10
# seconds), then hands the message over, which settles within about 40 seconds.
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

    Returns a dict with "outcome" and "reason". For "send", a window answers with one of "submitted", "drafted",
    "notReceived" and "uncertain" as deliver() gives them, "native" when the two conversations share a channel of their
    own (with "channel" and "instruction", the way to send there), or "refused" (the request was not taken further, as
    when the pair has reached its limit); for "list", "listed" with "conversations". Before any request is written, a
    request that cannot be made is "refused". It is "untaken" when no window took the request within `wait` seconds,
    which withdraws it, and "unclear" when a window took it and gave no answer within `claimed_wait` seconds of taking
    it. "failed" means the request could not be written.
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
            return refused("give the conversation to send to as <source id>:<session id>, the key the list gives")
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


"""<shared folder>/messages/pairs.json, written whole under the lock <pairs.json>.lock (a directory, as plan_lock makes
one), by Agent Plus for its own channel and by steward-send-guard.py for Claude Code's SendMessage:

  {"format": 1, "max": N, "pairs": [{"a": KEY, "b": KEY, "n": N, "reset": TIME, "at": TIME}]}

`max` is the agentPlus.messages.maxInARow setting, which a window writes when it starts taking requests and when the
setting changes. A pair is the two keys in either order; `n` counts its messages since `reset`, the latest user message
of either conversation counted so far, and `at` is when it last sent one. Times are epoch milliseconds.
"""
PAIRS_LOCK_STALE = 10.0
PAIRS_LOCK_WAIT = 2.0
PAIRS_KEEP = 7 * 24 * 3600 * 1000
MAX_PAIRS = 1000


def _pairs_path(home=None):
    return os.path.join(messages_dir(home), PAIRS_FILE)


def read_pairs(home=None):
    """{"max", "pairs"} from the file, with "max" DEFAULT_MAX when the file gives no limit."""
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
    lock = _pairs_path(home) + LOCK_SUFFIX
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
        os.rmdir(_pairs_path(home) + LOCK_SUFFIX)
    except OSError:
        pass


def count_message(a, b, user_at, now_ms=None, home=None):
    """Counts one message between the conversations with keys `a` and `b`, unless the pair has reached its limit.

    Returns (counted, n, limit)."""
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
    return ("this conversation and \"%s\" have sent each other %d message%s in a row since the user last wrote in "
            "either of them. The limit is the agentPlus.messages.maxInARow setting, now %d"
            % (other, n, "" if n == 1 else "s", limit))


def last_user_at(key, home=None, now_ms=None):
    """The latest `lastUserAt` for conversation `key` in the attention files of Agent Plus's live windows, in epoch
    milliseconds, or 0."""
    return last_users_at([key], home, now_ms)[key]


def last_users_at(keys, home=None, now_ms=None):
    """last_user_at() for each of `keys`, as a dict, from one reading of the attention files."""
    now = time.time() * 1000 if now_ms is None else now_ms
    folder = os.path.join(home or shared_home(), "attention")
    best = dict.fromkeys(keys, 0)
    # A window may list an OpenCode conversation under either of its ids (source_ids.py).
    asked = {}
    for k in keys:
        asked.setdefault(source_ids.canonical_key(k), []).append(k)
    try:
        names = os.listdir(folder)
    except OSError:
        return best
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
            mine = asked.get(source_ids.canonical_key("%s:%s" % (it.get("sourceId"), it.get("sessionId")))) \
                if isinstance(it, dict) else None
            v = it.get("lastUserAt") if mine else None
            if isinstance(v, (int, float)) and not isinstance(v, bool):
                for key in mine:
                    best[key] = max(best[key], v)
    return best


"""The text a conversation gets back for its request: message.py prints it, and an agent's own tool can return it."""


def _quote(s):
    return '"%s"' % s


def describe(result, how):
    outcome, reason = result.get("outcome"), result.get("reason") or ""
    title = result.get("title") or result.get("to") or "the conversation"
    key = result.get("to") or ""
    who = "%s (%s)" % (_quote(title), key) if key else _quote(title)
    count = result.get("count")
    limit = result.get("max")
    in_row = (" That is message %d of the %d the two conversations may send in a row." % (count, limit)
              if isinstance(count, int) and isinstance(limit, int) and count > 0 else "")
    if outcome == "listed":
        return _listing(result, how)
    if outcome == "submitted":
        return "Sent: %s has the message.%s" % (who, in_row)
    if outcome == "drafted":
        return ("Not sent yet: the message is in the input box of %s, and its user decides whether to send it.%s"
                % (who, in_row))
    if outcome == "native":
        return "Not sent: %s is reached on %s, not through Agent Plus. %s" % (who, result.get("channel") or "its own channel",
                                                                             result.get("instruction") or "")
    if outcome == "uncertain":
        return ("Unclear whether %s got the message: %s. Do not send it again; check with the user if it matters."
                % (who, reason or "no outcome came back in time"))
    if outcome == "untaken":
        return ("Not sent: %s. A message goes through a VS Code window running Agent Plus and %s's extension."
                % (reason, A.AGENT))
    if outcome == "unclear":
        return "Unclear whether it was sent: %s. Do not send it again." % reason
    return "Not sent: %s." % (reason or "the request failed")


def _listing(result, how):
    found = [c for c in result.get("conversations") or [] if isinstance(c, dict) and c.get("key")]
    if not found:
        return "No other conversation on this machine can be messaged now."
    lines = ["Other conversations on this machine (%d):" % len(found)]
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
        # A blank line keeps the closing note out of the last item when a page renders the list as Markdown.
        lines.append("")
        lines.append("Two conversations may send each other at most %d messages in a row; the count starts again when the user "
                     "writes in either." % limit)
    return "\n".join(lines)

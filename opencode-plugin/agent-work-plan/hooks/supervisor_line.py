# BSD 3-Clause License
# Copyright (c) 2026, Xnerv Wang
# All rights reserved.
# Source: vscode-agent-plus shared/plugin/hooks/supervisor_line.py; sync-shared.js copies it, so edit it there.

"""The first line of a message a supervisor sends for the user (Agent Plus's docs/protocol.md, "The supervisor's first
line"):

    Sent by the supervisor "<title>" (<key>) for the user:

<key> is the supervisor's key: a Claude Code session id, a UUID in lower case, or "<source id>:<session id>" for
another agent's conversation. Claude Code Plus puts the line before each message a supervisor passes on, and each
agent reads it to tell such a message from one the user typed.

Earlier builds wrote "steward" for "supervisor", and a line with either word is read. Letters outside the title and the
key match in any case, a UUID is read in lower case, and in "<source id>:<session id>" the source id must be in lower
case while the session id keeps its case. "claude-code:<session id>" names a Claude Code conversation too and reads as
its bare session id. Agent Plus's src/supervisor-line.js keeps the same rules, and the tests hold the two to one set of
examples: characters are counted as code points, only A to Z change case, and no regular expression class for white
space is used, since its members differ between Python and JavaScript.
"""
import re

HEAD = "Sent by the supervisor "
TAIL = " for the user:"
# The words earlier builds and this one write after "Sent by the".
WORDS = ("supervisor", "steward")
MAX_TITLE = 200
CLAUDE = "claude-code"
UUID = re.compile(r"^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}$")
KEY = re.compile(r"^([a-z0-9][a-z0-9-]{0,63}):([A-Za-z0-9][A-Za-z0-9_-]{0,199})$")
# The marks the extensions draw with a title, each with an optional variation selector (as in messaging.py).
MARKS = re.compile(u"(?:\U0001F451|\U0001F6CE|\U0001F4E9|\u2709|\u23F3)[\uFE0E\uFE0F]?")
# What sender_of() skips before the first line.
LEADING = " \t\n\r\x0b\x0c"


def _breaks(c):
    """A control character, or one of the line and paragraph separators."""
    n = ord(c)
    return n < 0x20 or n == 0x7F or n == 0x85 or n == 0x2028 or n == 0x2029


def _fold(s):
    """`s` with A to Z in lower case and every other character as it is."""
    return "".join(chr(ord(c) + 32) if "A" <= c <= "Z" else c for c in s)


def clean_title(title):
    """`title` as the line carries it, by the rules of cleanTitle in src/message-line.js: marks taken out, control
    characters and line breaks made spaces, '"' made "'", runs of spaces made one, the ends trimmed, cut to MAX_TITLE
    code points."""
    s = MARKS.sub(" ", title if isinstance(title, str) else "")
    s = "".join(" " if _breaks(c) else "'" if c == '"' else c for c in s)
    s = re.sub(" {2,}", " ", s).strip(" ")
    return s[:MAX_TITLE].strip(" ")


def key_of(key):
    """`key` as the line names a supervisor: a UUID in lower case, "<source id>:<session id>" as it is, and "" for
    anything else."""
    if not isinstance(key, str):
        return ""
    if UUID.match(key):
        return key.lower()
    m = KEY.match(key)
    if not m:
        return ""
    if m.group(1) == CLAUDE:
        return m.group(2).lower() if UUID.match(m.group(2)) else ""
    return key


def _parts(key):
    """(source id, session id) of a key that key_of() gives."""
    return (key.split(":", 1)[0], key.split(":", 1)[1]) if ":" in key else (CLAUDE, key)


def first_line(title, key):
    """The line for a message from supervisor `key` titled `title`; the title is left out when it is empty once
    cleaned or is the key itself. "" when `key` is not a key."""
    k = key_of(key)
    if not k:
        return ""
    t = clean_title(title)
    return "%s%s(%s)%s" % (HEAD, '"%s" ' % t if t and t != k else "", k, TAIL)


def parse_line(line):
    """{"key", "title", "sourceId", "sessionId"} when `line` is the whole first line, else None. White space (spaces and
    tabs) at its end is let through, and then one carriage return."""
    if not isinstance(line, str):
        return None
    s = line[:-1] if line.endswith("\r") else line
    s = s.rstrip(" \t")
    low = _fold(s)
    word = next((w for w in WORDS if low.startswith("sent by the %s " % w)), None)
    tail = ")" + _fold(TAIL)
    if word is None or not low.endswith(tail):
        return None
    start = len("sent by the %s " % word)
    if len(s) < start + len(tail):
        return None
    inner = s[start:len(s) - len(tail)]
    cut = inner.rfind("(")
    if cut < 0:
        return None
    before, key = inner[:cut], key_of(inner[cut + 1:])
    if before == "":
        title = ""
    elif len(before) >= 3 and before.startswith('"') and before.endswith('" '):
        title = before[1:-2]
    else:
        return None
    if not key:
        return None
    source_id, session_id = _parts(key)
    return {"key": key, "title": title, "sourceId": source_id, "sessionId": session_id}


def _first(text):
    """The first line of `text` after the white space it starts with, and the rest after that line, or None."""
    if not isinstance(text, str):
        return None
    i = 0
    while i < len(text) and text[i] in LEADING:
        i += 1
    s = text[i:]
    end = s.find("\n")
    return (s, "") if end < 0 else (s[:end], s[end + 1:])


def sender_of(text):
    """parse_line() of the first line of `text` after the white space it starts with, or None."""
    got = _first(text)
    return parse_line(got[0]) if got else None


def body_of(text):
    """`text` after its first line when that line is a supervisor's first line ("" when nothing follows it), and `text`
    itself when it is not."""
    if not isinstance(text, str):
        return ""
    got = _first(text)
    return got[1] if got and parse_line(got[0]) else text

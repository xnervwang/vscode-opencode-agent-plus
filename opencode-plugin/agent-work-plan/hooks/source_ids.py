# BSD 3-Clause License
# Copyright (c) 2026, Xnerv Wang
# All rights reserved.
# Source: vscode-agent-plus shared/plugin/hooks/source_ids.py; sync-shared.js copies it, so edit it there.

"""Resolve the source id for OpenCode conversations (Agent Plus's docs/protocol.md, "Source ids").

OpenCode Agent Plus registered its conversations under "opencode-plus", the extension's earlier name. The intended id,
"opencode", names the agent, as "claude-code" and "codex" do. Existing transcripts, plans and title records still
contain "opencode-plus", so readers must continue to treat both ids as one source.

In a process started by OpenCode Agent Plus, writers use AGENT_PLUS_OPENCODE_ID if set. Otherwise they use the id in the
shared folder's source-ids.json, or "opencode-plus" if the file is missing or unreadable.

OpenCode Agent Plus writes source-ids.json only when Agent Plus declares in its package.json that it can read
"opencode". Claude Code Plus and Codex Plus must each make the same declaration if installed in OpenCode Agent Plus's
extension host. The only id written to the file is "opencode".

canonical_source() and canonical_key() map both OpenCode ids to the id writers use and leave other values unchanged.
This lets keys for the same conversation compare equal across the two ids.

This module imports nothing from the plugin, so any of the shared modules can import it.
"""
import json
import os

OPENCODE = "opencode"
OPENCODE_EARLIER = "opencode-plus"
OPENCODE_IDS = (OPENCODE, OPENCODE_EARLIER)
FILE = "source-ids.json"
FORMAT = 1
# OpenCode Agent Plus sets this for the processes it starts, so that they write the id its window registered under even
# when the file, written by another window or another editor, says otherwise.
ENV = "AGENT_PLUS_OPENCODE_ID"

_read = {"stamp": None, "id": OPENCODE_EARLIER}


def shared_home():
    """The folder Agent Plus's windows share (`~/.agent-work-plan`, or AGENT_WORK_PLAN_HOME)."""
    return os.environ.get("AGENT_WORK_PLAN_HOME") or os.path.join(os.path.expanduser("~"), ".agent-work-plan")


def _from_file():
    path = os.path.join(shared_home(), FILE)
    try:
        st = os.stat(path)
        stamp = (st.st_ino, st.st_size, st.st_mtime_ns)
    except OSError:
        return OPENCODE_EARLIER
    if stamp != _read["stamp"]:
        found = OPENCODE_EARLIER
        try:
            with open(path, encoding="utf-8") as f:
                data = json.load(f)
            if isinstance(data, dict) and data.get("format") == FORMAT and data.get("opencode") in OPENCODE_IDS:
                found = data["opencode"]
        except (OSError, ValueError):
            pass
        _read["stamp"], _read["id"] = stamp, found
    return _read["id"]


def opencode_id():
    """The id OpenCode's conversations are written with now: ENV when the extension that started this process set it,
    else the id source-ids.json names, else OPENCODE_EARLIER."""
    given = os.environ.get(ENV)
    return given if given in OPENCODE_IDS else _from_file()


def canonical_source(source):
    """`source`, or the id in use when it is either of OpenCode's ids."""
    return opencode_id() if source in OPENCODE_IDS else source


def canonical_key(key):
    """`key` with an OpenCode id before the colon replaced by the id in use; the session id keeps its case."""
    if isinstance(key, str) and ":" in key:
        source, rest = key.split(":", 1)
        if source in OPENCODE_IDS:
            return "%s:%s" % (opencode_id(), rest)
    return key


def file_names(name):
    """The names a file kept for a key can have: `name` (from file_name() of a key in use) first, then, for an OpenCode
    key, the same name with OpenCode's other id, which a file written under that id carries."""
    for a, b in ((OPENCODE + "__", OPENCODE_EARLIER + "__"), (OPENCODE_EARLIER + "__", OPENCODE + "__")):
        if isinstance(name, str) and name.startswith(a):
            return [name, b + name[len(a):]]
    return [name]


def newest(paths):
    """The most recently modified of `paths` that exist, or `paths[0]` when none does."""
    best, when = paths[0], None
    for p in paths:
        try:
            t = os.stat(p).st_mtime_ns
        except OSError:
            continue
        if when is None or t > when:
            best, when = p, t
    return best

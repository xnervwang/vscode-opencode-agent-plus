#!/usr/bin/env python3
# BSD 3-Clause License
# Copyright (c) 2026, Xnerv Wang
# All rights reserved.

"""Runs one of a supervisor's tools for the OpenCode Agent Plus plugin (Agent Plus's docs/protocol.md, "Supervisors in any
agent"): supervise_list, supervise_peek, supervise_relay, supervise_manage, supervise_take_lead, supervise_hand_over and
supervise_model.

    supervise-tool.py <plans folder> < {"kind": "list" | "peek" | "relay" | "manage" | "take-lead" | "hand-over" | "model",
                                        "session": "<session id>", <the tool's parameters>}

The plugin knows which session runs the tool and passes it in; the caller's key is "opencode-plus:<session id>".
Parameters are passed on as they are, so that the request matches the call Claude Code Plus asks the extension about.

It prints, for list, this supervisor's list as it is now, recording nothing (steward.py --list); for peek,
peeking.peek(); for the five requests, supervising.describe() of the result. This file is the plugin's
own, not one of the scripts copied from Agent Plus.
"""
import json
import os
import sys

# Set before the imports below: see inject-work-plan.py.
sys.dont_write_bytecode = True
# The script's folder on the import path: see inject-work-plan.py.
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import plan_agent  # noqa: E402
import steward  # noqa: E402
import steward_table  # noqa: E402
from peeking import peek  # noqa: E402
from supervising import (describe, request_hand_over, request_manage, request_model, request_relay,  # noqa: E402
                         request_take_lead)

KINDS = ("list", "peek", "relay", "manage", "take-lead", "hand-over", "model")
UNREAD = "The tool could not read its request, so nothing was done."
NOTHING_LISTED = ("No conversation is on your list now. The user ticks conversations for you in Claude Code Plus's "
                  "Supervisor panel, or asks you in this conversation to take one with supervise_manage.")


def given(asked, name, default):
    v = asked.get(name)
    return default if v is None else v


def main():
    # Python on Windows writes a pipe in the console's code page and ends lines with CRLF; the plugin reads UTF-8 lines.
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", newline="\n")
    try:
        asked = json.loads(sys.stdin.buffer.read().decode("utf-8"))
    except (ValueError, UnicodeDecodeError):
        print(UNREAD)
        return 2
    if not isinstance(asked, dict) or asked.get("kind") not in KINDS or not isinstance(asked.get("session"), str):
        print(UNREAD)
        return 2
    kind = asked["kind"]
    caller = "%s:%s" % (plan_agent.SOURCE_ID, asked["session"])
    plans = sys.argv[1] if len(sys.argv) > 1 and os.path.isabs(sys.argv[1]) else steward.own_dir([])
    if kind == "list":
        print(steward.turn_text(caller, steward_table.claude_data_dir(), plans, record=False) or NOTHING_LISTED)
        return 0
    if kind == "peek":
        print(peek(caller, given(asked, "key", ""), said=given(asked, "said", False) is True))
        return 0
    if kind == "relay":
        got = request_relay(caller, given(asked, "to", ""), given(asked, "text", ""), action=given(asked, "action", "send"),
                            asked=given(asked, "asked", False), via="tool")
    elif kind == "manage":
        got = request_manage(caller, given(asked, "op", ""), key=given(asked, "key", ""), value=given(asked, "value", ""),
                             via="tool")
    elif kind == "take-lead":
        got = request_take_lead(caller, given(asked, "key", ""), ask=given(asked, "ask", False), via="tool")
    elif kind == "model":
        got = request_model(caller, given(asked, "key", ""), given(asked, "model", ""), given(asked, "effort", ""), via="tool")
    else:
        got = request_hand_over(caller, given(asked, "key", ""), given(asked, "text", ""), via="tool")
    print(describe(got, kind))
    return 0


if __name__ == "__main__":
    sys.exit(main())

#!/usr/bin/env python3
# BSD 3-Clause License
# Copyright (c) 2026, Xnerv Wang
# All rights reserved.

"""Lists the conversations this one can message, or sends one a message, through Agent Plus, for the OpenCode Agent
Plus plugin's list_conversations and message_conversation tools.

    message-tool.py < {"kind": "list" | "send", "session": "<session id>", "to": "<key>", "text": "<message>"}

The plugin knows which session runs the tool and passes it in. messaging.request_message() writes the request and waits
for the answer; messaging.describe() turns the answer into the text the tool returns to the model. Agent Plus
asks the extension whether that session made the call with that text before it sends anything. The text is passed on
as it is, so that it matches the call. This file is the plugin's own, not one of the scripts copied from Agent Plus.
"""
import json
import os
import sys

# Set before the import below: see inject-work-plan.py.
sys.dont_write_bytecode = True
# The script's folder on the import path: see inject-work-plan.py.
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from messaging import describe, request_message  # noqa: E402

# How a conversation of this plugin sends a message on Agent Plus's channel.
HOW = "message_conversation to %s"
UNREAD = "The tool could not read its request, so nothing was done."


def main():
    # Python on Windows writes a pipe in the console's code page and ends lines with CRLF; the plugin reads UTF-8 lines.
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", newline="\n")
    try:
        asked = json.loads(sys.stdin.buffer.read().decode("utf-8"))
    except (ValueError, UnicodeDecodeError):
        print(UNREAD)
        return 2
    if not isinstance(asked, dict) or asked.get("kind") not in ("list", "send"):
        print(UNREAD)
        return 2
    got = request_message(asked["kind"], asked.get("session"), to=asked.get("to") or "", text=asked.get("text") or "",
                          via="tool")
    print(describe(got, HOW))
    return 0


if __name__ == "__main__":
    sys.exit(main())

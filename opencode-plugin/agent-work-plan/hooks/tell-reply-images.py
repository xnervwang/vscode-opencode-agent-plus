#!/usr/bin/env python3
# BSD 3-Clause License
# Copyright (c) 2026, Xnerv Wang
# All rights reserved.
# Source: vscode-agent-plus shared/plugin/hooks/tell-reply-images.py; sync-shared.js copies it, so edit it there.

"""Tell the model that the panel shows images in its replies, and how to link one.

Without it a model never makes a chart for the user. It is told when a conversation starts, and again after a
compaction, since the summary drops it: where to save the file, naming the conversation's own folder in full because a
model cannot derive it, that the link takes an absolute path, and that an image from the web is to be downloaded into
that folder first. The panels show an image link to a web address only as a plain link and never fetch it, so that an
address a page slipped into a reply cannot carry anything out.

It is said only while all of this holds, so that a model is never told to write links that nothing will draw:
  - the extension wrote `replyImages` on in config.json, which it does only while its option for images in replies is
    on and its panel really draws them (the panel patch is in place, or the agent's build is one the extension has
    checked);
  - the conversation is one the VS Code panel shows (plan_agent.in_panel), not `claude -p`, `codex exec` or a terminal.
Otherwise nothing is said, and the option off costs no tokens. The one exception is a conversation that was given the
note since its last compaction: its next message gets a single short sentence saying images are no longer shown.

What was said is kept per conversation beside its plan (IMAGES_TOLD_SUFFIX), swept with it.
"""
import json
import os
import sys

# Set before the import below: see inject-work-plan.py.
sys.dont_write_bytecode = not getattr(sys, "pycache_prefix", None)
# The script's folder on the import path: see inject-work-plan.py.
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from plan_path import (IMAGES_TOLD_SUFFIX, PANEL_FIXED, fixture_compacted, fixture_reply, fixture_scratch_suffix,
                       fixture_session_meta, in_panel, latest_reply_matches, open_tail, plan_file, read_payload,
                       scratch_dir, settings, side_file, write_quietly)

# Said once, and only to a conversation that was told the note and has not been compacted since: without it, that
# model goes on linking images nothing draws. Kept short because it is the one thing said while the option is off.
NO_LONGER = "Images in replies are no longer shown; give the file's path instead."


def folder_for(payload):
    """The conversation's folder with forward slashes, which the panels read on Windows too; '' without one."""
    found = scratch_dir(payload)
    return found.replace("\\", "/") if found else ""


def note(folder):
    return ("This panel shows images in your replies. To show a chart, diagram or screenshot, save it as a PNG or SVG "
            "file with an ASCII name in %s (create the folder if needed) and write ![what it shows](<the file's "
            "absolute path>); do not use relative paths or data: URLs. For an image from the web, download it there "
            "first: an image link to a web address shows only as a link." % folder)


def told_file(payload, directory=None):
    plan = plan_file(payload, directory)
    return side_file(plan, IMAGES_TOLD_SUFFIX) if plan else None


def read_told(path):
    try:
        with open(path, encoding="utf-8") as fh:
            value = json.load(fh)
    except Exception:
        return None
    return value if isinstance(value, dict) else None


def respond(payload, directory=None):
    """What to say for this event, recording it; empty when nothing is to be said."""
    limits = settings(directory)
    event = payload.get("hook_event_name", "UserPromptSubmit")
    folder = folder_for(payload)
    on = bool(limits["replyImages"]) and bool(folder)
    path = told_file(payload, directory)
    told = read_told(path) if path else None
    was_told = bool(told and told.get("told"))
    # A conversation told about this folder was in the panel then. Where in_panel() cannot change its answer, it is not
    # asked again, except on SessionStart, which tells the conversation again.
    if on and PANEL_FIXED and event != "SessionStart" and was_told and told.get("folder") == folder:
        return ""
    holds = on and in_panel(payload)
    if not holds:
        if not was_told:
            return ""
        if path:
            write_quietly(path, json.dumps({"told": False}))
        # After a compaction the earlier note is summarised away with the rest, so there is nothing to take back.
        return "" if event == "SessionStart" else NO_LONGER
    if event == "SessionStart":
        # See tell-time-zone.py: a conversation relaying another model word for word is left alone after a compaction.
        if latest_reply_matches(open_tail(payload.get("transcript_path")), limits["quietWhenReplyMatches"]):
            return ""
    elif was_told and told.get("folder") == folder:
        return ""
    if path:
        write_quietly(path, json.dumps({"told": True, "folder": folder}))
    return note(folder)


def main():
    try:
        payload = read_payload()
    except Exception:
        return 0
    if not isinstance(payload, dict):
        return 0
    text = respond(payload)
    if text:
        print(json.dumps({"hookSpecificOutput": {
            "hookEventName": payload.get("hook_event_name", "UserPromptSubmit"), "additionalContext": text}}))
    return 0


def selftest():
    import shutil
    import tempfile

    from plan_path import EXAMPLE_SESSION_ID

    failures = []

    def check(label, cond):
        print(("PASS " if cond else "FAIL ") + label)
        if not cond:
            failures.append(label)

    def finish():
        if failures:
            print("%d checks failed" % len(failures))
            return 1
        print("all checks pass")
        return 0

    def example_id(n):
        return EXAMPLE_SESSION_ID[:-1] + str(n)

    tmp = tempfile.mkdtemp()
    saved = {k: os.environ.get(k) for k in ("CLAUDE_CODE_ENTRYPOINT", "CODEX_HOME", "CLAUDE_CONFIG_DIR",
                                            "OPENCODE_AGENT_PLUS_HOME")}
    try:
        os.environ["CODEX_HOME"] = os.path.join(tmp, "codex-home")
        os.environ["CLAUDE_CONFIG_DIR"] = os.path.join(tmp, "claude-home")
        os.environ["OPENCODE_AGENT_PLUS_HOME"] = os.path.join(tmp, "opencode-agent-plus-home")
        project = os.path.join(tmp, "projects", "-work-repo")
        os.makedirs(project)
        transcript = os.path.join(project, example_id(0) + ".jsonl")

        panel = [True]

        def shown_in(where):
            """Puts the conversation in the panel or out of it, as this agent tells the two apart."""
            panel[0] = where == "panel"
            os.environ["CLAUDE_CODE_ENTRYPOINT"] = "claude-vscode" if panel[0] else "cli"
            meta = fixture_session_meta("codex_vscode" if panel[0] else "codex_exec")
            with open(transcript, "w", encoding="utf-8") as fh:
                fh.write((meta + "\n" if meta else "") + fixture_reply("Done.") + "\n")

        def ask(payload, **changes):
            """respond() to the event with in_panel added, as OpenCode's plugin adds it."""
            return respond(dict(payload, in_panel=panel[0], **changes), tmp)

        def setting(on):
            with open(os.path.join(tmp, "config.json"), "w", encoding="utf-8") as fh:
                json.dump({"replyImages": on}, fh)

        message = {"hook_event_name": "UserPromptSubmit", "session_id": example_id(0), "transcript_path": transcript,
                   "cwd": "/work/repo"}
        compacted = dict(message, hook_event_name="SessionStart", source="compact")
        shown_in("panel")
        check("with no settings written nothing is said", ask(message) == "")
        setting(True)
        said = ask(message)
        folder = folder_for(message)
        check("with the setting on, in the panel, the first message is told", said.startswith("This panel shows images"))
        check("  naming the conversation's own folder", folder and folder in said and folder.endswith(
            fixture_scratch_suffix(example_id(0))) and folder.startswith(tmp.replace("\\", "/") + "/"))
        check("  and asking for an absolute path, and for an image from the web to be downloaded first",
              "absolute path" in said and "download it there first" in said)
        check("the next message is not told again", ask(message) == "")
        asked = []
        real = globals()["in_panel"]
        globals()["in_panel"] = lambda payload: asked.append(1) or real(payload)
        try:
            again = ask(message)
        finally:
            globals()["in_panel"] = real
        check("  and where the panel is settled when a conversation starts, the next message does not ask where it is shown",
              again == "" and bool(asked) != PANEL_FIXED)
        check("a compaction tells it again", ask(compacted).startswith("This panel shows images"))
        check("and the message after it is not told a third time", ask(message) == "")
        setting(False)
        check("once the setting is off, the next message is told images are no longer shown",
              ask(message) == NO_LONGER)
        check("and only once", ask(message) == "")
        setting(True)
        check("turned back on, it is told again", ask(message).startswith("This panel shows images"))
        shown_in("elsewhere")
        if not PANEL_FIXED:
            check("a conversation the panel does not show is told images are no longer shown", ask(message) == NO_LONGER)
        fresh = dict(message, session_id=example_id(1))
        check("and a new one outside the panel is told nothing", ask(fresh) == "")
        shown_in("panel")
        check("a new one in the panel is told", ask(fresh) != "")
        ask(message, session_id=example_id(2))
        setting(False)
        check("after a compaction with the setting off there is nothing to take back",
              ask(compacted, session_id=example_id(2)) == "")
        with open(os.path.join(tmp, "config.json"), "w", encoding="utf-8") as fh:
            json.dump({"replyImages": True, "extensionMarkers": [os.path.join(tmp, "gone")]}, fh)
        check("with the extension uninstalled from every editor nothing is said",
              ask(message, session_id=example_id(3)) == "")
        setting(True)
        check("a message with no session id names no folder and says nothing", ask(message, session_id="") == "")
        with open(os.path.join(tmp, "config.json"), "w", encoding="utf-8") as fh:
            json.dump({"replyImages": True, "quietWhenReplyMatches": "^Done"}, fh)
        check("a compaction in a conversation that relays another model says nothing",
              ask(compacted, session_id=example_id(4)) == "")
        with open(transcript, "a", encoding="utf-8") as fh:
            fh.write(fixture_compacted() + "\n")
    finally:
        for k, v in saved.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        shutil.rmtree(tmp, ignore_errors=True)

    return finish()


if __name__ == "__main__":
    sys.exit(selftest() if sys.argv[1:2] == ["--selftest"] else main())

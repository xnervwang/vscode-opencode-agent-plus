#!/usr/bin/env python3
# BSD 3-Clause License
# Copyright (c) 2026, Xnerv Wang
# All rights reserved.
# Source: vscode-agent-plus shared/plugin/hooks/tell-skill-search.py; sync-shared.js copies it, so edit it there.

"""Tell the model it can search the skills here, and the command that does it, while skill search is on.

An agent puts a list of its skills in front of the model, and that list can leave skills out or cut their descriptions
short. skill-search.py searches every skill the conversation can use; this note gives the model the whole command for
it - the Python running this hook, the script's absolute path and the conversation's session id - since a model cannot
work any of them out.

Skill search is on for a conversation when config.json's `skillSearch` is "on", or when it is "auto" and the
conversation's skill list (plan_common.read_skills) says the agent's own list does not fit. No skill list reads as
fitting, so "auto" stays off until the extension has written one.

While it is on, the note is said once in a conversation: at a session start, which includes the one after a compaction,
since the summary drops it; otherwise on the first message that finds it on and the model not told. That covers the
first message of a conversation, a setting turned on, and an "auto" list that has just stopped fitting. Once told, the
model is not told again until the next session start, so turning it off and on again adds nothing, and nothing is said
when it goes off: the earlier note stays where it was in the conversation. A new command, after the plugin moved or
Python changed, is said again.

What was said is kept per conversation beside its plan (SKILL_SEARCH_TOLD_SUFFIX), swept with it.
"""
import json
import os
import shlex
import sys

# Set before the import below: see inject-work-plan.py.
sys.dont_write_bytecode = not getattr(sys, "pycache_prefix", None)
# The script's folder on the import path: see inject-work-plan.py.
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from plan_path import (SKILL_SEARCH_LOAD, SKILL_SEARCH_RUN, SKILL_SEARCH_SKILL, SKILL_SEARCH_TOLD_SUFFIX,  # noqa: E402
                       latest_reply_matches, open_tail, plan_file, read_payload, read_skills, settings, side_file,
                       write_quietly)

SEARCH_TOOL = os.path.join(os.path.dirname(os.path.abspath(__file__)), "skill-search.py")


def search_on(limits, plan):
    """Whether skill search is on for the conversation whose plan is at `plan`."""
    value = limits["skillSearch"]
    if value == "on":
        return True
    if value != "auto":
        return False
    listed = read_skills(plan)
    return bool(listed) and listed.get("fits") is False


def command_for(session):
    """The command line that searches the skills of `session`, every word quoted for the shell, and whether its first
    word needed quoting (PowerShell then wants & in front of it)."""
    first = shlex.quote(sys.executable or "python3")
    return " ".join([first, shlex.quote(SEARCH_TOOL), shlex.quote(session)]), first != (sys.executable or "python3")


def note(command, quoted):
    return ("To find a skill for a new task, or for a procedure you do not know well, run `%s <keywords>` %s: it lists "
            "the skills here that match best; pick the one that fits and %s.%s The %s skill says how to pick keywords."
            % (command, SKILL_SEARCH_RUN, SKILL_SEARCH_LOAD,
               " In PowerShell, put & and a space in front of the command." if quoted else "", SKILL_SEARCH_SKILL))


def told_file(plan):
    return side_file(plan, SKILL_SEARCH_TOLD_SUFFIX)


def read_told(path):
    try:
        with open(path, encoding="utf-8") as fh:
            value = json.load(fh)
    except Exception:
        return None
    return value if isinstance(value, dict) else None


def respond(payload, directory=None):
    """What to say for this event, recording it; empty when nothing is to be said."""
    plan = plan_file(payload, directory)
    if not plan:
        return ""
    limits = settings(directory)
    event = payload.get("hook_event_name", "UserPromptSubmit")
    path = told_file(plan)
    told = read_told(path)
    was_told = bool(told and told.get("told"))
    if not search_on(limits, plan):
        # A session start begins a context the earlier note may not be in, so the next time search is on it is said.
        if event == "SessionStart" and was_told:
            write_quietly(path, json.dumps({"told": False}))
        return ""
    command, quoted = command_for(str(payload.get("session_id")).strip())
    if event == "SessionStart":
        # See tell-time-zone.py: a conversation relaying another model word for word is left alone after a compaction.
        if latest_reply_matches(open_tail(payload.get("transcript_path")), limits["quietWhenReplyMatches"]):
            return ""
    elif was_told and told.get("command") == command:
        return ""
    write_quietly(path, json.dumps({"told": True, "command": command}))
    return note(command, quoted)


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

    from plan_path import EXAMPLE_SESSION_ID, SKILLS_SUFFIX, fixture_reply

    failures = []

    def check(label, cond):
        print(("PASS " if cond else "FAIL ") + label)
        if not cond:
            failures.append(label)

    def example_id(n):
        return EXAMPLE_SESSION_ID[:-1] + str(n)

    tmp = tempfile.mkdtemp()
    try:
        def setting(value, **more):
            with open(os.path.join(tmp, "config.json"), "w", encoding="utf-8") as fh:
                json.dump(dict({"skillSearch": value} if value is not None else {}, **more), fh)

        def skills(session, fits):
            path = os.path.join(tmp, session + SKILLS_SUFFIX)
            if fits is None:
                if os.path.exists(path):
                    os.remove(path)
                return
            with open(path, "w", encoding="utf-8") as fh:
                json.dump({"format": 1, "agent": "claude-code", "writtenAt": "2026-01-01T00:00:00Z", "fits": fits,
                           "why": "self-test", "skills": []}, fh)

        def ask(session, event="UserPromptSubmit", **more):
            payload = dict({"hook_event_name": event, "session_id": session}, **more)
            if event == "SessionStart":
                payload.setdefault("source", "compact")
            return respond(payload, tmp)

        a = example_id(0)
        setting(None)
        check("with no settings written, auto and no skill list say nothing", ask(a) == "")
        setting("on")
        said = ask(a)
        check("on: the first message is told", said.startswith("To find a skill for a new task"))
        check("  with the whole command: this Python, the script's absolute path and the session id",
              command_for(a)[0] in said and os.path.isabs(SEARCH_TOOL) and SEARCH_TOOL in said and a in said
              and shlex.quote(sys.executable) in said)
        check("  how this agent runs it and loads a skill, and where to read how to pick keywords",
              SKILL_SEARCH_RUN in said and SKILL_SEARCH_LOAD in said
              and ("The %s skill says how to pick keywords." % SKILL_SEARCH_SKILL) in said)
        check("the next message is not told again", ask(a) == "")
        check("a compaction tells it again", ask(a, "SessionStart") == said)
        check("and the message after it is not told a third time", ask(a) == "")
        setting("off")
        check("off: nothing is said, not even that it is off", ask(a) == "")
        setting("on")
        check("turned on again before any compaction, nothing is said: the note is still in the conversation",
              ask(a) == "")
        setting("off")
        check("off at a compaction says nothing", ask(a, "SessionStart") == "")
        setting("on")
        check("turned on after that compaction, the next message is told once", ask(a) == said)
        check("  and only once", ask(a) == "")
        setting("off")
        setting("on")
        check("  however often it is turned off and on again", ask(a) == "")

        b = example_id(1)
        setting("auto")
        check("auto with no skill list says nothing", ask(b) == "" and ask(b, "SessionStart") == "")
        skills(b, True)
        check("auto with a list that fits says nothing", ask(b) == "")
        skills(b, False)
        check("auto: the first message after the list stops fitting is told", ask(b).startswith("To find a skill"))
        check("  once", ask(b) == "")
        check("  and again after a compaction", ask(b, "SessionStart") != "")
        skills(b, True)
        check("auto: once the list fits again nothing more is said", ask(b) == "" and ask(b, "SessionStart") == "")
        skills(b, False)
        check("  until it stops fitting again after that compaction", ask(b) != "")

        c = example_id(2)
        setting("on")
        check("on: a session start that finds it on tells it", ask(c, "SessionStart", source="startup") != "")
        check("  and the first message after it is not told again", ask(c) == "")
        setting("sometimes")
        check("a value that is none of auto, on and off counts as auto", ask(example_id(3)) == "")
        setting("on", extensionMarkers=[os.path.join(tmp, "gone")])
        check("with the extension uninstalled from every editor nothing is said", ask(example_id(4)) == "")
        setting("on")
        check("a message with no session id says nothing", ask("") == "")
        transcript = os.path.join(tmp, "t.jsonl")
        with open(transcript, "w", encoding="utf-8") as fh:
            fh.write(fixture_reply("Done.") + "\n")
        setting("on", quietWhenReplyMatches="^Done")
        d = example_id(5)
        ask(d)
        check("a compaction in a conversation that relays another model says nothing",
              ask(d, "SessionStart", transcript_path=transcript) == "")
        setting("on")
        with open(told_file(plan_file({"session_id": a}, tmp)), "w", encoding="utf-8") as fh:
            json.dump({"told": True, "command": "python3 /old/place/skill-search.py " + a}, fh)
        check("a conversation told an older command is told the new one", ask(a) == said)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)

    if failures:
        print("%d checks failed" % len(failures))
        return 1
    print("all checks pass")
    return 0


if __name__ == "__main__":
    sys.exit(selftest() if sys.argv[1:2] == ["--selftest"] else main())

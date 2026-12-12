#!/usr/bin/env python3
# BSD 3-Clause License
# Copyright (c) 2026, Xnerv Wang
# All rights reserved.
# Source: vscode-agent-plus shared/plugin/hooks/skill-search.py; sync-shared.js copies it, so edit it there.

"""Search the skills a conversation can use for the ones that match a few keywords.

    skill-search.py <session id> <keyword> ...

The model runs it, as the note from tell-skill-search.py gives it. It reads the conversation's skill list (the
SKILLS_SUFFIX file beside its plan, which the extension writes) and ranks those skills with skillfind, kept as released
in ../vendor/skillfind (Agent Plus's shared/vendor/skillfind.json names the release). It prints the best matches for
the model to read: the name to load each by, the name it has when that differs, its description and its SKILL.md.
Each search goes into skillfind's own search log, unless SKILLFIND_NO_LOG says not to.

The skill-search skill itself is left out of the results: the model is already using it.
"""
import json
import os
import sys

# Set before the import below: see inject-work-plan.py.
sys.dont_write_bytecode = not getattr(sys, "pycache_prefix", None)
# The script's folder on the import path: see inject-work-plan.py.
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from plan_path import SKILLS_SUFFIX, plan_file, read_skills, side_file  # noqa: E402

VENDOR = os.path.join(os.path.dirname(HERE), "vendor", "skillfind")
TOP = 5
OWN_NAME = "skill-search"
DESCRIPTION_CHARS = 300
USAGE = "usage: skill-search.py <session id> <keyword> ..."


def listed_by_path(skills):
    """The skill list's entries by the real path of their SKILL.md."""
    out = {}
    for item in skills.get("skills") if isinstance(skills.get("skills"), list) else []:
        if isinstance(item, dict) and isinstance(item.get("path"), str) and item["path"]:
            out.setdefault(os.path.realpath(item["path"]), item)
    return out


def one_line(text, limit):
    text = " ".join(str(text or "").split())
    return text if len(text) <= limit else text[:limit].rstrip() + "..."


def counted(n):
    return "%d skill%s" % (n, "" if n == 1 else "s")


def report(keywords, results, total, skills):
    """The text the model reads."""
    asked = " ".join(keywords)
    if not results:
        return ("No skill matched %s among the %s this conversation can use. Carry on without one, or search once more "
                "with other words." % (asked, counted(total)))
    by_path = listed_by_path(skills)
    lines = ["Best matches for %s among the %s this conversation can use:" % (asked, counted(total))]
    for n, r in enumerate(results, 1):
        item = by_path.get(os.path.realpath(r["path"]), {})
        name = str(item.get("name") or "")
        call = r["name"]
        lines.append("%d. %s%s" % (n, call, " (named %s)" % name if name and name != call else ""))
        if r.get("description"):
            lines.append("   " + one_line(r["description"], DESCRIPTION_CHARS))
        lines.append("   " + r["path"])
    return "\n".join(lines)


def search(session, keywords, directory=None):
    """(exit status, text for standard output) for one search."""
    plan = plan_file({"session_id": session}, directory)
    if not plan:
        return 2, "%s\n%r is not a session id." % (USAGE, session)
    skills = read_skills(plan)
    if skills is None:
        return 0, ("This conversation has no skill list yet (%s), so there is nothing to search. Carry on without "
                   "one." % side_file(plan, SKILLS_SUFFIX))
    if not os.path.isdir(os.path.join(VENDOR, "skillfind")):
        return 1, "skillfind is not beside this script (%s), so nothing was searched." % VENDOR
    sys.path.insert(0, VENDOR)
    from skillfind import cli, store
    results, total, problems = cli.search(keywords, catalogs=[side_file(plan, SKILLS_SUFFIX)], k=TOP,
                                          exclude=(OWN_NAME,))
    for p in problems:
        sys.stderr.write("skill-search: %s\n" % p)
    if not store.logging_disabled():
        store.append_log(store.cache_dir(), keywords, results)
    return 0, report(keywords, results, total, skills)


def main(argv=None):
    args = list(sys.argv[1:] if argv is None else argv)
    keywords = [w for a in args[1:] for w in a.split()]
    # Python on Windows encodes a pipe in the console's code page; descriptions need UTF-8.
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8")
    if not args or not keywords:
        sys.stderr.write(USAGE + "\n")
        return 2
    status, text = search(args[0].strip(), keywords)
    out = sys.stdout if status == 0 else sys.stderr
    out.write(text + "\n")
    return status


if __name__ == "__main__":
    sys.exit(main())

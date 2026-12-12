"""Turn a skill list or skill directories into index entries.

A skill list is a JSON file holding ``[{"name": ..., "path": ..., "invoke": ...}]``,
or an object whose ``"skills"`` key holds that list (other keys are ignored):
``path`` points at a SKILL.md (or the directory holding it; relative paths are
taken from the list file's directory), ``name`` is the name to show, and the
optional ``invoke`` is what the caller uses to call the skill. Directories are
walked for SKILL.md files, following symbolic links without looping.
"""
import json
import os
import re

from . import core, frontmatter
from .store import ContentCache

COMMENT = re.compile(r"<!--.*?-->", re.S)
FENCE = re.compile(r"^ {0,3}(`{3,}|~{3,})")
HEADING = re.compile(r"^ {0,3}#{1,6}(?:[ \t]+|$)(.*?)[ \t#]*$")
SKIP_DIRS = {"references", "scripts", "assets", "node_modules", "__pycache__"}


class Listing(object):
    """One skill to search: where its SKILL.md is and how to show and call it."""

    __slots__ = ("path", "name", "invoke")

    def __init__(self, path, name="", invoke=""):
        self.path = path
        self.name = name or ""
        self.invoke = invoke or ""


def load_catalog(path):
    """Listings from a JSON skill list. Malformed entries are skipped and reported."""
    with open(path, encoding="utf-8") as f:
        data = json.load(f)
    base = os.path.dirname(os.path.abspath(path))
    listings, problems = [], []
    if isinstance(data, dict) and isinstance(data.get("skills"), list):
        data = data["skills"]
    if not isinstance(data, list):
        return [], ["%s: expected a JSON list, or an object with a 'skills' list" % path]
    for n, item in enumerate(data):
        if not isinstance(item, dict) or not isinstance(item.get("path"), str) or not item["path"]:
            problems.append("%s: entry %d has no 'path'" % (path, n))
            continue
        p = os.path.expanduser(item["path"])
        if not os.path.isabs(p):
            p = os.path.join(base, p)
        if os.path.isdir(p):
            p = os.path.join(p, "SKILL.md")
        listings.append(Listing(p, str(item.get("name") or ""), str(item.get("invoke") or "")))
    return listings, problems


def find_skill_files(root):
    """Every SKILL.md under ``root``, following symbolic links; each real directory is visited once."""
    out, seen = [], set()
    stack = [os.path.expanduser(root)]
    while stack:
        directory = stack.pop()
        real = os.path.realpath(directory)
        if real in seen:
            continue
        seen.add(real)
        try:
            entries = sorted(os.scandir(directory), key=lambda e: e.name)
        except OSError:
            continue
        subdirs = []
        for entry in entries:
            if entry.name == "SKILL.md" and entry.is_file():
                out.append(os.path.join(directory, entry.name))
            elif not entry.name.startswith(".") and entry.name not in SKIP_DIRS:
                try:
                    if entry.is_dir():
                        subdirs.append(os.path.join(directory, entry.name))
                except OSError:
                    continue
        stack.extend(reversed(subdirs))
    return out


def split_markdown(body):
    """``(headings, text)``: ATX heading texts outside code fences, and the body without HTML comments."""
    body = COMMENT.sub(" ", body)
    headings, fence = [], None
    for line in body.split("\n"):
        m = FENCE.match(line)
        if m:
            marker = m.group(1)
            if fence is None:
                fence = marker[0] * len(marker)
            elif marker[0] == fence[0] and len(marker) >= len(fence):
                fence = None
            continue
        if fence is None:
            h = HEADING.match(line)
            if h and h.group(1).strip():
                headings.append(h.group(1).strip())
    return headings, body


def read_skill(path):
    """Parse one SKILL.md into the fields skillfind searches, plus any parse problems."""
    with open(path, encoding="utf-8", errors="replace") as f:
        text = f.read()
    fields, body, problems = frontmatter.split(text)
    headings, body = split_markdown(body)
    description = " ".join(str(fields.get("description") or "").split())
    return {
        "fm_name": str(fields.get("name") or "").strip(),
        "description": description,
        "problems": problems,
        "features": {
            "description": core.analyze_field(description),
            "headings": core.analyze_field(" \n".join(headings)),
            "body": core.analyze_field(body),
        },
    }


def collect(catalogs=(), roots=()):
    """Listings from skill lists and directories, deduplicated by the SKILL.md's real path."""
    listings, problems = [], []
    for c in catalogs:
        try:
            got, bad = load_catalog(c)
        except (OSError, ValueError) as e:
            problems.append("%s: %s" % (c, e))
            continue
        listings.extend(got)
        problems.extend(bad)
    for r in roots:
        listings.extend(Listing(p) for p in find_skill_files(r))
    unique, seen = [], set()
    for item in listings:
        real = os.path.realpath(item.path)
        if real not in seen:
            seen.add(real)
            unique.append((real, item))
    return unique, problems


def display_name(item, entry):
    return item.name or entry["fm_name"] or os.path.basename(os.path.dirname(item.path))


def excluded(name, invoke, exclude):
    for n in (name, invoke):
        if n and (n in exclude or n.split(":")[-1] in exclude):
            return True
    return False


def build_entries(listings, cache_dir=None, exclude=()):
    """Index entries for ``listings``, reading only files that changed since they were cached.

    Returns ``(entries, problems)``. Unreadable files are reported and skipped.
    """
    cache = ContentCache(cache_dir)
    exclude = set(exclude)
    entries, problems = [], []
    for real, item in listings:
        try:
            stamp = ContentCache.stamp(real)
        except OSError:
            problems.append("%s: not found" % item.path)
            continue
        entry = cache.get(real, stamp)
        if entry is None:
            try:
                entry = cache.put(real, stamp, read_skill(real))
            except OSError as e:
                problems.append("%s: %s" % (item.path, e))
                continue
        name = display_name(item, entry)
        if excluded(name, item.invoke, exclude):
            continue
        features = dict(entry["features"])
        features["name"] = core.analyze_field(name.replace(":", " "))
        payload = {
            "name": item.invoke or name,
            "path": item.path,
            "description": entry["description"],
            "warnings": list(entry.get("problems") or []),
        }
        entries.append((real, features, payload))
    cache.save()
    return entries, problems

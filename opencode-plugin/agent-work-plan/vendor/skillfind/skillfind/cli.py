"""Command line: ``python -m skillfind [--catalog FILE | --root DIR ...] KEYWORD ...``."""
import argparse
import json
import sys
import time

from . import __version__, reader, store
from .core import Index

DEFAULT_EXCLUDE = ("skillfind",)
DESCRIPTION_CHARS = 200


def build_parser():
    p = argparse.ArgumentParser(
        prog="skillfind",
        description="Rank skills (SKILL.md files) against keywords.")
    p.add_argument("keywords", nargs="*", help="keywords; CJK keywords match as substrings, others as words")
    p.add_argument("--catalog", action="append", default=[], metavar="FILE",
                   help='JSON skill list: [{"name": ..., "path": ..., "invoke": ...}] (repeatable)')
    p.add_argument("--root", action="append", default=[], metavar="DIR",
                   help="directory to search for SKILL.md files (repeatable)")
    p.add_argument("-k", type=int, default=5, metavar="N", help="how many results to show (default 5)")
    p.add_argument("--exclude", action="append", default=[], metavar="NAME",
                   help="skill name to leave out (repeatable; adds to the configured list)")
    p.add_argument("--json", action="store_true", help="print results as JSON")
    p.add_argument("--no-cache", action="store_true", help="read every SKILL.md and write no cache")
    p.add_argument("--no-log", action="store_true", help="leave this search out of the search log")
    p.add_argument("--recent", type=int, metavar="N", help="print the last N searches and exit")
    p.add_argument("--version", action="version", version="skillfind " + __version__)
    return p


def search(keywords, catalogs=(), roots=(), k=5, exclude=(), use_cache=True):
    """Run one search. Returns ``(results, total, problems)``; results are plain dicts."""
    cdir = store.cache_dir() if use_cache else None
    listings, problems = reader.collect(catalogs, roots)
    names = set(DEFAULT_EXCLUDE) | set(store.load_config()["exclude"]) | set(exclude)
    entries, bad = reader.build_entries(listings, cdir, names)
    problems.extend(bad)
    index = Index(entries)
    results = []
    for r in index.search(keywords, k):
        item = dict(r.payload)
        item["score"] = r.score
        item["matched"] = r.matched
        results.append(item)
    return results, len(index), problems


def print_text(results, total, keywords, out):
    out.write("skillfind: %s (%d skills searched)\n" % (" ".join(keywords), total))
    if not results:
        out.write("No skill matched.\n")
        return
    for n, r in enumerate(results, 1):
        out.write("%d. %s  (score %.1f)\n" % (n, r["name"], r["score"]))
        out.write("   %s\n" % r["path"])
        desc = r["description"]
        if len(desc) > DESCRIPTION_CHARS:
            desc = desc[:DESCRIPTION_CHARS] + "..."
        if desc:
            out.write("   %s\n" % desc)
        out.write("   matched: %s\n" % ", ".join(r["matched"]))
        for w in r["warnings"]:
            out.write("   note: %s\n" % w)


def print_recent(n, out):
    entries = store.read_log(store.cache_dir())
    if not entries:
        out.write("No searches logged yet.\n")
        return
    for e in entries[-n:]:
        when = time.strftime("%Y-%m-%d %H:%M", time.localtime(e.get("time", 0)))
        top = ", ".join("%s(%.1f)" % (name, score) for name, score in e.get("results", [])[:5]) or "no match"
        out.write("%s  %s\n    -> %s\n" % (when, " ".join(e.get("keywords", [])), top))


def main(argv=None, out=None, err=None):
    out = out or sys.stdout
    err = err or sys.stderr
    parser = build_parser()
    args = parser.parse_args(argv)
    if args.recent:
        print_recent(args.recent, out)
        return 0
    keywords = [w for k in args.keywords for w in k.split()]
    if not keywords:
        parser.error("give at least one keyword")
    if not args.catalog and not args.root:
        parser.error("give --catalog FILE or --root DIR")
    results, total, problems = search(keywords, args.catalog, args.root, max(1, args.k),
                                      args.exclude, use_cache=not args.no_cache)
    for p in problems:
        err.write("skillfind: %s\n" % p)
    if args.json:
        json.dump({"keywords": keywords, "total": total, "results": results}, out, ensure_ascii=False, indent=2)
        out.write("\n")
    else:
        print_text(results, total, keywords, out)
    if not args.no_log and not store.logging_disabled():
        store.append_log(store.cache_dir(), keywords, results)
    return 0

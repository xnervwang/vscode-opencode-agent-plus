"""A small parser for the YAML frontmatter of SKILL.md files.

It reads top-level ``key: value`` pairs as strings, which is all skill search
needs, and handles the forms skill files use in practice: plain values that
continue on indented lines, ``>`` and ``|`` block scalars, single- and
double-quoted values, comments, a byte order mark and CRLF line endings.
Nested mappings and lists come back as their text folded onto one line.
Anything it cannot read is reported in ``problems`` instead of raising, and
the rest of the file is still returned.
"""
import re

KEY = re.compile(r"^([A-Za-z0-9_][A-Za-z0-9_.-]*)[ \t]*:(?:[ \t]+(.*))?$")
BLOCK = re.compile(r"^([>|])([+-]?)(\d*)([+-]?)[ \t]*(?:#.*)?$")
DQ_ESCAPES = {'"': '"', "\\": "\\", "/": "/", "n": "\n", "t": "\t", "r": "\r", "0": "\0", " ": " "}


def _unescape_double(s):
    out, i = [], 0
    while i < len(s):
        c = s[i]
        if c == "\\" and i + 1 < len(s):
            nxt = s[i + 1]
            if nxt in DQ_ESCAPES:
                out.append(DQ_ESCAPES[nxt])
                i += 2
                continue
            if nxt == "u" and re.match(r"[0-9a-fA-F]{4}$", s[i + 2:i + 6]):
                out.append(chr(int(s[i + 2:i + 6], 16)))
                i += 6
                continue
        out.append(c)
        i += 1
    return "".join(out)


def _closing_quote(s, quote):
    """Index of the quote that closes a value opened with ``quote`` (s starts after it), or -1."""
    i = 0
    while i < len(s):
        c = s[i]
        if quote == '"' and c == "\\":
            i += 2
            continue
        if c == quote:
            if quote == "'" and s[i + 1:i + 2] == "'":
                i += 2
                continue
            return i
        i += 1
    return -1


def _strip_comment(value):
    m = re.search(r"[ \t]#", value)
    return value[:m.start()] if m else value


def _is_continuation(line):
    return line[:1] in (" ", "\t") or not line.strip()


def parse(block):
    """Parse the text between the ``---`` lines. Returns ``(fields, problems)``."""
    lines = block.split("\n")
    fields, problems = {}, []
    i = 0
    while i < len(lines):
        line = lines[i]
        lineno = i + 1
        i += 1
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        if line[:1] in (" ", "\t"):
            problems.append("frontmatter line %d is indented but follows no key" % lineno)
            continue
        m = KEY.match(line)
        if not m:
            problems.append("frontmatter line %d is not 'key: value'" % lineno)
            continue
        key, value = m.group(1), (m.group(2) or "").strip()

        block_m = BLOCK.match(value)
        if block_m:
            folded = block_m.group(1) == ">"
            body = []
            while i < len(lines) and _is_continuation(lines[i]):
                body.append(lines[i].strip())
                i += 1
            while body and not body[-1]:
                body.pop()
            if folded:
                value = " ".join(part for part in body if part)
            else:
                value = "\n".join(body)
        elif value[:1] in ('"', "'"):
            quote = value[0]
            text = value[1:]
            end = _closing_quote(text, quote)
            while end < 0 and i < len(lines) and _is_continuation(lines[i]):
                text += " " + lines[i].strip()
                i += 1
                end = _closing_quote(text, quote)
            if end < 0:
                problems.append("frontmatter key '%s' has an unclosed quote" % key)
                value = text.strip()
            else:
                inner = text[:end]
                value = _unescape_double(inner) if quote == '"' else inner.replace("''", "'")
        else:
            value = _strip_comment(value).strip()
            while i < len(lines) and _is_continuation(lines[i]):
                extra = _strip_comment(lines[i].strip()).strip()
                if extra and not extra.startswith("#"):
                    value = (value + " " + extra).strip()
                i += 1
        if key in fields:
            problems.append("frontmatter key '%s' appears more than once; the last one is used" % key)
        fields[key] = value
    return fields, problems


def split(text):
    """Split a SKILL.md into ``(fields, body, problems)``.

    A file without frontmatter returns empty fields and the whole text as body.
    A frontmatter block that never closes is reported and treated as body.
    """
    text = (text or "").replace("\r\n", "\n").replace("\r", "\n")
    if text.startswith("\ufeff"):
        text = text[1:]
    first, _, rest = text.partition("\n")
    if first.rstrip() != "---":
        return {}, text, []
    m = re.search(r"^---[ \t]*$", rest, re.M)
    if not m:
        return {}, text, ["frontmatter has no closing '---' line"]
    fields, problems = parse(rest[:m.start()].rstrip("\n"))
    body = rest[m.end():]
    if body.startswith("\n"):
        body = body[1:]
    return fields, body, problems

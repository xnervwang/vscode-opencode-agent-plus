"""Keyword matching and BM25F ranking over already-read skill text.

Nothing in this module touches the file system. Callers turn each skill into
per-field features with ``analyze_field`` (cheap to store as JSON), build an
``Index`` from them and query it with ``Index.search``.
"""
import math
import re
import unicodedata
from collections import Counter, namedtuple

# Bump when the features produced by analyze_field change shape or meaning, so
# stored features from an older version are recomputed.
ANALYZER_VERSION = 1

FIELDS = ("name", "description", "headings", "body")
DEFAULT_WEIGHTS = {"name": 4.0, "description": 3.0, "headings": 2.0, "body": 1.0}
K1 = 1.2
B = 0.75

WORD = re.compile(r"[a-z0-9]+")
SPACE = re.compile(r"\s+")
CJK = re.compile(
    "["
    "\u1100-\u11ff"  # Hangul Jamo
    "\u3040-\u30ff"  # Hiragana, Katakana
    "\u3100-\u312f"  # Bopomofo
    "\u3130-\u318f"  # Hangul Compatibility Jamo
    "\u31a0-\u31ff"  # Bopomofo Extended, Katakana Phonetic Extensions
    "\u3400-\u4dbf"  # CJK Extension A
    "\u4e00-\u9fff"  # CJK Unified Ideographs
    "\uac00-\ud7af"  # Hangul Syllables
    "\uf900-\ufaff"  # CJK Compatibility Ideographs
    "\U00020000-\U0003134f"  # CJK Extensions B to G and the compatibility supplement
    "]"
)

Term = namedtuple("Term", "kind value keyword")
Result = namedtuple("Result", "key payload score matched")


def normalize(text):
    """NFKC, then lower case. Applied to both skill text and keywords."""
    return unicodedata.normalize("NFKC", text or "").lower()


def stem(word):
    """Fold a plain English plural onto its singular ("skills" -> "skill")."""
    if len(word) > 4 and word.endswith("s") and not word.endswith("ss"):
        return word[:-1]
    return word


def analyze_field(text):
    """Features of one field: normalized text, Latin word counts and length.

    Length counts Latin words plus CJK characters, so that a field written in
    either script gets a comparable length.
    """
    norm = normalize(text)
    words = [stem(w) for w in WORD.findall(norm)]
    return {
        "text": norm,
        "terms": dict(Counter(words)),
        "len": len(words) + len(CJK.findall(norm)),
    }


def parse_keywords(keywords):
    """Split keywords into terms.

    A keyword that contains a CJK character is one term, matched as a substring
    of the field text with whitespace removed from both, so that a keyword and a
    field that differ only in spacing (as in mixed CJK and Latin text) match.
    Any other keyword is split into Latin words, each matched as a whole word.
    """
    terms, seen = [], set()
    for raw in keywords:
        for kw in (raw or "").split():
            norm = normalize(kw)
            if CJK.search(norm):
                found = [("sub", SPACE.sub("", norm))]
            else:
                found = [("word", stem(w)) for w in WORD.findall(norm)]
            for kind, value in found:
                if (kind, value) not in seen:
                    seen.add((kind, value))
                    terms.append(Term(kind, value, kw))
    return terms


class Index(object):
    """BM25F over the four fields of a set of skills.

    ``entries`` is an iterable of ``(key, features, payload)``. ``features``
    maps each name in FIELDS to the output of ``analyze_field``; a missing field
    counts as empty. ``key`` must be unique and is used to break ties;
    ``payload`` is returned unchanged with each result.
    """

    def __init__(self, entries, weights=None, k1=K1, b=B):
        self.weights = dict(DEFAULT_WEIGHTS)
        if weights:
            self.weights.update(weights)
        self.k1 = k1
        self.b = b
        empty = analyze_field("")
        self.docs = []
        for key, features, payload in entries:
            fields = {f: (features or {}).get(f) or empty for f in FIELDS}
            self.docs.append((key, fields, payload))
        n = len(self.docs) or 1
        self.avg = {f: (sum(d[1][f]["len"] for d in self.docs) / n) or 1.0 for f in FIELDS}
        # Field text without whitespace, for substring terms; built on first use and
        # kept apart from the caller's feature dicts so those are never modified.
        self._compact = {}

    def __len__(self):
        return len(self.docs)

    def _count(self, field, term):
        if term.kind == "sub":
            compact = self._compact.get(id(field))
            if compact is None:
                compact = self._compact[id(field)] = SPACE.sub("", field["text"])
            return compact.count(term.value)
        return field["terms"].get(term.value, 0)

    def combined_tf(self, fields, term):
        """Weighted sum of per-field term counts, each normalized by its own field length."""
        total = 0.0
        for f in FIELDS:
            raw = self._count(fields[f], term)
            if raw:
                norm = 1.0 - self.b + self.b * fields[f]["len"] / self.avg[f]
                total += self.weights[f] * raw / norm
        return total

    def search(self, keywords, k=5):
        """The ``k`` best results for ``keywords``, best first; ``k=None`` returns all matches."""
        terms = parse_keywords(keywords)
        n = len(self.docs)
        scores = {}
        for term in terms:
            hits = []
            for i, (_key, fields, _payload) in enumerate(self.docs):
                tf = self.combined_tf(fields, term)
                if tf > 0:
                    hits.append((i, tf))
            if not hits:
                continue
            df = len(hits)
            idf = math.log(1.0 + (n - df + 0.5) / (df + 0.5))
            for i, tf in hits:
                entry = scores.setdefault(i, [0.0, []])
                entry[0] += idf * tf * (self.k1 + 1.0) / (tf + self.k1)
                if term.keyword not in entry[1]:
                    entry[1].append(term.keyword)
        ranked = sorted(scores.items(), key=lambda kv: (-kv[1][0], str(self.docs[kv[0]][0])))
        if k is not None:
            ranked = ranked[:max(0, k)]
        return [Result(self.docs[i][0], self.docs[i][2], s, matched) for i, (s, matched) in ranked]

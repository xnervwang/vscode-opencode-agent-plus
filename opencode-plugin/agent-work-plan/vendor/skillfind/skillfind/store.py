"""Where skillfind keeps its cache, search log and configuration.

The cache and the log live in the platform's cache directory. If that cannot
be written, a per-user directory under the system temporary directory is used,
but only when it is owned by the current user and not readable by others; if
neither works, skillfind runs without a cache and without a log.
"""
import getpass
import json
import os
import re
import sys
import tempfile
import time

from . import core

CACHE_VERSION = 1
LOG_MAX_ENTRIES = 1000
NO_LOG_ENV = "SKILLFIND_NO_LOG"
CACHE_DIR_ENV = "SKILLFIND_CACHE_DIR"
CONFIG_ENV = "SKILLFIND_CONFIG"


def _user_tag():
    try:
        name = getpass.getuser()
    except Exception:  # getuser raises when no user name can be found in the environment
        name = "user"
    return re.sub(r"[^A-Za-z0-9_.-]", "_", name) or "user"


def _platform_cache_base():
    if os.name == "nt":
        return os.environ.get("LOCALAPPDATA") or os.path.expanduser(os.path.join("~", "AppData", "Local"))
    if sys.platform == "darwin":
        return os.path.expanduser(os.path.join("~", "Library", "Caches"))
    return os.environ.get("XDG_CACHE_HOME") or os.path.expanduser(os.path.join("~", ".cache"))


def _writable(directory):
    try:
        os.makedirs(directory, exist_ok=True)
        fd, probe = tempfile.mkstemp(dir=directory, prefix=".probe-")
        os.close(fd)
        os.remove(probe)
        return True
    except OSError:
        return False


def private_dir_ok(directory):
    """True when ``directory`` is owned by this user and closed to everyone else.

    Only meaningful on POSIX; on Windows the temporary directory is already per user.
    """
    if not hasattr(os, "geteuid"):
        return True
    try:
        st = os.lstat(directory)
    except OSError:
        return False
    if not os.path.isdir(directory) or os.path.islink(directory):
        return False
    return st.st_uid == os.geteuid() and (st.st_mode & 0o077) == 0


def _temp_fallback():
    try:
        base = tempfile.gettempdir()
    except OSError:  # raised when no temporary directory can be written, as in a read-only sandbox
        return None
    directory = os.path.join(base, "skillfind-" + _user_tag())
    try:
        os.mkdir(directory, 0o700)
    except FileExistsError:
        pass
    except OSError:
        return None
    if not private_dir_ok(directory):
        return None
    return directory if _writable(directory) else None


def cache_dir():
    """The directory for the cache and the log, or None when nothing can be written."""
    override = os.environ.get(CACHE_DIR_ENV)
    if override:
        return override if _writable(override) else None
    primary = os.path.join(_platform_cache_base(), "skillfind")
    if _writable(primary):
        return primary
    return _temp_fallback()


def config_path():
    override = os.environ.get(CONFIG_ENV)
    if override:
        return override
    if os.name == "nt":
        base = os.environ.get("APPDATA") or os.path.expanduser(os.path.join("~", "AppData", "Roaming"))
    else:
        base = os.environ.get("XDG_CONFIG_HOME") or os.path.expanduser(os.path.join("~", ".config"))
    return os.path.join(base, "skillfind", "config.json")


def load_config():
    """The user's configuration; missing or unreadable files give the defaults."""
    data = load_json(config_path())
    if not isinstance(data, dict):
        data = {}
    exclude = data.get("exclude")
    return {"exclude": [str(x) for x in exclude] if isinstance(exclude, list) else []}


def load_json(path):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return None


def save_json(path, data):
    """Write ``data`` as JSON through a temporary file and an atomic rename. Errors are ignored."""
    tmp = None
    try:
        fd, tmp = tempfile.mkstemp(dir=os.path.dirname(path), prefix=".tmp-")
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
        os.replace(tmp, path)
        tmp = None
    except OSError:
        pass
    finally:
        if tmp:
            try:
                os.remove(tmp)
            except OSError:
                pass


class ContentCache(object):
    """Parsed skill files keyed by real path, reused while size and mtime stay the same.

    An entry is dropped only when its file no longer exists, so searching one
    list of skills never evicts the entries another list put there.
    """

    FILE = "content.json"

    def __init__(self, directory):
        self.path = os.path.join(directory, self.FILE) if directory else None
        self.files = {}
        self.changed = False
        data = load_json(self.path) if self.path else None
        if (isinstance(data, dict) and data.get("version") == CACHE_VERSION
                and data.get("analyzer") == core.ANALYZER_VERSION and isinstance(data.get("files"), dict)):
            self.files = data["files"]

    @staticmethod
    def stamp(path):
        st = os.stat(path)
        return [st.st_size, st.st_mtime_ns]

    def get(self, real, stamp):
        entry = self.files.get(real)
        if entry and entry.get("stamp") == stamp:
            return entry
        return None

    def put(self, real, stamp, entry):
        entry = dict(entry, stamp=stamp)
        self.files[real] = entry
        self.changed = True
        return entry

    def save(self):
        if not self.path:
            return
        gone = [p for p in self.files if not os.path.exists(p)]
        for p in gone:
            del self.files[p]
        if self.changed or gone:
            save_json(self.path, {"version": CACHE_VERSION, "analyzer": core.ANALYZER_VERSION, "files": self.files})
            self.changed = False


def logging_disabled():
    value = os.environ.get(NO_LOG_ENV, "")
    return bool(value) and value.strip().lower() not in ("0", "false", "no")


def log_path(directory):
    return os.path.join(directory, "searches.jsonl") if directory else None


def append_log(directory, keywords, results, limit=LOG_MAX_ENTRIES):
    """Append one search to the log and keep only the last ``limit`` entries."""
    path = log_path(directory)
    if not path:
        return
    entry = {"time": round(time.time(), 3), "keywords": list(keywords),
             "results": [[r["name"], round(r["score"], 3)] for r in results]}
    try:
        with open(path, "a", encoding="utf-8") as f:
            f.write(json.dumps(entry, ensure_ascii=False) + "\n")
        with open(path, encoding="utf-8") as f:
            lines = f.readlines()
    except OSError:
        return
    if len(lines) > limit:
        tmp = None
        try:
            fd, tmp = tempfile.mkstemp(dir=directory, prefix=".tmp-")
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                f.writelines(lines[-limit:])
            os.replace(tmp, path)
            tmp = None
        except OSError:
            pass
        finally:
            if tmp:
                try:
                    os.remove(tmp)
                except OSError:
                    pass


def read_log(directory):
    path = log_path(directory)
    out = []
    if not path:
        return out
    try:
        with open(path, encoding="utf-8") as f:
            for line in f:
                try:
                    out.append(json.loads(line))
                except ValueError:
                    continue
    except OSError:
        pass
    return out

# BSD 3-Clause License
# Copyright (c) 2026, Xnerv Wang
# All rights reserved.
# Source: vscode-agent-plus shared/plugin/hooks/claude_data.py; sync-shared.js copies it, so edit it there.

"""Which folder is Claude Code Plus's plugin data folder, the one that holds Claude Code's plans, the supervisors'
table and the relay folder.

Claude Code names a plugin's data folder <plugin>-<marketplace> in <config>/plugins/data. The plugin's marketplace was
renamed, so the folder has a second name, and Claude Code Plus moves the folder to it, everything in it included, when
it starts. It leaves a link of the earlier name to the moved folder (a junction on Windows), so that what still uses
the earlier name reaches the same files: a conversation that started before the move, which Claude Code goes on
handing the earlier folder, and a release of an extension that reads the folder from before this rule. Claude Code
Plus removes the link only once nothing can be using the earlier name any more.

The rule: the folder of the new name is the one in use when it holds MARK; otherwise the earlier one is, whichever of
the two exists. Claude Code Plus writes MARK into the earlier folder and then renames that folder, so the mark appears
with the move itself and no reader finds the new folder in use but empty. Where the move cannot be made, nothing moves,
and every reader goes on using the earlier folder.

Judged again on every call: the move can happen while a script runs, and some scripts run as long as a conversation.
Only os is imported, so that a hook can ask this before it decides whether it has anything to do.
"""
import os

NAME = "agent-work-plan-claude-code-plus"
# The folder's name before the move, still recognised for a machine where the move has not happened yet and for what
# still uses the link of this name.
EARLIER_NAME = "agent-work-plan-claude-code-extras"
NAMES = (NAME, EARLIER_NAME)
MARK = "data-folder.json"


def folder_in(parent):
    """The folder in use in `parent`, a <config>/plugins/data folder."""
    new = os.path.join(parent, NAME)
    return new if os.path.isfile(os.path.join(new, MARK)) else os.path.join(parent, EARLIER_NAME)


def config_dir(env=None):
    """Claude Code's configuration folder: CLAUDE_CONFIG_DIR, else ~/.claude."""
    env = os.environ if env is None else env
    return env.get("CLAUDE_CONFIG_DIR") or os.path.join(os.path.expanduser("~"), ".claude")


def folder(env=None):
    """The folder in use under Claude Code's configuration folder."""
    return folder_in(os.path.join(config_dir(env), "plugins", "data"))


def followed(path):
    """`path` with the data folder in it, under either name, replaced by the folder in use; any other path as it is.

    A conversation that began before the move is handed the earlier folder, and a command written then still names it.
    """
    if not isinstance(path, str) or not path:
        return path
    head, rest = os.path.normpath(path), []
    while True:
        name = os.path.basename(head)
        parent = os.path.dirname(head)
        if name in NAMES:
            return os.path.join(folder_in(parent), *reversed(rest))
        if not name or parent == head:
            return path
        rest.append(name)
        head = parent

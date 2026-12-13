# BSD 3-Clause License
# Copyright (c) 2026, Xnerv Wang
# All rights reserved.
# Source: vscode-agent-plus shared/plugin/hooks/claude_data.py; sync-shared.js copies it, so edit it there.

"""Which folder is Claude Code Plus's plugin data folder, the one that holds Claude Code's plans, the supervisors' table
and the relay folder.

Claude Code names a plugin's data folder <plugin>-<marketplace> in <config>/plugins/data (<config> being
CLAUDE_CONFIG_DIR, else ~/.claude). The plugin's marketplace was renamed, so the folder has a second name, and Claude
Code Plus moves the folder to the new name when it starts. It leaves a link of the earlier name to the moved folder (a
junction on Windows), so that what still uses the earlier name reaches the same files: a conversation that loaded the
plugin under the marketplace's earlier name, and an earlier release of an extension that reads the folder. Claude Code
Plus removes the link only when nothing can still be using the earlier name.

Readers use the path named NAME only if that folder holds the file MARK. Otherwise they use the path named EARLIER_NAME,
regardless of which folders exist.

If no folder named NAME holds files yet, Claude Code Plus writes MARK into the folder named EARLIER_NAME and then
renames that folder to NAME. If a conversation runs under the new marketplace name before the move, Claude Code creates
the folder named NAME and hooks write to it. Claude Code Plus copies the files from EARLIER_NAME into NAME if NAME
already holds files or if the rename fails. It copies any intervening writes to EARLIER_NAME into NAME before replacing
EARLIER_NAME with the link. With either method, MARK appears in NAME only after the files are there, so no reader
selects NAME while it is empty.

Before moving anything, Claude Code Plus checks whether it can create a link named EARLIER_NAME in
<config>/plugins/data. If it cannot, nothing moves and the plugin stays registered under the earlier marketplace name.

Which folder is in use is worked out again on every call: the move can happen while a script runs, and some scripts run
as long as a conversation. Only os is imported, so that a hook can ask this before it decides whether it has anything to
do.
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
    """folder_in() for <config>/plugins/data, <config> being config_dir(env)."""
    return folder_in(os.path.join(config_dir(env), "plugins", "data"))


def followed(path):
    """`path` with a folder of either name in it replaced by the folder in use in the same parent folder; any other path
    as it is.

    A conversation that loaded the plugin under the marketplace's earlier name is handed the earlier folder, and a
    command written then still names it.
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

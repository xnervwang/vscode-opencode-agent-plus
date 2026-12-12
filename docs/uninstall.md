# Uninstall

You can uninstall OpenCode Agent Plus and keep using your conversations in OpenCode.

## Before you uninstall

If you stored a Bedrock API key, run `OpenCode Agent Plus: Clear Amazon Bedrock API Key` before you uninstall. The key is in VS Code's secret storage on your computer. Uninstalling removes the command, and a later installation will use any key that's still there.

On Linux, use Stop in the Agent map to stop detached commands and `opencode run` processes your conversations started. They keep running after OpenCode and the extension stop. See [Stopping background work](background-work.md#stopping-background-work).

Let running turns finish before uninstalling, because reloading the window afterwards stops any turn still in progress.

## Uninstalling

In the Extensions view, find OpenCode Agent Plus and click Uninstall, or run `code --uninstall-extension xnervwang.opencode-agent-plus`. If you use Remote-SSH, uninstall the extension from a window connected to the remote machine, since that is where it is installed.

Reload each window that still runs the extension: until then, it keeps the extension and its [`opencode acp` process](install-opencode.md#when-opencode-starts-and-stops) running and goes on writing to the extension's data folder (see [What Stays Where the Extension Ran](#what-stays-where-the-extension-ran)). The extension runs no commands on uninstall and deletes no files itself.

The companion extension Agent Plus stays installed; Claude Code Plus and Codex Plus also use it. Uninstall it separately if you no longer need it.

## What stays where the extension ran

On your computer, or on the remote machine for a Remote-SSH window:

| Location | What is in it |
| --- | --- |
| `~/.opencode-agent-plus/plans/` | Each conversation's work plan and the files beside it: who set the conversation's title, the latest reply, its model, the supervisor and hand-off files, closed plan rows |
| `~/.opencode-agent-plus/scratch/` | Images and other files the model saved for each conversation |
| `~/.opencode-agent-plus/opencode/2.4.1/` | The OpenCode you downloaded with `OpenCode Agent Plus: Download OpenCode 2.4.1` |
| `~/.opencode-agent-plus/opencode-plugin/` | The extension's copy of its OpenCode plugin and its Python scripts |
| `~/.opencode-agent-plus/locks/`, `~/.opencode-agent-plus/windows/` and `~/.opencode-agent-plus/opencode-*.json` | Which window holds which conversation, and caches of OpenCode's model list and conversation list, including conversation titles and project folders, and the model, mode and effort chosen on OpenCode 1 and not yet sent, or chosen by a supervisor for a conversation no window showed |
| `globalStorage/xnervwang.opencode-agent-plus/` in VS Code's user data folder (`~/.vscode-server/data/` on a remote) | Tab icons, messages a closing window kept for a conversation, and records of stopped turns |
| `~/.agent-work-plan/python/` (Windows only) | The Python that was downloaded for work plans. Agent Plus, Claude Code Plus and Codex Plus use it too |
| `~/.cache/skillfind/` on Linux (`$XDG_CACHE_HOME/skillfind/` when `XDG_CACHE_HOME` is set), `~/Library/Caches/skillfind/` on macOS, `%LOCALAPPDATA%\skillfind\` on Windows, after the model's first skill search | The cache of skill files that [skill search](token-costs.md#skill-search) has read, and the log of the last 1,000 searches. Claude Code Plus and Codex Plus use the same folder, cache and log. You can delete the folder at any time: the next search rebuilds the cache |

Once no window runs the extension, you can delete everything in `~/.opencode-agent-plus/`. If you set `OPENCODE_AGENT_PLUS_HOME`, use that folder instead. Deleting the folder removes your work plans, the images the model saved and the downloaded OpenCode.

Agent Plus finds these plans only through OpenCode Agent Plus, so the Agent Plus Work plan view stops showing them once you uninstall OpenCode Agent Plus. Leave `~/.agent-work-plan/python/` in place while Agent Plus, Claude Code Plus or Codex Plus uses it.

## What stays in OpenCode

The extension does not write to your OpenCode configuration files or plugin folders. Its plugin, permission rules and environment apply only to the OpenCode processes it starts.

Your conversations stay in OpenCode's database. You can use them in OpenCode's terminal interface with the titles and read marks you set and the forks and rewinds you made through the extension. To remove conversations, delete them in OpenCode. Their plan and scratch files stay in the extension's data folder until you delete it.

If you used Connect a provider… in a chat tab, you stay signed in to that provider in OpenCode. Run `opencode auth logout` to sign out.

## What stays on your computer

Uninstalling leaves your settings in `settings.json`. In your user settings, Choose Model for New Conversations saves your choice in `opencodeAgentPlus.model`, and Toggle Focus View updates `opencodeAgentPlus.focusView`. When you click Switch to Custom, the change is saved in `agentPlus.tokenMode`. Other extensions that use Agent Plus share this setting.

`opencodeAgentPlus.opencode.*` and `opencodeAgentPlus.bedrock.*` have machine scope. In a Remote-SSH window, they can be in the remote machine's settings instead of your user settings.

VS Code also remembers your time zone, whether chimes play and which conversations you set to Edit automatically.

## What comes back on its own

If another VS Code installation uses the same home folder and has the extension installed, it recreates `~/.opencode-agent-plus/`. The extension's OpenCode plugin continues to work. Such an installation can be VS Code Insiders or another client connected to the same remote machine. A window you have not reloaded also keeps running the old installation and writing its data.

After you remove the last installation of the extension, any OpenCode process that already loaded the plugin stops adding the plan and notes starting with its next message.

If you delete the data folder while the extension is still installed, it copies its plugin and scripts back the next time it starts. Your plans, images and downloaded OpenCode do not come back.

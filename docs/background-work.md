# Subagents and Background Work

You can follow work the model gives to subagents and see background work in the chat tab.

![The Agent map with this conversation and a background command that is still running](images/background-work-agent-map.png)

## The Background Pill

The background pill in the row of buttons under the input box counts the conversation's running subagents and background commands. A background command is a command that OpenCode's shell tool moved to the background. On Linux, the pill also counts the [detached commands](#detached-commands) and `opencode run` processes the conversation started that are still running. Its dot is green and turns red while the conversation waits for you. The pill omits zero counts and separates the rest with ` · `, as in `2 subagents · 1 detached · 1 command · 1 opencode run`.

## The Agent Map

Click the pill to open the `Agent map`. The dialog opens in the middle of the chat page, with the whole page darkened behind it. It shows up to three sections: `This conversation`, `Subagents`, and `Work left running`. The map skips empty sections and shows each card with a dot, a title, and a second line in smaller grey text.

| Card | Dot | Title | Second line |
|---|---|---|---|
| `This conversation` | As on the chat tab's icon (see [Chat tabs and windows](tabs.md#tab-icons-and-marks)) | The conversation's title | `<model> · <tokens> tokens in context` |
| Subagent | Green | The subagent's title | `started <time>, <age> ago` |
| Background command | Green | The command line, with long program paths shortened | `background command · pid <number> · started <time>, <age> ago` |
| Detached command | Green | The command line, with long program paths shortened | `detached · pid <number> · started <time>, <age> ago` |
| `opencode run` | Green | The title of the run's session once it is known, the command line until then | `opencode run · pid <number> · started <time>, <age> ago` |

For work that has just started, the age reads `just now`. The second line refreshes every 15 seconds while the map is open.

Click a subagent or background command card to scroll to its row in the conversation. To close the map, press `Esc`, click `×` in the dialog's top right corner, or click the darkened area around the dialog.

On Linux, OpenCode Agent Plus checks for detached commands and `opencode run` processes when a turn starts or ends and when you open the map. While any of them are running, it checks again every 30 seconds so the map and pill update when they end.

## Stopping Background Work

Each card under `Subagents` and `Work left running` has a `Stop` button. On Linux, use `Stop` to end a detached command, an `opencode run`, or a background command with a process ID. The process and its descendants receive SIGTERM, then SIGKILL if they are still running after 3 seconds. Only processes that carry this conversation's ID receive either signal, so `Stop` never affects another conversation or OpenCode itself.

A subagent's `Stop` button is greyed out because OpenCode cannot stop one subagent on its own. To stop the turn and its subagents, click `Stop` at the right end of the row below the input box or press `Esc` while the chat page has focus. On systems without `/proc` (anything other than Linux), every `Stop` button in the map is greyed out.

## Subagent Rows

In OpenCode 2, the tool row for the call that starts a subagent has a box showing the prompt it sends to the subagent and its own result. If the call starts the subagent in the background, its result says only that the subagent started. The prompt is folded to one line. Click it to see the full prompt.

While the subagent runs, a line below the box shows its title, its status ("Running…") and its latest step. When the subagent ends, its start and end times replace that line. A smaller, lighter line below shows the status with a dot: grey for "Finished" and red for "Stopped" or "Failed". For "Failed", the error follows the status. "Its steps (n)", where n counts all of the subagent's steps, comes last on that line. Point at that line to see the subagent's title. The last step appears below these lines only if the call's result does not already include it.

Expand "Its steps (n)" to see the last 60 entries listed below that line, including tool calls and text.

Agent Plus's Conversations list hides subagent sessions (the conversations subagents run in) by default along with other background conversations (see [Which conversations are listed](conversations-list.md#which-conversations-are-listed) to show them), and replies omit subagent sessions from their links to other conversations. On OpenCode 1, OpenCode Agent Plus does not distinguish subagent conversations from other conversations.

## Turns OpenCode Starts on Its Own

A new turn can start when a subagent or background command finishes, or when a background subagent asks for permission. The page shows a separate turn with the line "OpenCode started this turn on its own, for a background subagent or command." During the turn, the conversation appears as working. If you aren't viewing it when the reply arrives, the reply counts as unread.

When the turn finishes, Agent Plus pops up a notice that the conversation finished, and the chat page plays its usual [end-of-turn chime](chat-page.md#chimes). Because the turn continues the work you asked for, Agent Plus shows you the same notice it would for a turn you started. The turn's cost is still unknown when it ends; the next time OpenCode reports usage, that cost is added to the conversation cost you see in the figures on each reply.

## Detached Commands

On Linux, the pill also counts detached commands: commands the conversation started that keep running after they leave OpenCode, such as one started with `nohup … &`. The pill lists detached commands separately, before commands running inside OpenCode. In the `Agent map`, each detached command has a card under `Work left running`. Hover over the card for the command line, up to its first 300 characters.

The map also shows each `opencode run` the conversation started that is still running, whether it runs inside a command or was detached with `nohup … &`. Its card's hover text also gives the session ID.

If the run names a session with `-s`, the card uses that session. Otherwise, it uses the first session created in the run's folder between just before the run started and one minute after it started. Once the run finishes, its card leaves the map, and you open the session from the Conversations list. The detached count excludes the `opencode run` process, any command that wraps it (such as `nohup sh -c 'opencode run …'`), and any processes the run starts.

## Limits

- Detached commands, `opencode run` processes and the `Stop` buttons need `/proc`, so they work only on Linux.
- When you reopen a conversation, the status line and steps below a subagent call are missing; see [What a reopened conversation does not show](known-limits.md#what-a-reopened-conversation-does-not-show).

## See Also

- [Getting around a long conversation](long-conversations.md#hiding-subagents) to hide subagent rows
- [Agent Plus notifications](https://github.com/xnervwang/vscode-agent-plus/blob/main/docs/notifications.md)

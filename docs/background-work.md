# Subagents and Background Work

In the chat tab, you can follow the model's subagents and see what the conversation still has running in the background.

![The Agent map with this conversation and a detached command that is still running](../images/shots/agent-map.png)

## The Background Pill

In the row of buttons under the input box, the background pill counts the conversation's running subagents and any commands OpenCode's shell tool has moved to the background. On Linux, if the conversation starts [detached commands](#detached-commands) or `opencode run` processes, the pill counts them while they run. Its dot is green and turns red while the conversation waits for you. The pill omits zero counts and separates the rest with ` · `, as in `2 subagents · 1 detached · 1 command · 1 opencode run`.

## The Agent Map

Click the pill to open the `Agent map`, a dialog in the middle of the chat page with the rest of the page darkened behind it. The map groups cards under `This conversation`, `Subagents`, and `Work left running`, omitting empty sections. Each card's second line appears in smaller grey text.

| Card | Dot | Title | Second line |
|---|---|---|---|
| `This conversation` | As on the chat tab's icon (see [Chat tabs and windows](tabs.md#tab-icons-and-marks)) | The conversation's title | `<model> · <tokens> tokens in context` |
| Subagent | Green | The subagent's title | `started <time>, <age> ago` |
| Background command | Green | The command line, with long program paths shortened | `background command · pid <number> · started <time>, <age> ago` |
| Detached command | Green | The command line, with long program paths shortened | `detached · pid <number> · started <time>, <age> ago` |
| `opencode run` | Green | The title of the run's session once it is known, the command line until then | `opencode run · pid <number> · started <time>, <age> ago` |

For work that has just started, the age reads `just now`. The second line refreshes every 15 seconds while the map is open.

Click a subagent or background command card to scroll to the tool call that started it in the conversation. To close the map, press `Esc`, click `×` in the dialog's top right corner, or click the darkened area around the dialog.

OpenCode Agent Plus looks for detached commands and `opencode run` processes when a turn starts or ends and when you open the map. While any of them are running, it checks again every 30 seconds so the map and pill update when they end.

## Stopping Background Work

Each card under `Subagents` and `Work left running` has a `Stop` button. On Linux, use `Stop` to end a detached command, an `opencode run`, or a background command with a process ID. The process and its descendants receive SIGTERM, then SIGKILL if they are still running after 3 seconds. Only processes that carry this conversation's ID receive either signal, so `Stop` never affects another conversation or OpenCode itself.

A subagent's `Stop` button is greyed out because OpenCode cannot stop one subagent on its own. To stop the turn and its subagents, click `Stop` at the right end of the row below the input box or press `Esc` while the chat page has focus. On systems without `/proc` (anything other than Linux), every `Stop` button in the map is greyed out.

## Subagent Rows

In OpenCode 2, when the model starts a subagent, the tool row for that call has a box with the prompt sent to the subagent and the call's result. For a subagent started in the background, the result says only that it started. The prompt is folded to one line. Click it to see the full prompt.

While the subagent runs, you can see its title, `Running…` status and latest step on one line below the box. When it ends, its start and end times take their place.

The status appears below the times in smaller, lighter text, with a grey dot for `Finished` or a red dot for `Stopped` or `Failed`. If the status is `Failed`, the error follows it. The status line ends with `Its steps (n)`, where `n` is the subagent's total step count. Hover over the status line to see the subagent's title. The last step appears underneath only if the call's result does not already include it.

Expand `Its steps (n)` to see the last 60 entries listed below that line, including tool calls and text.

By default, Agent Plus's Conversations list hides subagent sessions, the conversations subagents run in, as it does other background conversations; [Which conversations are listed](conversations-list.md#which-conversations-are-listed) says how to show them. Replies omit subagent sessions from their links to other conversations. On OpenCode 1, OpenCode Agent Plus does not distinguish subagent conversations from other conversations.

## Turns OpenCode Starts on Its Own

A new turn can start when a subagent or background command finishes, or when a background subagent asks for permission. The page shows a separate turn with the line "OpenCode started this turn on its own, for a background subagent or command." During the turn, the conversation appears as working. If you aren't viewing it when the reply arrives, the reply counts as unread.

When the turn finishes, Agent Plus pops up a notice that the conversation finished, as it does after a turn you started, and the chat page plays its usual [end-of-turn chime](chat-page.md#chimes). The turn's cost is still unknown when it ends; the next time OpenCode reports usage, that cost is added to the conversation cost you see in the figures on each reply.

## Detached Commands

Detached commands are processes the conversation started that keep running after they leave OpenCode's process tree, such as one started with `nohup … &`. OpenCode Agent Plus finds them only on Linux. The pill lists detached commands separately, before commands running inside OpenCode. In the `Agent map`, each detached command has a card under `Work left running`. Hover over the card for the command line, up to its first 300 characters.

The map also shows each running `opencode run` the conversation started, whether it runs inside a command or was detached with `nohup … &`. Hovering over its card shows the session ID as well.

If the run names a session with `-s`, the card uses that session. Otherwise, it uses the first session created in the run's folder from just before the run started until a minute after. Once the run finishes, its card leaves the map; open the session from the Conversations list. The detached count excludes the `opencode run` process, any command that wraps it (such as `nohup sh -c 'opencode run …'`), and any processes the run starts.

## Limits

- Detached commands, `opencode run` processes and the map's `Stop` buttons need `/proc`, so they work only on Linux.
- When you reopen a conversation, the status line and steps below a subagent call are missing; see [What a reopened conversation does not show](known-limits.md#what-a-reopened-conversation-does-not-show).

## See Also

- [Getting around a long conversation](long-conversations.md#hiding-subagents) to hide subagent rows
- [Agent Plus notifications](https://github.com/xnervwang/vscode-agent-plus/blob/main/docs/notifications.md)

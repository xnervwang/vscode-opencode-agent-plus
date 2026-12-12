# OpenCode in the conversations list

You can see your OpenCode conversations and their account and usage details in the companion extension's Conversations list. For help using the list itself, see [Agent Plus's Conversations list](https://github.com/xnervwang/vscode-agent-plus/blob/main/docs/conversations.md).

![Agent Plus's Conversations list, with its filter buttons and two OpenCode conversations](../images/shots/conversations-list.png)

## Which conversations are listed

The list includes OpenCode conversations you started in any of this window's workspace folders or their subfolders. Conversations in linked Git worktrees of a workspace folder's repository are listed too, wherever they are on disk, including worktrees OpenCode creates under its own data folder. For a conversation in a linked worktree, the worktree's name appears after the title.

Search the list by conversation title or by the Git branch of the folder the conversation works in. From the Command Palette, run `Agent Plus: Find Conversation by Title or ID...` and enter part of a conversation's title or session ID.

By default, Agent Plus hides background conversations: subagent sessions, sessions started from the command line with `opencode run`, and conversations with no messages yet. Turn off `agentPlus.sessions.hideBackground` to see them. Each subagent session appears indented under the conversation that started it.

## What a row shows

In the Conversations list, a conversation appears as working while a turn runs in this or another VS Code window, in OpenCode's terminal interface or in OpenCode's background service, and while an `opencode run` process runs it. The background service runs turns for OpenCode's terminal, web and desktop clients.

A dot or ring on the OpenCode mark shows the conversation's state:

- A green dot means a turn is running.
- A green ring means the turn has ended, but work it started is still running. This can be a command moved to the background, a subagent or, on Linux, a [detached command](background-work.md#detached-commands) or an `opencode run`.
- A red dot means a permission request or question is waiting for you, or the conversation's work plan has asked you a question since your last message. See [Work plan and plan bar](work-plan.md).
- You also see a red dot when no turn is running and a message from another conversation is waiting in your chat tab's message box. See [Messages between conversations](messages.md#when-tools-run-without-asking).
- A red ring means there's a plan question and a turn is still running.

A dimmed row with an outlined stripe at the start means the conversation is open in another VS Code window or a tab of OpenCode's terminal interface, or `opencode run` is running it. The status dot stays at full brightness. Hover over the row to see the VS Code window's name or the terminal, folder, and process ID.

If more than one process has the conversation open, the row shows "· N processes". You can lose turns if two processes write to the same conversation.

The terminal interface counts as having a conversation open when it runs in that conversation's folder and shows it in one of its tabs. On Windows, the extension cannot read another process's working folder, so it recognizes the terminal interface only if you gave the folder on the command line, as in `opencode C:\projects\app`. The extension detects turns in the background service on Windows as well as on macOS and Linux.

An envelope after the title marks an unread reply. It disappears once OpenCode's terminal interface shows the reply. If you see the reply in VS Code, the envelope disappears from the row at once, and the extension marks the reply as read in OpenCode so the terminal interface shows the same status.

## How often the list reads OpenCode

When OpenCode's background service is not running, OpenCode Agent Plus starts a short-lived OpenCode process each time it reads the records for the Conversations list. Each read costs most of a second of CPU time. The extension groups changes from OpenCode's terminal interface, `opencode run` or another program and reads them together. Each read of the records starts a new 30-second wait before the extension reads changes from those programs. With OpenCode's background service running, OpenCode Agent Plus reads changes made by other programs without the 30-second wait.

With several VS Code windows open, a window uses the records another window has just read, unless it checks for changes while the other window is still reading them.

The extension reads the records as soon as you start or [fork](rewind-and-fork.md#forking) a conversation in this window. It also does so when you open, rename or delete a conversation from the Conversations list. For a conversation open in this window, the row immediately shows turn starts and ends and title changes (including renames from the chat tab), because the window already knows about these changes.

[Account & usage](#account--usage), at the top of the Conversations list, shows the conversation's cost and token counts. These figures and other details kept only in OpenCode's records update the next time the extension reads them.

## Opening a conversation

Click a row to run `OpenCode Agent Plus: Open Conversation`, which opens the conversation in an editor tab. This command is not in the Command Palette. If it's already open in another VS Code window, clicking brings it to the front there.

If the conversation is open in the terminal interface, close its terminal tab before opening it in VS Code. If `opencode run` is using the conversation, wait for it to finish. For a turn running in OpenCode's background service, for example from the web or desktop app, wait until the turn ends. Hover over the row to see where to close it.

## Starting, renaming and forking

To start a conversation, click the agent logo on the left of the New bar at the top of the list, choose OpenCode Agent Plus from the menu, then click New in tab. With OpenCode 2, use the conversation's row to rename it. See [Conversation titles](titles.md). To copy a whole conversation into a new tab, right-click its row and choose `Fork Conversation`, the last entry in the menu; see [Forking](rewind-and-fork.md#forking).

## Archiving and deleting

Agent Plus keeps its own record of which conversations are archived. When it first lists a project's OpenCode conversations, it carries over the ones OpenCode had already archived.

You can delete an archived OpenCode conversation from Agent Plus's Conversations list. Models and [supervisors](supervisors.md) cannot. By default, the list archives OpenCode conversations after 14 days without a message and deletes them 90 days after archiving (see [Agent Plus: Archive and delete conversations](https://github.com/xnervwang/vscode-agent-plus/blob/main/docs/archive-and-delete.md#what-the-list-archives-and-deletes-on-its-own) for `agentPlus.sessions.archiveAfterDays`, `agentPlus.sessions.deleteArchived` and `agentPlus.sessions.deleteAfterDays`). OpenCode Agent Plus automatically deletes [temporary conversations](#temporary-conversations).

A conversation can be deleted only when nothing in it is running and no window or other process has it open. Before you confirm, the prompt explains that deletion removes the conversation and its subagents' sessions from OpenCode's database. The work plan and the folder OpenCode Agent Plus keeps for the conversation (not the folder the conversation works in) go with it.

## Temporary conversations

A temporary conversation's editor tab shows "⏳ " before the title. The rename box you open from the tab's menu shows the title without it, and an hourglass you type there is removed before OpenCode stores the title. Temporary conversations need Agent Plus 1.13.0 or later.

OpenCode Agent Plus puts off deleting a temporary conversation until the next check if any of these is true:

- The conversation is open in a VS Code window, including a tab in this window whose page hasn't loaded yet.
- OpenCode's terminal interface, `opencode run` or OpenCode's background service is using the conversation.
- A turn is running.

Deleting a temporary conversation also removes files for the conversation and each of its subagents: the work plan and the files kept next to it, the latest reply file, the supervisor file, handoff files and the scratch folder. The extension also deletes lock files that no running process holds. In this window, it clears the conversation's unsent draft and the saved choice of `Edit automatically` as its permission mode. Even if OpenCode no longer has the session, the extension deletes its own files for that session.

Deletion does not touch files in your repository or working folder, worktrees, or any detached commands the conversation started.

## Account & usage

Account & usage, at the top of the list, has an OpenCode part. For the OpenCode conversation in front, it shows the provider, model, cost, and token count. Its `Today, all conversations` row gives the total cost of all your OpenCode conversations since midnight in your time zone.

Before you send the first message, Account & usage shows the provider and model you chose in the chat tab. The cost and token rows appear once OpenCode Agent Plus has read the conversation's record.

Hover over the token count to see cache read, cache write and reasoning tokens.

When there is nothing to show, the part keeps one row that says why:

| Row | Why |
| --- | --- |
| `Not found` | OpenCode Agent Plus cannot find OpenCode. |
| `Too old` | Your OpenCode is older than 1.19.6. See [OpenCode older than 1.19.6](install-opencode.md#opencode-older-than-1196). |
| `No provider configured` | No model provider is configured in OpenCode. |
| `Not available` | OpenCode's usage figures could not be read. |
| `Nothing recorded today` | OpenCode responded but has nothing recorded for today. |
| `Reading` | OpenCode Agent Plus has not read the usage figures yet. |

## When OpenCode is unavailable

If OpenCode Agent Plus cannot find OpenCode, a note above the list offers a `Show Logs` button, and a `Download OpenCode` button too when OpenCode 2.4.1, the version this extension downloads, is available for your platform.

In Restricted Mode, OpenCode Agent Plus does not start, so the list has no OpenCode rows. A note in the list explains that some agents start only in a trusted workspace.

## Limits

- On Windows, the terminal interface is recognized only when you gave it the folder on the command line.
- The green ring shows detached commands and `opencode run` processes only on Linux.

## See also

- [Agent Plus's Conversations list](https://github.com/xnervwang/vscode-agent-plus/blob/main/docs/conversations.md): the New bar, Recently closed, archiving, deleting, temporary conversations and Account & usage for every agent
- [Conversation titles](titles.md)
- [Installing and updating OpenCode](install-opencode.md#opencode-older-than-1196) if your OpenCode is older than 1.19.6

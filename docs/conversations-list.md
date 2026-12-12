# OpenCode in the Conversations List

You can see your OpenCode conversations and their account and usage details in the companion extension's Conversations list. For help using the list itself, see [Agent Plus's Conversations list](https://github.com/xnervwang/vscode-agent-plus/blob/main/docs/conversations.md).

![Agent Plus's Conversations list with two OpenCode Agent Plus conversations and its filter buttons](../images/shots/conversations-list.png)

## Which Conversations Are Listed

The list includes OpenCode conversations you started in any of this window's workspace folders or their subfolders. The list also shows conversations in linked Git worktrees of a workspace folder's repository, wherever they are on disk, including worktrees OpenCode creates under its own data folder. For a conversation in a linked worktree, the worktree's name appears after the title.

Search the list by conversation title or by the Git branch of the folder the conversation works in. From the Command Palette, run `Agent Plus: Find Conversation by Title or ID...` and enter part of a conversation's title or session ID.

By default, Agent Plus hides background conversations: subagent sessions, sessions started by `opencode run` (OpenCode's command that runs a prompt without its terminal interface), and conversations with no messages yet. Turn off `agentPlus.sessions.hideBackground` to see them. Each subagent session appears indented under the conversation that started it.

## What a Row Shows

In the Conversations list, a conversation appears as working while a turn runs in this or another VS Code window, in OpenCode's terminal interface or in OpenCode's background service. The background service runs turns for OpenCode's terminal, web and desktop clients. A conversation also appears as working while an `opencode run` process runs it.

A dot or ring on the OpenCode mark shows the conversation's state:

- A green dot means a turn is running.
- A green ring means the turn has ended, but work it started is still running. This can be a command moved to the background, a subagent or, on Linux, a detached command or an `opencode run`.
- A red dot means a permission request or question is waiting for you, or the conversation's work plan has asked you a question since your last message. See [Work plan and plan bar](work-plan.md).
- You also see a red dot when no turn is running and a message from another conversation is waiting in your chat tab's message box. See [Messages between conversations](messages.md#when-tools-run-without-asking).
- A red ring means there's a plan question and a turn is still running.

A dimmed row with an outlined stripe at the start means the conversation is open in another VS Code window or a tab of OpenCode's terminal interface, or `opencode run` is running it. The status dot stays at full brightness. Hover over the row to see the VS Code window's name or the terminal, folder, and process ID.

If more than one process has the conversation open, the row shows "· N processes". You can lose turns if two processes write to the same conversation.

OpenCode Agent Plus recognizes the terminal interface when it runs in the folder the conversation works in and has the conversation open in one of its tabs. On Windows, the extension cannot read another process's working folder, so it recognizes the terminal interface only if you gave the folder on the command line, as in `opencode C:\projects\app`. On Windows, macOS and Linux, OpenCode Agent Plus also detects turns running in OpenCode's background service.

An envelope after the title marks an unread reply and disappears once OpenCode's terminal interface shows the reply. When you see a reply in VS Code, OpenCode Agent Plus records it as read in OpenCode so the terminal interface shows the same status.

## How Often the List Reads OpenCode

If OpenCode's background service is not running, OpenCode Agent Plus starts a short-lived OpenCode process each time it reads OpenCode's records for the Conversations list, which costs most of a second of CPU. OpenCode Agent Plus therefore groups changes from OpenCode's terminal interface, `opencode run` or another program and reads them together no sooner than 30 seconds after it last read those records for any reason. With several VS Code windows open, a window uses the records another window has just read, unless it checks for changes while the other window is still reading them.

When you start or fork a conversation in this window, OpenCode Agent Plus reads OpenCode's records immediately. It also does so when you open, rename or delete a conversation from the Conversations list. For a conversation open in this window, the row immediately shows turn starts and ends and title changes (including renames from the chat tab), because the window already knows about these changes and does not need to read OpenCode's records again.

When you see a reply in VS Code, the envelope that marks an unread reply disappears from the conversation's row immediately. [Account & usage](#account--usage), at the top of the Conversations list, shows the conversation's cost and token counts. These values, like other details held only in OpenCode's records, update only when OpenCode Agent Plus next reads those records. With OpenCode's background service running, OpenCode Agent Plus reads changes made by other programs without the 30-second wait.

## Opening a Conversation

Click a row to run `OpenCode Agent Plus: Open Conversation`, which opens the conversation in an editor tab. This command is not in the Command Palette. If it's already open in another VS Code window, clicking brings it to the front there.

If the conversation is open in the terminal interface, close its terminal tab before opening it in VS Code. If `opencode run` is running it or a turn is running in OpenCode's background service, for example from the web or desktop app, wait for the run or turn to finish first. Hover over the row to see where to close it.

## Starting, Renaming and Forking

To start a conversation, click the agent logo on the left of the New bar at the top of the list, choose OpenCode Agent Plus from the menu, then click New in tab. With OpenCode 2, use the conversation's row to rename it. See [Conversation titles](titles.md). To copy a whole conversation into a new tab, right-click its row and choose `Fork Conversation`, the last entry in the menu; see [Forking](rewind-and-fork.md#forking).

## Archiving and Deleting

Agent Plus records which conversations are archived in the list. The first time the list shows a project's OpenCode conversations, Agent Plus marks any that OpenCode had already archived.

You can delete an archived OpenCode conversation from Agent Plus's Conversations list; models and supervisors cannot delete conversations. By default, the list archives OpenCode conversations after 14 days without a message and deletes them 90 days after archiving (see [Agent Plus: Archive and delete conversations](https://github.com/xnervwang/vscode-agent-plus/blob/main/docs/archive-and-delete.md#what-the-list-archives-and-deletes-on-its-own) for `agentPlus.sessions.archiveAfterDays`, `agentPlus.sessions.deleteArchived` and `agentPlus.sessions.deleteAfterDays`). OpenCode Agent Plus automatically deletes [temporary conversations](#temporary-conversations).

You can delete a conversation only when nothing in it is running and no window or other process has it open. Before you confirm, the prompt explains that deletion removes the conversation and its subagents' sessions from OpenCode's database. OpenCode Agent Plus also deletes the work plan and the folder it keeps for the conversation.

## Temporary Conversations

A temporary conversation's editor tab shows "⏳ " before the title. The mark appears only on the tab. The rename box you open from the tab's menu shows the title without it, and if you type an hourglass there, OpenCode Agent Plus removes it before OpenCode stores the title. Temporary conversations need Agent Plus 1.13.0 or later.

If a temporary conversation is due for deletion and any of these conditions apply, OpenCode Agent Plus keeps the conversation and tries to delete it again at the next check:

- The conversation is open in a VS Code window, including a tab in this window whose page hasn't loaded yet.
- OpenCode's terminal interface, `opencode run` or OpenCode's background service is using the conversation.
- A turn is running.

Deletion removes the conversation's session and its subagents' sessions from OpenCode. For the conversation and each subagent, OpenCode Agent Plus deletes the work plan and the files kept next to it, the latest reply file, the supervisor file, handoff files and the scratch folder. It also deletes lock files that nothing holds anymore, along with the unsent draft and the Edit automatically choice this window kept for the conversation. If OpenCode no longer has the session, OpenCode Agent Plus still deletes the files it kept for it.

Deletion leaves files in your repository or working folder untouched. It also leaves worktrees and any detached commands the conversation started alone.

## Account & Usage

For the OpenCode conversation you have in front, the OpenCode part of Account & usage at the top of the list shows the provider, model, cost, and token count. It also shows the total cost of all your OpenCode conversations since midnight in your time zone. When there is nothing to show, the part keeps one row that says why: OpenCode was not found, no provider is configured, OpenCode's usage figures are not available, or OpenCode responded but has nothing recorded for today.

Before you send the first message, Account & usage shows the provider and model you chose in the chat tab. The cost and token rows appear once OpenCode Agent Plus has read OpenCode's record of the conversation.

Hover over the token count to see cache read, cache write and reasoning tokens. The daily total is labelled `Today, all conversations`.

You may also see `Reading` during the first reading, or `Too old` if your OpenCode version is older than 1.19.6. See [OpenCode older than 1.19.6](install-opencode.md#opencode-older-than-1196).

## When OpenCode Is Unavailable

If OpenCode Agent Plus cannot find OpenCode, a note above the list includes a `Show Logs` button. If OpenCode 2.4.1, the version this extension downloads, is available for your platform, you'll also see a `Download OpenCode` button in the note.

In Restricted Mode, OpenCode Agent Plus does not start, so the list has no OpenCode rows. A note in the list explains that some agents start only in a trusted workspace.

## Limits

- On Windows, the terminal interface is recognized only when you gave it the folder on the command line.
- The green ring for detached commands and `opencode run` processes a conversation started appears only on Linux.

## See Also

- [Agent Plus's Conversations list](https://github.com/xnervwang/vscode-agent-plus/blob/main/docs/conversations.md): the New bar, Recently closed, archiving, deleting, temporary conversations and Account & usage for every agent
- [Conversation titles](titles.md)
- [Installing and updating OpenCode](install-opencode.md#opencode-older-than-1196) for the note about an OpenCode that is too old

# Chat Tabs and Windows

Each conversation opens in its own chat tab. The tab's icon and marks show what your conversation is doing. Find out what happens to the tab when you close or reload a window or open the conversation in another window.

![A chat tab's context menu with Rename Conversation and Fork Conversation](../images/shots/tab-menu.png)

## Tab Icons and Marks

Each chat tab shows the OpenCode mark as its icon. The icon has a green dot while the conversation is working, a red dot while it waits for your permission or an answer, and no dot when it is idle. When no turn is running, a red dot can mean that a message from another conversation is waiting in the tab's message box. The dot also appears between turns if the [work plan](work-plan.md) has asked you a question since your last message.

Once the turn ends, the tab icon shows a green ring while work the conversation started is still running. This can be a command moved to the background, a subagent or, on Linux, a detached command or an `opencode run`. If a background tab has an unread reply, an envelope appears after its title and disappears when you view the tab.

## The Tab's Menu

On OpenCode 2, you can choose `OpenCode Agent Plus: Rename Conversation` from the tab's context menu or the `...` menu in the editor title bar. For `OpenCode Agent Plus: Fork Conversation`, see [Forking](rewind-and-fork.md#forking).

When a conversation gets its first title or you rename it, a tab with the new title opens beside the old tab. Your message draft goes with it, and the old tab closes. This happens only when the tab is in front and the conversation is neither working nor waiting for you.

With a chat tab in front, press `Cmd+Shift+Esc` on macOS to start a new conversation. On Windows or Linux, hold the Windows or Super key and press `Shift+Esc`.

## Closing, Reloading and Other Windows

When you close a conversation's last tab, any running turn stops. Tabs you leave open return when you reload the window. Closing or reloading the VS Code window stops every turn running in that window. If you open the conversation again within the next 10 minutes, a notice explains why the turn stopped.

A conversation can be open in only one VS Code window at a time. If you open it in a second window, choose "Take over here" in the notification. The first window stops any running turn and closes the conversation. If it hasn't released the conversation within 10 seconds, you can choose "Take over anyway". A window you reload takes back its own conversations without asking, even while its extension host from before the reload (the process that runs extensions for the window) still holds them.

When OpenCode Agent Plus updates, each VS Code window running the earlier version shows a notification with the newly installed version and a Reload Window button. You see the notification once for each new version. The window keeps running the earlier version until you reload it.

## Queued Messages When the Window Closes

Closing a conversation's last tab drops its queued messages. Closing or reloading the window keeps messages waiting behind the running turn in the "Queued" row. These can be messages from you, [a supervisor](supervisors.md#messages-from-a-supervisor) or [another conversation](messages.md#receiving-a-message), or [hand-offs](opencode-supervisor.md#notices-and-handoffs). If the conversation reopens within 10 minutes of the window closing or reloading, it sends each queued message as a separate turn in queue order. If it reopens later, it drops the queued messages.

Closing or reloading the window stops the running turn. When the conversation reopens, it skips the message that started the stopped turn. The exception is when OpenCode was still starting or restarting and had not yet started the turn. Then the conversation keeps that message and sends it first.

If a tab behind another tab has queued messages, it comes to the front for a moment a few seconds after the window starts. This builds its page so it can send its queued messages without you clicking the tab, even with [`opencodeAgentPlus.loadRestoredTabs`](#settings) off. The tab that was in front then comes back.

## Blank Chat Tabs

A chat tab can stay blank or partly drawn if a script doesn't arrive, for example while VS Code reinstalls the service worker that serves webview pages such as the chat tab, as can happen with windows open on different remotes.

Two seconds after the page reports a missing script, OpenCode Agent Plus rebuilds the page as `Developer: Reload Webviews` would, without reloading the window; if the new page is still missing a script, it tries once more 10 seconds later. A successful rebuild shows the whole conversation, and a script that arrives but fails while running doesn't trigger a rebuild.

If a script is still missing after two rebuilds, OpenCode Agent Plus leaves the page as it is and writes a line in its output channel; you can then run `Developer: Reload Webviews` or reopen the tab.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `opencodeAgentPlus.loadRestoredTabs` | Off | After a reload, or when the window opens, loads the conversations in background tabs too, instead of each one when you first click its tab. Each tab comes to the front for a moment, then the tab you had in front comes back. Off, a background tab still loads when its conversation has messages queued from before the reload. |

## See Also

- [OpenCode in the Conversations list](conversations-list.md)
- [Agent Plus notifications](https://github.com/xnervwang/vscode-agent-plus/blob/main/docs/notifications.md) for the status bar counts and notices
- [Remote-SSH](remote-ssh.md#when-the-connection-drops) for a window that lost its connection

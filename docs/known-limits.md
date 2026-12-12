# Known Limits

Check here for limits that affect several features.

## OpenCode Versions

- Many features need OpenCode 2, and forms for the model's questions need 2.4.1 or later; see [OpenCode 1 and OpenCode 2](opencode-versions.md).
- [OpenCode older than 1.19.6](install-opencode.md#opencode-older-than-1196) cannot list conversations or usage figures.
- The extension can [download](install-opencode.md#downloading-opencode) only OpenCode 2.4.1, and only for macOS, Linux and Windows on x64 or arm64.
- OpenCode Agent Plus was tested only with OpenCode 1.19.6 and 2.4.1.

## Operating Systems

- Detecting detached commands and `opencode run` processes requires `/proc`, as do the [Stop buttons in the Agent map](background-work.md#stopping-background-work), so the detection and the Stop buttons work only on Linux: on macOS and Windows, the Stop buttons are greyed out and waiting-row notices cannot detect detached commands.
- On Windows, OpenCode Agent Plus recognizes [OpenCode's terminal interface](conversations-list.md#what-a-row-shows) only if you pass the project folder as an absolute path on the command line. It does not recognize `opencode run` either, so those sessions appear as ordinary conversations.
- The [time-zone note](remote-ssh.md#your-time-zone) is not sent when OpenCode runs on Windows, because Python there cannot calculate local times in another zone.

## What a Reopened Conversation Does Not Show

When you reopen a conversation from OpenCode's history, you see your messages, replies, [tool rows](chat-page.md#replies-thinking-and-tool-rows) and message times again. Cards for questions you responded to reappear as answered. See [Answering a question from the model](permissions-and-questions.md#answering-a-question-from-the-model).

- After the message time, each reply's last row shows how long the reply took, how full the model's context window is, the conversation's cost so far and the model. It omits the effort setting, which controls how much the model reasons. See [Reply figures](chat-page.md#reply-figures).
- On OpenCode 2, permission requests you already answered do not reappear.
- The call that started a subagent shows the prompt passed to the subagent and the call's own result. The [status line and steps](background-work.md#subagent-rows) below the call are missing.
- If OpenCode started a turn on its own, it appears as part of the previous turn, whose duration includes the wait for the background subagent or command.
- Message times come from OpenCode's export of the conversation. If the export fails or takes longer than 5 seconds, each message shows the time you reopened the conversation, and replies also leave out how full the context window is and the cost.

## Windows and Connections

- If a [Remote-SSH](remote-ssh.md) window loses its connection, it can keep your conversation open until you [take it over in another window](tabs.md#closing-reloading-and-other-windows) or VS Code stops the old window.
- Changing some [OpenCode or Bedrock settings](install-opencode.md#settings-that-restart-opencode) during a turn ends that turn with an error.

## Limits in Other Chapters

- Rewind: [it can stay pending if the window closes, and it relies on an interface OpenCode marks as experimental](rewind-and-fork.md#limits).
- Questions from the model: [only on OpenCode 2.4.1 or later](permissions-and-questions.md#limits).
- Renaming a conversation: [OpenCode 2 only](titles.md#limits).

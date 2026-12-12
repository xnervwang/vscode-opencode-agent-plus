# Known Limits

Check here for limits that affect several features. If a limit affects only one feature, you'll find it in that feature's chapter; the list at the end points you there.

## OpenCode Versions

- Many features need OpenCode 2, and question forms need 2.4.1 or later; see [OpenCode 1 and OpenCode 2](opencode-versions.md).
- OpenCode older than 1.19.6 cannot list conversations or usage figures; see [OpenCode older than 1.19.6](install-opencode.md#opencode-older-than-1196).
- The download is fixed at OpenCode 2.4.1 and exists only for macOS, Linux and Windows on x64 or arm64; see [Downloading OpenCode](install-opencode.md#downloading-opencode).
- OpenCode Agent Plus was tested only with OpenCode 1.19.6 and 2.4.1.

## Operating Systems

- Detecting detached commands and `opencode run` processes requires `/proc`, as do the Stop buttons in the Agent map. These features work only on Linux. On macOS and Windows, the Stop buttons are greyed out and waiting-row notices cannot detect detached commands. See [Subagents and background work](background-work.md#stopping-background-work).
- On Windows, OpenCode Agent Plus recognizes OpenCode's terminal interface only if you pass the folder as an absolute path on the command line. Otherwise, you still see the conversation in the list, but its row does not show that the terminal interface has it open. The extension does not recognize `opencode run` on Windows, so those sessions also appear as ordinary conversations. See [What a row shows](conversations-list.md#what-a-row-shows).
- When OpenCode runs on Windows, the extension does not send the time-zone note because Python on that machine cannot calculate local times in another zone. See [Your time zone](remote-ssh.md#your-time-zone).

## What a Reopened Conversation Does Not Show

When you reopen a conversation from OpenCode's history, you see your messages, replies, [tool rows](chat-page.md#replies-thinking-and-tool-rows) and message times again.

- Each reply's last row still shows how long the reply took, context use (how full the model's context window is), the conversation's cost so far and the model after the message time, but it leaves out the effort setting (how much the model reasons).
- On OpenCode 2, permission requests you already answered do not reappear.
- When you reopen a conversation, the call that started a subagent shows the prompt it gave the subagent and the call's own result. The [status line and steps](background-work.md#subagent-rows) below the call are missing.
- If OpenCode started a turn on its own, it appears as part of the previous turn, whose duration includes the wait for the background task.
- Message times come from OpenCode's export of the conversation. If the export fails or takes longer than 5 seconds, each message shows the time you reopened the conversation.

If OpenCode cannot export the conversation or the export takes longer than 5 seconds, reopened replies also lack context use and cost, in addition to message times. Questions you answered reappear as answered cards. See [Answering a question from the model](permissions-and-questions.md#answering-a-question-from-the-model).

## Windows and Connections

- If a [Remote-SSH](remote-ssh.md) window loses its connection, it can keep your conversation open until you [take it over in another window](tabs.md#closing-reloading-and-other-windows) or VS Code stops the old window.
- Changing some [OpenCode or Bedrock settings](install-opencode.md#settings-that-restart-opencode) during a turn ends that turn with an error.

## Limits of Single Features

- Rewind: [the pending rewind when the window closes, and OpenCode's experimental interface](rewind-and-fork.md#limits).
- Questions from the model: [only on OpenCode 2.4.1 or later](permissions-and-questions.md#limits).
- Renaming: [OpenCode 2 only](titles.md#limits).

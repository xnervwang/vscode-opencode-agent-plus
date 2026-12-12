# Conversation Titles

You can rename a conversation yourself. The model may also rename it during a reply.

## Renaming a Conversation

With OpenCode 2, you can rename a conversation in Agent Plus's Conversations list. Hover over its row and click Rename, or right-click the row and choose Rename. In the chat tab, choose `OpenCode Agent Plus: Rename Conversation` from the tab's context menu or from the `...` menu in the editor title bar. When you rename a conversation this way, the title has no width limit, but OpenCode stores at most 200 characters.

## Renaming by the Model

Unless the [token mode](token-costs.md) is Interface features, the model can rename its conversation with `set_title` when you ask it to or when the title no longer fits the work. Only a VS Code window where the conversation is open can change its title, and only after seeing a `set_title` call from that same conversation.

OpenCode Agent Plus adds an envelope after the title of a conversation with an unread reply and an hourglass before the title of a [temporary conversation](conversations-list.md#temporary-conversations). The window removes these marks and extra spaces from the proposed title. It does not otherwise shorten the title.

The window rejects a title change in any of these cases if the model acts on its own:

- The proposed title is wider than 32 units. Chinese, Japanese and Korean characters, full-width characters and emoji count as two units each. Each other character counts as one; the window tells the model how much to shorten the title.
- The proposed title contains a date such as "2026-11-30", "11月30日" or "Nov 30", a percentage, "WIP" (work in progress), a step count in brackets such as "(3/5)" or written as "step 2 of 5", or a check mark such as "✅". These can go stale.
- Another progress word, such as "done", "finished" or "进行中", appears in brackets or is set off by a colon, a dash or a bar at the start or end of the proposed title. The window accepts "Show done rows".
- The current title counts as yours (see [When a title counts as yours](#when-a-title-counts-as-yours)).
- Less than a day has passed since the model or [its supervisor](#renaming-by-a-supervisor) last renamed the conversation.

### When a Title Counts as Yours

OpenCode Agent Plus treats a title as yours if you set it in the Conversations list, the chat tab's menu or the terminal interface. Changes made outside OpenCode Agent Plus also count as yours.

The exception is the title OpenCode gives a conversation if OpenCode Agent Plus first saw it with its default title. This applies to conversations you start or fork in VS Code and to conversations the Conversations list first reads while they are still named "New session - <time>". If the conversation already has a title from OpenCode's terminal interface when the list first reads it, that title counts as yours.

### Suggested and Requested Titles

The model can call `set_title` with `suggest` set to `true` and then propose the title in its reply without changing yours. OpenCode Agent Plus records each suggestion only once.

If you ask the model to rename the conversation, it sets `asked` to `true` in its `set_title` call. The window accepts the request only if the latest message you typed in that conversation is at most 30 minutes old. Messages a supervisor sent for you do not count. Only the width limit applies to the requested title, and OpenCode Agent Plus records it as yours.

## Renaming by a Supervisor

A supervisor can rename the conversation from Claude Code Plus. The request goes through Agent Plus to OpenCode Agent Plus, which refuses it if the new title exceeds the width limit, if you set the current title, or if the model or a supervisor renamed the conversation less than a day ago. It tells the supervisor which rule applies. If you ask a supervisor to rename the conversation, none of these rules apply, and OpenCode Agent Plus records the new title as one you set.

## Where Titles Are Recorded

OpenCode Agent Plus records who set the title in `<session id>.title.json` and the model's suggested titles in `<session id>.titling.json`. Both files are in `~/.opencode-agent-plus/plans/` on the machine where OpenCode runs. Deleting the conversation removes both files. To find the session ID, click the "i" button under the input box to open [Session information](chat-page.md#session-information).

## Limits

- Renaming needs [OpenCode 2](opencode-versions.md).

## See Also

- [When a supervisor leads your conversation](supervisors.md)
- [Token costs](token-costs.md) for what the `set_title` tool adds to the model's context

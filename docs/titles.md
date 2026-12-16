# Conversation titles

On OpenCode 2, you can choose a title for your conversation or ask the model or a [supervisor](supervisors.md) to rename it. The model can also rename it on its own during a reply.

## Renaming a conversation

In Agent Plus's Conversations list, hover over the conversation's row to see the Rename button, or choose Rename from the row's right-click menu. The chat tab's context menu and the `...` menu in the editor title bar both include `OpenCode Agent Plus: Rename Conversation`. Titles you set in the list or the chat tab have no width limit. OpenCode Agent Plus sends the first 200 characters to OpenCode.

## Renaming by the model

Unless the [token mode](token-costs.md) is Interface features, the model can rename its conversation with `set_title` when you ask it to or when the title no longer fits the work. The VS Code window with the conversation open makes the change. It first checks that the model called `set_title` with the proposed title.

OpenCode Agent Plus adds an envelope after the title of a conversation with an unread reply and an hourglass before the title of a [temporary conversation](conversations-list.md#temporary-conversations). The window removes these marks and extra spaces from the proposed title. It does not otherwise shorten the title.

When the model acts on its own, the window rejects a title change in any of these cases:

- The proposed title is wider than 32 units. Chinese, Japanese and Korean characters, full-width characters and emoji count as two units each. Each other character counts as one; the window tells the model how much to shorten the title.
- The proposed title contains a date such as "2026-11-30", "11月30日" or "Nov 30", a percentage, "WIP" (work in progress), a step count in brackets such as "(3/5)" or written as "step 2 of 5", or a check mark such as "✅". These can go stale.
- Another progress word, such as "done", "finished" or "进行中", appears in brackets, as in "Fix login (done)". At the start or end of the title, such a word causes a rejection only if a colon, dash or bar separates it from the rest. The window rejects "Done: fix login" and "Fix login - finished" but accepts "Show done rows".
- The current title [counts as yours](#when-a-title-counts-as-yours).
- Less than a day has passed since the model or [its supervisor](#renaming-by-a-supervisor) last renamed the conversation.

### When a title counts as yours

OpenCode Agent Plus treats a title as yours if you set it in the Conversations list, the chat tab's menu or OpenCode's terminal interface. Changes made outside OpenCode Agent Plus also count as yours.

If OpenCode Agent Plus saw the default title, `New session - <time>`, the title OpenCode supplies to replace it does not count as yours. This applies when you start or fork a conversation in VS Code or when the Conversations list first reads one that still has the default title. A title from OpenCode's terminal interface counts as yours if the conversation already has that title when the list first shows the conversation.

### Suggested and requested titles

The model can call `set_title` with `suggest` set to `true` and then propose the title in its reply without changing yours. If the model repeats a suggestion in the same conversation, the window refuses it and tells the model not to suggest that title again.

If you ask the model to rename the conversation, it sets `asked` to `true` in its `set_title` call. The window accepts the request only if the latest message you typed in that conversation is at most 30 minutes old and no message a supervisor sent for you came after it. To have a supervisor rename the conversation, ask the supervisor (see [Renaming by a supervisor](#renaming-by-a-supervisor)). Only the width limit applies to the requested title, and OpenCode Agent Plus records it as yours.

## Renaming by a supervisor

A supervisor can rename the conversation from Claude Code Plus. Agent Plus forwards the request to OpenCode Agent Plus, which refuses titles wider than 32 units. It also refuses to replace a title that counts as yours or to rename a conversation less than a day after the model or a supervisor last renamed it. The supervisor receives the reason for the refusal. If you ask a supervisor to rename the conversation, none of these rules apply, and OpenCode Agent Plus records the new title as one you set.

## Where titles are recorded

`<session id>.title.json` records who set the current title. `<session id>.titling.json` holds the titles the model suggested. Both files are in `~/.opencode-agent-plus/plans/` on the machine where OpenCode runs. Deleting the conversation removes both files. To find the session ID, click the "i" button under the input box to open [Session information](chat-page.md#session-information).

## Limits

- Renaming needs [OpenCode 2](opencode-versions.md).

## See also

- [When a supervisor leads your conversation](supervisors.md)
- [Token costs](token-costs.md) for what the `set_title` tool adds to the model's context

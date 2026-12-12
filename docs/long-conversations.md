# Getting around a long conversation

A long conversation opens at the newest reply. You can use the [outline](#outline), your message list or the [pinned message](#pinned-message) to jump to an earlier part of the conversation.

![The outline buttons on the right edge and the list of your messages with its filter box](../images/shots/outline.png)

## Opening a long conversation

Earlier rows appear above the newest reply a few at a time, and your view stays at the end. If you scroll to the very top while rows are still loading, you see the rest at once with your first message in view. You can jump to an earlier message without waiting for the whole conversation to appear.

## Outline

Five small buttons sit on the right edge of the conversation. From top to bottom, their tooltips read:

- `To the first message`
- `To the message before`
- `Show a list of your messages`
- `To the message after`
- `To the end`

The list opens over the conversation, with a "Filter your messages" box at the top. Each message row shows the time and the start of your message on one line, and a compaction mark shows each place where OpenCode compacted the conversation. Type in the box to show only messages and compaction marks that contain the full text you enter. Matches are case-insensitive. Hover over a row to read the full message, or click it to scroll there. The list starts closed, but if you leave it open, the page reopens it next time.

## Hiding subagents

Use the Subagents button under the input box to hide subagent activity, including tool calls. This also hides the [status line and steps](background-work.md#subagent-rows) below the call that started each subagent. You can still read the prompt and result in the call's box, and requests from subagents stay visible while they wait for you. The button then reads "Subagents hidden (n)", where n is the number of subagent rows it hides or folds.

## Focus view

In Focus view, you see your messages, the last reply of each turn and any permission requests or questions that need your answer. Focus view hides the earlier replies of each turn, along with tool calls, thinking and subagent boxes. You still see compaction lines, error notices and each turn's [reply figures](chat-page.md#reply-figures). The status line above the input box names the tool that is running.

To turn Focus view on or off, click the Focus view button under the input box, press Ctrl+Alt+F in a chat tab, or run "OpenCode Agent Plus: Toggle Focus View". The `opencodeAgentPlus.focusView` setting keeps your choice for all chat tabs and is off by default.

## Pinned message

When you scroll down through a reply, the message you sent to start it stays pinned at the top of the conversation until your next message reaches the top. Click the pinned message to scroll back to it. If you want your messages to scroll away, turn off `opencodeAgentPlus.pinPrompt`.

## Long messages

By default, messages longer than 8 lines after wrapping fold so you see the first 8 lines, and the eighth fades out. This limit applies to your messages, those a [supervisor](supervisors.md#messages-from-a-supervisor) sends for you and those from other conversations. The pinned copy at the top of the conversation shows the same number of lines, but takes up at most 40% of the window's height.

Hover over a folded message, then click Show more at its bottom right to read the whole message. The Show less button below the message folds it again. To change the line limit, set `opencodeAgentPlus.foldedMessageLines` to a whole number from 2 to 50. Changes apply immediately.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `opencodeAgentPlus.focusView` | Off | Hides tool calls, thinking, subagent boxes and earlier replies in each turn, in all chat tabs. |
| `opencodeAgentPlus.pinPrompt` | On | Keeps your message pinned at the top of the conversation while you scroll through its reply. |
| `opencodeAgentPlus.foldedMessageLines` | 8 | How many lines of your messages, a supervisor's messages and messages from other conversations show before the rest folds behind Show more (2 to 50). The pinned copy uses the same limit. |

## See also

- [The conversation page](chat-page.md)
- [Subagents and background work](background-work.md)

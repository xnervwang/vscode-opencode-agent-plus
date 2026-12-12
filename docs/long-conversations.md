# Getting Around a Long Conversation

A long conversation opens at the newest reply. You can use the outline, your message list or the pinned message to jump to an earlier part of the conversation.

![The outline buttons on the right edge and the list of your messages with its filter box](images/long-conversations-outline.png)

## Opening a Long Conversation

When you open a long conversation, you see the end first. Earlier rows appear above it a slice at a time, and your view stays at the end. If you scroll to the very top before all the rows have appeared, the remaining rows appear at once and your view stays at your first message.

You can use the outline's top button or `Previous`, or jump from the list of your messages or the pinned message. Each brings in the rows you need without waiting for the whole conversation.

## Outline

Five small buttons sit on the right edge of the conversation. From top to bottom, the buttons let you jump to the first or previous message, open the list of your messages, jump to the next message or scroll to the end of the conversation.

The list opens over the conversation; type in the box at the top marked "Filter your messages" to keep only messages and compaction marks that contain the full text you enter, ignoring case. Each message row shows the time and the start of your message on one line. The list also marks where OpenCode compacted the conversation. Hover over a row to read the full message, or click it to scroll there. The list starts closed, but if you leave it open, the page reopens it next time.

## Hiding Subagents

Use the Subagents button under the input box to hide subagent activity, including tool calls. This also hides the [status line and steps](background-work.md#subagent-rows) below the call that started each subagent. You can still read the prompt and result in the call's box. Requests from subagents stay visible while they wait for you. The button then reads "Subagents hidden (n)", where n is the number of subagent rows it hides or folds.

## Focus View

In Focus view, you see your messages, the last reply of each turn and any permission requests or questions that need your answer. Compaction lines, error notices and each turn's reply figures also stay visible. It hides tool calls, thinking, subagent boxes and earlier replies in each turn. You can still see which tool is running in the status line above the input box. To turn Focus view on or off, click the Focus view button under the input box, press Ctrl+Alt+F while a chat tab is in front, or run "OpenCode Agent Plus: Toggle Focus View". The `opencodeAgentPlus.focusView` setting keeps your choice for all chat tabs and is off by default.

## Pinned Message

When you scroll down through a reply, the message you sent to start it stays pinned at the top of the conversation until your next message reaches the top. Click the pinned message to scroll back to it. Pinning is on by default. If you want your messages to scroll away, turn off `opencodeAgentPlus.pinPrompt`.

## Long Messages

The line limit applies to your messages, messages a [supervisor](supervisors.md#messages-from-a-supervisor) sends for you and messages from other conversations. Messages longer than the limit fold. By default, you see the first 8 lines after wrapping, and the eighth fades out. The pinned copy at the top of the conversation shows the same number of lines, but takes up at most 40% of the window's height.

Hover over a folded message to see the Show more button at its bottom right. Click Show more to read the whole message. You can fold it again with the Show less button that appears below the message. To change the line limit, set `opencodeAgentPlus.foldedMessageLines` to a whole number from 2 to 50. Changes apply immediately.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `opencodeAgentPlus.focusView` | Off | Shows only your messages, the last reply of each turn and the requests and questions waiting for your answer, in all chat tabs. |
| `opencodeAgentPlus.pinPrompt` | On | Keeps your message pinned at the top of the conversation while you scroll through its reply. |
| `opencodeAgentPlus.foldedMessageLines` | 8 | How many lines of a message you or a supervisor sent show before the rest folds behind Show more (2 to 50). The pinned copy uses the same limit. |

## See Also

- [The conversation page](chat-page.md)
- [Subagents and background work](background-work.md)

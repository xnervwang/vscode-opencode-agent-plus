# The Conversation Page

Each OpenCode conversation opens in a chat tab. You can read your messages and the model's replies there, including its thinking and tool calls.

![A conversation with your message, thinking rows, work plan tool rows and file edits with their line counts](../images/shots/chat-page.png)

## Replies, Thinking and Tool Rows

As the model replies, you see its text stream in. The model's thinking appears as one grey row labelled "Thinking". Click it to read the reasoning, then click it again to fold it.

Each tool call has its own row. After the tool's name in bold, you see a one-line summary of its input, such as the command, file path or search pattern. Click the row to open a box with the tool's input (IN) and output (OUT). If the call fails, the box opens automatically.

A running tool call shows a pulsing dot and `Running…`. A call waiting for permission shows a still grey dot with no state word. If you stop the turn and cut off the call, its row reads `Stopped`. A failed call shows a red dot with no word after it. Other finished calls show their output line count, such as `12 lines`.

Code blocks in replies use the colours of your current VS Code theme, light or dark, when the opening fence names a language, as in `` ```js `` or `` ```python ``. A block without a language stays plain text because language guessing can misidentify logs and command output. To copy a code block, hover over it and click `Copy code`. The button briefly reads `Copied`.

## Dates and Times

A date between two wavy lines, such as `Sat, Dec 5`, marks your first message of the day. Each row starts with its time and how long after your message it appeared, such as `14:02:11 12s`. A finished tool call shows its start and end times, as in `14:02:11→14:02:15`. Today's times show hours, minutes and seconds. Times from another day start with `MM/DD`, or `YYYY/MM/DD` for another year. A thin line on the left connects the first and last row dots in each reply. A single-row reply has no line.

## The Bottom Bar and Status Line

As in the Claude Code panel, the message box floats over the end of the conversation. The conversation runs behind the bottom bar, which contains the status line, queued messages, plan bar and message box. It fades under the bar's top edge. You can click the conversation through the space beside the message box.

During a turn, the status line above the box shows elapsed time, such as `Working · 1m05s`. When the model needs a response, you see `Waiting for you to allow or deny a request` or `Waiting for your answer`. If you stop the turn, it ends with a grey `Stopped.` line.

## Edits in the Conversation

Edit and patch rows show how many lines were added and removed, such as "+3 -1"; a write row shows the total number of lines written. Expanding the row shows the change in place of the tool's input: removed lines have a red background and a "-" mark, while added lines have a green background and a "+" mark.

When OpenCode asks permission for an edit, the row compares the whole file before and after the edit, with line numbers and a few unchanged lines around each change; longer unchanged stretches fold into one line each, showing how many lines they contain. A long change shows its first 160 rows and the number of lines left out; you can still click "View diff" on a permission request to open the change in VS Code's diff view.

## Todo List

OpenCode 1 has no todo list tool; in OpenCode 2, the model can keep a todo list with `todowrite`, an experimental tool that stays off unless the `OPENCODE_FLAGS` environment variable includes `todo`. OpenCode Agent Plus adds `todo` to `OPENCODE_FLAGS` for the OpenCode it starts and keeps any other flags you set there.

The `todowrite` row starts open with one item per line: a filled blue circle marks the bold item in progress, and strikethrough marks both done and cancelled items, with a tick for done items and faded text for cancelled ones. To turn off the tool, turn off `opencodeAgentPlus.todoList`, which restarts OpenCode.

## Reply Figures

The last row of text in each reply starts with the time it arrived, followed by figures such as `2m10s · ctx 33% · cost $0.42 · grok-4.7 (US) low`. If the turn ends with something other than text, the figures appear on their own line.

The duration, model and effort are for that reply. If a Bedrock model ID has a geography prefix, the model name ends with that geography in parentheses, such as (US) or (India). The percentage shows how much of the context window is in use, and the cost is the total OpenCode reports for the conversation so far. Hover over the figures to see the cost of this turn, the conversation's cost so far, the number of tokens in use out of the context window's total, the full model ID and the effort.

## Context, Compaction and Retries

The context ring under the input box shows how much of the model's context window your conversation uses. An outline appears around the ring when 15% or less of the window remains.

A divider in the conversation reads "Compacting the conversation…" while OpenCode summarizes older turns to make room. It changes to "Conversation compacted" once the summary is ready. Expand "Summary" to see how OpenCode summarized the earlier turns. You can start compaction by typing `/compact`.

If OpenCode 2 is waiting to retry a request after a provider error, the status line shows the attempt number and the time until the retry, for example "Retrying, attempt 2 in 2s", followed by the error.

## Session Information

Click the "i" button under the input box to see the conversation's session ID and the folder it works in. The box also shows the OpenCode version, the process ID of `opencode acp`, the location of OpenCode's session database and Agent Plus's [token mode](token-costs.md). Click a row to copy it, or choose Copy all.

## Chimes

Chimes play on the computer showing the chat page. You hear two rising notes when a turn ends, three notes when OpenCode asks for permission and two falling notes when the model asks a question. Click the musical note button in the row under the message box to mute chimes on all chat pages in this window at once. Other VS Code windows mute their chimes when they reload.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `opencodeAgentPlus.todoList` | On | Turns on OpenCode 2's experimental todo list tool by adding `todo` to `OPENCODE_FLAGS`. A change restarts OpenCode. |

## Limits

- A conversation you reopen from OpenCode's history leaves out some details, such as the effort in the reply figures; see [What a reopened conversation does not show](known-limits.md#what-a-reopened-conversation-does-not-show).

## See Also

- [Writing a message](message-box.md)
- [Permission requests and questions](permissions-and-questions.md)
- [Models, modes and effort](models.md)
- [Getting around a long conversation](long-conversations.md)
- [Subagents and background work](background-work.md)

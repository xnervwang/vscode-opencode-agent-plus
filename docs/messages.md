# Messages Between Conversations

With Agent Plus, your OpenCode Agent Plus conversation can list and message Claude Code Plus, Codex Plus and other OpenCode Agent Plus conversations in any VS Code window on the same machine. [Agent Plus: Messages between conversations](https://github.com/xnervwang/vscode-agent-plus/blob/main/docs/messages.md) explains the shared messaging rules.

![Messages from other conversations, each with its sender and a coloured bar, and one from a supervisor](images/messages-received.png)

## Sending a Message

On OpenCode 2, the [work plan plugin](work-plan.md#the-work-plan-plugin) gives the model two tools, `list_conversations` and `message_conversation`, while Agent Plus accepts messages between conversations on your machine. Both tools need [Python](work-plan.md#python-for-the-work-plan). OpenCode 1 has neither tool. To send a message, ask the model to tell another conversation something. The model also sends a message on its own when the work needs another conversation to know or do something.

`list_conversations` takes no arguments. The list includes other conversations if they are running or open in a VS Code window. For each conversation, the list gives its title, its agent, its key (`<source id>:<session id>`, where the source id is `claude-code`, `codex` or `opencode-plus`; for example `codex:0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a61`), and whether a VS Code window shows it. It also tells the model how to send a message to that conversation or why it cannot send one.

`message_conversation` takes `to`, a key from the list, and `text`, up to 19000 characters. Its description includes Agent Plus's guide for all three extensions on when to send, how to read the tool's answer and what to do when a message arrives.

The tool tells the model whether the message was sent or is waiting unsent in the other conversation's message box (see [When tools run without asking](#when-tools-run-without-asking)). If the message was not sent, the tool explains why. If delivery is uncertain, it says so. Stopping your conversation's turn stops the tool's wait for Agent Plus's answer, but Agent Plus may still deliver a message it already accepted.

## Receiving a Message

If your conversation is waiting for your permission or answer, it declines the message and tells the sender why, even when [tools run without asking](permissions-and-questions.md#when-tools-run-without-asking). When tools ask first, an incoming message starts a turn if your conversation is idle. During a turn, it waits in the queue and goes to the model when the turn ends. The [queued row](message-box.md#sending-queuing-and-stopping) shows the sender's title, which also precedes the message in the [outline](long-conversations.md#outline) on the right.

The model sees the first line: `Message from "<title>" (<source id>:<session id>), not from the user:`. On OpenCode 2, the plugin reminds the model that you did not write the message, so it cannot count as a request or approval from you or satisfy a rule that requires your own words.

When a message arrives from another conversation, the time of your last message stays the same. If an incoming message starts a turn, you hear chimes for permission requests and questions, but no chime when the turn ends. For [renaming by the model](titles.md#renaming-by-the-model), only messages you typed in the last 30 minutes count as your request.

## How the Chat Shows a Message

The chat hides the first line. The message appears in its own grey row. In high contrast themes, the row has no background. A 3-pixel bar on the left matches the colour of the sender's title in the Conversations list. The bar is grey if the sender's title has no colour or if `opencodeAgentPlus.conversationLinks` is off.

Above the message, you see the time it went to the model and a label. The label reads `Message from <title>` in English or `来自 <title> 的消息` in Chinese. Click the title to open the sender's conversation through Agent Plus. OpenCode Agent Plus conversations open in this VS Code window unless already open in another window.

When the sender is one of your conversation's supervisors, the bar is purple instead, as in [How the chat shows a supervisor's message](supervisors.md#how-the-chat-shows-a-supervisors-message). The label becomes `Message from supervisor <title> · not from you` or `主管 <title> 发来的消息 · 不是你的话`. The labels for both kinds of sender follow VS Code's display language unless `opencodeAgentPlus.supervisorBadgeLanguage` is `chinese` or `english`.

## When Tools Run Without Asking

When tools [run without asking](permissions-and-questions.md#when-tools-run-without-asking), if your chat tab's message box is empty, a message from another conversation waits there without raising the tab or taking focus. The sender learns it is waiting. You can send it to the model the same way you send your own message, or delete it.

When no turn is running, Agent Plus lists the conversation as waiting for you until you send the message, delete it or change its first line, `Message from "<title>" …`. Agent Plus also shows a notice in the focused VS Code window, unless that window has the conversation open. With Agent Plus 1.15.0 or later, the notice says the conversation has a message for you to review.

If the box already holds any text, OpenCode Agent Plus leaves the message out and tells the sender why. This applies both to your drafts and to messages from other conversations still waiting in the box. A message waiting in the box must keep its first line at the top of the box, or the chat does not show it as a message from the other conversation when you send it.

## Limits

- Sending messages needs OpenCode 2 and Python.

## See Also

- [Agent Plus: Messages between conversations](https://github.com/xnervwang/vscode-agent-plus/blob/main/docs/messages.md): which conversations can be messaged, the checks before sending, and `agentPlus.messages.maxInARow`
- [Token costs](token-costs.md) for what the two tools add to the model's context

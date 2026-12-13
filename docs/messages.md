# Messages between conversations

With Agent Plus, your conversation can list other conversations on the same machine and send them messages. They can be Claude Code Plus, Codex Plus or OpenCode Agent Plus conversations in any VS Code window. [Agent Plus: Messages between conversations](https://github.com/xnervwang/vscode-agent-plus/blob/main/docs/messages.md) explains the shared messaging rules.

## Sending a message

On OpenCode 2, the [work plan plugin](work-plan.md#the-work-plan-plugin) gives the model two tools, `list_conversations` and `message_conversation`. They are available only when Agent Plus accepts messages between conversations on your machine and the [token mode](token-costs.md) is not Interface features. Both tools need [Python](work-plan.md#python-for-the-work-plan). OpenCode 1 has neither tool. To send a message, tell the model which conversation to contact and what to say. The model can also send a message on its own to share information or ask another conversation to do part of the work.

`list_conversations` takes no arguments. The list includes other conversations if they are running or open in a VS Code window. For each one, it gives the title, the agent, the key (`<source id>:<session id>`, where the source id is `claude-code`, `codex` or `opencode`; for example `codex:0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a61`), and whether a VS Code window shows it. It also tells the model how to send a message to that conversation or why it cannot send one. A key that starts with `opencode-plus`, OpenCode Agent Plus's earlier id, names the same conversation as one that starts with `opencode`.

`message_conversation` takes `to`, a key from the list, and `text`, up to 19000 characters. Its description includes Agent Plus's guide for all three extensions on when to send, how to read the tool's answer and what to do when a message arrives.

The tool tells the model whether the message was sent or is waiting in the other conversation's message box (see [When tools run without asking](#when-tools-run-without-asking)). It gives the reason for an unsent message, or reports that it cannot confirm delivery. If you stop your conversation's turn, the tool stops waiting for Agent Plus's answer, but Agent Plus may still deliver a message it already accepted.

## Receiving a message

If your conversation is waiting for your permission or answer, it declines the message and tells the sender why, even when [tools run without asking](permissions-and-questions.md#when-tools-run-without-asking). When tools ask first, an incoming message starts a turn in an idle conversation. During a turn, it waits in the queue and goes to the model when the turn ends. The [queued row](message-box.md#sending-queuing-and-stopping) shows the sender's title, which also precedes the message in the [outline](long-conversations.md#outline) on the right.

The model sees the first line: `Message from "<title>" (<source id>:<session id>), not from the user:`. The plugin also reminds the model who sent the message (on OpenCode 2, unless the [token mode](token-costs.md) is Interface features). A message from another conversation cannot count as your request or approval, or satisfy a rule that requires your own words. A [rename by the model](titles.md#renaming-by-the-model) counts as one you asked for only if you typed a message in that conversation in the last 30 minutes.

When a message arrives from another conversation, the time of your last message stays the same. If an incoming message starts a turn, you hear chimes for permission requests and questions, but no chime when the turn ends.

## How the chat shows a message

The chat hides the first line and shows the message in its own grey row. In high contrast themes, the row has no background. A 3-pixel bar on the left matches the colour of the sender's title in the Conversations list. The bar is grey if the sender's title has no colour or if `opencodeAgentPlus.conversationLinks` is off.

Above the message, you see the time it went to the model and a label that reads `Message from <title>` in English or `来自 <title> 的消息` in Chinese. Click the title to go to the sender's conversation through Agent Plus. For an OpenCode Agent Plus conversation, you stay in this VS Code window unless another window already has the conversation open.

When the sender is one of your conversation's supervisors, the bar is purple instead (see [How the chat shows a supervisor's message](supervisors.md#how-the-chat-shows-a-supervisors-message)). The label becomes `Message from supervisor <title> · not from you` or `主管 <title> 发来的消息 · 不是你的话`. The labels for both kinds of sender follow VS Code's display language unless `opencodeAgentPlus.supervisorBadgeLanguage` is `chinese` or `english`.

## When tools run without asking

When tools [run without asking](permissions-and-questions.md#when-tools-run-without-asking) and your chat tab's message box is empty, a message from another conversation waits there without raising the tab or taking focus. You can send it to the model the same way you send your own message, or delete it.

While no turn is running, Agent Plus lists your conversation as waiting for you. Sending or deleting the message clears that status, as does changing its first line, `Message from "<title>" …`. Agent Plus also shows a notice in the focused VS Code window, unless that window has the conversation open. With Agent Plus 1.15.0 or later, the notice says the conversation has a message for you to review.

If the box already contains text, the chat declines the incoming message and tells the sender why. Your own draft counts, and so does another conversation's message still waiting there. Keep a waiting message's first line at the top of the box so the chat shows who sent it when you send it to the model.

## Limits

- You need OpenCode 2 and Python to send messages.

## See also

- [Agent Plus: Messages between conversations](https://github.com/xnervwang/vscode-agent-plus/blob/main/docs/messages.md): which conversations can be messaged, the checks before sending, and `agentPlus.messages.maxInARow`
- [Token costs](token-costs.md) for what the two tools add to the model's context

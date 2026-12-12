# When a Supervisor Leads Your Conversation

In Claude Code Plus's Supervisor panel, you can give your OpenCode Agent Plus conversation a supervisor: another conversation that passes your words on and monitors it. [Claude Code Plus: Supervisor](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor.md) explains the panel, leads and observers.

## What a Lead Can Do Here

Your conversation can have at most one lead supervisor. If you tick it for other supervisors, they only observe it. Only the lead can send messages to your OpenCode Agent Plus conversation.

Only when you ask, a Claude Code supervisor that leads the conversation can close an OpenCode Agent Plus conversation's tab, reopen the conversation with a message, or archive it (see [Claude Code Plus: What you can ask a supervisor to do](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor-requests.md#rename-close-and-open-conversations)). These actions require Agent Plus 1.22.0 or later and a version of Claude Code Plus that passes them on to Agent Plus.

If the conversation has a turn in progress, has background work running, or is waiting for your answer, the lead asks for confirmation and closes the tab only if you agree. The lead closes the tab in the VS Code window that shows it, as if you clicked the tab's close button: a running turn stops and queued messages are dropped (see [Closing, reloading and other windows](tabs.md#closing-reloading-and-other-windows)), but the conversation stays in the Conversations list for you to open again.

To reopen the conversation with a message, the lead first opens it in a VS Code window whose Conversations list includes it, then sends the message.

A supervisor can also rename your conversation under the rules in [Renaming by a supervisor](titles.md#renaming-by-a-supervisor).

## Messages from a Supervisor

When your lead supervisor sends a message for you through Agent Plus, it goes straight into your OpenCode Agent Plus conversation as a user message (see [Claude Code Plus: Messages through a supervisor](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor-messages.md#send-a-message-to-a-conversation)). It skips the message box, so anything you have typed there stays as you left it. If a turn is running, the message waits in the queue like one you send during a turn. The queued row shows a compass and the supervisor's conversation title, and the message goes to the model when the turn ends.

While the conversation waits for you to approve a permission or answer a question, it does not accept messages from the supervisor. Only you can answer the permission prompt.

The message starts with an English line: `Sent by the supervisor "<title>" (<key>) for the user:`. The key is the supervisor's session id for a Claude Code supervisor, `codex:<session id>` for a Codex Plus supervisor and `opencode-plus:<session id>` for an [OpenCode Agent Plus supervisor](opencode-supervisor.md). The model gets this line, and it stays in the conversation's record.

## How the Chat Shows a Supervisor's Message

The chat page hides the line and shows the message with a purple bar and a faint purple background. The time the message went to the model appears in the same column as on your own messages. Next you see a badge that starts with a compass, then a link. By default, they use VS Code's display language. In Chinese, the badge reads `主管「<supervisor's conversation title>」的指示` and the link reads `打开主管 ↗`. In English, they read `Instruction from supervisor <title>` and `Open the supervisor ↗`.

You can set `opencodeAgentPlus.supervisorBadgeLanguage` to `chinese` or `english` to fix the badge and link to one language. The default is `auto`, and the supervisor's title appears as written in any language.

Click the link to open the supervisor's conversation through Agent Plus, whichever extension the conversation belongs to. If the supervisor's conversation is in OpenCode Agent Plus, it opens in this window unless another VS Code window already has it open. In that case, Agent Plus brings the other window forward. When the chat is narrow, the badge shows only the compass and the supervisor's conversation title. Click the badge to open the conversation.

In the message outline on the right, a compass appears before each message from the supervisor.

### The Supervisor's Own Sentences and Theme Colours

The supervisor marks its own sentences with text such as `（主管的安排）`, `（主管查到的）`, `(the supervisor's arrangement)` or `(what the supervisor found)` to distinguish them from the words it passes on for you. In dark themes, those sentences have a background one shade lighter than the rest of the message. In light themes, they have a stronger purple background. In the light theme, the bar, the badge and the link are a deeper purple.

In high contrast themes, the purple bar stays. Neither the message nor the supervisor's own sentences have a background, and those sentences have a dashed purple underline.

## The Model and Its Lead

If your OpenCode Agent Plus conversation has a lead and you have work plans on in [token mode](token-costs.md), Agent Plus 1.6.0 or later lets the model use `steward_handoff` to send the lead a request that belongs in another conversation (see [Claude Code Plus: Hand off a message that belongs elsewhere](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor-messages.md#hand-off-a-message-that-belongs-elsewhere)). "Steward" is the old name for a supervisor.

When a plan row is waiting on something only you can do, the model can also call `steward_handoff` once to tell the lead instead of asking you again in every reply. The lead then tells you what you need to do and where.

With Claude Code Plus 1.10.0 or earlier, which has no leads, the supervisor you last talked to counts as the lead.

With Agent Plus 1.6.0 or later, each message your conversation sends to the model names the lead in a note if the conversation has a lead and you have work plans on in token mode. The model gets the full note the first time, after a lead change and after the conversation is compacted. Otherwise it gets one line. Only the first note after a switch says who took over and from whom.

If no VS Code window has the lead's conversation open, the note says so and tells the model to put questions for you in your conversation's work plan. No handoff is sent. If supervisors observe the conversation but none leads it, the note reads "No supervisor watches this conversation now; put questions for the user in your plan." If another conversation in the same window has a lead, the model may still have the `steward_handoff` tool, but the tool refuses calls from this conversation.

## Notices About Waiting Rows

A work plan row marked `waiting` shows what it is waiting on in the `waitingOn` field. If the row is waiting on a build (`build`), another person (`someone`) or something else outside your conversation (`other`), OpenCode Agent Plus sends the lead a message through Agent Plus when your conversation has stopped and none of your conversation's background work is running. Your conversation has stopped when no turn is running and its last message or reply was at least 30 minutes ago.

OpenCode Agent Plus checks that your conversation has no background command or subagent running. On Linux, it also checks that no detached command or `opencode run` started by your conversation is still running. On macOS and Windows, it checks for background commands and subagents but cannot see detached commands or `opencode run`. The first notice about the row says it cannot see them on that system.

### What the Notice Asks the Lead to Do

The message starts with "Supervisor notice from OpenCode Agent Plus", says it is not from you, and names your conversation, the row number and title, and what the row is waiting for. If a command can tell when the wait is over, the message asks the lead to have your conversation run, in the background, one such command that exits when the wait ends. A background command or subagent can start a new turn when it finishes, so the command can wake your conversation without a separate timer or a check by the lead.

When no command can tell when the wait is over, the lead is asked to request a single check from your conversation right away. If the row is waiting for a person to act, the message asks the lead to leave the row alone instead.

If several of your conversations have the same lead, the lead gets one message with up to 5 waiting rows from each conversation. The message ends by asking the lead to reply with exactly `[[quiet]]` or a single dash (`-`) if none of the rows needs your attention (see [Claude Code Plus: Quiet replies](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor-notices.md#quiet-replies)).

## How Often the Lead Is Told

Every 5 minutes, each VS Code window checks for waiting rows in conversations that have a chat tab open in that window. The first notice is due after 30 minutes with no message or reply. Reminders are due 1, 2 and 4 hours after the first notice. If a notice is due but your conversation has not stopped, OpenCode Agent Plus waits for a later check that finds it stopped. Turns between notices do not restart the row's reminder schedule. The 4-hour reminder says it is the last one for this wait.

The row's reminder schedule ends without another notice if OpenCode Agent Plus finds background work running in your conversation, if the row leaves the `waiting` state, or if the row starts waiting on you (`waitingOn` changes to `user`). If the row later waits on something outside your conversation, the row's reminder schedule starts again with a first notice. Reloading the window does not reset the row's reminder schedule. If no VS Code window shows the lead's conversation or the notice does not arrive, OpenCode Agent Plus does not count it as sent and tries again at the next check.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `opencodeAgentPlus.supervisorBadgeLanguage` | `auto` | The language of the badge and link on a supervisor's message, of the label on a message from another conversation, and of the plan bar's supervisor label and `to decide` count: `auto` (VS Code's display language), `chinese` or `english`. The supervisor's title is never translated. |

## See Also

- [Claude Code Plus: Supervisor](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor.md): the Supervisor panel, leads and observers
- [Claude Code Plus: Codex and OpenCode Agent Plus conversations](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor-other-agents.md#opencode-agent-plus-conversations): a supervisor managing an OpenCode Agent Plus conversation
- [Claude Code Plus: Messages through a supervisor](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor-messages.md): passing your words on and handing off messages
- [Claude Code Plus: What you can ask a supervisor to do](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor-requests.md): renaming, closing, reopening and archiving conversations
- [Claude Code Plus: What a supervisor is told](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor-notices.md): notices and quiet replies
- [An OpenCode conversation as supervisor](opencode-supervisor.md)
- [Messages between conversations](messages.md)

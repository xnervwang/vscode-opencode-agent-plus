# When a supervisor leads your conversation

In Claude Code Plus's Supervisor panel, you can give your OpenCode Agent Plus conversation a supervisor: another conversation that monitors yours and passes your words on to it. [Claude Code Plus: Supervisor](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor.md) explains the panel, leads and observers.

## What a lead can do here

Your conversation can have at most one lead supervisor. Any other supervisors you tick it for can observe it but cannot send messages.

If your lead is a Claude Code conversation, you can ask it to close your conversation's tab, reopen the conversation with a message, or archive it. The lead takes these actions only at your request (see [Claude Code Plus: What you can ask a supervisor to do](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor-requests.md#rename-close-and-open-conversations)). These actions require Agent Plus 1.22.0 or later and a version of Claude Code Plus that passes them on to Agent Plus.

If the conversation is busy (a turn in progress, background work running, or waiting for your answer), the lead closes the tab only after you confirm. It does so in the VS Code window that shows the tab, as if you clicked the tab's close button: a running turn stops and queued messages are dropped (see [Closing, reloading and other windows](tabs.md#closing-reloading-and-other-windows)), but the conversation stays in the Conversations list for you to open again.

The lead reopens your conversation in a VS Code window whose Conversations list includes it, then sends the message there.

A supervisor can also [rename your conversation](titles.md#renaming-by-a-supervisor). At your request, your lead can [change your conversation's model](#when-a-supervisor-changes-your-conversations-model).

## Messages from a supervisor

A message your lead sends for you goes through Agent Plus directly into your conversation as a user message (see [Claude Code Plus: Messages through a supervisor](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor-messages.md#send-a-message-to-a-conversation)). It skips the message box, so anything you have typed there stays as you left it. If a turn is running, the message joins the queue, as your own messages do. The queued row shows a compass and the supervisor's conversation title. The message goes to the model when the turn ends.

While the conversation waits for you to approve a permission or answer a question, it does not accept messages from the supervisor.

The message starts with an English line: `Sent by the supervisor "<title>" (<key>) for the user:`. The key is the supervisor's session id for a Claude Code supervisor, `codex:<session id>` for a Codex Plus supervisor and `opencode:<session id>` (`opencode-plus:<session id>` until the installed Agent Plus, Claude Code Plus and Codex Plus all read the new id) for an [OpenCode Agent Plus supervisor](opencode-supervisor.md). The model gets this line, and it stays in the conversation's record.

## How the chat shows a supervisor's message

The chat hides the line and marks the message with a purple bar and a faint purple background. The time the message went to the model comes first, as on your own messages, followed by a badge that starts with a compass and then a link. The badge and link use VS Code's display language by default. In Chinese, the badge reads `主管「<supervisor's conversation title>」的指示` and the link reads `打开主管 ↗`. In English, they read `Instruction from supervisor <title>` and `Open the supervisor ↗`.

You can set `opencodeAgentPlus.supervisorBadgeLanguage` to `chinese` or `english` to fix the badge and link to one language. The default is `auto`. The supervisor's title appears as written, whatever language the badge uses.

Click the link to open the supervisor's conversation through Agent Plus, whether the supervisor is in Claude Code, Codex or OpenCode Agent Plus. In the last case, it opens in this window unless another VS Code window already has it open. If one does, Agent Plus brings that window forward. In a narrow chat, the link is hidden. You can open the supervisor's conversation by clicking the badge, which shows just the compass and title. In the message outline on the right, a compass appears before each message from the supervisor.

### The supervisor's own sentences and theme colours

The supervisor marks its own sentences with text such as `（主管的安排）`, `（主管查到的）`, `(the supervisor's arrangement)` or `(what the supervisor found)` to distinguish them from the words it passes on for you. Dark themes give those sentences a background one shade lighter than the rest of the message. In light themes, they have a stronger purple background, and the bar, badge and link are a deeper purple.

In high contrast themes, the purple bar stays. Neither the message nor the supervisor's own sentences have a background; a dashed purple underline marks those sentences instead.

## When a supervisor changes your conversation's model

You can ask your lead supervisor to change your conversation's model, effort or both. In a VS Code window that shows your conversation, this works the same way as choosing the model and effort yourself under the message box (see [Models, modes and effort](models.md#choosing-a-model)). The model shown under the message box changes right away.

The new model and effort take effect with your next message. A turn already in progress finishes with its original settings. If the new model doesn't offer the current effort, it uses its default effort (see [What each conversation remembers](models.md#what-each-conversation-remembers)).

On both OpenCode 1 and OpenCode 2, if no window shows your conversation, OpenCode Agent Plus saves the choice in `~/.opencode-agent-plus/opencode-choices.json`. When you next open the conversation, OpenCode Agent Plus applies the saved choice and shows you a notice about the change.

### The notice, and where the model is recorded

The window showing your conversation displays this notice: `Supervisor "<supervisor's title>" changed the model of "<conversation's title>" to <model>, effort <effort>, as you asked.` If the model has no efforts, the notice omits the effort part.

The notice uses the language set by `opencodeAgentPlus.supervisorBadgeLanguage`. In Chinese it reads `主管「<supervisor's title>」按你的要求把「<conversation's title>」的模型改成了 <model>，档位 <effort>。` OpenCode Agent Plus writes one line about the change to its output channel without notifying your conversation's model.

OpenCode Agent Plus stores each conversation's model, effort and the models it can switch to in `~/.opencode-agent-plus/plans/<session id>.model.json`, where `<session id>` is your conversation's. Supervisors read this file, which keeps a record of the supervisor's change until you choose another model or effort yourself. When you delete the conversation, OpenCode Agent Plus deletes the file.

## The model and its lead

If your OpenCode Agent Plus conversation has a lead and your [token mode](token-costs.md) turns on the [work plan](work-plan.md), Agent Plus 1.6.0 or later lets the model use `steward_handoff` to send the lead a request meant for another conversation (see [Claude Code Plus: Hand off a message that belongs elsewhere](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor-messages.md#hand-off-a-message-that-belongs-elsewhere)). "Steward" is the old name for a supervisor.

When a plan row is waiting on something only you can do, the model can also call `steward_handoff` once to tell the lead instead of asking you again in every reply. The lead then lets you know what to do and where.

With Claude Code Plus 1.10.0 or earlier, which has no leads, the supervisor you last talked to counts as the lead.

With Agent Plus 1.6.0 or later, if your conversation has a lead and your token mode turns on the work plan, each message your conversation sends to the model includes a note that names the lead. The model gets the full note the first time, after a lead change and after the conversation is compacted, and a one-line version the rest of the time. Only the first note after a switch says who took over and from whom.

If no VS Code window has the lead's conversation open, the note says so and tells the model to put questions for you in your conversation's work plan. No handoff is sent. For a conversation with observers but no lead, the note reads `No supervisor watches this conversation now; put questions for the user in your plan.` If another conversation open in the same VS Code window has a lead, this conversation's model may still have `steward_handoff`, but the tool refuses calls from a conversation without a lead.

## Notices about waiting rows

A work plan row marked `waiting` shows what it is waiting on in the `waitingOn` field. If the row is waiting on a build (`build`), another person (`someone`) or something else outside your conversation (`other`), OpenCode Agent Plus sends the lead a message through Agent Plus once the conversation has stopped, provided none of its background work is running. It counts as stopped when no turn is running and at least 30 minutes have passed since its last message or reply.

OpenCode Agent Plus checks that your conversation has no background command or subagent running. On Linux, it also checks that no detached command or `opencode run` started by your conversation is still running. On macOS and Windows, it cannot see detached commands or `opencode run`. The first notice about the row says it cannot see them on that system.

### What the notice asks the lead to do

The message starts with "Supervisor notice from OpenCode Agent Plus", says it is not from you, and names your conversation, the row number and title, and what the row is waiting for. The notice asks the lead to have your conversation start one background command if a command can detect the end of the wait. That command exits when the wait ends. A background command or subagent can start a new turn when it finishes, so the command can wake your conversation without a separate timer or a check by the lead.

Without such a command, the notice asks the lead to have your conversation check once, right away. If the row is waiting for a person to act, the message asks the lead to leave the row alone instead.

If several of your conversations have the same lead, the lead gets one message for all of them, with up to 5 waiting rows from each conversation. The message ends by asking the lead to reply with exactly `[[quiet]]` or a single dash (`-`) if none of the rows needs your attention (see [Claude Code Plus: Quiet replies](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor-notices.md#quiet-replies)).

## How often the lead is told

Every 5 minutes, each VS Code window checks the waiting rows of the conversations whose chat tabs it has open. The first notice is due after 30 minutes with no message or reply. Reminders follow 1, 2 and 4 hours after the first notice. A notice that comes due while your conversation is still active waits for a later check that finds it stopped. Turns between notices do not restart the schedule. The 4-hour reminder says it is the last notice about the row.

Reminders end without another notice when OpenCode Agent Plus finds background work running in your conversation, or when the row leaves the `waiting` state or starts waiting on you (`waitingOn` changes to `user`). If the row later waits on something outside your conversation, the schedule starts over with a first notice. Reloading the window does not reset it. If no VS Code window shows the lead's conversation or the notice does not arrive, OpenCode Agent Plus does not count it as sent and tries again at the next check.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `opencodeAgentPlus.supervisorBadgeLanguage` | `auto` | The language of the badge and link on a supervisor's message, of the label on a [message from another conversation](messages.md#how-the-chat-shows-a-message), of the [plan bar](work-plan.md#the-plan-bar)'s supervisor label and `to decide` count, and of the [notice when a supervisor changes the model](#the-notice-and-where-the-model-is-recorded): `auto` (VS Code's display language), `chinese` or `english`. The supervisor's title is never translated. |

## See also

- [Claude Code Plus: Supervisor](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor.md): the Supervisor panel, leads and observers
- [Claude Code Plus: Codex and OpenCode Agent Plus conversations](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor-other-agents.md#opencode-agent-plus-conversations): a supervisor managing an OpenCode Agent Plus conversation
- [Claude Code Plus: Messages through a supervisor](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor-messages.md): passing your words on and handing off messages
- [Claude Code Plus: What you can ask a supervisor to do](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor-requests.md): renaming, closing, reopening and archiving conversations
- [Claude Code Plus: What a supervisor is told](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor-notices.md): notices and quiet replies
- [An OpenCode conversation as supervisor](opencode-supervisor.md)
- [Messages between conversations](messages.md)

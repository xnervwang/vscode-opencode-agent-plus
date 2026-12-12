# An OpenCode Conversation as Supervisor

In Claude Code Plus's Supervisor panel, you can choose an OpenCode Agent Plus conversation as a supervisor and tick the conversations you want it to look after. See [Claude Code Plus: A Codex or OpenCode Agent Plus conversation as supervisor](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor-other-agents.md#a-codex-or-opencode-agent-plus-conversation-as-supervisor) for how to use the panel.

## Making a Conversation a Supervisor

Claude Code Plus's rules determine whether your OpenCode Agent Plus conversation leads or observes each conversation you tick for it. See [Claude Code Plus: Several supervisors on one conversation](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor.md#several-supervisors-on-one-conversation). It can supervise Claude Code, Codex and OpenCode Agent Plus conversations.

You need OpenCode 2 with the work plan plugin (which requires Python), Agent Plus 1.17.0 or later, and Claude Code Plus, all on the machine where OpenCode Agent Plus runs. Claude Code Plus tracks which supervisor looks after each conversation.

## What the Supervisor's Model Gets

Each message to the supervisor's model includes a list of the conversations it looks after, with each one's current state. If nothing has changed since the previous message, one sentence says so. The supervisor guide, which tells the model how to act as a supervisor, comes with the first message your conversation receives as a supervisor, after each compaction and whenever the guide changes. The model receives the list and the guide whether work plans are on or off. With Interface features as the [token mode](token-costs.md), it receives neither, and the plugin offers none of the tools below.

If you turn on the supervisor's New conversations switch, new conversations join the supervisor's list as [Claude Code Plus: Manage every conversation, or only new ones](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor.md#manage-every-conversation-or-only-new-ones) describes. The list marks them `joined through New conversations`.

On the first turn after a conversation joins, the supervisor's model gets the name of the conversation that joined, the other supervisors' titles and the summaries from their work plans. It can suggest which supervisor should have the conversation. Only you can move it, in the Supervisor panel.

## The Supervisor's Tools

One OpenCode process serves all OpenCode Agent Plus conversations in a VS Code window, so while one of them supervises, the plugin offers the six tools below to all of them. `key` and `to` take the key that `supervise_list` shows for the conversation to act on. If a conversation that isn't a supervisor calls one, the tool refuses and says why.

| Tool | Parameters | What it does |
| --- | --- | --- |
| `supervise_list` | None | Shows which conversations the supervisor leads or observes and each conversation's state. It changes nothing. |
| `supervise_peek` | `key`, `said` | Shows the conversation's title, state, open plan rows and latest reply. With `said` set to `true`, it shows only your latest messages there. |
| `supervise_relay` | `to`, `text`, `action`, `asked` | The default action, `send`, passes your words to a conversation the supervisor leads as your own message. With `action` set to `rename`, it renames that conversation instead, and `asked` says whether you asked for the rename. |
| `supervise_manage` | `op` (`take`, `drop`, `all` or `new`); `key` for `take` and `drop`; `value` (`on` or `off`) for `all` and `new` | Changes the supervisor's own list when you ask: ticks or unticks a conversation, or turns the panel's "All, including new ones" or "New conversations" option on or off. |
| `supervise_take_lead` | `key`, `ask` | Takes over a conversation another supervisor leads. A first call with `ask` set to `true` gets the question the supervisor must put to you. |
| `supervise_hand_over` | `key`, `text` | Passes the lead of a conversation the supervisor leads to the new supervisor when Claude Code Plus sends the outgoing supervisor a notice asking for the handover after you agree to the takeover or move the conversation to the new supervisor in the Supervisor panel. The outgoing supervisor sends a short note (`text`) to the conversation and then observes it. |

`supervise_list` and `supervise_peek` read local files and need no Claude Code Plus window. The other four tools write a request for Claude Code Plus in a VS Code window that shows the supervisor's conversation. If no such window takes it within 15 seconds, the tool says so and nothing happens.

Before acting, Claude Code Plus asks Agent Plus to confirm the request with OpenCode Agent Plus (see [Claude Code Plus: Requests and notices](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor-other-agents.md#requests-and-notices)). Only a window that has the supervisor's conversation open can confirm, and only if it saw that conversation call the same tool with the same arguments in the 5 minutes before the request. Otherwise the request is refused, so another program on the machine cannot act in the supervisor's name.

Another OpenCode Agent Plus conversation displays a message the supervisor relays as described in [How the chat shows a supervisor's message](supervisors.md#how-the-chat-shows-a-supervisors-message).

## What It Cannot Do

An OpenCode Agent Plus supervisor cannot open a new conversation, open one that no window shows, close a conversation's tab, or archive conversations. It cannot move conversations to another supervisor for you. You can move them in the Supervisor panel. It also cannot put a suggested answer in Agent Plus's Answer view or record a title suggestion.

## Notices and Handoffs

Claude Code Plus and OpenCode Agent Plus send the supervisor notices that start with `Supervisor notice from` (see [Claude Code Plus: What a supervisor is told](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor-notices.md)). A conversation the supervisor leads can send it a handoff beginning with `Handoff from` (see [Claude Code Plus: Hand off a message that belongs elsewhere](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor-messages.md#hand-off-a-message-that-belongs-elsewhere)).

A notice or handoff starts a turn without changing the time of your last message. For that turn, Agent Plus skips its usual notification that the conversation replied, and the chat plays no end-of-turn chime. A notice approves nothing. Unlike [messages between conversations](messages.md), notices and handoffs go straight to the model even [when tools run without asking](permissions-and-questions.md#when-tools-run-without-asking), because the extensions send them.

## A Supervisor's Crown

While your OpenCode Agent Plus conversation is a supervisor, its chat tab shows a crown after the title. Its row in Agent Plus's Conversations list also shows the crown. On the chat tab, the crown comes before the envelope that marks an unread reply.

In Claude Code Plus's Supervisor panel, your conversation is a supervisor as long as you have at least one other conversation ticked for it or one of its switches is on ("All, including new ones" or "New conversations"). When a panel change starts or ends supervision, the chat tab and the list row reflect the new status within a few seconds.

## Limits

- A supervisor needs OpenCode 2 and Python on the machine where OpenCode runs.
- The supervisor guide adds about 11,100 tokens to the supervisor's context; see [Token costs](token-costs.md).

## See Also

- [Claude Code Plus: Supervisor](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor.md)
- [Claude Code Plus: A Codex or OpenCode Agent Plus conversation as supervisor](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor-other-agents.md#a-codex-or-opencode-agent-plus-conversation-as-supervisor)
- [Claude Code Plus: What you can ask a supervisor to do](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor-requests.md)
- [Claude Code Plus: What a supervisor is told](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor-notices.md)
- [When a supervisor leads your conversation](supervisors.md)

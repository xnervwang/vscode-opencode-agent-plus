# An OpenCode conversation as supervisor

In Claude Code Plus's Supervisor panel, you can choose an OpenCode Agent Plus conversation as a supervisor and tick the conversations you want it to look after. See [Claude Code Plus: A Codex or OpenCode Agent Plus conversation as supervisor](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor-other-agents.md#a-codex-or-opencode-agent-plus-conversation-as-supervisor) for how to use the panel.

## Making a conversation a supervisor

Claude Code Plus decides whether your conversation leads or observes each one you tick for it. See [Claude Code Plus: Several supervisors on one conversation](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor.md#several-supervisors-on-one-conversation). Your conversation can supervise Claude Code, Codex and OpenCode Agent Plus conversations.

You need OpenCode 2 with the work plan plugin (which requires Python), Agent Plus 1.17.0 or later, and Claude Code Plus, all on the machine where OpenCode Agent Plus runs.

## What the supervisor's model gets

Each message to the supervisor's model includes a list of the conversations it looks after, with each one's current state. If nothing has changed since the previous message, one sentence says so. The model gets the supervisor guide, which tells it how to act as a supervisor, on your conversation's first turn as a supervisor, after each compaction and whenever the guide changes. The list and the guide arrive whether work plans are on or off. With Interface features as the [token mode](token-costs.md), the list, the guide and the tools below are all left out.

If you turn on the supervisor's New conversations switch, new conversations join its list under the rules in [Claude Code Plus: Manage every conversation, or only new ones](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor.md#manage-every-conversation-or-only-new-ones). The list marks them `joined through New conversations`.

On the supervisor's first turn after a conversation joins its list, the supervisor's model gets that conversation's name along with the other supervisors' titles and their work plan summaries. It can suggest which supervisor should have the conversation. Only you can move it, in the Supervisor panel.

## The supervisor's tools

All OpenCode Agent Plus conversations in a VS Code window share one OpenCode process. While any conversation in that window is a supervisor, the plugin registers the seven tools below for the whole process. For `key` and `to`, use the key `supervise_list` shows for the conversation. If a conversation that isn't a supervisor calls one, the tool refuses and says why.

| Tool | Parameters | What it does |
| --- | --- | --- |
| `supervise_list` | None | Shows which conversations the supervisor leads or observes and each conversation's state. It changes nothing. |
| `supervise_peek` | `key`, `said` | Shows the conversation's title, state, model, open plan rows and latest reply. With `said` set to `true`, it shows only your latest messages there. |
| `supervise_relay` | `to`, `text`, `action`, `asked` | The default action, `send`, passes your words to a conversation the supervisor leads as your own message. With `action` set to `rename`, it renames that conversation instead, and `asked` says whether you asked for the rename. |
| `supervise_manage` | `op` (`take`, `drop`, `all` or `new`); `key` for `take` and `drop`; `value` (`on` or `off`) for `all` and `new` | Changes the supervisor's own list when you ask: ticks or unticks a conversation, or turns the panel's "All, including new ones" or "New conversations" option on or off. |
| `supervise_take_lead` | `key`, `ask` | Takes over a conversation another supervisor leads. A first call with `ask` set to `true` gets the question the supervisor must put to you. |
| `supervise_hand_over` | `key`, `text` | Passes the lead of a conversation the supervisor leads to the new supervisor when Claude Code Plus sends the outgoing supervisor a notice asking for the handover after you agree to the takeover or move the conversation to the new supervisor in the Supervisor panel. The outgoing supervisor sends a short note (`text`) to the conversation and then observes it. |
| `supervise_model` | `key`, `model`, `effort` | Changes the model, the effort or both of a conversation the supervisor leads, from its next message, when you ask for it. An empty `model` keeps the model. An empty `effort` keeps the effort if the new model offers it, and otherwise the new model uses its default effort (see [Seeing and changing a conversation's model](#seeing-and-changing-a-conversations-model)). |

`supervise_list` and `supervise_peek` read local files and need no Claude Code Plus window. The other five tools write a request for Claude Code Plus in a VS Code window that shows the supervisor's conversation. After 15 seconds without a window taking it, the request is withdrawn and the tool reports that no window took it.

Before acting, Claude Code Plus checks whether the supervisor's conversation made the call (see [Claude Code Plus: Requests and notices](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor-other-agents.md#requests-and-notices)). Agent Plus passes the request to OpenCode Agent Plus for confirmation. To confirm, a window must have the supervisor's conversation open and must have seen it call the same tool with the same arguments in the 5 minutes before the request was written. Otherwise the request is refused, so another program on the machine cannot act in the supervisor's name.

In the OpenCode Agent Plus conversation that receives it, a relayed message is marked as sent by the supervisor (see [How the chat shows a supervisor's message](supervisors.md#how-the-chat-shows-a-supervisors-message)).

## Seeing and changing a conversation's model

### What the supervisor sees

In the list described in [What the supervisor's model gets](#what-the-supervisors-model-gets), a conversation's line ends with its model and effort when its extension records them, for example `· model Claude Opus 4.8 high`. Claude Code Plus, Codex Plus and OpenCode Agent Plus each record both for their own conversations. If either has changed since your supervisor's previous message, the list notes the change once.

With `supervise_peek`, your supervisor can also see the conversation's model ID, the models it can switch to and the efforts available for each model when the extension knows them. The tool also shows the latest change a supervisor made at your request.

### Asking for a change

The supervisor guide, the instructions your supervisor's model gets, tells it to call `supervise_model` only when you ask for a particular model or effort. If you ask for "a cheaper one", your supervisor names the model and effort it would pick and waits for you to agree. If your supervisor thinks another model would work better, it suggests that model in its reply and leaves the conversation as it is.

Claude Code Plus refuses the request unless you wrote a message in your supervisor's conversation in the 30 minutes before the request.

### How the change is made

Claude Code Plus makes the change for a Claude Code conversation. For a Codex Plus or OpenCode Agent Plus conversation, Claude Code Plus passes the request to Agent Plus. Agent Plus asks the conversation's extension to make the change in the VS Code window that shows the conversation.

The reply from `supervise_model` starts with `Set:` if the change was made or `Already:` if the conversation already uses that model and effort. Otherwise it starts with `Not done:` and gives the reason. If the conversation does not offer the requested model or effort, the reason lists what it can switch to.

When OpenCode offers more than 200 models, `supervise_peek` omits the list of models an OpenCode Agent Plus conversation can switch to. OpenCode Agent Plus checks the requested model against OpenCode's list itself. If it refuses the model, its reply names the first 40 models and says how many more there are. For what you see in the conversation after a change, see [When a supervisor changes your conversation's model](supervisors.md#when-a-supervisor-changes-your-conversations-model).

## What it cannot do

An OpenCode Agent Plus supervisor cannot open a new conversation, open one that no window shows, close a conversation's tab, or archive conversations. It also cannot put a suggested answer in Agent Plus's Answer view or record a title suggestion. Only you can move a conversation to another supervisor, using the Supervisor panel.

## Notices and handoffs

Claude Code Plus and OpenCode Agent Plus send the supervisor notices that start with `Supervisor notice from` (see [Claude Code Plus: What a supervisor is told](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor-notices.md)). Handoffs, which begin with `Handoff from`, come from conversations the supervisor leads (see [Claude Code Plus: Hand off a message that belongs elsewhere](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor-messages.md#hand-off-a-message-that-belongs-elsewhere)).

A notice or handoff starts a turn without changing the time of your last message. For that turn, Agent Plus skips its usual notification that the conversation replied, and the chat plays no end-of-turn chime. A notice approves nothing. Unlike [messages between conversations](messages.md), notices and handoffs go straight to the model even [when tools run without asking](permissions-and-questions.md#when-tools-run-without-asking), because the extensions send them.

## A supervisor's crown

While your OpenCode Agent Plus conversation is a supervisor, a crown appears after its chat tab title, before the envelope that marks an unread reply. Agent Plus's Conversations list shows the same crown on the conversation's row.

Your conversation is a supervisor while you have at least one other conversation ticked for it in Claude Code Plus's Supervisor panel. Turning on either "All, including new ones" or "New conversations" also makes it a supervisor, even with no conversations ticked. When a panel change starts or ends supervision, the crown appears or disappears in both places within a few seconds.

## Limits

- A supervisor needs OpenCode 2 and Python on the machine where OpenCode runs.
- The supervisor guide adds about 11,900 tokens to the supervisor's context; see [Token costs](token-costs.md).

## See also

- [Claude Code Plus: Supervisor](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor.md)
- [Claude Code Plus: A Codex or OpenCode Agent Plus conversation as supervisor](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor-other-agents.md#a-codex-or-opencode-agent-plus-conversation-as-supervisor)
- [Claude Code Plus: What you can ask a supervisor to do](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor-requests.md)
- [Claude Code Plus: What a supervisor is told](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor-notices.md)
- [When a supervisor leads your conversation](supervisors.md)

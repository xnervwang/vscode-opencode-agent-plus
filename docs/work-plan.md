# Work Plan and Plan Bar

On OpenCode 2, the model keeps a work plan for what's still open in your conversation. You can see it in Agent Plus's Work plan view and in the plan bar on the chat page; [Agent Plus: Work plan](https://github.com/xnervwang/vscode-agent-plus/blob/main/docs/work-plan.md) explains the plan, its rows and the bar.

![The plan bar above the message box, with the list of to-do rows that appears while the pointer rests on its bubble](../images/shots/plan-bar.png)

## The Work Plan Plugin

OpenCode Agent Plus copies the work plan plugin into `~/.opencode-agent-plus/opencode-plugin/` and loads it into each OpenCode 2 process it starts. Your OpenCode configuration files stay unchanged. In [Restricted Mode](getting-started.md#restricted-mode), OpenCode Agent Plus waits until you trust the workspace before it copies or runs the plugin. If the copy fails, click `The work plan plugin is not in place` above the plan to reload the window.

You need Python on the machine where OpenCode runs. Without it, Agent Plus shows `Work plans need Python 3` above the plan, and the plugin adds nothing to messages. The tools are still available, but a call returns `The work plan needs Python 3, which was not found on this machine, so nothing was written.`

On OpenCode 1, you see `Work plans need OpenCode 2` above the plan. Agent Plus also notifies you once per workspace and OpenCode version. See [OpenCode 1 and OpenCode 2](opencode-versions.md).

## Python for the Work Plan

At startup, OpenCode Agent Plus looks for Python 3.7 or later. On macOS and Linux, it tries `python3` and then `python` on `PATH`. On Windows, it tries `py -3`, `python`, `python3` and then a copy it downloaded.

If none is found on Windows, you see `Work plans need Python 3. Download it from python.org (11 MB)?` Choose Download to install python.org's embeddable Python 3.12.7 in `~/.agent-work-plan/python/`. Agent Plus, Claude Code Plus and Codex Plus share this directory. Whichever extension checks first asks the question, once per machine and Python version. If you choose Not now, you can still start the download from the row above the plan or run `OpenCode Agent Plus: Download Python for Work Plans`. When the download finishes, you see `Python is installed; the work plan starts with the next message.`

On macOS and Linux, install Python 3.7 or later with your system's package manager or from python.org. Then run `OpenCode Agent Plus: Look for Python Again for Work Plans`.

## The Plan Bar

The plan bar appears above the message box once your plan has rows. Click the bar to open Agent Plus's Work plan view, or click the `to decide` count to open the plan's first question in Agent Plus's Answer view. To hide the bar, turn off `opencodeAgentPlus.planBar`.

If your conversation has a lead supervisor, the label at the right end of the bar names it. Click the label or the badge on a supervisor's message to open the supervisor's conversation. See [When a supervisor leads your conversation](supervisors.md). In the supervisor's own conversation, the label counts the conversations it leads and observes, for example `Leads 2 · Observes 1`.

The supervisor label, the `to decide` count and the lines in the hover lists that say what a row waits for follow your VS Code display language. Traditional Chinese applies when your display language is set to Chinese for Taiwan, Hong Kong or Macau, or to `zh-Hant`.

Set `opencodeAgentPlus.supervisorBadgeLanguage` to `english` to show these words in English, or to `chinese` to show them in Traditional Chinese if your display language is Traditional Chinese and in Simplified Chinese otherwise. See [When a supervisor leads your conversation](supervisors.md#how-the-chat-shows-a-supervisors-message). The other words on the bar, such as `Plan` and `All rows done`, stay in English. The supervisor message badge supports only Simplified Chinese for Chinese text.

## Writing About a Row

Click the pen at the end of a row in the Work plan view to bring the plan's conversation to the front. OpenCode Agent Plus appends `About row N (title): `, with the row's number and title filled in, to any text in the message box. Finish the message and send it when you're ready. The pen needs Agent Plus 1.8.0 or later.

## How the Model Keeps the Plan

With work plans on, the model can change your plan with `add_row` and `set_row`. It can also use `set_summary` and `set_status` while the conversation brief is on. Both `add_row` and `set_row` accept `awaits`, which names the conversation or row a waiting row is waiting for. You can see that name in the plan bar.

The first message in your conversation and the first message after each compaction carry the open rows with an explanation of the row states and how to change a row. If the rows have changed, the next message carries the open rows under a short heading without that explanation. Otherwise, a message carries one line with the counts and the plan file's path. During compaction, the request for a summary includes the plan. If rows are open, the first message after compaction asks the model to read the plan before continuing.

If the plan needs attention after a turn, the next request includes a short reminder. For example, a row may still be in progress, or the model may have asked you a question without recording it in the plan. For the cost of these additions, see [Token costs](token-costs.md).

OpenCode Agent Plus stores plans in `~/.opencode-agent-plus/plans/` on the machine where OpenCode runs. Deleting a conversation also removes its plan (see [Archiving and deleting](conversations-list.md#archiving-and-deleting)).

## Conversation Brief

On OpenCode 2, the model keeps a brief in your plan: a short summary of the conversation and its current status. The model sets these with `set_summary` and `set_status`. To read the brief, click the conversation's title in the Conversations view of [Agent Plus's Conversations panel](https://github.com/xnervwang/vscode-agent-plus/blob/main/docs/conversations-panel.md#see-where-a-conversation-stands). The brief opens in the Answer view.

The brief is on in All features, the default token mode. In Custom, turn on both `opencodeAgentPlus.workPlan` and `opencodeAgentPlus.conversationBrief`. After a turn that moved a plan row, the end-of-turn reminder asks the model to update the brief if it's out of date.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `opencodeAgentPlus.planBar` | On | Shows the conversation's work plan in a bar above the message box. |
| `opencodeAgentPlus.workPlan` | On | In Custom [token mode](token-costs.md), lets the model keep a work plan on OpenCode 2. User settings only. |
| `opencodeAgentPlus.conversationBrief` | On | In Custom token mode, with `opencodeAgentPlus.workPlan` on, lets the model keep a short summary and status of the conversation in its plan. User settings only. |

## Limits

- The work plan needs [OpenCode 2](opencode-versions.md) and Python 3.7 or later on the machine where OpenCode runs.

## See Also

- [Agent Plus: Work plan](https://github.com/xnervwang/vscode-agent-plus/blob/main/docs/work-plan.md): the Work plan view, rows and their states, questions in the plan and the Answer view, and what the plan bar shows
- [Token costs](token-costs.md) for what the plan adds to the model's context
- [When a supervisor leads your conversation](supervisors.md)

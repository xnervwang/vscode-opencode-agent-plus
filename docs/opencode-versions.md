# OpenCode 1 and OpenCode 2

You can chat with either version of OpenCode.

## What needs OpenCode 2

| Feature | Needs |
| --- | --- |
| [Work plan, plan bar](work-plan.md), [conversation brief](work-plan.md#conversation-brief) and [time-zone note](remote-ssh.md#your-time-zone) to the model | OpenCode 2 |
| [Renaming conversations](titles.md) | OpenCode 2 |
| [Rewind and Fork from here](rewind-and-fork.md) | OpenCode 2 |
| [Showing subagent progress](background-work.md#subagent-rows) and keeping subagents' own conversations out of conversation lists | OpenCode 2 |
| [Todo list](chat-page.md#todo-list) | OpenCode 2 |
| [Notices while OpenCode retries a request](chat-page.md#context-compaction-and-retries) after a provider error | OpenCode 2 |
| [Questions from the model as forms](permissions-and-questions.md#answering-a-question-from-the-model) | OpenCode 2.4.1 or later. In earlier versions, the tool the model uses to ask a question as a form is off. |
| [Messages between conversations](messages.md) and [acting as a supervisor](opencode-supervisor.md) | OpenCode 2 |
| [Skill search](token-costs.md#skill-search) | OpenCode 2 |

The chat page shows controls for slash commands, image paste, mode and effort only when the running version of OpenCode offers them.

With OpenCode 1, the Work plan view shows `Work plans need OpenCode 2` above the plan. Click that message to open the OpenCode path setting. The extension also tells you once per workspace, for each OpenCode 1 version it finds, that the work plan needs OpenCode 2.

The chat tab's menu on OpenCode 1 has Fork Conversation, which copies the whole conversation, and no Rename Conversation. In conversation lists, subagent sessions appear as ordinary conversations.

## Configuration files

The format you use for `~/.config/opencode/opencode.json` depends on your OpenCode version. See [Through OpenCode's own configuration](providers.md#through-opencodes-own-configuration) for both formats. The extension [turns off OpenCode's automatic updates](install-opencode.md#updating-opencode), so OpenCode 1 won't update itself to version 2 in the background.

## See also

- [Installing and updating OpenCode](install-opencode.md)

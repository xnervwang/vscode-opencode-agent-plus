# OpenCode 1 and OpenCode 2

You can use OpenCode 1 or OpenCode 2 to chat. Check which features need OpenCode 2 and what to expect when you use OpenCode 1.

## What Needs OpenCode 2

You can chat with OpenCode 1, but these features require OpenCode 2:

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

The chat page shows controls for slash commands, image paste, mode and effort only when the running version of OpenCode offers them.

With OpenCode 1, the Work plan view shows `Work plans need OpenCode 2` above the plan. Click it to open the OpenCode path setting. The extension notifies you once per workspace for each OpenCode 1 version it finds.

The chat tab's menu offers Fork Conversation but omits Rename Conversation. Forking copies the whole conversation. Subagent conversations appear as ordinary conversations.

OpenCode 1 records a conversation's model only when you send a message with that model. See [What each conversation remembers](models.md#what-each-conversation-remembers).

## Configuration Files

The format you use for `~/.config/opencode/opencode.json` depends on whether you run OpenCode 1 or OpenCode 2. See [Through OpenCode's own configuration](providers.md#through-opencodes-own-configuration) for both formats. OpenCode Agent Plus turns off OpenCode's automatic updates so OpenCode 1 does not update itself to OpenCode 2 in the background. See [Updating OpenCode](install-opencode.md#updating-opencode).

## See Also

- [Installing and updating OpenCode](install-opencode.md)

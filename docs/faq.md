# FAQ

Find answers to common questions about OpenCode Agent Plus and follow the link in each answer to the handbook chapter that explains it.

### Do I need OpenCode 2?

You can chat with OpenCode 1. You need OpenCode 2 for the work plan, renaming conversations, rewind, subagent progress, the todo list and messages between conversations. Question forms need OpenCode 2.4.1 or later. See [OpenCode 1 and OpenCode 2](opencode-versions.md).

### Do I need Agent Plus?

Yes. VS Code installs Agent Plus with OpenCode Agent Plus. Agent Plus provides the Work plan view and the Conversations list, where you start and find conversations; OpenCode Agent Plus has no list of its own. See [Getting started](getting-started.md).

### Why does the chat tab say OpenCode was not found?

Install OpenCode with npm or click Download OpenCode. If you set `opencodeAgentPlus.opencode.path`, check that it points to an executable file. After installing OpenCode yourself, reload the window; after using Download OpenCode, close the chat tab that showed the message and reopen the conversation. See [Installing and updating OpenCode](install-opencode.md).

### Why does the model list show Bedrock models I cannot use?

When OpenCode 2 considers Bedrock connected, for example because you set `AWS_PROFILE`, it lists the whole Bedrock catalog, including models your account or Region cannot call. If you send a message to one of those models, you see Bedrock's error. `OpenCode Agent Plus: Test OpenCode Connection` reports the same error. See [Connecting a model provider](providers.md#amazon-bedrock).

### Where do my credentials go over Remote-SSH?

Your OpenCode configuration, AWS profiles and provider sign-ins are on the remote machine, where the extension and OpenCode run. If you use `OpenCode Agent Plus: Set Amazon Bedrock API Key`, the key stays in VS Code's secret storage on your own computer, and the extension passes it to OpenCode. See [Remote-SSH](remote-ssh.md).

### Why did my queued messages disappear?

If you click Stop, press Esc or close the conversation's last tab, you drop the messages queued behind the current turn. If you close or reload the window, the messages stay queued and are sent if the conversation reopens within 10 minutes. See [Writing a message](message-box.md#sending-queuing-and-stopping).

### Why did the conversation go back to another model after I reloaded the window?

OpenCode 1 records your model choice only when you send a message with it, so reloading the window discards a choice you haven't used yet. OpenCode 2 keeps your choice even if you haven't sent a message. See [Models, modes and effort](models.md#what-each-conversation-remembers).

### Can I use OpenCode's terminal interface on the same conversation?

Yes, but close the conversation in the terminal interface before opening it in VS Code. While it's open in the terminal interface, the Conversations list shows it as open elsewhere. You can lose turns if two programs write to the same conversation. See [OpenCode in the Conversations list](conversations-list.md#what-a-row-shows).

### How do I keep the model from renaming my conversation?

Rename the conversation from its tab or the Conversations list. Once you set the title, the model renames the conversation only if you've asked it to do so in the last 30 minutes. See [Conversation titles](titles.md).

### Does Interface features keep everything out of the model's context?

No. Interface features turns off the work plan, the brief, the time-zone note and the image note. The model still receives the `set_title` tool, the message tools, a supervisor's tools and guide, and the note on a message from another conversation. See [Token costs](token-costs.md).

### Why is there no work plan?

You need OpenCode 2, Python 3.7 or later on the machine where OpenCode runs, and a token mode with work plans on. In Agent Plus's Work plan view, the message above the plan tells you which requirement is missing. See [Work plan and plan bar](work-plan.md).

### Why are the Stop buttons in the Agent map greyed out?

A subagent's Stop button is always greyed out because OpenCode cannot stop one subagent on its own. To stop the subagent, stop the turn. Stopping detached commands and `opencode run` requires `/proc`, so on macOS and Windows all Stop buttons in the Agent map are greyed out. See [Subagents and background work](background-work.md#stopping-background-work).

### Where are my conversations stored?

OpenCode stores your conversations in its own database, so you can also use them in OpenCode's terminal interface. OpenCode Agent Plus keeps the work plans, images the model saved and its own records in `~/.opencode-agent-plus/`. See [Uninstall](uninstall.md).

### Why does a reopened conversation not show the effort or my answered permission requests?

When you reopen a conversation, you see the history OpenCode replays. That history omits the effort and the permission requests you've answered. See [Known limits](known-limits.md#what-a-reopened-conversation-does-not-show).

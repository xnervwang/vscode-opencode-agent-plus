# FAQ

### Do I need OpenCode 2?

You can chat with OpenCode 1. To rename or rewind a conversation or send messages between conversations, you need [OpenCode 2](opencode-versions.md). The work plan, subagent progress and the todo list also need OpenCode 2. Forms for the model's questions need OpenCode 2.4.1 or later.

### Do I need Agent Plus?

Yes. VS Code [installs Agent Plus](getting-started.md) with OpenCode Agent Plus. Agent Plus provides the Work plan view and the Conversations list, where you start and find conversations; OpenCode Agent Plus has no list of its own.

### Why does the chat tab say OpenCode was not found?

[Install OpenCode](install-opencode.md) with `npm install -g @opencode/cli` or click `Download OpenCode`. If you set `opencodeAgentPlus.opencode.path`, check that it points to an executable file. Reload the window if you installed OpenCode yourself. If you used `Download OpenCode`, close the chat tab that showed the message and reopen the conversation.

### Why does the model list show Bedrock models I cannot use?

When OpenCode 2 considers [Bedrock](providers.md#amazon-bedrock) connected, for example because you set `AWS_PROFILE`, it lists the whole Bedrock catalog, including models your account or Region cannot call. If you send a message to one of those models, you see Bedrock's error. `OpenCode Agent Plus: Test OpenCode Connection` reports the same error.

### Where do my credentials go over Remote-SSH?

Your OpenCode configuration, AWS profiles and provider sign-ins are on [the remote machine](remote-ssh.md), where the extension and OpenCode run. If you use `OpenCode Agent Plus: Set Amazon Bedrock API Key`, the key stays in VS Code's secret storage on your own computer, and the extension passes it to OpenCode.

### Why did my queued messages disappear?

If you click `Stop`, press `Esc` or close the conversation's last tab, you drop the [messages queued behind the current turn](message-box.md#sending-queuing-and-stopping). If you close or reload the window, the messages stay queued for 10 minutes and are sent when the conversation reopens.

### Can I use OpenCode's terminal interface on the same conversation?

Yes, but close the conversation in the terminal interface before opening it in VS Code. While it's open in the terminal interface, the [Conversations list](conversations-list.md#what-a-row-shows) shows it as open elsewhere. You can lose turns if two programs write to the same conversation.

### How do I keep the model from renaming my conversation?

[Rename the conversation](titles.md) from its tab or the Conversations list. Once you set the title, the model renames the conversation only if you've asked it to do so in the last 30 minutes.

### Does choosing Interface features keep everything out of the model's context?

From your next message on, yes. When you select [Interface features](token-costs.md), OpenCode Agent Plus offers no tools to the model and adds nothing to messages. Earlier messages still include any text the plugin already added.

### Why is there no work plan?

You need OpenCode 2, Python 3.7 or later on the machine where OpenCode runs, and a token mode with work plans on. In Agent Plus's [Work plan view](work-plan.md), the message above the plan tells you which requirement is missing.

### Why are the Stop buttons in the Agent map greyed out?

A subagent's `Stop` button is always greyed out because OpenCode cannot stop one subagent on its own. To stop the subagent, stop the conversation's turn. [Stopping detached commands and `opencode run`](background-work.md#stopping-background-work) requires `/proc`, so on macOS and Windows all `Stop` buttons in the Agent map are greyed out.

### Where are my conversations stored?

OpenCode stores your conversations in its own database, so you can also use them in OpenCode's terminal interface. OpenCode Agent Plus keeps the work plans, images the model saved and its own records in `~/.opencode-agent-plus/`, which [stays when you uninstall OpenCode Agent Plus](uninstall.md).

### Why doesn't a reopened conversation show the effort setting or the permission requests I answered?

When you reopen a conversation, you see only [the history OpenCode replays](known-limits.md#what-a-reopened-conversation-does-not-show).

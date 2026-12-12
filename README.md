# OpenCode Agent Plus

OpenCode Agent Plus is a VS Code extension that starts OpenCode, an open-source coding agent, and opens your conversations in editor tabs with a chat page modelled on Anthropic's Claude Code extension and Claude Code Plus. You can use any provider OpenCode connects to (with AWS profile, Region and API key settings for Amazon Bedrock), and the companion extension Agent Plus lists your conversations and the work plans the model keeps for open tasks alongside conversations and plans from Claude Code Plus and Codex Plus.

![A conversation in an OpenCode Agent Plus chat tab, with Agent Plus's Conversations list beside it](images/shots/overview.png)

## Install

Install OpenCode Agent Plus from the [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=xnervwang.opencode-agent-plus) or [Open VSX](https://open-vsx.org/extension/xnervwang/opencode-agent-plus), or run `code --install-extension xnervwang.opencode-agent-plus`. VS Code installs Agent Plus with it.

- You need VS Code 1.96 or later and OpenCode on the machine where the extension runs. To use all features, you need OpenCode 2.4.1 or later. If the extension cannot find OpenCode, it offers to download OpenCode 2.4.1.
- For the work plan, you also need Python 3.7 or later on the machine where OpenCode runs.
- First connect a model provider. Then open Agent Plus's Conversations list from the activity bar and start an OpenCode Agent Plus conversation from its New bar. See [Getting started](docs/getting-started.md).

## Handbook

- [Getting started](docs/getting-started.md): what you need, installing, connecting a provider and your first conversation
- [Installing and updating OpenCode](docs/install-opencode.md): how the extension finds, downloads and starts OpenCode, and its logs
- [OpenCode 1 and OpenCode 2](docs/opencode-versions.md): which features need OpenCode 2
- [Connecting a model provider](docs/providers.md): Amazon Bedrock settings, OpenCode's sign-in and the connection test
- [Remote-SSH](docs/remote-ssh.md): what runs on the remote machine, where credentials go and your time zone
- [The conversation page](docs/chat-page.md): replies, tool rows, edits, the todo list, reply figures and context
- [Writing a message](docs/message-box.md): commands, files and selections, images, queuing and stopping
- [Permission requests and questions](docs/permissions-and-questions.md): answering requests and the model's questions, and the permission rules
- [Models, modes and effort](docs/models.md): the model list, Bedrock geographies, modes and what each conversation remembers
- [Chat tabs and windows](docs/tabs.md): tab marks, closing and reloading, and one window per conversation
- [OpenCode in the Conversations list](docs/conversations-list.md): which OpenCode conversations are listed and what their rows show
- [Getting around a long conversation](docs/long-conversations.md): the outline, hiding subagents, Focus view, pinned and folded messages
- [Links and images in replies](docs/links-and-images.md): links to conversations and files, and images in replies
- [Subagents and background work](docs/background-work.md): the background pill, the Agent map, stopping work and subagent rows
- [Rewind and fork](docs/rewind-and-fork.md): going back to an earlier message and copying a conversation
- [Conversation titles](docs/titles.md): renaming, and when the model or a supervisor may rename
- [Work plan and plan bar](docs/work-plan.md): the plugin, Python, the plan bar and the conversation brief
- [Messages between conversations](docs/messages.md): how an OpenCode conversation sends and receives messages
- [When a supervisor leads your conversation](docs/supervisors.md): what a lead can do here and how its messages and notices show
- [An OpenCode conversation as supervisor](docs/opencode-supervisor.md): what a supervising OpenCode conversation needs, gets and can do
- [Settings and commands](docs/settings.md): every setting and command, with the chapter that explains it
- [Token costs](docs/token-costs.md): what each feature adds to the agent's context
- [Known limits](docs/known-limits.md): limits that cross features: OpenCode versions, operating systems, reopened conversations
- [Uninstall](docs/uninstall.md): what to do first, and what stays on disk and in OpenCode
- [FAQ](docs/faq.md): common questions, each answered with a link

## Contributing

You can report bugs and suggest ideas in [GitHub issues](https://github.com/xnervwang/vscode-opencode-agent-plus/issues) and follow [CONTRIBUTING.md](CONTRIBUTING.md) to retake the screenshots.

## License

OpenCode Agent Plus is licensed under the BSD 3-Clause license. Its icons include the OpenCode mark under OpenCode's MIT license; see [ThirdPartyNotices.txt](ThirdPartyNotices.txt).

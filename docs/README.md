# OpenCode Agent Plus handbook

With OpenCode Agent Plus, you can run OpenCode conversations in VS Code editor tabs. This page lists every chapter of the extension's handbook and links to chapters on shared features in the Agent Plus and Claude Code Plus handbooks.

## Start here

- [Getting started](getting-started.md): checking what you need, installing, connecting a provider and starting a conversation

## Features

- [Installing and updating OpenCode](install-opencode.md): how the extension finds, downloads and starts OpenCode, and where the logs are
- [OpenCode 1 and OpenCode 2](opencode-versions.md): which features need OpenCode 2
- [Connecting a model provider](providers.md): Amazon Bedrock settings, OpenCode's sign-in and the connection test
- [Remote-SSH](remote-ssh.md): what runs on the remote machine, where credentials go and when the model is told your time zone
- [The conversation page](chat-page.md): replies, tool rows, edits, the todo list, reply figures and context
- [Writing a message](message-box.md): commands, files and selections, images, queuing and stopping
- [Permission requests and questions](permissions-and-questions.md): answering requests and questions, reviewing an edit in the diff view, and the default permission rules
- [Models, modes and effort](models.md): the model list, Bedrock geographies, modes and what each conversation remembers
- [Chat tabs and windows](tabs.md): tab marks, closing and reloading, and one window per conversation
- [OpenCode in the Conversations list](conversations-list.md): which OpenCode conversations are listed and what their rows show
- [Getting around a long conversation](long-conversations.md): the outline, hiding subagents, Focus view, pinned and folded messages
- [Links and images in replies](links-and-images.md): conversation and file links, and the images a reply can display
- [Subagents and background work](background-work.md): the background pill, the Agent map, stopping work and subagent rows
- [Rewind and fork](rewind-and-fork.md): going back to an earlier message and copying a conversation
- [Conversation titles](titles.md): renaming a conversation yourself, by the model or by a supervisor, and where titles are recorded
- [Work plan and plan bar](work-plan.md): the work plan plugin, Python, the plan bar and the conversation brief
- [Messages between conversations](messages.md): sending, receiving and how the chat shows a message
- [When a supervisor leads your conversation](supervisors.md): what a lead can do here, including changing the model at your request, and how its messages and notices show
- [An OpenCode conversation as supervisor](opencode-supervisor.md): what it needs, its tools, seeing and changing a conversation's model, and its crown

## Reference

- [Settings and commands](settings.md): every setting and command, with the chapter that explains it
- [Token costs](token-costs.md): what each feature adds to the agent's context
- [Known limits](known-limits.md): limits that cross features: OpenCode versions, operating systems, reopened conversations
- [Uninstall](uninstall.md): what to do first, and what stays on disk and in OpenCode
- [FAQ](faq.md): common questions, each answered with a link

## Shared with Agent Plus and Claude Code Plus

- [Agent Plus: Work plan](https://github.com/xnervwang/vscode-agent-plus/blob/main/docs/work-plan.md): the plan of the conversation in front, its rows and states, and how the agent keeps it
- [Agent Plus: Conversations](https://github.com/xnervwang/vscode-agent-plus/blob/main/docs/conversations.md): any agent's conversations in one list
- [Agent Plus: Conversations panel](https://github.com/xnervwang/vscode-agent-plus/blob/main/docs/conversations-panel.md): the questions your plans ask, the Answer view, and a conversation's brief
- [Agent Plus: Notifications](https://github.com/xnervwang/vscode-agent-plus/blob/main/docs/notifications.md): status bar counts and notices
- [Agent Plus: Messages](https://github.com/xnervwang/vscode-agent-plus/blob/main/docs/messages.md): how one conversation messages another, and the limit on messages in a row
- [Agent Plus: Token mode](https://github.com/xnervwang/vscode-agent-plus/blob/main/docs/token-costs.md): the one setting that chooses which features add text to the model's context
- [Agent Plus: Skill search](https://github.com/xnervwang/vscode-agent-plus/blob/main/docs/skill-search.md): the command the agent runs to find a skill, and `agentPlus.skillSearch`
- [Claude Code Plus: Supervisor](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor.md): a conversation that manages others for you

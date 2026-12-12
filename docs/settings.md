# Settings and Commands

For each OpenCode Agent Plus setting and command, you can find the chapter that explains it. To find the settings, open the VS Code Settings editor and look under OpenCode Agent Plus. To find the commands, type `OpenCode Agent Plus:` in the Command Palette.

## Settings

| Setting | Default | Explained in |
| --- | --- | --- |
| `opencodeAgentPlus.model` | Empty | [Models, modes and effort](models.md#the-model-for-new-conversations) |
| `opencodeAgentPlus.openCodeModels` | `auto` | [Models, modes and effort](models.md#opencodes-free-models) |
| `opencodeAgentPlus.autosave` | On | [Writing a message](message-box.md#settings) |
| `opencodeAgentPlus.attachOpenFile` | On | [Writing a message](message-box.md#files-and-selections-from-the-editor) |
| `opencodeAgentPlus.attachSelection` | On | [Writing a message](message-box.md#files-and-selections-from-the-editor) |
| `opencodeAgentPlus.useCtrlEnterToSend` | Off | [Writing a message](message-box.md#sending-queuing-and-stopping) |
| `opencodeAgentPlus.showFixActions` | On | [Writing a message](message-box.md#files-and-selections-from-the-editor) |
| `opencodeAgentPlus.opencode.path` | Empty | [Installing and updating OpenCode](install-opencode.md#how-opencode-agent-plus-finds-opencode) |
| `opencodeAgentPlus.opencode.askPermissions` | On | [Permission requests and questions](permissions-and-questions.md#the-default-permission-rules) |
| `opencodeAgentPlus.opencode.environment` | Empty | [Connecting a model provider](providers.md#environment-variables-for-opencode) |
| `opencodeAgentPlus.todoList` | On | [The conversation page](chat-page.md#todo-list) |
| `opencodeAgentPlus.bedrock.profile` | Empty | [Connecting a model provider](providers.md#through-opencode-agent-plus-settings) |
| `opencodeAgentPlus.bedrock.region` | Empty | [Connecting a model provider](providers.md#through-opencode-agent-plus-settings) |
| `opencodeAgentPlus.workPlan` | On | [Work plan and plan bar](work-plan.md#settings), [Token costs](token-costs.md) |
| `opencodeAgentPlus.planBar` | On | [Work plan and plan bar](work-plan.md#the-plan-bar) |
| `opencodeAgentPlus.conversationLinks` | On | [Links and images in replies](links-and-images.md#links-to-other-conversations) |
| `opencodeAgentPlus.supervisorBadgeLanguage` | `auto` | [When a supervisor leads your conversation](supervisors.md#how-the-chat-shows-a-supervisors-message) |
| `opencodeAgentPlus.foldedMessageLines` | 8 | [Getting around a long conversation](long-conversations.md#long-messages) |
| `opencodeAgentPlus.focusView` | Off | [Getting around a long conversation](long-conversations.md#focus-view) |
| `opencodeAgentPlus.loadRestoredTabs` | Off | [Chat tabs and windows](tabs.md#settings) |
| `opencodeAgentPlus.pinPrompt` | On | [Getting around a long conversation](long-conversations.md#pinned-message) |
| `opencodeAgentPlus.conversationBrief` | On | [Work plan and plan bar](work-plan.md#conversation-brief), [Token costs](token-costs.md) |
| `opencodeAgentPlus.tellOpenCodeYourTimeZone` | On | [Remote-SSH](remote-ssh.md#your-time-zone), [Token costs](token-costs.md) |
| `agentPlus.skillSearch` (an Agent Plus setting) | `auto` | [Token costs](token-costs.md#skill-search), [Agent Plus: Skill search](https://github.com/xnervwang/vscode-agent-plus/blob/main/docs/skill-search.md) |

Some of these settings restart OpenCode when you change them; [Installing and updating OpenCode](install-opencode.md#settings-that-restart-opencode) lists them.

## Commands

| Command | Where you find it | Explained in |
| --- | --- | --- |
| `OpenCode Agent Plus: New Conversation` | Command Palette; Cmd+Shift+Esc (Windows or Super key with Shift+Esc) in a chat tab; the OpenCode Agent Plus icon in an editor's title bar | [Getting started](getting-started.md#your-first-conversation) |
| `OpenCode Agent Plus: Open Conversation` | Not in the Command Palette; Agent Plus runs it when you click a conversation | [OpenCode in the Conversations list](conversations-list.md#opening-a-conversation) |
| `OpenCode Agent Plus: Rename Conversation` | The chat tab's context menu and the editor title's `...` menu (OpenCode 2) | [Conversation titles](titles.md#renaming-a-conversation) |
| `OpenCode Agent Plus: Fork Conversation` | Command Palette with a chat tab active; the chat tab's context menu, the editor title's `...` menu and the chat page's context menu | [Rewind and fork](rewind-and-fork.md#forking) |
| `OpenCode Agent Plus: Choose Model for New Conversations` | Command Palette | [Models, modes and effort](models.md#the-model-for-new-conversations) |
| `OpenCode Agent Plus: Test OpenCode Connection` | Command Palette | [Connecting a model provider](providers.md#checking-the-connection) |
| `OpenCode Agent Plus: Download OpenCode 2.4.1` | Command Palette; the notification and the Conversations list note when OpenCode is not found | [Installing and updating OpenCode](install-opencode.md#downloading-opencode) |
| `OpenCode Agent Plus: Set Amazon Bedrock API Key` | Command Palette | [Connecting a model provider](providers.md#through-opencode-agent-plus-settings) |
| `OpenCode Agent Plus: Clear Amazon Bedrock API Key` | Command Palette | [Connecting a model provider](providers.md#through-opencode-agent-plus-settings) |
| `OpenCode Agent Plus: Download Python for Work Plans` | Command Palette (Windows) | [Work plan and plan bar](work-plan.md#python-for-the-work-plan) |
| `OpenCode Agent Plus: Look for Python Again for Work Plans` | Command Palette | [Work plan and plan bar](work-plan.md#python-for-the-work-plan) |
| `OpenCode Agent Plus: Show MCP Servers` | Command Palette | [Installing and updating OpenCode](install-opencode.md#mcp-servers) |
| `OpenCode Agent Plus: Show Logs` | Command Palette; the Show Logs button in the Conversations list note | [Installing and updating OpenCode](install-opencode.md#logs) |
| `OpenCode Agent Plus: Toggle Focus View` | Command Palette with a chat tab active; Ctrl+Alt+F in a chat tab | [Getting around a long conversation](long-conversations.md#focus-view) |
| `OpenCode Agent Plus: Connect a Model Provider` | Command Palette; Connect a provider… in a chat tab's model list | [Connecting a model provider](providers.md#connect-a-provider-from-the-chat-tab) |
| `OpenCode Agent Plus: Focus the Message Box` | Command Palette; Cmd+Esc (Windows key with Esc, Super+Esc on Linux) in an editor | [Writing a message](message-box.md#moving-between-the-editor-and-the-chat-tab) |
| `OpenCode Agent Plus: Back to the Editor` | Not in the Command Palette; Cmd+Esc (Windows key with Esc, Super+Esc on Linux) in a chat tab | [Writing a message](message-box.md#moving-between-the-editor-and-the-chat-tab) |
| `OpenCode Agent Plus: Insert @-Mention Reference` | Command Palette with an editor open; Alt+K in an editor | [Writing a message](message-box.md#files-and-selections-from-the-editor) |
| `OpenCode Agent Plus: Add to Conversation` | The editor's context menu and the Explorer's context menu | [Writing a message](message-box.md#files-and-selections-from-the-editor) |
| `Fix with OpenCode Agent Plus` | The editor's quick fixes on an error or warning | [Writing a message](message-box.md#files-and-selections-from-the-editor) |
| `OpenCode Agent Plus: Allow Once` | The title bar of the diff a permission request opens | [Permission requests and questions](permissions-and-questions.md#reviewing-an-edit-in-the-diff-view) |
| `OpenCode Agent Plus: Allow in This Project` | The title bar of the diff a permission request opens | [Permission requests and questions](permissions-and-questions.md#reviewing-an-edit-in-the-diff-view) |
| `OpenCode Agent Plus: Deny` | The title bar of the diff a permission request opens | [Permission requests and questions](permissions-and-questions.md#reviewing-an-edit-in-the-diff-view) |

# Getting Started

Install OpenCode Agent Plus, connect a model provider and start your first conversation in VS Code.

![The New bar at the top of Agent Plus's Conversations list](../images/shots/new-bar.png)

## What You Need

- VS Code 1.96 or later on macOS, Linux or Windows.
- OpenCode on the machine where the extension runs: OpenCode 2.4.1 or later for every feature, or OpenCode 1 for chatting. If OpenCode Agent Plus cannot find OpenCode, it offers to download OpenCode 2.4.1. See [Installing and updating OpenCode](install-opencode.md).
- Python 3.7 or later for the work plan. On Windows, the extension offers to download Python. See [Python for the work plan](work-plan.md#python-for-the-work-plan).
- An account with a model provider OpenCode can use, such as Amazon Bedrock.

If you use a [Remote-SSH](remote-ssh.md) window, install OpenCode, and Python for the work plan, on the remote machine.

## Install

To install from the [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=xnervwang.opencode-agent-plus) or [Open VSX](https://open-vsx.org/extension/xnervwang/opencode-agent-plus), search for OpenCode Agent Plus in the Extensions view and click Install. You can also run `code --install-extension xnervwang.opencode-agent-plus`.

VS Code installs the companion extension Agent Plus (`xnervwang.agent-plus`) with OpenCode Agent Plus. You'll find the Conversations list and the Work plan view in Agent Plus. OpenCode Agent Plus has no separate list.

Then install OpenCode or let OpenCode Agent Plus download it. See [Installing and updating OpenCode](install-opencode.md).

## Connect a Model Provider

OpenCode Agent Plus uses the model providers you set up in OpenCode. Until you connect a provider, the model list shows [OpenCode's free models](models.md#opencodes-free-models), which run on opencode.ai and need no sign-in.

For [Amazon Bedrock](providers.md#amazon-bedrock), set your AWS profile and Region in the extension's settings or store a Bedrock API key with `OpenCode Agent Plus: Set Amazon Bedrock API Key`. For any provider, you can choose Connect a provider… in a chat tab's model list to run OpenCode's sign-in. See [Connect a provider from the chat tab](providers.md#connect-a-provider-from-the-chat-tab).

Run `OpenCode Agent Plus: Test OpenCode Connection` from the Command Palette to check your setup. See [Checking the connection](providers.md#checking-the-connection).

## Your First Conversation

Open Agent Plus's Conversations list from its Conversations icon in the activity bar. In the New bar at the top of the list, click the agent logo on the left, choose OpenCode Agent Plus from the menu, then click New in tab. You can also use the OpenCode Agent Plus icon in any editor's title bar, or `OpenCode Agent Plus: New Conversation` in the Command Palette. Your conversation opens in an editor tab and starts in the window's first workspace folder. If no folder is open, it starts in your home folder.

Send your first message. If you haven't set a model for new conversations, OpenCode Agent Plus asks you to pick one and saves your choice for later conversations. To change the default, run `OpenCode Agent Plus: Choose Model for New Conversations`.

Your conversation's tab has the OpenCode mark as its icon. A green dot means OpenCode is working; a red dot means it's waiting for you. See [Chat tabs and windows](tabs.md). The conversation also has a row in Agent Plus's Conversations list. See [OpenCode in the Conversations list](conversations-list.md).

On OpenCode 2, a plan bar above the message box shows the conversation's work plan once the model starts one. See [Work plan and plan bar](work-plan.md).

## Restricted Mode

In Restricted Mode, OpenCode Agent Plus does not start OpenCode, open conversations or add rows to Agent Plus's Conversations list.

If you run one of its commands or open a chat tab, you see "OpenCode Agent Plus does nothing in Restricted Mode. It starts when you trust this workspace." Use the Manage Workspace Trust button to trust the workspace. The extension starts without a reload.

## See Also

- [Installing and updating OpenCode](install-opencode.md)
- [Connecting a model provider](providers.md)
- [The conversation page](chat-page.md)
- [Remote-SSH](remote-ssh.md)

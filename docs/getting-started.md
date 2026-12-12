# Getting started

To start your first OpenCode conversation in VS Code, install OpenCode Agent Plus and connect a model provider.

![The New bar at the top of Agent Plus's Conversations list](../images/shots/new-bar.png)

## What you need

- VS Code 1.96 or later on macOS, Linux or Windows.
- OpenCode on the machine where the extension runs: version 2.4.1 or later for every feature, or version 1 for chatting.
- Python 3.7 or later for the [work plan](work-plan.md#python-for-the-work-plan). On Windows, the extension offers to download it.
- An account with a model provider OpenCode can use, such as Amazon Bedrock.

If you use a [Remote-SSH](remote-ssh.md) window, install OpenCode, and Python for the work plan, on the remote machine.

## Install

To install from the [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=xnervwang.opencode-agent-plus) or [Open VSX](https://open-vsx.org/extension/xnervwang/opencode-agent-plus), search for OpenCode Agent Plus in the Extensions view and click Install. The command `code --install-extension xnervwang.opencode-agent-plus` does the same.

VS Code installs the companion extension Agent Plus (`xnervwang.agent-plus`) with OpenCode Agent Plus. The Conversations list and the Work plan view are part of Agent Plus; OpenCode Agent Plus has no list of its own.

Then [install OpenCode](install-opencode.md) or let OpenCode Agent Plus download it.

## Connect a model provider

OpenCode Agent Plus uses the model providers you set up in OpenCode. Until you connect a provider, the model list in a chat tab shows [OpenCode's free models](models.md#opencodes-free-models), which run on opencode.ai and need no sign-in.

For [Amazon Bedrock](providers.md#amazon-bedrock), set your AWS profile and Region in the extension's settings or store a Bedrock API key with `OpenCode Agent Plus: Set Amazon Bedrock API Key`. You can also connect any provider by choosing [Connect a provider…](providers.md#connect-a-provider-from-the-chat-tab) in a chat tab's model list, which runs OpenCode's sign-in.

Run `OpenCode Agent Plus: Test OpenCode Connection` from the Command Palette to [check your setup](providers.md#checking-the-connection).

## Your first conversation

Click Agent Plus's Conversations icon in the activity bar. In the New bar at the top of the Conversations list, click the agent logo on the left, choose OpenCode Agent Plus from the menu, then click New in tab. You can also use the OpenCode Agent Plus icon in any editor's title bar, or `OpenCode Agent Plus: New Conversation` in the Command Palette. Your conversation opens in an editor tab and starts in the window's first workspace folder, or in your home folder if no folder is open.

Send your first message. If you haven't set a model for new conversations, OpenCode Agent Plus asks you to pick one and saves it as the default. To change the default, run `OpenCode Agent Plus: Choose Model for New Conversations`.

Your conversation's tab shows the OpenCode mark. A green dot means OpenCode is working; a red dot means it's waiting for you. See [Chat tabs and windows](tabs.md). The conversation also has a row in [Agent Plus's Conversations list](conversations-list.md).

On OpenCode 2, once the model starts a work plan, a plan bar above the message box shows it. See [Work plan and plan bar](work-plan.md).

## Restricted Mode

In Restricted Mode, OpenCode Agent Plus does not start OpenCode, open conversations or add rows to Agent Plus's Conversations list.

If you run one of OpenCode Agent Plus's commands or open a chat tab, you see "OpenCode Agent Plus does nothing in Restricted Mode. It starts when you trust this workspace." Click Manage Workspace Trust, then trust the workspace. The extension starts without a reload.

## See also

- [Installing and updating OpenCode](install-opencode.md)
- [Connecting a model provider](providers.md)
- [The conversation page](chat-page.md)
- [Remote-SSH](remote-ssh.md)

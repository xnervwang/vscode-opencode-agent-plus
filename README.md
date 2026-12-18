# OpenCode Agent Plus

OpenCode Agent Plus (`xnervwang.opencode-agent-plus`) ran OpenCode, an open-source coding agent, in VS Code and opened its conversations in editor tabs. It is now part of Agent Tower (`xnervwang.agent-tower`), available on the [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=xnervwang.agent-tower) and [Open VSX](https://open-vsx.org/extension/xnervwang/agent-tower). This release has no features of its own. Updating to this release installs Agent Tower as a dependency.

On startup, OpenCode Agent Plus deletes the unused copy of its work plan plugin that earlier releases installed in `~/.opencode-agent-plus/opencode-plugin`. Agent Tower copies your OpenCode conversations' work plans to its own storage, along with the files those conversations saved and the copy of OpenCode that OpenCode Agent Plus downloaded, and OpenCode Agent Plus leaves the originals untouched. You can accept Agent Tower's prompt to uninstall OpenCode Agent Plus.

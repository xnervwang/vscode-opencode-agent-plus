# OpenCode Agent Plus

OpenCode Agent Plus (`xnervwang.opencode-agent-plus`) is now part of Agent Tower (`xnervwang.agent-tower`, [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=xnervwang.agent-tower), [Open VSX](https://open-vsx.org/extension/xnervwang/agent-tower)), which opens OpenCode conversations in chat tabs. OpenCode Agent Plus 1.23.0 depends on it, so VS Code installs both extensions together. This release has no chat tabs, commands or conversation list of its own.

At startup, OpenCode Agent Plus deletes the unused work plan plugin from `~/.opencode-agent-plus/opencode-plugin` (or the folder named by `OPENCODE_AGENT_PLUS_HOME`) and leaves everything else for Agent Tower. It shows no messages and logs what it did in the "OpenCode Agent Plus" output channel.

Agent Tower copies the work plans and saved files from OpenCode conversations, along with the copy of OpenCode that OpenCode Agent Plus downloaded. It leaves the original files in place and then offers to uninstall OpenCode Agent Plus.

Report problems in [Agent Tower issues](https://github.com/xnervwang/agent-tower/issues).

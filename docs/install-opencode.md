# Installing and Updating OpenCode

You can install or update OpenCode yourself, or let OpenCode Agent Plus download it. If OpenCode doesn't start, you can check where the extension looks for it and open the logs.

## Installing OpenCode

Use OpenCode 2.4.1 or later to get every feature. To install OpenCode 2, run `npm install -g @opencode/cli`. npm comes with [Node.js](https://nodejs.org/).

OpenCode 1 is enough for chatting. The work plan and several other features need OpenCode 2; see [OpenCode 1 and OpenCode 2](opencode-versions.md). To install OpenCode 1, run `npm install -g opencode-ai` or use `curl -fsSL https://opencode.ai/install | bash`. The installer installs only OpenCode 1. Both npm packages provide the `opencode` command.

If OpenCode Agent Plus cannot find OpenCode, it offers to download OpenCode 2.4.1. See [Downloading OpenCode](#downloading-opencode).

OpenCode Agent Plus was tested only with OpenCode 1.19.6 and 2.4.1.

## OpenCode Older Than 1.19.6

You can chat with OpenCode versions older than 1.19.6. They lack the `api` subcommand that OpenCode Agent Plus uses to read the conversation list and usage figures, so the extension does not start them for those reads.

At the top of the Conversations list, you'll see a Show Logs button and the note `OpenCode <version> is too old: OpenCode Agent Plus needs 1.19.6 or later. Update it with npm install -g opencode-ai@latest and reload the window.` When Account & usage has nothing else to show, its OpenCode row reads `Too old`.

After you update OpenCode, reload the VS Code window. Once the updated OpenCode lists your conversations, the extension reads the usage figures again.

## Downloading OpenCode

If OpenCode Agent Plus cannot find OpenCode, it offers once per window to download it from OpenCode's GitHub releases: `OpenCode was not found. Download OpenCode 2.4.1 from GitHub (<size> MB)? If you install OpenCode yourself, that one is used instead.` You won't see the offer if `opencodeAgentPlus.opencode.path` points to a file that isn't executable. You can also click Download OpenCode in the note at the top of the Conversations list or run `OpenCode Agent Plus: Download OpenCode 2.4.1`.

The download is 110 to 126 MB, depending on your platform. It's available for macOS, Linux and Windows on x64 or arm64. On other machines, the command tells you OpenCode 2.4.1 is not published for your platform. On Linux without glibc, you get the musl build. On x64, you get the baseline build, which runs on processors without AVX2.

A progress notification shows the percentage and has a Cancel button. Before unpacking the archive, the extension checks its size and SHA-256 against the known values. If either differs, it deletes the download. It unpacks a verified archive into `~/.opencode-agent-plus/opencode/2.4.1/` on the machine where the extension runs. When the download finishes, you'll see `OpenCode 2.4.1 is ready for new conversations.` If another copy comes first in the search order, the notification tells you why the downloaded copy isn't used. You don't need to reload the window.

## How OpenCode Agent Plus Finds OpenCode

If you set `opencodeAgentPlus.opencode.path` in your User or Remote settings, OpenCode Agent Plus uses that path. It must point to an executable file. Let any running turn finish before you change the setting, because changing it [restarts OpenCode](#settings-that-restart-opencode).

You can start `opencodeAgentPlus.opencode.path` with `~`; if you leave it empty, OpenCode Agent Plus looks for `opencode` in the folders below, in order. On Windows it looks for `opencode.exe` and `opencode.cmd`: whether you set the path or leave it empty, the extension reads npm's `.cmd` launcher and starts the `opencode.exe` it points to, skipping launchers that run no `opencode.exe`.

1. Each folder on `PATH`.
2. Installer folders on all platforms: `~/.opencode/bin`, `~/.local/bin`, `~/.bun/bin`, `~/.npm-global/bin`, `~/.volta/bin`, `~/.local/share/pnpm`.
3. Additional folders for your platform:
   - macOS and Linux: `/opt/homebrew/bin`, `/usr/local/bin`, `/usr/bin`.
   - Windows: `%APPDATA%\npm`, `%LOCALAPPDATA%\opencode\bin`.
4. The OpenCode it downloaded, in `~/.opencode-agent-plus/opencode/2.4.1/`.

A path in the setting that doesn't point to an executable file causes the extension to report an error without falling back to the downloaded copy. Correct the path or clear the setting.

When OpenCode Agent Plus shows installation instructions because it can't find OpenCode, follow them and reload the VS Code window as prompted. After a download from the notification or the command, you don't need to reload.

## When OpenCode Starts and Stops

The first time you open, start, fork or delete a conversation in a VS Code window, the window starts `opencode acp`. This is OpenCode's editor mode, which communicates with the extension over the Agent Client Protocol. All conversations in that window share the process.

Opening the Conversations list does not start `opencode acp`. The list reads from OpenCode's background service if it's running. Otherwise, the list uses short OpenCode commands that exit when the read finishes. See [How often the list reads OpenCode](conversations-list.md#how-often-the-list-reads-opencode).

The shared process stops 10 minutes after you close the window's last conversation, or when you close or reload the window. If OpenCode does not start a new conversation within 60 seconds, the chat tab shows `OpenCode did not start the conversation within 60 seconds. Try again.` If a turn keeps running for 10 seconds after you stop it, OpenCode Agent Plus restarts OpenCode. See [Sending, queuing and stopping](message-box.md#sending-queuing-and-stopping).

## Updating OpenCode

OpenCode Agent Plus turns off automatic updates for the OpenCode process it starts. Otherwise, OpenCode 1 could update itself in the background to OpenCode 2, which uses a different configuration format. To update OpenCode 2, run `npm install -g @opencode/cli@latest`; for OpenCode 1, run `npm install -g opencode-ai@latest`. Then reload the VS Code window. The downloaded copy stays at 2.4.1, so you'll need to install OpenCode yourself to use a later version.

## Settings That Restart OpenCode

**Let a running turn finish before you change the OpenCode path, permission rules, environment variables, todo list setting, Bedrock profile, Region or stored Bedrock API key, or switch `opencodeAgentPlus.openCodeModels` from `auto` or `show` to `hide` or from `hide` to `auto` or `show`.** Changing any of them restarts OpenCode, which ends a running turn with an error. The other settings take effect without a restart.

## MCP Servers

`OpenCode Agent Plus: Show MCP Servers` runs `opencode mcp list` and shows OpenCode's MCP (Model Context Protocol) servers in a VS Code output channel. To add an MCP server, run `opencode mcp add` or edit OpenCode's configuration file, `~/.config/opencode/opencode.json`.

## Logs

Run `OpenCode Agent Plus: Show Logs` to open the extension's log in the `OpenCode Agent Plus` channel of the Output panel. If the extension cannot find or read OpenCode, you can also click Show Logs in the note at the top of the Conversations list.

OpenCode keeps its own log file. Unless you set `OPENCODE_LOG_LEVEL` yourself, the short OpenCode commands that read the conversation list and usage figures use `WARN`. They log only warnings and errors, so routine refreshes don't add entries to OpenCode's log. `opencode acp` uses OpenCode's own log level.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `opencodeAgentPlus.opencode.path` | Empty | The path to the OpenCode executable. Empty: OpenCode Agent Plus searches for it. Set it in User or Remote settings, not Workspace settings. A change restarts OpenCode. |

## Limits

- The download is fixed at OpenCode 2.4.1 and available only for macOS, Linux and Windows on x64 or arm64. A chat tab that showed "OpenCode was not found" stays that way after the download; close it and open the conversation again.

## See Also

- [OpenCode 1 and OpenCode 2](opencode-versions.md)
- [Connecting a model provider](providers.md)
- [Remote-SSH](remote-ssh.md): install OpenCode on the remote machine

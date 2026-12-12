# Remote-SSH

In a Remote-SSH window, OpenCode Agent Plus and OpenCode run on the remote machine. Use this chapter to check what you need to install there and where to put your credentials.

## What Runs Where

OpenCode Agent Plus is a workspace extension: in a Remote-SSH window, VS Code installs and runs it on the remote machine. OpenCode runs there too, so **install OpenCode there, and Python for the work plan.**

Keep your OpenCode configuration and your AWS profile or provider credentials on the remote machine. If you store a Bedrock API key with `OpenCode Agent Plus: Set Amazon Bedrock API Key`, it stays in VS Code's secret storage on your own computer ([Through OpenCode Agent Plus settings](providers.md#through-opencode-agent-plus-settings)). The files you see in the `@` list and the image files shown in replies come from the remote machine.

## Your Time Zone

The chat page runs on your own computer and reports its time zone.

When the machines have different UTC offsets, OpenCode Agent Plus can send the model a note with your time zone. It sends the note once and repeats it after a compaction, when the date changes on either machine, when your UTC offset changes, or when the conversation's context has grown by 100k tokens since the last note. It sends no note while the UTC offsets match.

The note requires OpenCode 2 and Python on the machine where OpenCode runs. If that machine runs Windows, the extension does not send the note. Agent Plus's token mode controls whether the extension sends it; in Custom mode, use `opencodeAgentPlus.tellOpenCodeYourTimeZone`. See [Token costs](token-costs.md).

## When the Connection Drops

If you lose the connection, the old window's extension host (the process that runs extensions for that window) can keep running on the remote machine and hold its conversations open. VS Code stops that process five minutes after a new window connects to the same server. To continue a conversation the old window still holds, see [Closing, reloading and other windows](tabs.md#closing-reloading-and-other-windows).

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `opencodeAgentPlus.tellOpenCodeYourTimeZone` | On | In Custom [token mode](token-costs.md), tells the model your time zone when its UTC offset differs from that of the machine OpenCode runs on. |

## Limits

- A Bedrock API key you store with `OpenCode Agent Plus: Set Amazon Bedrock API Key` stays in VS Code's secret storage on your computer. OpenCode's configuration, AWS profiles and provider credentials must be on the remote machine.
- If a window loses its connection, it can hold its conversations until you take them over or VS Code stops its extension host. See [When the connection drops](#when-the-connection-drops).
- If the remote machine runs Windows, the extension does not send the time-zone note. See [Operating systems](known-limits.md#operating-systems).

## See Also

- [Installing and updating OpenCode](install-opencode.md)
- [Connecting a model provider](providers.md)

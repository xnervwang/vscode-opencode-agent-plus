# Remote-SSH

In a Remote-SSH window, OpenCode Agent Plus and OpenCode run on the remote machine.

## What Runs Where

VS Code installs OpenCode Agent Plus there because it's a workspace extension, which runs where the workspace is. **Install OpenCode on the remote machine. If you use the [work plan](work-plan.md), install Python there too.**

Keep your OpenCode configuration and your AWS profile or provider credentials there as well. If you store a Bedrock API key with `OpenCode Agent Plus: Set Amazon Bedrock API Key`, it stays in VS Code's secret storage on your own computer ([Through OpenCode Agent Plus settings](providers.md#through-opencode-agent-plus-settings)). The files you see in the list you get by typing `@` and the image files shown in replies come from the remote machine.

## Your Time Zone

The chat page runs on your own computer and reports its time zone.

When the machines have different UTC offsets, OpenCode Agent Plus can send the model a note with your time zone. It sends the note once and repeats it when:

- the conversation is compacted,
- the date changes on either machine,
- your UTC offset changes, or
- the conversation's context has grown by 100k tokens since the last note.

The note requires OpenCode 2 and Python on the machine where OpenCode runs, and is not sent when that machine runs Windows. Agent Plus's token mode controls whether the extension sends it; in Custom mode, use `opencodeAgentPlus.tellOpenCodeYourTimeZone`. See [Token costs](token-costs.md).

## When the Connection Drops

If you lose the connection, the old window's extension host (the process that runs extensions for that window) can keep running on the remote machine and hold its conversations open. VS Code stops that process five minutes after a new window connects to the same server. To continue a conversation the old window still holds, see [Closing, reloading and other windows](tabs.md#closing-reloading-and-other-windows).

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `opencodeAgentPlus.tellOpenCodeYourTimeZone` | On | In Custom [token mode](token-costs.md), tells the model your time zone when its UTC offset differs from that of the machine OpenCode runs on. |

## Limits

- A Bedrock API key you store through the extension stays in VS Code's secret storage on your computer. OpenCode's configuration, AWS profiles and provider credentials must be on the remote machine.
- If a window loses its connection, it can hold its conversations until you take them over or VS Code stops its extension host. See [When the connection drops](#when-the-connection-drops).
- If the remote machine runs Windows, the extension does not send the time-zone note. See [Operating systems](known-limits.md#operating-systems).

## See Also

- [Installing and updating OpenCode](install-opencode.md)
- [Connecting a model provider](providers.md)

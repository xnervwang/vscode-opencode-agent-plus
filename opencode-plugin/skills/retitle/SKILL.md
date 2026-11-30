---
name: retitle
description: Load when the user asks to rename this conversation or its title no longer describes the work.
version: 1.0.0
tags: [conversation, title, agent-plus]
---
<!-- Source: vscode-agent-plus shared/plugin/skills/retitle/SKILL.md; sync-shared.js copies it, so edit it there. -->

# Rename this conversation

The title appears in the editor tab and in the Agent Plus conversation list. You can rename only the conversation you are in.

## When to rename

If a supervisor manages this conversation, the supervisor looks after its title. Rename it yourself only if the user asks in this turn.

Otherwise, rename only for one of these reasons:

- The user asks for a rename in this turn.
- The title is still generic or a placeholder, such as "New conversation" or the first words of the first message, and you can now name the work.
- The discussion has clearly turned to different work.

## When not to rename

Do not rename more than once for the same reason. The agent or its extension may set or regenerate the title. That alone is no reason to change it back.

If the user set the title by hand or asked for it, the window refuses to change it unless the user asks again. If a new title would help, record it as a suggestion first. Then suggest it once in your reply and say why. If the user agrees, mark the rename as one the user asked for.

Without a request from the user, you can change a title that this conversation or its supervisor set at most once a day. If the window refuses for this reason, its reply gives the earliest time you can rename again.

## What makes a good title

Sum up the work as a whole. Write in the conversation's language and use words the user would look for in a list. Leave out session IDs. Include a file path only if the file is the subject.

Keep the width at or below 32. A CJK character counts as 2 and any other character as 1. That allows about 32 English letters or 16 Chinese characters. The window refuses a wider title without cutting it.

Leave out dates, percentages, progress words such as "done" or "WIP" in any language, progress counts such as (3/5), and check marks. They go stale, and the window refuses titles that contain them. Leave out marks such as a crown or an envelope. The extensions draw those marks and strip them from requested titles.

## How to rename

Call `set_title` with the new title in `title`. The tool knows which conversation it runs in and takes no ID. If the
tool is unavailable, this conversation cannot rename itself.

Set `asked` to `true` only if the latest message the user typed asked for the rename and is no more than 30 minutes old.
Messages a supervisor sent for the user and messages the plugin added do not count. Without a qualifying message, the
tool refuses the `asked` request.

Set `suggest` to `true` to record the title without renaming. The answer confirms that the suggestion was recorded. If
the user agrees, call `set_title` again with `asked` set to `true`. Do not set `asked` and `suggest` together.

Mark a rename the user asked for in this turn as such. The window honors that mark only if the user's latest message that they typed in this conversation came before the request and was no more than 30 minutes old. A message a supervisor sent for the user does not count. For a rename that meets these conditions, only the width limit applies.

The VS Code window hosting this conversation checks that the request came from this conversation and uses the rename method for your agent. It usually answers within about 15 seconds and takes at most about 25 seconds. A suggestion is only recorded; nothing is renamed.

## What the answer means

"Renamed" gives the title as set, with extra spaces and marks removed. If the user asked for the rename, tell them the new title in one short sentence. Otherwise, say nothing about it.

"Recorded as a suggestion" means you should suggest the title once in your reply and give the reason.

"Not renamed" gives the reason. If you can fix the title, for example because it is empty, too wide or contains a date, fix it and try once more. If the user set the current title, record a suggestion instead and explain it in your reply. If the title was renamed in the last day, leave it. For other refusals from the window, tell the user the reason and stop.

If no window took the request, the conversation was not renamed. If a window took the request but did not answer in time, the result is unclear. In either case, do not retry. Report the result if the user asked for the rename.

# Permission requests and questions

In the chat tab, you can allow or deny tool calls that need your permission. Questions from the model appear in a form where you can answer or dismiss them.

![A request to run a shell command, with Allow once, Allow in this project and Deny](../images/shots/permission.png)

## Answering a permission request

When OpenCode asks for permission, a framed box just above the input box shows the time the request arrived. The question, such as "Allow edit_file?", appears in bold on the next line. For a shell command, the prompt shows the command as typed in a monospace font below the question. If the command has a description, the description appears on a grey line below the command. For other requests, you see a short summary such as "Edit sum.js". A permission request from a [subagent](background-work.md#subagent-rows) includes the subagent's name.

The box has three options:

- 1 Allow once
- 2 Allow in this project
- 3 Deny

Click the small arrow at the right end of the bold question to fold the box so that only the question shows. This hides the numbered options, "View diff" (for edits) and the hint "Press 1, 2 or 3 to answer · Esc stops the turn" below them. Click the arrow again to open the box. A folded request stays folded when you reload the chat page.

Press 1, 2 or 3 to answer a permission request even when its box is folded. The digit goes into another text field instead if that field has focus, and into your message if you typed in the input box in the last 1.5 seconds. After you answer, the request becomes a single row in the conversation showing your choice. Once there's nothing left to answer, the input box gets the focus back.

If you choose Allow in this project, OpenCode saves the request's pattern, such as a command or file path. It then allows matching requests without asking in any conversation in this project, even after OpenCode restarts. Without a pattern to save, OpenCode allows the request just this once.

## Reviewing an edit in the diff view

For a file edit, choose View diff to open the proposed change in a VS Code diff tab. While the request is open, you can choose Allow Once, Allow in This Project or Deny in the diff's title bar. Answering there also closes the diff tab.

## The default permission rules

By default, OpenCode asks you before it edits files, runs commands, fetches web pages, or reads or writes files outside the project folder the conversation works in (see [Modes](models.md#modes)). OpenCode Agent Plus keeps a separate folder outside the project for each conversation. These rules let OpenCode write to [the conversation's own folder](links-and-images.md#images-in-replies) without asking. Turning off `opencodeAgentPlus.opencode.askPermissions`, or setting permission rules in `OPENCODE_CONFIG_CONTENT`, replaces these defaults with OpenCode's own rules; see [When tools run without asking](#when-tools-run-without-asking). OpenCode inherits `OPENCODE_CONFIG_CONTENT` from VS Code's environment or from the `opencodeAgentPlus.opencode.environment` setting.

The `opencodeAgentPlus.opencode.askPermissions` setting applies these defaults in place of the `edit`, `bash` (`shell` on OpenCode 2), `webfetch` and `external_directory` rules in your OpenCode configuration. Turn it off to keep your own rules. Let any running turn finish before changing the setting because the change [restarts OpenCode](install-opencode.md#settings-that-restart-opencode).

## When tools run without asking

When OpenCode's own permission rules apply, OpenCode Agent Plus does not read them. It treats your conversation as running tools without asking, even if your rules require a prompt, because OpenCode's default agent, `build`, prompts you only when a rule requires it.

`Edit automatically` does not count as running tools without asking. It lets OpenCode edit files inside the project folder. Commands still need your permission. See [Modes](models.md#modes).

When tools run without asking, you see Bypass permissions in the [mode pill](models.md#modes). Messages from other conversations wait in your message box instead of going straight to the model. See [Messages between conversations](messages.md#when-tools-run-without-asking).

## Answering a question from the model

On [OpenCode 2.4.1 or later](opencode-versions.md), questions from the model appear in a form. For a single-choice question, you can pick an option or type your own answer in the form's text box. Other questions ask for several options, a yes/no answer, a number or text. Cancel ends the turn.

Until you answer, a grey dot, the time and the bold label "Question" take the place of the usual tool call row in the conversation. When the model calls OpenCode's `question` tool, the answer form opens just above the input box. The small "Submit" button next to "Cancel" looks faded until the form has an answer. When you submit, a row with the question and your answer replaces the "Question" row. If the turn ends without your submitting or cancelling the form, the replacement row reads "The turn ended before an answer".

As on other rows, the first line shows when the model asked the question and how long after your message it came. When the tool call ends, an arrow and the end time appear on the same line. Below that line are the bold label "Question", the question in grey, an "Answered:" line with your answer and a copy of the completed form.

If you cancel the form, the row reads `Dismissed` and keeps that label when you reopen the conversation or reload the window. For an answered question, reopening or reloading restores the copy of the completed form, with your answers from OpenCode's record of the question.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `opencodeAgentPlus.opencode.askPermissions` | On | Applies OpenCode Agent Plus's permission rules for edits, commands, web requests and access outside the project. Set it in User or Remote settings, not Workspace settings. A change restarts OpenCode. |
| `opencodeAgentPlus.autosave` | On | Saves edited files before a permission request is allowed or a message is sent. |

## Limits

- On OpenCode 2, permission requests you already answered do not reappear when you reopen the conversation; see [What a reopened conversation does not show](known-limits.md#what-a-reopened-conversation-does-not-show).
- Questions appear as forms only on OpenCode 2.4.1 or later; in earlier versions, OpenCode's `question` tool is off.

## See also

- [Models, modes and effort](models.md#modes)
- [Writing a message](message-box.md)

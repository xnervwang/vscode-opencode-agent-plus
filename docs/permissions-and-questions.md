# Permission Requests and Questions

When a tool call needs your permission, you can allow or deny the request in the chat tab. When the model asks you a question, you can answer it in the form or dismiss it.

![A permission request above the message box, with Allow once, Allow in this project, Deny and View diff](images/permissions-request.png)

## Answering a Permission Request

When OpenCode asks for permission, a framed box just above the input box shows the time the request arrived. The question, such as "Allow edit_file?", appears in bold on the next line. When OpenCode asks to run a shell command, the prompt shows the command as typed in a monospace font below the question. If the command has a description, it appears on a grey line below the command. For other requests, you see a short summary such as "Edit sum.js".

Choose from the three options below:

- 1 Allow once
- 2 Allow in this project
- 3 Deny

Click the small arrow at the right end of the bold question, such as "Allow edit_file?", to fold the request's box to that one line. This hides the numbered options, "View diff" and the hint "Press 1, 2 or 3 to answer · Esc stops the turn" below them. Click the arrow again to open the box. A folded request stays folded when you reload the chat page.

Press 1, 2 or 3 to answer a permission request even when its box is folded. If a text field other than the input box has focus, the digit goes into that field. For 1.5 seconds after you last type in the input box, a digit you type goes into your message. Once you answer the request, it appears as a single row in the conversation showing your choice. Once there's nothing left to answer, the input box gets the focus back.

If you choose Allow in this project, OpenCode saves the pattern the request names, such as a command or file path. It then allows matching requests without asking in any conversation in this project, even after OpenCode restarts. If the request names no pattern, your choice allows only that request.

## Reviewing an Edit in the Diff View

A permission request from a [subagent](background-work.md#subagent-rows) includes the subagent's name. For a file edit, choose View diff to review the proposed changes in VS Code's diff view. While the request is open, you can choose Allow Once, Allow in This Project or Deny in the diff's title bar. Answering there also closes the diff tab.

## The Default Permission Rules

By default, OpenCode asks you before it edits files, runs commands, fetches web pages, or reads or writes files outside the project folder the conversation works in (see [Modes](models.md#modes)). OpenCode Agent Plus keeps a separate folder outside the project for each conversation. Under the default rules, OpenCode can write to [the conversation's own folder](links-and-images.md#images-in-replies) without asking. Turning off `opencodeAgentPlus.opencode.askPermissions`, or setting permission rules in `OPENCODE_CONFIG_CONTENT`, replaces the default rules with OpenCode's own; see [When tools run without asking](#when-tools-run-without-asking).

The `opencodeAgentPlus.opencode.askPermissions` setting applies these defaults in place of the `edit`, `bash` (`shell` on OpenCode 2), `webfetch` and `external_directory` rules in your OpenCode configuration. Turn it off to keep your own rules. Let any running turn finish before changing the setting because the change [restarts OpenCode](install-opencode.md#settings-that-restart-opencode).

## When Tools Run Without Asking

OpenCode follows the OpenCode Agent Plus rules in [The default permission rules](#the-default-permission-rules) when `opencodeAgentPlus.opencode.askPermissions` is on (the default) and `OPENCODE_CONFIG_CONTENT` sets no permission rules. If the setting is off or `OPENCODE_CONFIG_CONTENT` sets permission rules, OpenCode's own permission rules apply. OpenCode inherits `OPENCODE_CONFIG_CONTENT` from VS Code's environment or from `opencodeAgentPlus.opencode.environment`. When OpenCode's own permission rules apply, OpenCode Agent Plus does not read them. It treats your conversation as running tools without asking, even if your rules require a prompt, because OpenCode's default agent, `build`, runs tools without asking when no rule says otherwise.

`Edit automatically` does not count as running tools without asking. It lets OpenCode edit files inside the project folder your conversation works in. OpenCode still asks before running commands. See [Modes](models.md#modes).

When tools run without asking, you see Bypass permissions in the mode pill. Messages from other conversations wait in your message box instead of going straight to the model. See [Messages between conversations](messages.md#when-tools-run-without-asking).

## Answering a Question from the Model

On [OpenCode 2.4.1 or later](opencode-versions.md), questions from the model appear in a form. For a single-choice question, you can pick an option or type your own answer in the box. Other questions let you choose multiple options or ask for a yes/no answer, a number, or text. The conversation shows that it is waiting for your answer. Cancel ends the turn.

While a question waits for your answer, you see a grey dot, the time and the bold label "Question" in the conversation where the question tool call's row would be. When the model calls OpenCode's question tool, the form for your answer appears in the box above the input box. The small "Submit" button next to "Cancel" looks faded until you choose an option or type an answer. When you submit, a row with the question and your answer replaces the "Question" row. If the turn ends before you submit, the replacement row reads "The turn ended before an answer".

The first line shows when the model asks the question and how much time passes between your message at the start of this turn and the question. When the tool call ends, an arrow and the end time appear on the same line. Below that line, you see the bold label "Question" and the question in grey. The "Answered:" line shows your answer. Below it is a copy of the completed form.

If you cancel the form, the question's row reads `Dismissed`. When you reopen the conversation or reload the window, you see the same answered card with your answers from OpenCode's record of the question. A dismissed question still reads `Dismissed`.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `opencodeAgentPlus.opencode.askPermissions` | On | Applies OpenCode Agent Plus's permission rules for edits, commands, web requests and access outside the project. Set it in User or Remote settings, not Workspace settings. A change restarts OpenCode. |
| `opencodeAgentPlus.autosave` | On | Saves edited files before a permission request is allowed or a message is sent. |

## Limits

- On OpenCode 2, permission requests you already answered do not reappear when you reopen the conversation; see [What a reopened conversation does not show](known-limits.md#what-a-reopened-conversation-does-not-show).
- Questions appear as forms only on OpenCode 2.4.1 or later; in earlier versions the tool the model uses to ask a question as a form is off.

## See Also

- [Models, modes and effort](models.md#modes)
- [Writing a message](message-box.md)

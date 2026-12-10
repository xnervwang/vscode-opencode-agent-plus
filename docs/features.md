# Features

Back to the [README](../README.md).

## Messages, Tools and Permissions

Each conversation opens in a VS Code editor tab whose label follows its current title. As the model replies, you see its text and reasoning stream in. Each tool call the model makes has its own row in the conversation, with the tool's name in bold followed by the arguments it received. Click the row to open a box with the tool's input (IN) and output (OUT). If the call fails, the box opens automatically.

Code blocks in replies use the colours of your current VS Code theme, light or dark, when the opening fence names a language, as in `` ```js `` or `` ```python ``. A block without a language stays plain text because language guessing can misidentify logs and command output. The model's thinking appears as one grey row labelled "Thinking". Click it to read the reasoning, then click it again to fold it.

### Edits in the Conversation

Edit and patch rows show how many lines were added and removed, such as "+3 -1"; a write row shows the total number of lines written. Expanding the row shows the change in place of the tool's input: removed lines have a red background and a "-" mark, while added lines have a green background and a "+" mark.

When OpenCode asks permission for an edit, the row compares the whole file before and after the edit, with line numbers and a few unchanged lines around each change; longer unchanged stretches fold into one line each, showing how many lines they contain. A long change shows its first 160 rows and the number of lines left out; you can still click "View diff" on a permission request to open the change in VS Code's diff view.

### Todo List

OpenCode 1 has no todo list tool; in OpenCode 2, the model can keep a todo list with `todowrite`, an experimental tool that stays off unless the `OPENCODE_FLAGS` environment variable includes `todo`. OpenCode Agent Plus adds `todo` to `OPENCODE_FLAGS` for the OpenCode it starts and keeps any other flags you set there.

The `todowrite` row starts open with one item per line: a filled blue circle marks the bold item in progress, and strikethrough marks both done and cancelled items, with a tick for done items and faded text for cancelled ones. To turn off the tool, turn off `opencodeAgentPlus.todoList`, which restarts OpenCode.

### Permission Prompts

By default, OpenCode asks you before it edits files, runs commands, fetches web pages, or reads or writes files outside the project folder the conversation works in (see [Modes and Model Changes](#modes-and-model-changes)). OpenCode Agent Plus keeps a separate folder outside the project for each conversation. Under the default rules, OpenCode can write to [the conversation's own folder](#links-and-images-in-replies) without asking. Turning off `opencodeAgentPlus.opencode.askPermissions`, or setting permission rules in `OPENCODE_CONFIG_CONTENT`, replaces the default rules with OpenCode's own; see [When Tools Run Without Asking](#when-tools-run-without-asking).

When OpenCode asks for permission, a framed box just above the input box starts with a question in bold, such as "Allow edit_file?". When OpenCode asks to run a shell command, the prompt shows the command as typed in a monospace font below the question. If the command has a description, it appears on a grey line below the command. For other requests, you see a short summary such as "Edit sum.js".

Choose from the three options below:

- 1 Allow once
- 2 Allow in this project
- 3 Deny

Click the small arrow at the right end of the bold question, such as "Allow edit_file?", to fold the request's box to that one line. This hides the numbered options, "View diff" and the hint "Press 1, 2 or 3 to answer · Esc stops the turn" below them. Click the arrow again to open the box. A folded request stays folded when you reload the chat page.

Press 1, 2 or 3 to answer a permission request even when its box is folded. If a text field other than the input box has focus, the digit goes into that field. For 1.5 seconds after you last type in the input box, a digit you type goes into your message. Once you answer the request, it appears as a single row in the conversation showing your choice. Once there's nothing left to answer, the input box gets the focus back.

If you choose Allow in this project, OpenCode saves the pattern the request names, such as a command or file path. It then allows matching requests without asking in any conversation in this project, even after OpenCode restarts. If the request names no pattern, your choice allows only that request.

A permission request from a [subagent](#subagents-and-background-work) includes the subagent's name. For a file edit, choose View diff to review the proposed changes in VS Code's diff view. While the request is open, you can use the same three permission buttons in the diff's title bar.

The `opencodeAgentPlus.opencode.askPermissions` setting applies these defaults in place of the `edit`, `bash` (`shell` on OpenCode 2), `webfetch` and `external_directory` rules in your OpenCode configuration. Turn it off to keep your own rules. Let any running turn finish before changing the setting because the change [restarts OpenCode](settings.md#settings-that-restart-opencode).

### Questions from the Model

On [OpenCode 2.4.1 or later](setup.md#what-needs-opencode-2), questions from the model appear in a form. For a single-choice question, you can pick an option or type your own answer in the box. Other questions let you choose multiple options or ask for a yes/no answer, a number, or text. The conversation shows that it is waiting for your answer. Cancel ends the turn; you cannot skip a single question.

While a question waits for your answer, you see a grey dot, the time and the bold label "Question" in the conversation where the question tool call's row would be. When the model calls OpenCode's question tool, the form for your answer appears in the box above the input box. The small "Submit" button next to "Cancel" looks faded until you choose an option or type an answer. When you submit, a row with the question and your answer replaces the "Question" row. If the turn ends before you submit, the replacement row reads "The turn ended before an answer".

The first line shows when the model asks the question and how much time passes between your message at the start of this turn and the question. When the tool call ends, an arrow and the end time appear on the same line. Below that line, you see the bold label "Question" and the question in grey. The "Answered:" line shows your answer. Below it is a copy of the completed form.

## Writing a Message

Type `/` at the start of the input box to list OpenCode's commands, such as `/compact`, which summarizes older turns. Use the arrow keys to highlight a command, then press Enter or Tab to complete its name.

You can search for a workspace file by typing `@` at the start of your message or after a space. The list shows up to 50 matches and skips `node_modules`, `.git` and files hidden by `files.exclude` or `search.exclude`. Choosing a file inserts `@<relative path>`, its path within the workspace, into your message. Leave it in the text to send the file reference.

### Files and Selections from the Editor

By default, your message includes the lines you select in the editor (`opencodeAgentPlus.attachSelection`) or, if you select nothing, the file in the editor you used last (`opencodeAgentPlus.attachOpenFile`). A pill (a small rounded button) in the row below the input box shows the file name or the file and line range, such as `extension.js:12-20`. It is highlighted while that file or selection goes with your message; click its × to leave it out of this message only. To keep the current selection with the message even after you select other lines, click the pill.

In an editor, press Alt+K to insert a reference into the input box of the frontmost chat tab (the one you used last); it points to the current file or, if you selected lines, to that range (for example, `@<path>#L12-20`). Add to Conversation inserts the same kind of reference from the editor's context menu or from the Explorer's context menu for one or more files.

From the editor, press Cmd+Esc on macOS, the Windows key with Esc on Windows, or Super+Esc on Linux to focus the frontmost chat tab's input box. If no chat tab is open, the shortcut opens a new conversation. In a chat tab, the same shortcut takes you back to the editor.

When the editor reports an error or warning, you can choose Fix with OpenCode Agent Plus (`opencodeAgentPlus.showFixActions`) from its quick fixes. It appends the file, line and problem to any text in the frontmost chat tab's input box so you can review the draft before sending it.

### Dragging Files onto a Chat Tab

Hold Shift as you drag files from the Explorer or an editor tab and drop them anywhere on the chat tab's page. The input box gets an `@` reference to each file. Without Shift, VS Code handles the drop itself. The chat tab skips folders. If you drop only folders, a note says "A folder cannot be added to a conversation; add the files in it."

Shift-drag also works anywhere on the chat tab for image files from outside VS Code. These images are attached to the message the same way as [images you paste into the input box](#images-sending-and-queuing). The tab skips other files dropped from outside VS Code. A note above the input box names them and says that only images can be attached.

Hold Shift and drag a file over the chat tab. If the tab accepts the file, the whole tab shows a tint, a dashed border and the label "Drop to attach as context".

### Images, Sending and Queuing

Paste images into the input box, use its + button to choose files, or [drag image files onto the chat tab](#dragging-files-onto-a-chat-tab). A message can contain up to 8 images of up to 5 MB each, even if you leave the text empty. Before you send, you see a thumbnail for each image. In the sent message, each image appears as an "Image" label.

With `opencodeAgentPlus.useCtrlEnterToSend` on, Enter starts a new line and Ctrl+Enter (Cmd+Enter on macOS) sends.

If you send a message while a turn is running, it waits in a "Queued" row until the turn ends, then sends. Click Stop to end the turn. You can also press Esc while the chat page has focus. If a list or box is open, Esc closes it first.

If the turn is still running 10 seconds after you click Stop or press Esc, OpenCode Agent Plus ends it. The chat page then shows this notice at the end of the turn: "OpenCode did not stop the turn within 10 seconds, so it was ended here." OpenCode Agent Plus restarts OpenCode at once if no other conversation in this window has a turn running, or once those turns end.

If you send a message in this conversation before OpenCode restarts, the message waits. You can click Stop while it waits to end that message's turn immediately without sending it to OpenCode. Otherwise, OpenCode Agent Plus sends the waiting message automatically.

## Models, Modes and Reply Figures

Under the message box, a pill shows your model followed by the effort in grey. The Effort drop-down lets you choose how much the model reasons. It appears only if OpenCode offers effort levels for your model. Click the model to open a list over the message box, as wide as the box, and start typing in the filter at the top. Each word you type must match part of the model's name, ID, provider or Bedrock geography (described below). Typing `luna india` leaves only the India variant of GPT-5.6 Luna.

Connect a provider… and Reload the model list stay below the filter. The models scroll separately beneath them, grouped by provider and sorted by name within each group.

Amazon Bedrock offers many models across geographies: Global, US, EU, APAC (Asia Pacific), JP (Japan), AU (Australia), India, Canada and GovCloud. Each geography has its own model ID prefix, such as `global.`, `us.` or `eu.`. Many models also have an ID without a prefix, shown as In-Region, which calls the model in the AWS Region OpenCode uses. Each model has one row with the geography omitted from its name and the available geographies in grey on the right.

Clicking a row shows one row per geography, each with its model ID in grey. Click the row for the geography you want. If the model has only one variant, clicking the model row selects it directly. Your current model appears in bold with a check mark, with its row unfolded when the list opens. In the list:

- Up and Down move between rows.
- Enter selects the highlighted model or unfolds its row.
- With the filter empty, Right unfolds the highlighted row and Left folds it.
- Esc closes the list and returns you to the message box.

### Providers and Free Models

By default (`opencodeAgentPlus.openCodeModels` set to `auto`), the list shows OpenCode's free models (which run on opencode.ai) until you connect another provider; `show` always lists them, and `hide` leaves them out even before you connect another provider, but with either `auto` or `hide`, a free model your conversation already uses stays in that conversation's model list.

Connect a provider… runs `opencode auth login` in a VS Code terminal, where you follow the prompts to pick a provider and enter its credentials. Over Remote-SSH, the terminal runs remotely and saves your credentials there. Closing it restarts OpenCode and refreshes the chat tabs' model lists.

OpenCode 2 counts Bedrock as connected without testing credentials if the environment OpenCode starts with contains `AWS_PROFILE`, `AWS_ACCESS_KEY_ID`, `AWS_WEB_IDENTITY_TOKEN_FILE`, `AWS_CONTAINER_CREDENTIALS_RELATIVE_URI` or `AWS_CONTAINER_CREDENTIALS_FULL_URI`. The extension passes the AWS profile name from `opencodeAgentPlus.bedrock.profile` as `AWS_PROFILE`. Once it counts Bedrock as connected, OpenCode lists its entire built-in Bedrock catalog, which can include models your account and Region cannot call.

### Modes and Model Changes

Use the mode pill near the right end of the row below the input box to choose Ask before edits, Edit automatically or Plan; in Plan mode, OpenCode explores your project and plans changes without editing project files. With Edit automatically, OpenCode can edit files inside the project folder the conversation works in (shown under [Session Information](#session-information)) without asking, but it still asks before running commands, making web requests or accessing paths outside that folder. When [tools run without asking](#when-tools-run-without-asking), the pill offers Bypass permissions instead of Ask before edits and Edit automatically.

Each conversation keeps the model, mode and effort you chose in it, even after you close and reopen its tab. `opencodeAgentPlus.model` sets the starting model for new conversations. OpenCode 1 records a conversation's model only when you send a message with that model, so a model you chose but have not used yet can be lost when the window closes or reloads.

If you switch to a model that does not support your chosen effort, it uses its default effort. When you switch back to a model that supports your choice, OpenCode Agent Plus restores it. Changes to the model, mode or effort take effect with your next message, even if you make them during a turn.

### Reply Figures

The last row of text in each reply starts with the time it arrived, followed by figures such as `2m10s · ctx 33% · cost $0.42 · grok-4.7 (US) low`. If the turn ends with something other than text, the figures appear on their own line.

The duration, model and effort are for that reply. If a Bedrock model ID has a geography prefix, the model name ends with that geography in parentheses, such as (US) or (India). The percentage shows how much of the context window is in use, and the cost is the total OpenCode reports for the conversation so far. Hover over the figures to see the same values with labels.

## Context, Compaction and Retries

The context ring under the input box shows how much of the model's context window your conversation uses. An outline appears around the ring when 15% or less of the window remains.

A divider in the conversation reads "Compacting the conversation…" while OpenCode summarizes older turns to make room. It changes to "Conversation compacted" once the summary is ready. Expand "Summary" to see how OpenCode summarized the earlier turns. You can start compaction by typing `/compact`.

If OpenCode 2 is waiting to retry a request after a provider error, the status line shows the attempt number and the time until the retry, for example "Retrying, attempt 2 in 2s", followed by the error.

## Getting Around a Long Conversation

### Outline

Five small buttons sit on the right edge of the conversation. From top to bottom, the buttons let you jump to the first or previous message, open the list of your messages, jump to the next message or scroll to the end of the conversation.

The list opens over the conversation; type in the box at the top marked "Filter your messages" to show only your messages that contain the words you enter. Each row shows the time and first line of one of your messages. The list also marks where OpenCode compacted the conversation. Hover over a row to read the full message, or click it to scroll there. The list starts closed, but if you leave it open, the page reopens it next time.

### Subagents Filter

Use the Subagents button under the input box to hide subagent activity, including tool calls. This also hides the [status line and steps](#subagents-and-background-work) below the call that started each subagent. You can still read the prompt and result in the call's box. Requests from subagents stay visible while they wait for you. The button then reads "Subagents hidden (n)", where n is the number of subagent rows it hides or folds.

### Focus View

Focus view shows only your messages and the last reply of each turn, plus permission requests and questions that need your answer. It hides tool calls, thinking, subagent boxes and earlier replies in each turn. You can still see which tool is running in the status line above the input box. To turn Focus view on or off, click the Focus view button under the input box, press Ctrl+Alt+F while a chat tab is in front, or run "OpenCode Agent Plus: Toggle Focus View". The `opencodeAgentPlus.focusView` setting keeps your choice for all chat tabs and is off by default.

### Pinned Message

When you scroll down through a reply, the message you sent to start it stays pinned at the top of the conversation until your next message reaches the top. Click the pinned message to scroll back to it. Pinning is on by default. If you want your messages to scroll away, turn off `opencodeAgentPlus.pinPrompt`.

### Long Messages

Messages you send and those a [supervisor](#messages-from-a-supervisor) sends for you fold when they exceed the line limit. By default, you see the first 8 lines after wrapping, and the eighth fades out. The pinned copy at the top of the conversation shows the same number of lines.

Hover over a folded message to see the Show more button at its bottom right. Click Show more to read the whole message. You can fold it again with the Show less button that appears below the message. To change the line limit, set `opencodeAgentPlus.foldedMessageLines` to a whole number from 2 to 50. Changes apply immediately.

### Session Information

Click the "i" button under the input box to see the conversation's session ID and the folder it works in. The box also shows the OpenCode version, the process ID of `opencode acp`, the location of OpenCode's session database and Agent Plus's [token mode](#token-mode). Click a row to copy it, or choose Copy all.

### Chimes

Chimes play on the computer showing the chat page. You hear two rising notes when a turn ends, three notes when OpenCode asks for permission and two falling notes when the model asks a question. The musical note button beside Send mutes chimes on all chat pages.

## Links and Images in Replies

When a reply mentions one of your other conversations, its session ID or its title in corner brackets (「title」) becomes a link. A title without corner brackets becomes a link if it is at least 10 characters wide, counting each Chinese, Japanese or Korean character as two. With Agent Plus, replies can also link to your Claude Code and Codex conversations. OpenCode Agent Plus skips code blocks and existing links. To turn off conversation links, disable `opencodeAgentPlus.conversationLinks`.

Hover over a conversation link to see which agent it belongs to, part of its session ID and when it was last active. Click to open the conversation in this window. If another window already has it open, Agent Plus brings that window forward. Links to Claude Code or Codex conversations open in the corresponding extension.

Replies can display PNG, JPEG, GIF, WebP and SVG images up to 8 MB in any token mode. An image appears in the reply when the model gives its absolute path, a `file://` address or a `data:` address. Relative paths and web addresses stay as links, and OpenCode Agent Plus does not fetch images from the web.

On OpenCode 2, OpenCode Agent Plus tells the model that replies can display images unless you choose Interface features for [Token Mode](#token-mode). When it sends that note, it also asks the model to save each image in the conversation's own folder and include its absolute path in the reply. The folder is `~/.opencode-agent-plus/scratch/<session id>/` on the machine where OpenCode runs. Deleting the conversation also removes this folder; see [The Conversations List](#the-conversations-list).

### File Links

A path in a reply becomes a link if the file exists and the path is absolute or relative to a workspace folder or the conversation's folder. The path can include a line number or a line and column, as in `src/app.js:12`, `src/app.js:12:5` or `src/app.js#L12`.

In inline code, the path must be the only content to become a link. Paths inside code blocks and existing links stay unchanged. The file name in a read, edit or write tool row is also a link; click a file link to open the file in an editor beside the chat at the specified line, if given.

## Rewinding and Forking

### Rewinding

On OpenCode 2, you can rewind an idle conversation to just before one of your messages. **In a Git repository, OpenCode restores files before you confirm.** Outside one, rewinding changes only the conversation.

1. Hover over one of your messages and choose Rewind to here.
2. Review the dialog. It lists the files OpenCode removed, changed back or restored, with counts of lines added and removed. If the window closes while the dialog is open, see [Rewinding](known-limits.md#rewinding) in Known Limits.
3. Choose Rewind to put the selected message's text back in the input box and remove that message and all later ones from the conversation. If you cancel, the conversation stays intact and OpenCode restores the files to their state before the rewind.

### Forking

Forking in OpenCode 1 and 2 creates a copy of the whole conversation and opens it in a new tab. On OpenCode 2, hover over one of your messages and choose Fork from here to copy only the conversation before that message into a new tab, with the message's text in its input box.

To copy the whole conversation, right-click the conversation row in Agent Plus's [Conversations list](#the-conversations-list), the chat tab or the chat page, then choose Fork Conversation. You can also use the editor title's `...` menu or run `OpenCode Agent Plus: Fork Conversation` from the Command Palette with the chat tab active.

## Subagents and Background Work

The background pill in the row of buttons under the input box counts the conversation's running subagents and background commands. A background command is a command that OpenCode's shell tool moved to the background. On Linux, the pill also counts the [detached commands](#detached-commands) and `opencode run` processes the conversation started that are still running. Its dot is green and turns red while the conversation waits for you. The pill omits zero counts and separates the rest with ` · `, as in `2 subagents · 1 detached · 1 command · 1 opencode run`.

### The Agent Map

Click the pill to open the `Agent map`. The dialog opens in the middle of the chat page, with the whole page darkened behind it. It shows up to three sections: `This conversation`, `Subagents`, and `Work left running`. The map skips empty sections and shows each card with a dot, a title, and a second line in smaller grey text.

| Card | Dot | Title | Second line |
|---|---|---|---|
| `This conversation` | As on the chat tab's icon (see [Chat Tabs and Windows](#chat-tabs-and-windows)) | The conversation's title | `<model> · <tokens> tokens in context` |
| Subagent | Green | The subagent's title | `started <time>, <age> ago` |
| Background command | Green | The command line, with long program paths shortened | `background command · pid <number> · started <time>, <age> ago` |
| Detached command | Green | The command line, with long program paths shortened | `detached · pid <number> · started <time>, <age> ago` |
| `opencode run` | Green | The title of the run's session once it is known, the command line until then | `opencode run · pid <number> · started <time>, <age> ago` |

For work that has just started, the age reads `just now`. The second line refreshes every 15 seconds while the map is open.

Click a subagent or background command card to scroll to its row in the conversation. To close the map, press `Esc`, click `×` in the dialog's top right corner, or click the darkened area around the dialog.

On Linux, OpenCode Agent Plus checks for detached commands and `opencode run` processes when a turn starts or ends and when you open the map. While any of them are running, it checks again every 30 seconds so the map and pill update when they end.

### Stopping Background Work

Each card under `Subagents` and `Work left running` has a `Stop` button. On Linux, use `Stop` to end a detached command, an `opencode run`, or a background command with a process ID. The process and its descendants receive SIGTERM, then SIGKILL if they are still running after 3 seconds. Only processes that carry this conversation's ID receive either signal, so `Stop` never affects another conversation or OpenCode itself.

A subagent's `Stop` button is greyed out because OpenCode cannot stop one subagent on its own. To stop the turn and its subagents, click `Stop` at the right end of the row below the input box or press `Esc` while the chat page has focus. On systems without `/proc` (anything other than Linux), every `Stop` button in the map is greyed out.

### Subagent Rows

In OpenCode 2, the tool row for the call that starts a subagent has a box showing the prompt it sends to the subagent and its own result. If the call starts the subagent in the background, its result says only that the subagent started. The prompt is folded to one line. Click it to see the full prompt.

While the subagent runs, a line below the box shows its title, its status ("Running…") and its latest step. When the subagent ends, its start and end times replace that line. A smaller, lighter line below shows the status with a dot: grey for "Finished" and red for "Stopped" or "Failed". For "Failed", the error follows the status. "Its steps (n)", where n counts all of the subagent's steps, comes last on that line. Point at that line to see the subagent's title. The last step appears below these lines only if the call's result does not already include it.

Expand "Its steps (n)" to see the last 60 entries listed below that line, including tool calls and text.

Agent Plus's Conversations list hides subagent sessions (the conversations subagents run in) by default along with other background conversations (see [Finding a conversation](#finding-a-conversation) to show them), and replies omit subagent sessions from their links to other conversations. On OpenCode 1, OpenCode Agent Plus does not distinguish subagent conversations from other conversations.

### Turns OpenCode Starts on Its Own

A subagent or background command finishing can trigger a new turn. The page shows a separate turn with the line "OpenCode started this turn on its own, for a background subagent or command." During the turn, the conversation appears as working. If you aren't viewing it when the reply arrives, the reply counts as unread.

When the turn finishes, Agent Plus pops up a notice that the conversation finished, and the chat page plays its usual [end-of-turn chime](#chimes). Because the turn continues the work you asked for, Agent Plus shows you the same notice it would for a turn you started. The turn's cost is still unknown when it ends; the next time OpenCode reports usage, that cost is added to the conversation cost you see in the figures on each reply.

### Detached Commands

On Linux, the pill also counts detached commands: commands the conversation started that keep running after they leave OpenCode, such as one started with `nohup … &`. The pill lists detached commands separately, before commands running inside OpenCode. In the `Agent map`, each detached command has a card under `Work left running`. Hover over the card for the command line, up to its first 300 characters.

The map also shows each `opencode run` the conversation started that is still running, whether it runs inside a command or was detached with `nohup … &`. Its card's hover text also gives the session ID.

If the run names a session with `-s`, the card uses that session. Otherwise, it uses the first session created in the run's folder between just before the run started and one minute after it started. Once the run finishes, its card leaves the map, and you open the session from the Conversations list. The detached count excludes the `opencode run` process, any command that wraps it (such as `nohup sh -c 'opencode run …'`), and any processes the run starts.

## The Conversations List

Open Conversations from its icon in the activity bar. When you install OpenCode Agent Plus, VS Code also installs Agent Plus as a dependency. The Conversations list is part of that dependency, and OpenCode Agent Plus has no activity bar icon or list view of its own.

Each row starts with its agent's logo. If you also use Claude Code Plus or Codex Plus, their conversations appear in the same list.

### Finding a conversation

The list includes OpenCode conversations you started in any of this window's workspace folders or their subfolders. The list also shows conversations in linked Git worktrees of a workspace folder's repository, wherever they are on disk, including worktrees OpenCode creates under its own data folder. For a conversation in a linked worktree, the worktree's name appears after the title.

Search the list by conversation title or by the Git branch of the folder the conversation works in. From the Command Palette, run `Agent Plus: Find Conversation by Title or ID...` and enter part of a conversation's title or session ID.

By default, Agent Plus hides background conversations: subagent sessions, sessions started by `opencode run` (OpenCode's command that runs a prompt without its terminal interface), and conversations with no messages yet. Turn off `agentPlus.sessions.hideBackground` to see them. Each subagent session appears indented under the conversation that started it.

### Reading a conversation row

The Conversations list shows turns running in this or another VS Code window, OpenCode's terminal interface or OpenCode's background service, which runs turns for OpenCode's terminal, web and desktop clients.

If OpenCode's background service is not running, OpenCode Agent Plus starts a short-lived OpenCode process each time it reads OpenCode's records for the Conversations list, which costs most of a second of CPU. OpenCode Agent Plus therefore groups changes from OpenCode's terminal interface, `opencode run` or another program and reads them together no sooner than 30 seconds after it last read those records for any reason. With several VS Code windows open, a window uses the records another window has just read, unless it checks for changes while the other window is still reading them.

When you start or fork a conversation in this window, OpenCode Agent Plus reads OpenCode's records immediately. It also does so when you open, rename or delete a conversation from the Conversations list. For a conversation open in this window, the row immediately shows turn starts and ends and title changes (including renames from the chat tab), because the window already knows about these changes and does not need to read OpenCode's records again.

When you see a reply in VS Code, the envelope that marks an unread reply disappears from the conversation's row immediately, without OpenCode Agent Plus reading OpenCode's records. [Account & usage](#account--usage), at the top of the Conversations list, shows the conversation's cost and token counts. These values, like other details held only in OpenCode's records, update only when OpenCode Agent Plus next reads those records. With OpenCode's background service running, OpenCode Agent Plus reads changes made by other programs without the 30-second wait.

A dot or ring on the OpenCode mark shows the conversation's state:

- A green dot means a turn is running.
- A green ring means the turn has ended, but work it started is still running. This can be a command moved to the background, a subagent or, on Linux, a detached command or an `opencode run`.
- A red dot means a permission request or question is waiting for you, or the conversation's work plan has a question for you. See [Work Plan and Plan Bar](#work-plan-and-plan-bar).
- You also see a red dot when no turn is running and a message from another conversation is waiting in your chat tab's message box. See [When Tools Run Without Asking](#when-tools-run-without-asking).
- A red ring means there's a plan question and a turn is still running.

A dimmed row with an outlined stripe at the start means the conversation is open in another VS Code window or a tab of OpenCode's terminal interface, or `opencode run` is running it. The status dot stays at full brightness. Hover over the row to see the VS Code window's name or the terminal, folder, and process ID.

If more than one process has the conversation open, the row shows "· N processes". You can lose turns if two processes write to the same conversation.

OpenCode Agent Plus recognizes the terminal interface when it runs in the folder the conversation works in and has the conversation open in one of its tabs. On Windows, the extension cannot read another process's working folder, so it recognizes the terminal interface only if you gave the folder on the command line, as in `opencode C:\projects\app`. On Windows, macOS and Linux, OpenCode Agent Plus also detects turns running in OpenCode's background service.

An envelope after the title marks an unread reply and disappears once OpenCode's terminal interface shows the reply. When you see a reply in VS Code, OpenCode Agent Plus records it as read in OpenCode so the terminal interface shows the same status.

### Opening and managing conversations

Click a row to open the conversation in an editor tab. If it's already open in another VS Code window, clicking brings it to the front there. If it's open in the terminal interface or run by `opencode run`, close that tab or let the run finish before opening it in VS Code. Hover over the row to see where to close it.

To start a conversation, click the agent logo on the left of the New bar at the top of the list, choose OpenCode Agent Plus from the menu, then click New in tab. Recently closed, at the top of the list, shows conversations whose tabs you closed in this window. Use `Agent Plus: Reopen Closed Conversation` (Ctrl+Shift+T, or Cmd+Shift+T on macOS) to reopen the last one you closed.

With OpenCode 2, hover over a conversation's row and click Rename, or right-click the row and choose Rename. To copy a whole conversation into a new tab, right-click its row and choose `Fork Conversation`, the last entry in the menu. See [Forking](#forking).

### Renaming by the model

The model can rename its conversation with `set_title` when you ask it to or when the title no longer fits the work. Only a VS Code window where the conversation is open can change its title, and only after seeing a `set_title` call from that same conversation. OpenCode Agent Plus adds an envelope after the title of a conversation with an unread reply and an hourglass before the title of a [temporary conversation](#temporary-conversations). The window removes these marks and extra spaces from the proposed title. It does not shorten the title.

The window rejects a title change in any of these cases if the model acts on its own:

- The proposed title is wider than 32 units. Each Chinese, Japanese or Korean character counts as two units and each other character counts as one; the window tells the model how much to shorten the title.
- The proposed title contains a date such as "2026-11-30", "11月30日" or "Nov 30", a percentage, "WIP" (work in progress), a step count in brackets such as "(3/5)" or written as "step 2 of 5", or a check mark such as "✅". These can go stale.
- Another progress word, such as "done", "finished" or "进行中", appears in brackets or is set off by a colon, a dash or a bar at the start or end of the proposed title. The window accepts "Show done rows".
- The current title counts as yours (see below).
- Less than a day has passed since the model or [its supervisor](#claude-code-plus-supervisors) last renamed the conversation.

OpenCode Agent Plus treats a title as yours if you set it in the Conversations list, the chat tab's menu or the terminal interface. Changes made outside OpenCode Agent Plus also count as yours, except for the title OpenCode gives a new conversation in place of its default title.

The model can call `set_title` with `suggest` set to `true` and then propose the title in its reply without changing yours. OpenCode Agent Plus records each suggestion only once.

If you ask the model to rename the conversation, it sets `asked` to `true` in its `set_title` call. The window accepts the request only if the latest message you typed in that conversation is at most 30 minutes old. Messages a supervisor sent for you do not count. Only the width limit applies to the requested title, and OpenCode Agent Plus records it as yours. You have no width limit when you rename the conversation from the Conversations list or the chat tab's menu.

OpenCode Agent Plus records who set the title in `<session id>.title.json` and the model's suggested titles in `<session id>.titling.json`. Both files are in `~/.opencode-agent-plus/plans/` on the machine where OpenCode runs. Deleting the conversation removes both files. To find the session ID, click the "i" button under the input box to open [Session Information](#session-information).

### Archiving and deleting conversations

To move a conversation to the Archived section, hover over its row and click Archive or right-click the row and choose Archive; to move it back, click Unarchive on its row in the Archived section. Agent Plus records which conversations are archived in the list. The first time the list shows a project's OpenCode conversations, Agent Plus marks any that OpenCode had already archived.

Only you can delete a conversation; models and supervisors cannot, by design. To delete one, right-click its row in the Archived section and choose `Delete...` to open the confirmation prompt; this works only when no window or other process has the conversation open and nothing in it is running. Before you confirm, the prompt explains that deletion removes the conversation and its subagents' sessions from OpenCode's database. OpenCode Agent Plus also deletes the work plan and the folder it keeps for the conversation.

### Temporary conversations

Use a temporary conversation for a quick question you don't want to keep. Agent Plus deletes it after you close it (see [Deleting a temporary conversation](#deleting-a-temporary-conversation)). Temporary conversations need Agent Plus 1.13.0 or later.

Beside the New bar at the top of the Conversations list, click the hourglass button, then click New in tab. The hourglass button turns off once that conversation starts. You can also run `Agent Plus: New Temporary Conversation` from the Command Palette. To make an ordinary conversation temporary while it's open in this window, right-click its row, choose `Make Temporary...`, then confirm.

Agent Plus leaves temporary conversations out of every section of the Conversations list, and out of the conversation counts shown in the list, in the status bar and on the activity bar badge. When you use the search box at the top of the list, you search only the conversations the list shows. A temporary conversation's editor tab shows "⏳ " before the title. The mark appears only on the tab. The rename box you open from the tab's menu shows the title without it, and if you type an hourglass there, OpenCode Agent Plus removes it before OpenCode stores the title.

### Deleting a temporary conversation

When you close the tab and nothing else has the conversation open or is running it, you see a notification. With the default wait, it reads: `Temporary conversation "<title>" was closed. It will be deleted in 10 minutes.` Click Keep to turn it into an ordinary conversation that appears in the list again and has no hourglass on its tab. Click Delete Now to delete it at once.

Set `agentPlus.temporaryConversations.deleteAfterMinutes` to change the wait (default 10 minutes, range 1 to 1440). VS Code's `View: Reopen Closed Editor` command in the Command Palette reopens the editor tab you closed last. If that was the temporary conversation's tab, using the command before the wait ends cancels deletion. Agent Plus does not list temporary conversations in its Recently closed section, and its `Agent Plus: Reopen Closed Conversation` command does not reopen them.

When you close the tab, Agent Plus saves the deletion time on disk. If VS Code quits or your machine restarts during the wait, Agent Plus deletes the conversation once it's due when it next lists conversations after startup; it also checks once an hour.

OpenCode Agent Plus leaves the conversation in place and tries again at the next check if any of these conditions apply:

- The conversation is open in a VS Code window, including a tab in this window whose page hasn't loaded yet.
- OpenCode's terminal interface, `opencode run` or OpenCode's background service is using the conversation.
- A turn is running.

Deletion removes the conversation's session and its subagents' sessions from OpenCode. For the conversation and each subagent, OpenCode Agent Plus deletes the work plan and the files kept next to it, the latest reply file, the supervisor file, handoff files and the scratch folder. It also deletes lock files that nothing holds anymore, along with the unsent draft and the Edit automatically choice this window kept for the conversation. If OpenCode no longer has the session, OpenCode Agent Plus still deletes the files it kept for it.

Deletion leaves files in your repository or working folder untouched. It also leaves worktrees and any detached commands the conversation started alone.

### Account & usage

For the OpenCode conversation you have in front, the OpenCode part of Account & usage at the top of the list shows the provider, model, cost, and token count. It also shows the total cost of all your OpenCode conversations since midnight in your time zone. When there is nothing to show, the part keeps one row that says why: OpenCode was not found, no provider is configured, OpenCode's usage figures are not available, or OpenCode responded but has nothing recorded for today.

### When OpenCode is unavailable

If OpenCode Agent Plus cannot find OpenCode, a note above the list includes a `Show Logs` button. If OpenCode 2.4.1, the version this extension downloads, is available for your platform, you'll also see a `Download OpenCode` button in the note.

In Restricted Mode, OpenCode Agent Plus does not start, so the list has no OpenCode rows. A note in the list explains that some agents start only in a trusted workspace.

## Chat Tabs and Windows

Each chat tab shows the OpenCode mark as its icon. The icon has a green dot while the conversation is working, a red dot while it waits for your permission or an answer, and no dot when it is idle. When no turn is running, a red dot can mean that a message from another conversation is waiting in the tab's message box. The dot also appears between turns if the [work plan](#work-plan-and-plan-bar) has asked you a question since your last message.

Once the turn ends, the tab icon shows a green ring while work the conversation started is still running. This can be a command moved to the background, a subagent or, on Linux, a detached command or an `opencode run`. If a background tab has an unread reply, an envelope appears after its title and disappears when you view the tab.

On OpenCode 2, you can choose `OpenCode Agent Plus: Rename Conversation` from the tab's context menu or the `...` menu in the editor title bar. For `OpenCode Agent Plus: Fork Conversation`, see [Forking](#forking).

### Closing, Reloading and Other Windows

When you close a conversation's last tab, any running turn stops. Tabs you leave open return when you reload the window. Closing or reloading the VS Code window stops every turn running in that window. If you open the conversation again within the next 10 minutes, a notice explains why the turn stopped.

A conversation can be open in only one VS Code window at a time. If you open it in a second window, choose "Take over here" in the notification. The first window stops any running turn and closes the conversation. If it hasn't released the conversation within 10 seconds, you can choose "Take over anyway". A window you reload takes back its own conversations without asking, even while its extension host from before the reload (the process that runs extensions for the window) still holds them.

When OpenCode Agent Plus updates, each VS Code window running the earlier version shows a notification with the newly installed version and a Reload Window button. You see the notification once for each new version. The window keeps running the earlier version until you reload it.

### Queued Messages When the Window Closes

Closing a conversation's last tab drops its queued messages. Closing or reloading the window keeps messages waiting behind the running turn in the "Queued" row. These can be messages from you, [a supervisor](#messages-from-a-supervisor) or [another conversation](#receiving-a-message), or [hand-offs](#opencode-agent-plus-conversations-as-supervisors). If the conversation reopens within 10 minutes of the window closing or reloading, it sends each queued message as a separate turn in queue order. If it reopens later, it drops the queued messages.

Closing or reloading the window stops the running turn. When the conversation reopens, it skips the message that started the stopped turn. The exception is when OpenCode was still starting or restarting and had not yet started the turn. Then the conversation keeps that message and sends it first.

If a tab behind another tab has queued messages, it comes to the front for a moment a few seconds after the window starts. This builds its page so it can send its queued messages without you clicking the tab, even with [`opencodeAgentPlus.loadRestoredTabs`](settings.md) off. The tab that was in front then comes back.

### Blank Chat Tabs

A chat tab can stay blank or partly drawn if a script doesn't arrive, for example while VS Code reinstalls the service worker that serves webview pages such as the chat tab, as can happen with windows open on different remotes.

Two seconds after the page reports a missing script, OpenCode Agent Plus rebuilds the page as `Developer: Reload Webviews` would, without reloading the window; if the new page is still missing a script, it tries once more 10 seconds later. A successful rebuild shows the whole conversation, and a script that arrives but fails while running doesn't trigger a rebuild.

If a script is still missing after two rebuilds, OpenCode Agent Plus leaves the page as it is and writes a line in its output channel; you can then run `Developer: Reload Webviews` or reopen the tab.

## Work Plan and Plan Bar

If OpenCode Agent Plus finds [Python](setup.md#python-for-the-work-plan), it installs a work plan plugin for the OpenCode 2 process it starts. The plugin lets the model track what still needs to be done in your conversation. In Agent Plus, you can read the plan in the Work plan view and see which of your OpenCode Agent Plus conversations are working, waiting or idle in the Conversations view.

The plan bar above the input box (`opencodeAgentPlus.planBar`) shows the plan's open rows, the row in progress when there is one, and a yellow count of the plan's rows waiting for your answer. Click the bar to open the Work plan view, or click the yellow count to go to their questions in Agent Plus's Answer view.

In Agent Plus 1.21.0 or later, you can hover over the plan bar to see what a row is waiting for when the model uses the `awaits` parameter of `set_row` or `add_row`, its tools for updating plan rows. If a row is waiting for another conversation, a second line under the row's title reads `waiting for "<conversation title>"`. Hover over the conversation title to see which row that conversation is working on, if it has one. Click the title to open the conversation. Agent Plus brings the VS Code window showing it to the front or asks the extension that owns it to open it. The other conversation can also be one in Claude Code Plus or Codex Plus.

If a row is waiting for another row in the same plan, the second line reads `waiting for row <number> "<row title>"` with nothing after the title while the named row is open; the line ends with "(done)" for a completed row, "(dropped)" for a row closed without completion but still in the plan, or "(no such row)" if the plan no longer has a row with that number. Click the line to open the Work plan view, with the named row selected if it's still in the plan. The second line uses the same language as the supervisor label described below.

In Agent Plus 1.19.0 or later, a label at the right end of the plan bar starts with a compass and shows one of the following:

- "Supervisor: <title of the supervisor's conversation>" for the [lead supervisor](#claude-code-plus-supervisors). If no VS Code window on this machine shows the lead's conversation, "not open" follows the title in grey.
- "No lead supervisor" when supervisors observe the conversation but none leads it.
- The number of conversations a supervisor leads or observes, for example "Manages 3 conversations", in [the supervisor's own conversation](#opencode-agent-plus-conversations-as-supervisors).

Hover over the label to see all supervisors, with the lead first. Click the lead's name to open its conversation. Like the [badge on a supervisor's message](#how-the-chat-shows-a-supervisors-message), the label uses VS Code's display language unless `opencodeAgentPlus.supervisorBadgeLanguage` is set to `chinese` or `english`.

When the [Token Mode](#token-mode) enables work plans, each message includes the open rows, and the model gets tools to update the plan (`add_row`, `set_row`, `set_status`, `set_summary`). Reminders to update the plan arrive with the next message. During compaction, the work plan plugin asks the model to include the plan's location and open rows in the summary. If any rows remain open after compaction, the next message instructs the model to read the plan before continuing.

OpenCode Agent Plus stores plans in `~/.opencode-agent-plus/plans/` on the machine where OpenCode runs. Deleting a conversation also removes its plan (see [The Conversations List](#the-conversations-list)).

On OpenCode 1, Agent Plus shows "Work plans need OpenCode 2" above the plan. Click the message to open the OpenCode path setting.

### Writing About a Row

Click the pen at the end of any row in the Work plan view to bring the plan's conversation to the front. OpenCode Agent Plus appends `About row N (title): `, with the row's number and title filled in, to any text in the message box. Finish the message and send it when you're ready. The pen needs Agent Plus 1.8.0 or later.

### Claude Code Plus Supervisors

To assign a supervisor, bring its Claude Code conversation to the front in Claude Code Plus. In the Supervisor panel at the bottom of the VS Code window, beside Problems, Output and Terminal, tick the conversations you want it to supervise. You can tick an OpenCode Agent Plus conversation there.

A conversation has at most one lead supervisor: the supervisor that opened it, otherwise the first one that ticked it.
Other supervisors that tick the conversation are observers. They only read the conversation and report to you.

An observer can act on the conversation only after you agree to let it take over from the lead. Claude Code Plus makes
another supervisor that ticked the conversation its lead if the current lead's own conversation stays closed or if the
current lead unticks the supervised conversation or is archived. For an OpenCode Agent Plus conversation, only the lead
can send messages.

With Agent Plus 1.22.0 or later and a version of Claude Code Plus that passes the lead's close, reopen and archive
requests to Agent Plus, the lead can close an OpenCode Agent Plus conversation's tab, reopen the conversation with a
message, or archive it under the same rules as for a Claude Code conversation, and only when you ask. If the
conversation is working, running background work, or waiting for an answer, the lead asks for confirmation and closes
the tab only if you agree. The lead closes the tab in the VS Code window that shows it, as if you clicked the tab's
close button: a running turn stops and queued messages are dropped (see [Closing, Reloading and Other
Windows](#closing-reloading-and-other-windows)), but the conversation stays in the Conversations list for you to open
again. When you ask the lead to reopen the conversation with a message, it opens the conversation in a VS Code window
whose Conversations list includes it, then sends the message. If you have Agent Plus earlier than 1.22.0 or Claude Code
Plus does not pass these requests to Agent Plus, no supervisor can open or close an OpenCode Agent Plus conversation's
tab.

A supervisor can rename the conversation from Claude Code Plus. The request goes through Agent Plus to OpenCode Agent
Plus, which refuses it if the new title exceeds the width limit, if you set the current title, or if the model or a
supervisor renamed the conversation less than a day ago. It tells the supervisor which rule applies. See [Renaming by
the model](#renaming-by-the-model). If you ask a supervisor to rename the conversation, OpenCode Agent Plus records the
new title as one you set.

### The Model and Its Lead

If your OpenCode Agent Plus conversation has a lead and you have work plans on in [Token Mode](#token-mode), Agent Plus
1.6.0 or later lets the model use `steward_handoff` to send the lead a request that belongs in another conversation.
"Steward" is the old name for a supervisor. When a plan row is waiting on something only you can do, the model can also
call `steward_handoff` once to tell the lead instead of asking you again in every reply. The lead then tells you what
you need to do and where.

With Claude Code Plus 1.10.0 or earlier, which has no leads, the supervisor you last talked to counts as the lead.

With Agent Plus 1.6.0 or later, each message your conversation sends to the model names the lead in a note if the
conversation has a lead and you have work plans on in [Token Mode](#token-mode). The model gets the full note the first
time, after a lead change and after the conversation is compacted. Otherwise it gets one line. Only the first note after
a switch says who took over and from whom.

If no VS Code window has the lead's conversation open, the note says so and tells the model to put questions for you in your
conversation's work plan. No handoff is sent. If supervisors observe the conversation but none leads it, the note says no
supervisor leads it, and the model has no `steward_handoff` tool.

### Notices About Waiting Rows

A work plan row marked `waiting` shows what it is waiting on in the `waitingOn` field. If the row is waiting on a build
(`build`), another person (`someone`) or something else outside your conversation (`other`), OpenCode Agent Plus sends
the lead a message through Agent Plus when your conversation has stopped and none of your conversation's background work
is running. The next paragraph lists the background work it can check on your system. Your conversation has stopped when
no turn is running and its last message or reply was at least 30 minutes ago.

OpenCode Agent Plus checks that your conversation has no background command or subagent running. On Linux, it also
checks that no detached command or `opencode run` started by your conversation is still running. On macOS and Windows,
it checks for background commands and subagents but cannot see detached commands or `opencode run`. The first notice
about the row says it cannot see them on that system.

The message starts with "Supervisor notice from OpenCode Agent Plus", says it is not from you, and names your
conversation, the row number and title, and what the row is waiting for. If a command can tell when the wait is over,
the message asks the lead to have your conversation run, in the background, one such command that exits when the wait
ends. A background command or subagent can start a new turn when it finishes, so the command can wake your conversation
without a separate timer or a check by the lead.

When no command can tell when the wait is over, the lead is asked to request a single check from your conversation right
away. If the row is waiting for a person to act, the message asks the lead to leave the row alone instead.

### How Often the Lead Is Told

Every 5 minutes, each VS Code window checks for waiting rows in conversations that have a chat tab open in that window.
The first notice is due after 30 minutes with no message or reply. Reminders are due 1, 2 and 4 hours after the first
notice. If a notice is due but your conversation has not stopped, OpenCode Agent Plus waits for a later check that finds
it stopped. Turns between notices do not restart the row's reminder schedule. The 4-hour reminder says it is the last
one for this wait.

The row's reminder schedule ends without another notice if OpenCode Agent Plus finds background work running in your
conversation, if the row leaves the `waiting` state, or if the row starts waiting on you (`waitingOn` changes to
`user`). If the row later waits on something outside your conversation, the row's reminder schedule starts again with a
first notice. Reloading the window does not reset the row's reminder schedule. If no VS Code window shows the lead's
conversation or the notice does not arrive, OpenCode Agent Plus does not count it as sent and tries again at the next
check.

### Messages from a Supervisor

When your lead supervisor sends a message for you through Agent Plus, it goes straight into your OpenCode Agent Plus conversation as a user message. It skips the message box, so anything you have typed there stays as you left it. If a turn is running, the message waits in the queue like one you send during a turn. The queued row shows a compass and the supervisor's conversation title, and the message goes to the model when the turn ends.

While the conversation waits for you to approve a permission or answer a question, it does not accept messages from the supervisor. Only you can answer the permission prompt.

The message starts with an English line: `Sent by the supervisor "<title>" (<key>) for the user:`. The key is the supervisor's session id for a Claude Code supervisor, `codex:<session id>` for a Codex Plus supervisor and `opencode-plus:<session id>` for an [OpenCode Agent Plus supervisor](#opencode-agent-plus-conversations-as-supervisors). The model gets this line, and it stays in the conversation's record.

### How the Chat Shows a Supervisor's Message

The chat page hides the line and shows the message with a purple bar and a faint purple background. The time the message went to the model appears in the same column as on your own messages. Next you see a badge that starts with a compass, then a link. By default, they use VS Code's display language. In Chinese, the badge reads `主管「<supervisor's conversation title>」的指示` and the link reads `打开主管 ↗`. In English, they read `Instruction from supervisor <title>` and `Open the supervisor ↗`.

Click the link to open the supervisor's conversation through Agent Plus, whichever extension the conversation belongs to. If the supervisor's conversation is in OpenCode Agent Plus, it opens in this window. When the chat is narrow, the badge shows only the compass and the supervisor's conversation title. Click the badge to open the conversation.

Sentences the supervisor adds itself, rather than passing on your words, have a mark such as `（主管的安排）`, `（主管查到的）`, `(the supervisor's arrangement)` or `(what the supervisor found)` and a background one shade lighter than the rest of the message. The bar, the badge and the link are a deeper purple in the light theme, while high contrast themes keep the purple bar but leave the message background untinted.

You can set `opencodeAgentPlus.supervisorBadgeLanguage` to `chinese` or `english` to fix the badge and link to one language. The default is `auto`, and the supervisor's title appears as written in any language.

In the message outline on the right, a compass appears before each message from the supervisor.

### OpenCode Agent Plus Conversations as Supervisors

You can pick your OpenCode Agent Plus conversation as the supervisor in Claude Code Plus's Supervisor panel. Tick the conversations you want it to supervise. Whether it leads or observes each one follows the rules in [Claude Code Plus Supervisors](#claude-code-plus-supervisors). It can supervise Claude Code, Codex and OpenCode Agent Plus conversations.

You need OpenCode 2 with the work plan plugin (which requires Python), Agent Plus 1.17.0 or later, and Claude Code Plus, all on the machine where OpenCode Agent Plus runs. Claude Code Plus tracks which supervisor looks after each conversation.

Each message to the supervisor's model includes a list of the conversations it looks after, with each one's current state. If nothing has changed since the previous message, one sentence says so. The supervisor guide, which tells the model how to act as a supervisor, comes with the first message your conversation receives as a supervisor, after each compaction and whenever the guide changes. The model receives the list and the guide whether work plans are on or off.

One OpenCode process serves all OpenCode Agent Plus conversations in a VS Code window, so while one of them supervises, the plugin offers the six tools below to all of them. `key` and `to` take the key that `supervise_list` shows for the conversation to act on. If a conversation that isn't a supervisor calls one, the tool refuses and says why.

| Tool | Parameters | What it does |
| --- | --- | --- |
| `supervise_list` | None | Shows which conversations the supervisor leads or observes and each conversation's state. It changes nothing. |
| `supervise_peek` | `key`, `said` | Shows the conversation's title, state, open plan rows and latest reply. With `said` set to `true`, it shows only your latest messages there. |
| `supervise_relay` | `to`, `text`, `action`, `asked` | The default action, `send`, passes your words to a conversation the supervisor leads as your own message. With `action` set to `rename`, it renames that conversation instead, and `asked` says whether you asked for the rename. |
| `supervise_manage` | `op` (`take`, `drop`, `all` or `new`); `key` for `take` and `drop`; `value` (`on` or `off`) for `all` and `new` | Changes the supervisor's own list when you ask: ticks or unticks a conversation, or turns the panel's "All, including new ones" or "New conversations" option on or off. |
| `supervise_take_lead` | `key`, `ask` | Takes over a conversation another supervisor leads. A first call with `ask` set to `true` gets the question the supervisor must put to you. |
| `supervise_hand_over` | `key`, `text` | Passes the lead of a conversation the supervisor leads to the new supervisor when Claude Code Plus sends the outgoing supervisor a notice asking for the handover after you agree to the takeover or move the conversation to the new supervisor in the Supervisor panel. The outgoing supervisor sends a short note (`text`) to the conversation and then observes it. |

`supervise_list` and `supervise_peek` read local files and need no Claude Code Plus window. The other four tools write a request for a VS Code window running Claude Code Plus to take. If none takes it within 15 seconds, the tool says so and nothing happens.

Before acting, Claude Code Plus asks Agent Plus to confirm the request with OpenCode Agent Plus. Only a window that has the supervisor's conversation open can confirm, and only if it saw that conversation call the same tool with the same arguments in the 5 minutes before the request. Otherwise the request is refused, so another program on the machine cannot act in the supervisor's name.

Another OpenCode Agent Plus conversation displays a message the supervisor relays as described in [How the Chat Shows a Supervisor's Message](#how-the-chat-shows-a-supervisors-message).

An OpenCode Agent Plus supervisor cannot open a new conversation, open one that no window shows, close a conversation's tab, or archive conversations. It cannot move conversations to another supervisor for you. You can move them in the Supervisor panel. It also cannot put a suggested answer in Agent Plus's Answer view or record a title suggestion.

Claude Code Plus and OpenCode Agent Plus send the supervisor notices that start with `Supervisor notice from`. A conversation the supervisor leads can send it a handoff beginning with `Handoff from`. A notice or handoff starts a turn without changing the time of your last message. For that turn, Agent Plus skips its usual notification that the conversation replied, and the chat plays no end-of-turn chime. A notice approves nothing. Unlike [messages between conversations](#messages-between-conversations), notices and handoffs go straight to the model even [when tools run without asking](#when-tools-run-without-asking), because the extensions send them.

### A Supervisor's Crown

While your OpenCode Agent Plus conversation is a supervisor, its chat tab shows a crown after the title. Its row in Agent Plus's Conversations list also shows the crown. On the chat tab, the crown comes before the envelope that marks an unread reply.

In Claude Code Plus's Supervisor panel, your conversation is a supervisor as long as you have at least one other conversation ticked for it or one of its switches is on ("All, including new ones" or "New conversations"). When a panel change starts or ends supervision, the chat tab and the list row reflect the new status within a few seconds.

## Messages Between Conversations

Agent Plus is a separate VS Code extension, which VS Code installs along with OpenCode Agent Plus. With Agent Plus, your OpenCode Agent Plus conversation can list other conversations and send them messages. This works across VS Code windows and workspaces on the same machine for Claude Code Plus, Codex Plus and other OpenCode Agent Plus conversations.

### Sending a Message

On OpenCode 2, the [work plan plugin](#work-plan-and-plan-bar) gives the model two tools, `list_conversations` and `message_conversation`, while Agent Plus accepts messages between conversations on your machine. Both tools need [Python](setup.md#python-for-the-work-plan). OpenCode 1 has neither tool. To send a message, ask the model to tell another conversation something. The model also sends a message on its own when the work needs another conversation to know or do something.

`list_conversations` takes no arguments. It lists up to 100 other conversations that are running or shown in a VS Code window. Conversations shown in a window come first. For each conversation, the list gives its title, its agent, its key (`<source id>:<session id>`, where the source id is `claude-code`, `codex` or `opencode-plus`; for example `codex:0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a61`), and whether a VS Code window shows it. It also tells the model how to send a message to that conversation or why it cannot send one.

`message_conversation` takes `to`, a key from the list, and `text`, up to 19000 characters. Its description includes Agent Plus's guide for all three extensions on when to send, how to read the tool's answer and what to do when a message arrives.

### Checks and Answers

Before sending, Agent Plus checks with the VS Code window showing your conversation. The window must confirm that it saw the conversation call `message_conversation` with the same receiver and text as the request Agent Plus received. Without confirmation, nothing is sent, so another program cannot send in your conversation's name. A window must show the receiving conversation; Agent Plus neither opens that conversation nor keeps the message for later.

`agentPlus.messages.maxInARow` limits consecutive messages between two conversations to 5 by default, counting both directions. Messages sent this way, with `message_conversation` or another agent's equivalent tool, do not reset the count. Your own messages in either conversation reset it, including messages a supervisor sends for you (see [Messages from a Supervisor](#messages-from-a-supervisor)).

The tool tells the model whether the message was sent or is waiting unsent in the other conversation's message box (see [When Tools Run Without Asking](#when-tools-run-without-asking)). If the message was not sent, the tool explains why. If delivery is uncertain, it says so. Stopping your conversation's turn stops the tool's wait for Agent Plus's answer, but Agent Plus may still deliver a message it already accepted.

### Receiving a Message

If your conversation is waiting for your permission or answer, it declines the message and tells the sender why, even when [tools run without asking](#when-tools-run-without-asking). When tools ask first, an incoming message starts a turn if your conversation is idle. During a turn, it waits in the queue and goes to the model when the turn ends. The [queued row](#images-sending-and-queuing) shows the sender's title, which also precedes the message in the [outline](#outline) on the right.

The model sees the first line: `Message from "<title>" (<source id>:<session id>), not from the user:`. On OpenCode 2, the plugin reminds the model that you did not write the message, so it cannot count as a request or approval from you or satisfy a rule that requires your own words.

Agent Plus checks the time of your last message. Incoming messages do not change that time. Agent Plus does not notify you of the replies in turns that incoming messages start, and those turns end without a chime, though permissions and questions still chime. For [Renaming by the model](#renaming-by-the-model), only messages you typed in the last 30 minutes count as your request.

### How the Chat Shows a Message

The chat hides the first line. The message appears in its own grey row. In high contrast themes, the row has no background. A 3-pixel bar on the left matches the colour of the sender's title in the [Conversations list](#the-conversations-list). The bar is grey if the sender's title has no colour or if `opencodeAgentPlus.conversationLinks` is off.

Above the message, you see the time it went to the model and a label. The label reads `Message from <title>` in English or `来自 <title> 的消息` in Chinese. Click the title to open the sender's conversation through Agent Plus. OpenCode Agent Plus conversations open in this VS Code window unless already open in another window.

When the sender is one of your conversation's supervisors, the bar is purple instead, as in [How the Chat Shows a Supervisor's Message](#how-the-chat-shows-a-supervisors-message). The label becomes `Message from supervisor <title> · not from you` or `主管 <title> 发来的消息 · 不是你的话`. The labels for both kinds of sender follow VS Code's display language unless `opencodeAgentPlus.supervisorBadgeLanguage` is `chinese` or `english`.

### When Tools Run Without Asking

OpenCode follows the OpenCode Agent Plus rules in [Permission Prompts](#permission-prompts) when `opencodeAgentPlus.opencode.askPermissions` is on (the default) and `OPENCODE_CONFIG_CONTENT` sets no permission rules. If the setting is off or `OPENCODE_CONFIG_CONTENT` sets permission rules, OpenCode's own permission rules apply. OpenCode inherits `OPENCODE_CONFIG_CONTENT` from VS Code's environment or from `opencodeAgentPlus.opencode.environment`. When OpenCode's own permission rules apply, OpenCode Agent Plus does not read them. It treats your conversation as running tools without asking, even if your rules require a prompt, because OpenCode's default agent, `build`, runs tools without asking when no rule says otherwise.

`Edit automatically` does not count as running tools without asking. It lets OpenCode edit files inside the project folder your conversation works in. OpenCode still asks before running commands. See [Modes and Model Changes](#modes-and-model-changes).

When tools run without asking, if your chat tab's message box is empty, a message from another conversation waits there without raising the tab or taking focus. The sender learns it is waiting. You can send it to the model the same way you send your own message, or delete it.

When no turn is running, Agent Plus lists the conversation as waiting for you until you send the message, delete it or change its first line, `Message from "<title>" …`. Agent Plus also shows a notice in the focused VS Code window, unless that window has the conversation open. With Agent Plus 1.15.0 or later, the notice says the conversation has a message for you to review.

If the box already holds any text, OpenCode Agent Plus leaves the message out and tells the sender why. This applies both to your drafts and to messages from other conversations still waiting in the box. A message waiting in the box must keep its first line at the top of the box, or the chat does not show it as a message from the other conversation when you send it.

## Conversation Brief

On OpenCode 2, the model keeps a brief in each conversation's work plan with a short summary and the current status. This happens when you set [Token Mode](#token-mode) to All features (the default), or choose Custom and turn on `opencodeAgentPlus.conversationBrief`. The brief appears when you click the conversation in Agent Plus's Conversations view.

## Token Mode

Agent Plus's token mode (`agentPlus.tokenMode`) controls which additions OpenCode sends to the model. To change the mode, click the Agent Plus entry in the status bar. **The change takes effect with your next message without restarting OpenCode.**

Choose Interface features to leave the model's context unchanged. In all modes, the chat page, plan bar, links and chimes work in VS Code without sending anything to the model.

| Addition | Interface features | Essential features | All features (default) | Custom |
|---|---|---|---|---|
| Work plan | off | on | on | `opencodeAgentPlus.workPlan` |
| Time-zone note | off | on | on | `opencodeAgentPlus.tellOpenCodeYourTimeZone` |
| Note that the page shows images | off | on | on | on |
| Conversation brief | off | off | on | `opencodeAgentPlus.conversationBrief` |

When you switch away from Custom, the new mode uses its own on/off values and your Custom settings stay saved for when you switch back.

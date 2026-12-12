# Writing a Message

You write to the model in the message box at the bottom of the chat tab, where you can also attach files, selected lines and images.

![The message box with the selected lines of an open file attached as a pill](../images/shots/message-box.png)

## Commands and Files in the Message

Type `/` at the start of the input box to list OpenCode's commands, such as `/compact`, which summarizes older turns. Use the arrow keys to highlight a command, then press Enter or Tab to complete its name.

You can search for a workspace file by typing `@` at the start of your message or after a space. The list shows up to 50 matches and skips `node_modules`, `.git` and files hidden by `files.exclude` or `search.exclude`. Choose a file to insert `@<relative path>`, its path within the workspace, into your message.

## Files and Selections from the Editor

By default, your message includes the lines you select in the editor or, if you select nothing, the file in the editor you used last. A pill in the row below the input box shows the file name or the file and line range, such as `extension.js:12-20`. It is highlighted while that file or selection goes with your message; click its × to leave it out of this message only. To keep the current selection with the message even after you select other lines, click the pill.

In an editor, press Alt+K to insert a reference to the current file into the input box of the frontmost chat tab (the one you used last). If you select lines first, the reference includes their range, as in `@<path>#L12-20`. The Command Palette lists `OpenCode Agent Plus: Insert @-Mention Reference`, the command Alt+K runs, only while an editor is open. To insert the same kind of reference, choose Add to Conversation from the context menu in the editor or on one or more selected files in the Explorer.

When the editor reports an error or warning, you can choose Fix with OpenCode Agent Plus from its quick fixes. It appends the file, line and problem to any text in the frontmost chat tab's input box so you can review the draft before sending it.

## Moving Between the Editor and the Chat Tab

When a text editor has focus, press Cmd+Esc on macOS, Win+Esc on Windows, or Super+Esc on Linux to focus the frontmost chat tab's input box. You can also run the same command, `OpenCode Agent Plus: Focus the Message Box`, from the Command Palette. If no chat tab is open, the shortcut opens a new conversation.

In a chat tab, the same shortcut runs `OpenCode Agent Plus: Back to the Editor`. This command is not in the Command Palette. If you used the Claude Code extension's panel more recently than the OpenCode Agent Plus chat tab, that extension handles Cmd+Esc and Alt+K.

## Dragging Files onto a Chat Tab

Hold Shift as you drag files from the Explorer or an editor tab and drop them anywhere on the chat tab's page; without Shift, VS Code handles the drop itself. If the tab accepts the file, the whole tab shows a tint, a dashed border and the label "Drop to attach as context" while you drag. The input box gets an `@` reference to each file. The chat tab skips folders, and if you drop only folders, a note says "A folder cannot be added to a conversation; add the files in it."

Shift-drag also works anywhere on the chat tab for image files from outside VS Code. If you drop other files from outside VS Code, a note above the input box names them and says that only images can be attached.

## Images

Paste images into the input box, use its + button to choose files, or [drag image files onto the chat tab](#dragging-files-onto-a-chat-tab). A message can carry up to 8 images, each up to 5 MB, and needs no text. Each image appears as a thumbnail in the input box until you send the message, then as an "Image" label in the sent message.

## Sending, Queuing and Stopping

By default, Enter sends and Shift+Enter starts a new line. Turn on `opencodeAgentPlus.useCtrlEnterToSend` to send with Ctrl+Enter (Cmd+Enter on macOS) and use Enter for new lines.

If you send a message while a turn is running, it waits in a "Queued" row until the turn ends, then sends. To end the turn and discard all messages queued behind it, click Stop or press Esc while the chat page has focus. If a pop-up list or box is open, Esc closes it first.

If the turn is still running 10 seconds after you stop it, OpenCode Agent Plus ends it. An error notice at the end of the turn explains the timeout and says OpenCode will restart. The restart happens immediately unless other conversations in this window have turns running, in which case it waits until those turns end.

Any message you send in this conversation before the restart stays on hold. While it waits, you can click Stop to end that message's turn at once without sending it to OpenCode. Otherwise, it is sent automatically after the restart.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `opencodeAgentPlus.attachOpenFile` | On | When you select no lines, sends a reference to the file in the editor you used last with your messages. When off, only the lines you select are sent automatically, if `opencodeAgentPlus.attachSelection` is on. |
| `opencodeAgentPlus.attachSelection` | On | Sends the lines you select in the editor with your messages. When off, add them by clicking the pill under the input box or with Alt+K. |
| `opencodeAgentPlus.useCtrlEnterToSend` | Off | Sends with Ctrl+Enter (Cmd+Enter on macOS), so that Enter starts a new line. |
| `opencodeAgentPlus.showFixActions` | On | Shows Fix with OpenCode Agent Plus among the quick fixes where the editor reports an error or a warning. |
| `opencodeAgentPlus.autosave` | On | Saves edited files before a message is sent or a permission request is allowed, so that OpenCode works with the text you see in the editor. |

## See Also

- [Permission requests and questions](permissions-and-questions.md)
- [Chat tabs and windows](tabs.md#queued-messages-when-the-window-closes) for what happens to queued messages when the window closes

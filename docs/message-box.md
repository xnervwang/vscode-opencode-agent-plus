# Writing a Message

Use the message box at the bottom of the chat tab to write and send a message to the model.

![The message box with the selected lines of an open file attached as a pill](../images/shots/message-box.png)

## Commands and Files in the Message

Type `/` at the start of the input box to list OpenCode's commands, such as `/compact`, which summarizes older turns. Use the arrow keys to highlight a command, then press Enter or Tab to complete its name.

You can search for a workspace file by typing `@` at the start of your message or after a space. The list shows up to 50 matches and skips `node_modules`, `.git` and files hidden by `files.exclude` or `search.exclude`. Choosing a file inserts `@<relative path>`, its path within the workspace, into your message. Leave it in the text to send the file reference.

## Files and Selections from the Editor

By default, your message includes the lines you select in the editor (`opencodeAgentPlus.attachSelection`) or, if you select nothing, the file in the editor you used last (`opencodeAgentPlus.attachOpenFile`). A pill (a small rounded button) in the row below the input box shows the file name or the file and line range, such as `extension.js:12-20`. It is highlighted while that file or selection goes with your message; click its × to leave it out of this message only. To keep the current selection with the message even after you select other lines, click the pill.

In an editor, press Alt+K to insert a reference into the input box of the frontmost chat tab (the one you used last); it points to the current file or, if you selected lines, to that range (for example, `@<path>#L12-20`). While an editor is open, you can also run the same command, `OpenCode Agent Plus: Insert @-Mention Reference`, from the Command Palette. Add to Conversation inserts the same kind of reference from the editor's context menu or from the Explorer's context menu for one or more files.

When the editor reports an error or warning, you can choose Fix with OpenCode Agent Plus (`opencodeAgentPlus.showFixActions`) from its quick fixes. It appends the file, line and problem to any text in the frontmost chat tab's input box so you can review the draft before sending it.

## Moving Between the Editor and the Chat Tab

When a text editor has focus, press Cmd+Esc on macOS, the Windows key with Esc on Windows, or Super+Esc on Linux to focus the frontmost chat tab's input box. You can also run the same command, `OpenCode Agent Plus: Focus the Message Box`, from the Command Palette. If no chat tab is open, the shortcut opens a new conversation.

In a chat tab, the same shortcut runs `OpenCode Agent Plus: Back to the Editor` to return you to the editor. This command is not in the Command Palette. If you used the Claude Code extension's panel more recently than the OpenCode Agent Plus chat tab, the Claude Code extension handles Cmd+Esc and Alt+K.

## Dragging Files onto a Chat Tab

Hold Shift as you drag files from the Explorer or an editor tab and drop them anywhere on the chat tab's page. If the tab accepts the file, the whole tab shows a tint, a dashed border and the label "Drop to attach as context" while you drag. The input box gets an `@` reference to each file. Without Shift, VS Code handles the drop itself. The chat tab skips folders. If you drop only folders, a note says "A folder cannot be added to a conversation; add the files in it."

Shift-drag also works anywhere on the chat tab for image files from outside VS Code. These images are attached to the message the same way as [images you paste into the input box](#images). The tab skips other files dropped from outside VS Code. A note above the input box names them and says that only images can be attached.

## Images

Paste images into the input box, use its + button to choose files, or [drag image files onto the chat tab](#dragging-files-onto-a-chat-tab). A message can contain up to 8 images of up to 5 MB each, even if you leave the text empty. Before you send, you see a thumbnail for each image. In the sent message, each image appears as an "Image" label.

## Sending, Queuing and Stopping

By default, Enter sends and Shift+Enter starts a new line. With `opencodeAgentPlus.useCtrlEnterToSend` on, Enter starts a new line and Ctrl+Enter (Cmd+Enter on macOS) sends.

If you send a message while a turn is running, it waits in a "Queued" row until the turn ends, then sends. Click Stop to end the turn and discard all messages queued behind it without sending them. Pressing Esc while the chat page has focus also ends the turn and discards the queued messages. If a list or box is open, Esc closes it first.

If the turn is still running 10 seconds after you click Stop or press Esc, OpenCode Agent Plus ends it. An error notice at the end of the turn says that OpenCode did not stop the turn within 10 seconds, so OpenCode Agent Plus ended it here and will restart OpenCode. OpenCode Agent Plus restarts OpenCode at once if no other conversation in this window has a turn running, or once those turns end.

If you send a message in this conversation before OpenCode restarts, the message waits. You can click Stop while it waits to end that message's turn immediately without sending it to OpenCode. Otherwise, OpenCode Agent Plus sends the waiting message automatically.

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

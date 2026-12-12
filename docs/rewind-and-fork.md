# Rewind and Fork

You can rewind a conversation to an earlier point or fork it to continue from that point in a separate conversation.

## Rewinding

On OpenCode 2, you can rewind an idle conversation to just before one of your messages. **In a Git repository, OpenCode restores files before you confirm.** Outside one, rewinding changes only the conversation.

1. Hover over one of your messages and choose Rewind to here.
2. Review the dialog. It lists the files OpenCode removed, changed back or restored, with counts of lines added and removed. If the window closes while the dialog is open, see [Limits](#limits).
3. Choose Rewind to put the selected message's text back in the input box and remove that message and all later ones from the conversation. If you cancel, the conversation stays intact and OpenCode restores the files to their state before the rewind.

## Forking

In OpenCode 1 and 2, Fork Conversation creates a copy of the whole conversation and opens it in a new tab. On OpenCode 2, hover over one of your messages and choose Fork from here to copy only the conversation before that message into a new tab, with the message's text in its input box.

To copy the whole conversation, right-click the conversation row in Agent Plus's [Conversations list](conversations-list.md), the chat tab or the chat page, then choose Fork Conversation. You can also use the editor title's `...` menu or run `OpenCode Agent Plus: Fork Conversation` from the Command Palette with the chat tab active.

## Limits

- If the window closes while the confirmation dialog is open, the rewind stays pending in OpenCode. What OpenCode does with the pending rewind later has not been tested.
- Rewind uses an interface that OpenCode marks as experimental, so Rewind may stop working after an OpenCode update.
- Rewind and Fork from here need [OpenCode 2](opencode-versions.md).

## See Also

- [Chat tabs and windows](tabs.md)

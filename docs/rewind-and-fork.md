# Rewind and Fork

Rewind lets you revise an earlier message by taking the conversation back to just before you sent it. If you want to keep the original conversation, you can fork it instead, which copies it into a new tab, and continue there.

## Rewinding

You can rewind only while no turn is running in the conversation. **In a Git repository, OpenCode restores files before you confirm.** Outside a Git repository, only the conversation is rewound.

1. Hover over one of your messages and choose Rewind to here.
2. Review the dialog, which lists the files OpenCode removed, changed back or restored, with counts of lines added and removed.
3. Choose Rewind to put the selected message's text back in the input box and remove that message and all later ones from the conversation. If you cancel, the conversation stays intact and OpenCode restores the files to their state before the rewind.

## Forking

Fork Conversation creates a copy of the whole conversation and opens it in a new tab. To copy only part of it, hover over one of your messages and choose Fork from here. The new tab contains only the conversation before that message. Its input box has the text of the message you chose.

Fork Conversation is in the right-click menu of the conversation row in Agent Plus's [Conversations list](conversations-list.md), of the chat tab and of the chat page. You can also use the editor title's `...` menu or run `OpenCode Agent Plus: Fork Conversation` from the Command Palette with the chat tab active.

## Limits

- If the VS Code window closes while the confirmation dialog is open, the rewind stays pending in OpenCode. What OpenCode does with the pending rewind later has not been tested.
- Rewind relies on an interface that OpenCode marks as experimental and may stop working after an OpenCode update.
- Rewind and Fork from here need [OpenCode 2](opencode-versions.md).

## See Also

- [Chat tabs and windows](tabs.md)

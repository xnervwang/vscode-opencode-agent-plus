# Links and Images in Replies

You can open links and view images in the model's replies in the chat tab.

![A reply that links the files it changed, followed by the output of the test run](../images/shots/file-links.png)

## Links to Other Conversations

When a reply mentions one of your other conversations, its session ID or its title in corner brackets (「title」) becomes a link. A title without corner brackets becomes a link if it is at least 10 characters wide, counting each Chinese, Japanese or Korean character as two. With Agent Plus, replies can also link to your Claude Code and Codex conversations. OpenCode Agent Plus skips code blocks and existing links. To turn off conversation links, disable `opencodeAgentPlus.conversationLinks`.

Hover over a conversation link to see which agent it belongs to, part of its session ID and when it was last active. Click to open the conversation in this window. If another window already has it open, Agent Plus brings that window forward. Links to Claude Code or Codex conversations open in the corresponding extension.

## Images in Replies

Replies can display PNG, JPEG, GIF, WebP and SVG images up to 8 MB in any token mode. To display an image, the reply must use Markdown image syntax (`![description](address)`) with an absolute file path or a `file://` address. PNG, JPEG, GIF and WebP images can also use a `data:` address. SVG images display only from a file. A path written as plain text appears as a file link. Relative paths and web addresses stay as links, and OpenCode Agent Plus does not fetch images from the web.

On OpenCode 2, OpenCode Agent Plus tells the model that replies can display images unless you choose Interface features for [token mode](token-costs.md). When it sends that note, it also asks the model to save each image in the conversation's own folder and include its absolute path in the reply. The folder is `~/.opencode-agent-plus/scratch/<session id>/` on the machine where OpenCode runs. Deleting the conversation also removes this folder; see [Archiving and deleting](conversations-list.md#archiving-and-deleting).

## File Links

A path in a reply becomes a link if the file exists and the path is absolute or relative to a workspace folder or the conversation's folder. The path can include a line number or a line and column, as in `src/app.js:12`, `src/app.js:12:5` or `src/app.js#L12`.

In inline code, the path must be the only content to become a link. Paths inside code blocks and existing links stay unchanged. The file name in a read, edit or write tool row is also a link; click a file link to open the file in an editor beside the chat at the specified line, if given.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `opencodeAgentPlus.conversationLinks` | On | Turns another conversation's title or session ID in a reply into a link that opens that conversation. With Agent Plus, conversations of its other agents are linked too. |

## See Also

- [Token costs](token-costs.md) for the note about images
- [Remote-SSH](remote-ssh.md): images and files come from the machine where OpenCode runs

# Links and images in replies

From a reply in the chat tab, you can go straight to a file or another conversation the model mentions, and see the images the reply includes.

![A reply with links to the files the model changed, followed by the output of the test run](../images/shots/file-links.png)

## Links to other conversations

When a reply mentions one of your other conversations, its session ID or its title in corner brackets (「title」) becomes a link. A title without corner brackets needs to be at least 10 characters wide, counting each Chinese, Japanese or Korean character as two. Mentions in code blocks and existing links are not linked. With Agent Plus, replies can also link to your Claude Code and Codex conversations. To turn off conversation links, disable `opencodeAgentPlus.conversationLinks`.

Hover over a conversation link to see its agent, part of its session ID and when it was last active. Click to open the conversation in this window. If another window already has it open, Agent Plus brings that window forward. Links to Claude Code or Codex conversations open in the corresponding extension.

## Images in replies

Replies can display PNG, JPEG, GIF, WebP and SVG images up to 8 MB in any [token mode](token-costs.md). To display an image, the reply must use Markdown image syntax (`![description](address)`) with an absolute file path or a `file://` address. All of these formats except SVG can also use a `data:` address. A path written as plain text appears as a file link. Relative paths and web addresses stay as links, and OpenCode Agent Plus does not fetch images from the web.

On OpenCode 2, OpenCode Agent Plus tells the model that replies can display images unless you choose Interface features for [token mode](token-costs.md). When it sends that note, it also asks the model to save each image in the conversation's own folder and include the image's absolute path in the reply. The folder is `~/.opencode-agent-plus/scratch/<session id>/` on the machine where OpenCode runs. Deleting the conversation also removes this folder; see [Archiving and deleting](conversations-list.md#archiving-and-deleting).

## File links

OpenCode Agent Plus links paths to existing files in replies. The path can be absolute or relative to a workspace folder or the conversation's folder, and can include a line number or a line and column, as in `src/app.js:12`, `src/app.js:12:5` or `src/app.js#L12`.

In inline code, a path is linked only when it is all the inline code contains. Paths inside code blocks and existing links are not linked. You can also click the file name in a read, edit or write [tool row](chat-page.md#replies-thinking-and-tool-rows). Any file link opens the file in an editor beside the chat, at the specified line if the link includes one.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `opencodeAgentPlus.conversationLinks` | On | Turns another conversation's title or session ID in a reply into a link that opens that conversation. With Agent Plus, Claude Code and Codex conversations are linked too. |

## See also

- [Token costs](token-costs.md) for the note about images
- [Remote-SSH](remote-ssh.md): images and files come from the machine where OpenCode runs

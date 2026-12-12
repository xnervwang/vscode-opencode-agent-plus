# Models, Modes and Effort

You choose the starting model for new conversations. In each conversation, you can change the model and [mode](#modes) and set how much the model reasons (its effort), if the model offers that.

![The model list with OpenCode's free models and the selected one ticked](../images/shots/model-list.png)

## Choosing a Model

Under the message box, a pill shows your model followed by the effort in grey. The Effort drop-down lets you choose how much the model reasons. Click the model to open a list over the message box, as wide as the box, and start typing in the filter at the top. Each word you type must match part of the model's name, ID, provider or Bedrock geography (described below). Typing `luna india` leaves only the India variant of GPT-5.6 Luna.

Connect a provider… and Reload the model list stay below the filter. The models scroll separately beneath them, grouped by provider and sorted by name within each group.

Amazon Bedrock offers many models across geographies: Global, US, EU, APAC (Asia Pacific), JP (Japan), AU (Australia), India, Canada and GovCloud. Each geography has its own model ID prefix, such as `global.`, `us.` or `eu.`. Many models also have an ID without a prefix, shown as In-Region, which calls the model in the AWS Region OpenCode uses. Each model has one row with the geography omitted from its name and the available geographies in grey on the right.

Click the model to see a row for each geography with its model ID in grey, then select the geography you want. If the model has only one variant, clicking the model row selects it directly. Your current model is in bold with a check mark, and its row is unfolded when the list opens. In the list:

- Up and Down move between rows.
- Enter selects the highlighted model, or unfolds or folds its row.
- With the filter empty, Right unfolds the highlighted row and Left folds it.
- Esc closes the list and returns you to the message box.

## OpenCode's Free Models

With `opencodeAgentPlus.openCodeModels` set to `auto` (the default), the list includes OpenCode's free models until you connect another provider. These models run on opencode.ai; set `opencodeAgentPlus.openCodeModels` to `show` to keep them listed or `hide` to leave them out.

## Modes

Use the mode pill near the right end of the row below the input box to choose Ask before edits, Edit automatically or Plan; in Plan mode, OpenCode explores your project and plans changes without editing project files. With Edit automatically, OpenCode can edit files inside the project folder the conversation works in (shown under [Session information](chat-page.md#session-information)) without asking, but it still asks before running commands, making web requests or accessing paths outside that folder. When [tools run without asking](permissions-and-questions.md#when-tools-run-without-asking), the pill offers Bypass permissions instead of Ask before edits and Edit automatically.

## What Each Conversation Remembers

Each conversation keeps the model, mode and effort you choose in its chat tab when you close and reopen the tab or reload the window. OpenCode 1 records your choices only when you send a message with them. Until then, OpenCode Agent Plus keeps your choices in `~/.opencode-agent-plus/opencode-choices.json` and restores them when you reopen the conversation. It removes the choices from that file when you send a message or after 30 days, whichever comes first.

A model that does not support your chosen effort uses its default effort, and OpenCode Agent Plus restores your choice when you switch back to a model that supports it. Changes to the model, effort or Plan mode take effect with your next message, even if you make them during a turn. Switching between Ask before edits and Edit automatically takes effect at once, including for the next request in a running turn.

## The Model for New Conversations

Run `OpenCode Agent Plus: Choose Model for New Conversations` from the Command Palette and pick from the models OpenCode offers, grouped by provider. Your choice is saved in `opencodeAgentPlus.model` in your user settings and applies only to new conversations.

If `opencodeAgentPlus.model` is empty when you send your first message in a new conversation, OpenCode Agent Plus asks you to pick a model. It saves your choice in the setting for later conversations.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `opencodeAgentPlus.model` | Empty | The starting model for new conversations, as `provider/model`, such as `amazon-bedrock/us.xai.grok-4.7`. Empty: OpenCode Agent Plus asks you to choose a model when you send your first message. Existing conversations keep their own models. |
| `opencodeAgentPlus.openCodeModels` | `auto` | Whether the chat tabs' model lists and Choose Model for New Conversations include OpenCode's free models: `auto` while no other provider is connected, `show` always, `hide` never (it also turns off OpenCode's own provider). With `auto` or `hide`, a free model a conversation already uses stays in its list. |

## Limits

- On OpenCode 2, once Bedrock shows as connected, the model list includes OpenCode's whole Bedrock catalog. You may see models your account or Region cannot call. See [Amazon Bedrock](providers.md#amazon-bedrock).

## See Also

- [Connecting a model provider](providers.md)
- [Reply figures](chat-page.md#reply-figures), which name the model and effort of each reply

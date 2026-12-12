# Models, Modes and Effort

You can choose the model and mode for each conversation and set the effort level when the model offers one. You can also choose the model that new conversations start with.

![The model list with OpenCode's free models and the selected one ticked](../images/shots/model-list.png)

## Choosing a Model

Under the message box, a pill shows your model followed by the effort in grey. The Effort drop-down lets you choose how much the model reasons. It appears only if OpenCode offers effort levels for your model. Click the model to open a list over the message box, as wide as the box, and start typing in the filter at the top. Each word you type must match part of the model's name, ID, provider or Bedrock geography (described below). Typing `luna india` leaves only the India variant of GPT-5.6 Luna.

Connect a provider… and Reload the model list stay below the filter. The models scroll separately beneath them, grouped by provider and sorted by name within each group.

Amazon Bedrock offers many models across geographies: Global, US, EU, APAC (Asia Pacific), JP (Japan), AU (Australia), India, Canada and GovCloud. Each geography has its own model ID prefix, such as `global.`, `us.` or `eu.`. Many models also have an ID without a prefix, shown as In-Region, which calls the model in the AWS Region OpenCode uses. Each model has one row with the geography omitted from its name and the available geographies in grey on the right.

Clicking a row shows one row per geography, each with its model ID in grey. Click the row for the geography you want. If the model has only one variant, clicking the model row selects it directly. Your current model appears in bold with a check mark, with its row unfolded when the list opens. In the list:

- Up and Down move between rows.
- Enter selects the highlighted model, or unfolds or folds its row.
- With the filter empty, Right unfolds the highlighted row and Left folds it.
- Esc closes the list and returns you to the message box.

## OpenCode's Free Models

By default (`opencodeAgentPlus.openCodeModels` set to `auto`), the list shows OpenCode's free models (which run on opencode.ai) until you connect another provider; `show` always lists them, and `hide` leaves them out even before you connect another provider, but with either `auto` or `hide`, a free model your conversation already uses stays in that conversation's model list.

## Modes

Use the mode pill near the right end of the row below the input box to choose Ask before edits, Edit automatically or Plan; in Plan mode, OpenCode explores your project and plans changes without editing project files. With Edit automatically, OpenCode can edit files inside the project folder the conversation works in (shown under [Session information](chat-page.md#session-information)) without asking, but it still asks before running commands, making web requests or accessing paths outside that folder. When [tools run without asking](permissions-and-questions.md#when-tools-run-without-asking), the pill offers Bypass permissions instead of Ask before edits and Edit automatically.

## What Each Conversation Remembers

Each conversation keeps the model, mode and effort you choose in its chat tab when you close and reopen the tab or reload the window. The `opencodeAgentPlus.model` setting sets only the starting model for new conversations. To change it, run `OpenCode Agent Plus: Choose Model for New Conversations`. OpenCode 1 records your choices only when you send a message with them. Until then, OpenCode Agent Plus keeps your choices in `~/.opencode-agent-plus/opencode-choices.json` and restores them when you reopen the conversation. It removes the choices from that file when you send a message or after 30 days, whichever comes first.

If you switch to a model that does not support your chosen effort, it uses its default effort. When you switch back to a model that supports your choice, OpenCode Agent Plus restores it. Changes to the model, effort or Plan mode take effect with your next message, even if you make them during a turn. Switching between Ask before edits and Edit automatically takes effect at once, including for the next request in a running turn.

## The Model for New Conversations

Run `OpenCode Agent Plus: Choose Model for New Conversations` and pick from the models OpenCode offers, grouped by provider. Your choice is saved in `opencodeAgentPlus.model` in your user settings. New conversations start with that model. Existing conversations keep their own model.

If `opencodeAgentPlus.model` is empty, you are asked to pick a model before your first message in a new conversation is sent. That choice is saved in the setting for later conversations.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `opencodeAgentPlus.model` | Empty | The starting model for new conversations, as `provider/model`, such as `amazon-bedrock/us.xai.grok-4.7`. Empty: OpenCode Agent Plus asks you to choose a model when you send your first message. Existing conversations keep their own models. |
| `opencodeAgentPlus.openCodeModels` | `auto` | Whether the chat tabs' model lists and Choose Model for New Conversations include OpenCode's free models: `auto` while no other provider is connected, `show` always, `hide` never (it also turns off OpenCode's own provider). With `auto` or `hide`, a free model a conversation already uses stays in its list. |

## Limits

- You see the effort list only for models for which OpenCode offers effort levels.
- On OpenCode 2, once OpenCode shows Bedrock as connected, the model list includes OpenCode's whole Bedrock catalog. You may see models your account or Region cannot call. See [Amazon Bedrock](providers.md#amazon-bedrock).

## See Also

- [Connecting a model provider](providers.md)
- [Reply figures](chat-page.md#reply-figures), which name the model and effort of each reply

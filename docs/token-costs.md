# Token costs

Some OpenCode Agent Plus features add text to the requests sent to the model, and that text costs tokens. Your Agent Plus token mode controls which additions are on; [Agent Plus: Token costs](https://github.com/xnervwang/vscode-agent-plus/blob/main/docs/token-costs.md) explains the modes and how to switch between them.

## How additions stay in the context

A tool's description goes with each request to the model, including each step of a turn that calls tools. Text added to a message stays with it: OpenCode sends the text again with each later request until compaction replaces the message with a summary. The [end-of-turn reminder](work-plan.md#how-the-model-keeps-the-plan) stays in the context the same way.

For example, if the conversation brief is on and each of your 100 messages got the one-line plan text, the 100th message carries about 8.6k tokens of plan text in its context. On OpenCode 1, the plugin adds nothing.

## What each token mode turns on

All features is Essential features plus the brief.

| Addition | Interface features | Essential features | All features (default) | Custom |
| --- | --- | --- | --- | --- |
| Work plan: the plan tools and the plan text | off | on | on | `opencodeAgentPlus.workPlan` |
| Conversation brief | off | off | on | `opencodeAgentPlus.workPlan` and `opencodeAgentPlus.conversationBrief` |
| Time-zone note | off | on | on | `opencodeAgentPlus.tellOpenCodeYourTimeZone` |
| Note that replies can show images | off | on | on | on |
| Note naming the lead supervisor, and `steward_handoff` | off | on | on | `opencodeAgentPlus.workPlan` |
| `set_title` tool | off | on | on | on |
| Message tools, while Agent Plus takes messages on this machine | off | on | on | on |
| Note on a message from another conversation | off | on | on | on |
| Supervisor tools, conversation list and guide, while a conversation supervises | off | on | on | on |
| OpenCode's todo list tool | `opencodeAgentPlus.todoList` | `opencodeAgentPlus.todoList` | `opencodeAgentPlus.todoList` | `opencodeAgentPlus.todoList` |
| [Skill search](#skill-search): the note and the `skill-search` skill | off | `agentPlus.skillSearch` is `on` | `agentPlus.skillSearch` is `on` | `agentPlus.skillSearch` is `on` |

When you select Interface features, the change takes effect with your next message. The plugin stays loaded in OpenCode, but it offers the model no tools and adds nothing to messages. Earlier messages still include any text the plugin already added. You can turn OpenCode's own todo list tool on or off with `opencodeAgentPlus.todoList` in any token mode.

Without Python, the plugin's scripts add nothing. Requests still carry the tool descriptions and, when they apply, the note naming the lead and the supervisor guide.

If you change `opencodeAgentPlus.workPlan`, `opencodeAgentPlus.conversationBrief` or `opencodeAgentPlus.tellOpenCodeYourTimeZone` outside Custom, a notification says the change has no effect and offers a Switch to Custom button.

## Sizes of the additions

With work plans, the brief and messages on, tool descriptions (`set_title`, the plan, brief and message tools, and `todowrite`) add about 3,900 tokens to each request; the supervisor guide is the largest single addition at about 11,100 tokens. Sizes are estimates: characters divided by four.

| Addition | Sent | About |
| --- | --- | --- |
| `set_title` tool | Every request | 1,200 tokens |
| Plan tools `add_row` and `set_row` | Every request | 750 tokens |
| Brief tools `set_summary` and `set_status` | Every request, while the brief is on | 330 tokens |
| `steward_handoff` tool | Every request, while a conversation in the window has a lead | 200 tokens |
| Message tools (`list_conversations`, `message_conversation`) | Every request | 1,400 tokens |
| Supervisor tools (six `supervise_*` tools) | Every request, while a conversation in the window supervises | 700 tokens |
| OpenCode's `todowrite` tool | Every request | 250 tokens |
| Work plan, in full | The first message and the first after each compaction | 500 to 1,500 tokens, depending on the rows |
| Work plan, rows that changed | A message after the rows changed | 350 to 1,000 tokens |
| Work plan, unchanged | Other messages | 70 to 90 tokens |
| Time-zone note | When your zone differs from that of OpenCode's machine: the first message, after a compaction, a date or offset change, or 100,000 more tokens of context | 80 tokens |
| Note that replies can show images | The first message and the first after each compaction | 110 tokens |
| Note on a message from another conversation | Each such message | 110 tokens |
| Note naming the lead | In full on the first message, after a lead change and after a compaction; one line on other messages | 280 to 360 tokens in full, 80 to 100 as a line |
| Supervisor's list of conversations | Each message to a supervisor | 170 tokens plus 45 per conversation; 90 when the list has not changed |
| Supervisor guide | A supervisor's first message, the first after each compaction, and after the guide changes | 11,100 tokens |
| Plan in the compaction request | The request that writes the summary | Up to 1,600 tokens |
| Reminder to read the plan after a compaction | The first message after a compaction | 210 tokens |
| End-of-turn plan reminder | After a turn, when something in the plan is due | 150 to 500 tokens |
| `skill-search` skill, while `agentPlus.skillSearch` is `on` | Every request | 80 tokens |
| Skill search note, while `agentPlus.skillSearch` is `on` | The first message, the first after each compaction, and the next message after you turn it on | 100 tokens |
| Skill search results | Each search the model runs | 250 to 500 tokens |

## Skill search

OpenCode sends every skill's name and full description with each request. The default `agentPlus.skillSearch` value, `auto`, enables search only when an agent omits skills or cuts descriptions short, so it never enables search in OpenCode. To use skill search with OpenCode, set `agentPlus.skillSearch` to `on`. Claude Code Plus, Codex Plus and OpenCode Agent Plus share this setting. See [Agent Plus: Skill search](https://github.com/xnervwang/vscode-agent-plus/blob/main/docs/skill-search.md) for how the model uses the search command to find and load a skill.

With `on`, the plugin adds a `skill-search` skill that tells the model when to search and how to choose keywords. Its name and description add about 80 tokens to each request. With `auto` or `off`, the plugin does not add that skill. The Interface features token mode turns skill search off regardless of the setting.

On each message you send, the plugin reads the OpenCode instance's skill list. It searches skills that OpenCode offers the model: each must have a description and a `SKILL.md` file on disk. OpenCode does not filter this list by your conversation's permissions, so a search can name a skill that OpenCode then refuses to load.

OpenCode 1 has no skill list for the plugin to read, so skill search does nothing there. Like the work plan, skill search runs the plugin's Python scripts and requires Python 3.

## Turning additions off

| What | How |
| --- | --- |
| Everything OpenCode Agent Plus adds to the model's context | Choose Interface features as the token mode. |
| Work plan | Choose Custom and turn off `opencodeAgentPlus.workPlan`. |
| Conversation brief | Choose Custom and turn off `opencodeAgentPlus.conversationBrief`. |
| Time-zone note | Choose Custom and turn off `opencodeAgentPlus.tellOpenCodeYourTimeZone`. |
| Skill search | Leave `agentPlus.skillSearch` at `auto`, or set it to `off`. |
| Note about images in replies | Choose Interface features. This note has no separate switch. |
| `set_title` and the message tools | Choose Interface features. They have no separate switch. |
| OpenCode's todo list tool | Turn off `opencodeAgentPlus.todoList`. |
| Sending the open file and selected lines | Turn off `opencodeAgentPlus.attachOpenFile` and `opencodeAgentPlus.attachSelection`. |

The chat page, plan bar, conversation links and chimes send nothing to the model, so you can use them in every mode.

## See also

- [Agent Plus: Token costs](https://github.com/xnervwang/vscode-agent-plus/blob/main/docs/token-costs.md)
- [Work plan and plan bar](work-plan.md)
- [Agent Plus: Skill search](https://github.com/xnervwang/vscode-agent-plus/blob/main/docs/skill-search.md): the feature and its setting

---
name: skill-search
description: Load when a note in this conversation gives the skill search command and you get a new task, the user raises a new topic, or you are about to use an unfamiliar procedure or tool. Skip it if a skill you already loaded covers the task.
version: 1.0.0
tags: [skills, search, agent-plus]
---
<!-- Source: vscode-agent-plus shared/plugin/skills/skill-search/SKILL.md; sync-shared.js copies it, so edit it there. -->

# Skill search

When many skills are installed, the list of skills shown to you may omit skills or cut their descriptions short. When skill search is on, a note in this conversation gives you a command that searches every skill this conversation can use.

## When to search

Search when you get a new task, when the user raises a new topic, or before you use an unfamiliar procedure or tool, such as a deploy or a release.

Skip the search if a skill you already loaded covers the task. Do not search on every message.

## Pick keywords

Start with three to five keywords taken from what the user said. Look for technical terms, tool and product names, filenames, commands and error messages. Put the keywords in one command, separated by spaces. A phrase with spaces counts as separate keywords.

The command matches your keywords against each skill's name, its description, and the headings and text of its `SKILL.md`. You can use Chinese, English or both. A Chinese keyword matches anywhere in the skill's name, description or `SKILL.md`. An English keyword matches whole words, and a plural matches its singular. A skill needs to match only one of your keywords to appear in the results.

## Run the search

The note gives the exact command in the form `<Python> <path>/skill-search.py <session id> <keywords>`. Run it as given, with your keywords added at the end. If no note in this conversation gives the command, skill search is off here. Do not look for the script.

Run the command with the shell tool. In PowerShell, prefix the command with `&` and a space when the note calls for it.

## Read the results and load a skill

The command returns up to five skills, best match first. `skill-search` itself never appears in the results.

Each result has up to three lines:

1. The result number and the name to load the skill by, followed by `(named <name>)` if the skill's own name differs.
2. The description, cut at 300 characters, when the skill has one.
3. The path to the skill's `SKILL.md`.

Read the descriptions and pick the skill that fits the task. It may be further down the list.

Load it with the skill tool, using the name that follows the result number.

If the command says no skill matched or none of the results fits, you may search once more with different words. For example, try a Chinese keyword in English, or the other way round.

If nothing fits after that, or the command says this conversation has no skill list yet, continue without a skill.

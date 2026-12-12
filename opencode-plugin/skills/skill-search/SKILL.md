---
name: skill-search
description: Load when a note in this conversation gives the skill search command and you get a new task, the user raises a new topic, or you are about to use an unfamiliar procedure or tool. Skip it if a skill you already loaded covers the task.
version: 1.0.0
tags: [skills, search, agent-plus]
---
<!-- Source: vscode-agent-plus shared/plugin/skills/skill-search/SKILL.md; sync-shared.js copies it, so edit it there. -->

# Skill search

When many skills are installed, the list you see may omit skills or cut their descriptions short. Use `skill-search` to decide when to run the command from the note in this conversation, which keywords to use and which skill to load from the results.

## When to search

Search when you get a new task, when the user raises a new topic, or before you use an unfamiliar procedure or tool, such as a deploy, a release or a command you do not know well.

Skip the search if a skill you already loaded covers the task. Do not search on every message or repeat a search for the same task unless the first search found nothing that fits.

## Pick keywords

Choose three to five words or terms from the user's own words. Look for nouns, technical terms, tool and product names, filenames, commands and error messages. Put the keywords in one command, separated by spaces.

You can use Chinese, English or both. A Chinese keyword matches anywhere in the text. An English keyword matches whole words, and a plural matches its singular.

## Run the search

When skill search is on, a note in this conversation gives you the exact command in the form `<Python> <path>/skill-search.py <session id> <keywords>`. Use the command exactly as the note gives it, with your keywords at the end. Only that note has the right Python, path and session ID. If no note in this conversation gives the command, skill search is off here. Do not look for the script.

Run the command with the shell tool. In PowerShell, prefix the command with `&` and a space when the note calls for it.

## Read the results

The command searches every skill this conversation can use. It matches your keywords against each skill's name, description, `SKILL.md` headings and the rest of its text. It returns up to five skills, best match first. `skill-search` itself never appears in the results.

Each result has three lines:

1. The result number and the name to load the skill by, followed by `(named <name>)` if the skill's own name differs.
2. The description, cut at 300 characters.
3. The path to the skill's `SKILL.md`.

Read the descriptions and pick the skill that fits the task. It may be further down the list.

If the command says no skill matched or none of the results fits, you may search once more with different words. For example, try the English term for a Chinese keyword or the Chinese term for an English one. If you have no fit, continue without a skill.

If the command says this conversation has no skill list yet, continue without a skill.

## Load the skill

Use the skill tool to load the skill you picked by the name on the result's first line.

# Help marks

Some commits say an AI tool helped write them. Claude Code, Codex, Cursor and others add a trailer such as `Co-authored-by: Claude Opus 5.5 <noreply@anthropic.com>`, and some agents commit as themselves. The graph marks those commits with a spark in a ring, so you can see at a glance which work says it had help.

![The commits of one day: three wear the help mark, and two say nothing](../img/help-marks-light.webp#gh-light-mode-only)
![The commits of one day: three wear the help mark, and two say nothing](../img/help-marks-dark.webp#gh-dark-mode-only)

Git Revenge doesn't use AI itself. The mark reads what a commit already says, the same way [smart filters](smart-filters.md) read trailers. Nothing leaves your machine for it.

## What the mark means, and what it doesn't

The mark means **the commit says a tool helped write it**. It says nothing about how much the tool did, and nothing about whether it was any good.

**A commit without the mark doesn't say.** That isn't the same as no help. Most tools let you switch their trailer off, some never write one, and a commit can be reworded or squashed after the fact. So there's no mark for "written by a person", and no filter for it either. The opposite of `has:help` is "doesn't say".

The first time a repository shows the mark, a note above the graph says so:

![The note above the graph: this mark means the commit says a tool helped write it, and commits without it may have had help too](../img/help-note-light.webp#gh-light-mode-only)
![The note above the graph: this mark means the commit says a tool helped write it, and commits without it may have had help too](../img/help-note-dark.webp#gh-dark-mode-only)

**Got it** puts the note away for that repository. **Hide these marks** turns the marks off everywhere, which you can undo in [Settings](settings.md#look).

## Where you see it

- **On the graph's rows,** left of the note and signature marks. Hover over it to see which tool. A screen reader hears it with the row's actions, as "says Claude helped".
- **In the commit panel,** on the Details tab, a **Help** row names each tool, its maker, and where the commit says so: "Named in a Co-authored-by trailer", "The author is the tool", or "The author's name ends in (aider)". On the Trailers tab, the trailer it was read from is washed in the mark's colour. The panel shows this even with the marks turned off, since it's the commit's own words.

![The commit panel's Details tab: the Help row names Claude Opus 5.5 by Anthropic, named in a Co-authored-by trailer](../img/help-panel-light.webp#gh-light-mode-only)
![The commit panel's Details tab: the Help row names Claude Opus 5.5 by Anthropic, named in a Co-authored-by trailer](../img/help-panel-dark.webp#gh-dark-mode-only)

- **On the card about an author,** a **Says it had help** group counts their commits that name each tool. A tool that is itself the author gets an **agent** tag instead.
- **In People,** tools aren't counted as people. See [People and the mailmap](people.md#tools-arent-people).

## What each tool writes

A commit is read in three places: its `Co-authored-by` trailers, a trailer that names a tool by itself, and its author.

| Tool | What it writes | How it's told |
|---|---|---|
| Claude (Anthropic) | `Co-authored-by: Claude <model> <noreply@anthropic.com>` | The address. The name, with its model, is shown as written. |
| Codex (OpenAI) | `Co-authored-by: Codex <noreply@openai.com>` | The address. |
| Cursor (Anysphere) | `cursoragent@cursor.com` as co-author or author | The address. |
| Copilot (GitHub) | `copilot@github.com` as co-author; the coding agent commits as `Copilot` with a `…+Copilot@users.noreply.github.com` address | The address, or the name `copilot-swe-agent[bot]`. |
| Aider | `(aider)` at the end of the author's name | The name's ending, or an `@aider.chat` address. |
| Amp (Sourcegraph) | `amp@ampcode.com` as co-author, and an `Amp-Thread-ID` trailer | The address, or the key. |
| Devin (Cognition) | Commits as `devin-ai-integration[bot]` | The name. |
| Any tool | `Assisted-by: <tool>` or `Generated-by: <tool>`, as the Linux kernel asks for | The value names the tool: `Assisted-by: Claude:claude-opus-5-5 coccinelle` is Claude. |

Letter case never matters. A commit that names a tool in more than one way counts it once.

Only what a commit says in these places counts. Words in the message's body, such as "Generated with Claude Code", don't: they're prose, and anyone can write them about anything.

## Searching and filtering

| Search | Finds |
|---|---|
| `has:help` | Every commit that says a tool helped. |
| `help:claude` | The commits that say Claude helped. |
| `-has:help` | The commits that don't say. |
| `-help:copilot` | Every commit but those that say Copilot helped. |

The search box offers these as you type `help`, with how many commits each finds.

The [Smart filters](smart-filters.md#the-help-group) panel has a **Help** group, first, with **Any tool** and a row for each tool. Pick one and the graph filters to those commits. The strip above the graph then says what the filter means: "Showing 148 commits that say a tool helped. The other 64 don't say, which isn't the same as no help."

## Telling a tool Git Revenge doesn't know

**Settings › This repository › AI tools** lists the rules in use, each with what it matches and its git config key.

![Settings, This repository, AI tools: each built-in rule with what it matches and its git config key](../img/help-settings-light.webp#gh-light-mode-only)
![Settings, This repository, AI tools: each built-in rule with what it matches and its git config key](../img/help-settings-dark.webp#gh-dark-mode-only)

- **Add a rule for this repository** takes a tool's name, who makes it, and patterns for its address, its name, a trailer key, or an ending on a person's name. `*` matches any run of characters, and several patterns go with commas between them.
- **Add to it**, on a built-in rule, adds patterns to it. **Use built-in** takes them away again.
- The box at the end of a row turns that tool off for this repository. The `Assisted-by` and `Generated-by` rows turn off reading those keys.

Rules are kept in git config, under `gitrevenge-help`, and Settings writes them to the repository's own `.git/config`:

```ini
[gitrevenge-help "Windsurf"]
	maker = Codeium
	email = *@codeium.com
	name = Windsurf*
[gitrevenge-help "Cursor"]
	show = none
```

| Line | Means |
|---|---|
| `email` | A pattern for the tool's address, as co-author or author. |
| `name` | A pattern for the tool's name, as co-author or author. |
| `key` | A trailer key that, whatever its value, says this tool helped. |
| `suffix` | An ending on a person's name that says the tool helped them, as Aider's `(aider)`. |
| `maker` | Who makes the tool, shown beside its name. |
| `show = none` | Leaves the tool out: no mark, no search, no filter. |

Each line can be given more than once. Written by hand in your global config, a rule applies to every repository, and a repository's rule for a tool replaces the global one. A rule for a tool that's built in adds to it.

The [ADR on reading AI help](../adr/0017-ai-help-is-a-disclosure.md) says why it works this way.

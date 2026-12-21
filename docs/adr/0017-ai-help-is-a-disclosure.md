# 0017 — AI help is read as a disclosure: what counts, and what never does

- Status: Accepted
- Date: 2026-12-21

## Context

More and more commits say an AI tool helped write them. Claude Code and Codex add a `Co-authored-by` trailer with the tool's address, Cursor and Amp do the same with their own, GitHub's coding agent commits as itself, Aider marks the author's name with `(aider)`, and the Linux kernel asks for `Assisted-by: AGENT:MODEL [tools]`. People reading a history want to see this (#1364).

What a commit says is all there is to go on. Most tools can be told not to write their trailer, some never do, and a squash or a reword can drop it. So a mark can only ever be a positive: this commit says so. Its absence proves nothing, and a design that let it read as "written by a person" would be wrong for every commit where nobody said.

## Decision

**Read AI help as a disclosure: what the commit itself says, in the places tools write it, and nothing else.**

What counts:

- **A `Co-authored-by` trailer** whose address or name a rule matches: `noreply@anthropic.com` is Claude, whatever model the name gives.
- **A trailer that names the tool by its value:** `Assisted-by` and `Generated-by`. The value's first word, before any address, is the tool, so `Assisted-by: Claude:claude-opus-5-5 coccinelle` is Claude.
- **A trailer key that says so by itself,** whatever its value: Amp's `Amp-Thread-ID`.
- **The author,** when a rule matches its address or name (an agent that commits as itself), or when the author's name ends in a tool's mark, as Aider's `(aider)`. Then the author is still a person, who said a tool helped.

What never counts:

- **Words in the message's body,** such as "Generated with Claude Code". Prose isn't a disclosure, and anyone can write it about anything.
- **Guesses** from style, size, timing or anything else about the change.
- **The committer.** Graph rows hold the author only, and reading committers as well took a second pass over the history: 2 minutes 33 seconds on the Linux kernel. Every tool we found that says so on the commit says it in the author or a trailer.

Following from that:

- **There is no mark for "a person wrote this", and no filter for it.** The opposite of `has:help` is `-has:help`, and the strip above a filtered graph says "don't say, which isn't the same as no help". Nothing in the app reads "human-written" or "without AI".
- **One mark for every tool.** The tool is named in words, in the hover, the commit panel and the card about an author. No tool's logo appears: it would read as an endorsement, and a brand's colours would compete with the graph's own.
- **Tools aren't people.** A tool named as co-author or author is left out of People, the mailmap's suggestions and Map Authors, and counted on the card of the person whose commit names it.
- **The rules are data, not code,** in git config under `[gitrevenge-help "Tool"]`, the way trailer rules are (ADR 0014). The built-in ones are defaults that a repository can add to or turn off, following the project's rule that no single team's convention is prescribed. Settings writes the repository's own config only.
- **The marks are on by default,** with a note the first time a repository shows one, saying what the mark means and what it doesn't. A switch hides them. The commit panel's Help row stays either way, since it's the commit's own words.

## Consequences

- A tool that writes nothing, or that a team configures not to, is invisible. That's the point: the app can't know, and doesn't pretend to.
- A trailer anyone could type is believed. `Co-authored-by: Claude <noreply@anthropic.com>` on a commit Claude never saw gets the mark. The mark says what the commit says, not what happened.
- New tools appear faster than releases. A team adds one with a rule, and the built-in list grows as tools settle on what they write.
- Help is a reading of the trailer index (ADR 0013), so it's ready when the trailers are, and costs no extra read of the history. The author side reads the graph's rows, which are loaded anyway.
- `Assisted-by` and `Generated-by` values that name no known tool still count, under the name they give. A repository that uses either key for something else turns it off.

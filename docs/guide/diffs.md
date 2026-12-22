# Reading a diff

Click a file in a commit, or in your uncommitted changes, to see its diff. For a file in one of [47 languages](#languages-read-as-code), the diff reads the code: it tells changes apart from formatting, renames and moves, so a tidy-up doesn't bury the one line that matters.

## Layouts

Pick a layout above the diff:

- **Unified:** one column, with removed and added lines interleaved. Each hunk has its own buttons for [staging](changes.md#staging) it.
- **Split:** the old and new versions side by side. The bar under them stages the change you're on, or the lines you select.
- **File:** the whole file as of that version. Some files can be shown rendered here; see [Rendered previews](history.md#rendered-previews).

In **Split**, a **ribbon** runs between the sides. The sides aren't padded to line up: each reads as a plain file, the two scroll together, and a curved band joins each change's old lines to its new ones.

- A change is rose fading to green, and lines only added or only removed are a green or rose wedge.
- A rename's band is ochre, and formatting's is dashed.
- A move is drawn over the others in its own colour, so its band can be followed from one end to the other.
- The change you're on is outlined.

![A workflow file in Split: the ribbon joins a change, three additions, formatting and a move from one side to the other](../img/diff-split-light.webp#gh-light-mode-only)
![A workflow file in Split: the ribbon joins a change, three additions, formatting and a move from one side to the other](../img/diff-split-dark.webp#gh-dark-mode-only)

To pad the sides instead, turn the ribbon off in [Settings › Diffs](settings.md#diffs).

A row above the diff counts the lines added and removed and the moves; read as code, it also counts the changes, renames and formatting. A diff opens at its first change, and the count says which change you're on ("1 of 3"). <kbd>F7</kbd> and <kbd>Shift</kbd>+<kbd>F7</kbd> step through the changes, as the arrows beside the count do, and the change you're on is marked at its left edge.

Code is syntax highlighted. Images (PNG, JPEG, GIF, WebP, AVIF, BMP, ICO and SVG) are shown as pictures and compared side by side, fitted to the view or zoomed from 10% to 800%, both by the same amount. <kbd>Alt</kbd>+<kbd>Z</kbd> turns word wrap on and off. Press <kbd>Escape</kbd> to go back to the graph.

### In your own diff tool

When your git config names a diff tool, **Open in** *the tool*, such as **Open in meld**, opens the diff on screen in it with `git difftool`. It's at the top of the diff view, on a changed file's menu in the working tree, and on a file's menu in a commit's file list. It opens whichever comparison you're looking at: unstaged changes, staged changes (a file with both offers each), a commit against its first parent, or two commits compared. The tool is the one git difftool would use: `diff.guitool` if it's set, else `diff.tool`, else `merge.tool`. The button's tooltip says which key named it, and a change to your git config shows straight away. A new file, a conflict or a file's history isn't a diff git difftool opens, so they have no **Open in**. For conflicts, the [conflict tool](conflicts.md) opens your merge tool instead.

## Lines and words

Every diff starts from lines, matched up as git does: by the `diff.algorithm` in your git config (Myers when it says nothing), unless you pick Myers, Minimal, Patience or Histogram in [Settings › Diffs](settings.md#diffs). Inside a changed line, the words that changed are marked, so a renamed variable doesn't read as a rewritten line. A changed word has a light wash and an underline in its line's colour, so it's found by its shape as well as its colour, and the code on it stays as readable as the rest.

## Reading the code

A chip after the file's name says **Read as Go** (or whichever it is). Changes are then found token by token:

- **What changed** is marked by token, so an added argument is marked as `, step time.Duration` and nothing else on the line.
- **Formatting** is told apart from changes, and marked with a dotted underline and a note such as "same value". It covers:
  - whitespace and line breaks;
  - a number written another way (`0x30` and `48`);
  - a string written another way (`'a'` and `"a"`, or an escape and the character it stands for);
  - optional punctuation: a trailing comma, a semicolon, or parentheses that change nothing.

  Code indented into another block, such as Python lines into an `if`, isn't formatting: it shows as [moved into](#moved-code) the new structure.
- **Renames.** A name changed the same way in more than one place, where the old name is gone from the file, is a rename. It has "renamed from out" beside it, and the row above the diff says "rename: out → readings, 4 places". Each rename has its own colour, starting with ochre, and a dashed outline. Click one to light up every place it changed, on both sides, with a solid outline; click it again to stop.
- **Reordered code.** When arguments swap places, `send(station, reading)` to `send(reading, station)`, the one that moved across the other is marked as moved, outlined in teal, not as removed and added.

![Read as Python: fetch renamed to latest_reading, and lines moved into a try statement](../img/diff-code-light.webp#gh-light-mode-only)
![Read as Python: fetch renamed to latest_reading, and lines moved into a try statement](../img/diff-code-dark.webp#gh-dark-mode-only)

**Hide formatting** beside the layout buttons takes formatting out of the view: the lines read as unchanged, in their new form, and the row above the diff says how many changes it hid, with a link to show them. Settings can make it the starting point.

![A JSON file written out in full, with its formatting hidden: one change is left](../img/diff-hide-formatting-light.webp#gh-light-mode-only)
![A JSON file written out in full, with its formatting hidden: one change is left](../img/diff-hide-formatting-dark.webp#gh-dark-mode-only)

Where you stage, unstage or discard, nothing is hidden: you see exactly what will be written. Formatting stands in hunks of its own, tagged **formatting only**, so it can be staged or left on its own. A file whose changes are all formatting says **formatting only** in the commit's file list and in your uncommitted changes.

**Code** and **Lines** switch the view between reading the code and comparing whole lines as git does. Settings sets which a diff starts with.

## Moved code

A block of lines that moved shows once, as a move: "moved to line 9" where it left, and "moved from line 3" where it arrived. Click either note to go to the move. The first move is teal, and further ones take plum, sepia and ochre in turn, so two moves side by side can be told apart; a move is never in the colours of added or removed lines.

Moves are found three ways:

- **Lines moved unchanged**, apart from their indentation: "moved from line 3, unchanged", or "indented differently".
- **Lines moved and edited on the way.** A function moved to the end of the file with one line changed is still a move: "moved from line 3, changed". Its note offers **Compare with the original**, which opens the moved lines against the lines they came from, so the edit shows as an edit.
- **Code wrapped in new structure**, when the file is read as code. Statements wrapped in an `if`, a loop or a `try` stay where they were but sit inside something new. Their lines show as a move, "moved into an if statement", and only the new `if` line and its closing brace are added. If one of them was edited as well, the note says "moved into an if statement, changed" and offers **Compare with the original**.

![A CSS rule moved above another and changed on the way, with a note at each end](../img/diff-moved-changed-light.webp#gh-light-mode-only)
![A CSS rule moved above another and changed on the way, with a note at each end](../img/diff-moved-changed-dark.webp#gh-dark-mode-only)

![Compare with the original: the moved rule against the lines it came from, two values changed](../img/move-compare-light.webp#gh-light-mode-only)
![Compare with the original: the moved rule against the lines it came from, two values changed](../img/move-compare-dark.webp#gh-dark-mode-only)

[Settings › Diffs](settings.md#diffs) can turn finding moves off.

## Languages read as code

- **Programming:** Go, JavaScript, TypeScript, Python, C#, Java, C, C++, Objective-C, Rust, PHP, Ruby, Kotlin, Swift, Dart, Scala, Perl, R, Elixir, Haskell, Zig, Groovy and Lua.
- **Scripts:** shell (sh, bash, zsh and ksh) and PowerShell.
- **Markup and styles:** HTML, Vue, Svelte, XML, Markdown, CSS, SCSS and LESS.
- **Data and config:** JSON, YAML, TOML, INI, SQL, GraphQL, Protocol Buffers, HCL (Terraform) and Nix.
- **Build files:** Dockerfile, Makefile, CMake, `go.mod` and git config files.

A script with no file extension is known by its `#!` line.

Each language's own rules apply:

- **Markdown:** a rewrapped paragraph, a realigned table, `*` and `_` for emphasis, and `-` and `*` for bullets are formatting. A hard break, a table column's alignment, and anything inside a code span are not. A fenced code block is read in the language its info string names, so a Go block reads as Go.
- **YAML:** `'a'` and `"a"` are the same, but `yes` and `'yes'` aren't, and indentation is structure.
- **Shell:** quotes and spacing between words are formatting, but spacing inside a string or a heredoc is not.
- **PowerShell** ignores case, so `Get-ChildItem` and `get-childitem` are the same, except in `$env:` variables.
- **Regular expressions** in JavaScript or TypeScript are read token by token, and every space in them counts.

To read a file as another language, set its `linguist-language` attribute in `.gitattributes` (`*.inc linguist-language=Go`). git's own diff drivers count too, so a file with `diff=golang` is read as Go. A file whose `linguist-language` names a language not read here gets the line diff.

## When a file shows lines instead

Some files can't be read as code in good time, and show the line diff with one quiet line saying why:

- a file over 1 MB;
- one that more than a quarter of doesn't parse;
- one too long to compare token by token;
- one whose brackets nest more than a thousand deep, which nothing written by hand does.

A file that takes longer than 150 ms to read shows its line diff at once and **Reading as Go** in the chip; the view switches to the code when a longer read finishes, within 3 seconds. If that misses too, **Read it as code anyway** gives it up to a minute. While two earlier reads that ran out of time are still finishing in the background, no new read starts. The file shows its line diff, a line says why, and **Read it as code anyway** tries again. A file with a small parse error is still read as code, and a line says part of it didn't parse.

Conflicts read the code too: see [Resolving conflicts](conflicts.md#suggestions).

## Line endings and encodings

Some diffs are about how a file is stored, not what it says. That's common on Windows. When it's worth saying, the diff's header says it beside the chip that says how the file is read:

- **Line endings:** `CRLF → LF` when the two versions' lines end differently, or **Mixed line endings** when some lines end in CRLF and others in LF. For changes you haven't staged, the first version is the file as git checks it out, so this also says when your editor saved the file with other endings.
- **Encoding:** **UTF-8 with BOM** for a file that starts with a byte-order mark, **Not UTF-8** for one saved in an encoding such as Windows-1252, and **UTF-16 LE** or **UTF-16 BE**. When the encoding changed, both are named: `UTF-8 → UTF-8 with BOM`.

Hover over either for what it means. A UTF-8 file whose line endings didn't change says nothing.

A file that isn't UTF-8 is shown as Windows-1252, a character for each byte, so it can still be staged by hunk or line and keeps its bytes. A UTF-16 file is compared as binary, as git does, unless its `working-tree-encoding` attribute has git store it as UTF-8.

When two versions differ only in their line endings, the diff says **Only the line endings changed: CRLF to LF**. It doesn't show every line as removed and added again. **Show every line** shows them anyway. A file that was renormalized (`git add --renormalize`) may read the same on both sides as checked out. The diff then says the change is in what git stores.

When your file's lines end differently from how git checks it out, and git sets that aside when it compares, the diff sets it aside too and shows only the lines whose content changed. Git does that under `core.autocrlf`, or the `text` and `eol` attributes. A line under the header says so.

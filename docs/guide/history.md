# Previews and history

How a diff reads, with the code read token by token, has [a page of its own](diffs.md). This page covers the rest: files shown rendered, a file's history and blame, the reflog, finding the commit that broke something, notes and signatures.

## Rendered previews

Some files read better rendered than as text. In the **File** layout, these get a **Rendered** option, and the app remembers whether you left it on:

| Files | Shown as |
|---|---|
| Markdown (`.md`, `.markdown`) | formatted text, including LaTeX math and Mermaid diagrams |
| MDX (`.mdx`) | the same, showing the Markdown it contains. Imports, exports and frontmatter are hidden, a component shows what's inside it, and one with nothing inside shows its name. None of its code runs |
| CSV and TSV (`.csv`, `.tsv`, `.tab`) | a table you can sort by any column |
| JSON, YAML and TOML | a tree you can expand and search, or [a diagram](#data-files-as-diagrams). Comments and trailing commas are read where the file allows them: `.jsonc`, `tsconfig.json`, `jsconfig.json`, VS Code's `.vscode/*.json` and dev container files. Any other `.json` file is read strictly |
| LaTeX (`.tex`, `.latex`) | typeset math |
| Mermaid (`.mmd`, `.mermaid`) | the diagram |
| PDF | the document, a page at a time. **Page** steps through it or takes a page number, and **Zoom** starts fitted to the width |
| AsciiDoc (`.adoc`, `.asciidoc`, `.asc`) and reStructuredText (`.rst`, `.rest`) | formatted text: titles, sections, lists, links, images, code blocks, quotes, admonitions and tables. Anything else stays as text, and an include names the file it would have brought in |
| Jupyter notebooks (`.ipynb`) | the Markdown cells formatted, and each code cell with the outputs the notebook stored: text, images, errors and tables. Nothing runs |
| HTML (`.html`, `.htm`, `.xhtml`) | the page, in a frame where no script, form or link works. Images from the repository show; anything it would fetch from the web shows as its alt text instead |
| GeoJSON (`.geojson`) | its shapes, drawn over lines of latitude and longitude, with a list of features beside them. Click one for its properties. **Zoom** or the wheel zooms, and a drag pans. There's no map underneath, since that would mean fetching tiles from someone's server |
| Audio and video (MP3, WAV, Ogg, Opus, FLAC, M4A, AAC, MP4, WebM, MOV and more) | a player, with the length, frame size and file size. It plays only when you press play, and whether a format plays depends on your system |

![A README shown rendered](../img/preview-markdown-light.webp#gh-light-mode-only)
![A README shown rendered](../img/preview-markdown-dark.webp#gh-dark-mode-only)
![A CSV file shown as a table](../img/preview-csv-light.webp#gh-light-mode-only)
![A CSV file shown as a table](../img/preview-csv-dark.webp#gh-dark-mode-only)
![A JSON file shown as a tree you can search](../img/preview-json-light.webp#gh-light-mode-only)
![A JSON file shown as a tree you can search](../img/preview-json-dark.webp#gh-dark-mode-only)
![A Mermaid diagram, drawn](../img/preview-mermaid-light.webp#gh-light-mode-only)
![A Mermaid diagram, drawn](../img/preview-mermaid-dark.webp#gh-dark-mode-only)
![A Jupyter notebook, with its stored outputs](../img/preview-notebook-light.webp#gh-light-mode-only)
![A Jupyter notebook, with its stored outputs](../img/preview-notebook-dark.webp#gh-dark-mode-only)
![A GeoJSON file drawn as its shapes, with a feature's properties](../img/preview-geojson-light.webp#gh-light-mode-only)
![A GeoJSON file drawn as its shapes, with a feature's properties](../img/preview-geojson-dark.webp#gh-dark-mode-only)
![An HTML page in a sandboxed frame](../img/preview-html-light.webp#gh-light-mode-only)
![An HTML page in a sandboxed frame](../img/preview-html-dark.webp#gh-dark-mode-only)

Mermaid diagrams, whether in Markdown, in a `.mmd` file or in the [diagram view](#data-files-as-diagrams), are drawn in the window's own colours. They follow the theme, light or dark, and in a file preview the [code colours](settings.md#code-colours)' ground, and they're drawn again when any of those change. They're shown as pictures, which can't use the app's bundled fonts, so their text is set in the first font of the theme's list that your system has.

Nothing a preview shows reaches the network. Audio and video of up to 32 MB open straight away, without the "Load anyway" step other large files ask for.

### Data files as diagrams

A JSON, YAML or TOML file switches between **Tree** and **Diagram** at the top of its preview, and the app remembers which you used last. **Diagram** draws the file as boxes of keys and values: each object or list gets a box of its own, joined to the row it hangs from. A drawing opens fitted to the panel. One too big to fit and still be read opens at 60%, at its top box, and the panel scrolls to the rest. The wheel and scrollbars scroll, a drag pans, and Ctrl (⌘ on a Mac) with the wheel, a pinch or **Zoom** zooms. **Fit**, the four corners beside **Zoom**, shows all of it again, and stays pressed while it does. With the drawing focused, the arrow keys scroll, + and − zoom, 0 fits, and **[** and **]** show fewer or more levels.

The drawing's controls sit in a header of their own, above it; in **Tree** the same header holds **Expand all** and **Collapse all**. The header is one stop for Tab, and the arrow keys move along it. A button that can't go further, such as + with every level showing, says why when it has focus or the pointer is over it.

![The demo's tidal constants drawn as boxes: a list of four, each with a name, amplitude, speed and phase](../img/preview-json-diagram-light.webp#gh-light-mode-only)
![The demo's tidal constants drawn as boxes: a list of four, each with a name, amplitude, speed and phase](../img/preview-json-diagram-dark.webp#gh-dark-mode-only)

- **Levels.** A file with more than 40 boxes opens folded, at the deepest level that keeps it to 40. A folded box isn't drawn: the row it hangs from says how many keys or items it holds, with three dots after the count. An object in a list has no such row, so it stays as a title with the three dots. − and + fold or unfold one level at a time, up to **All**. Click the level, or press ↓ on it, to pick any level: each says how many boxes and rows it draws, and one too big to draw says so. **Zoom**'s value works the same way, with **Fit**, 50%, 100% and 200%.
- **Search.** The search box is the tree's, and keeps its text when you switch. Rows whose key or value holds the text are washed teal and counted in the search box, and a folded box that holds one opens. When opening every such box would draw too much, a button says how many are folded away and opens enough levels to show them.
- **Changes.** What this version changed, compared with the version before, is marked in the drawing, and **Changes** counts it:
  - A changed row is outlined in rose and reads `old → new`. A value that became an object or a list is outlined and shows only what it is now.
  - An added row is washed rose.
  - A removed row is drawn where it was, dashed and struck through, with everything under it. It has the number it had in the old list; the items after it keep the numbers they have now.

  Items of a list are matched by what they hold, so putting one in at the top marks only that one. Only the data counts: quotes, comments, spacing and the order of keys don't, so a diff of nine lines can be four rows here. Turn **Changes** off to draw only the latest version. A new file has nothing to compare, so it has no **Changes**.
- **From here.** In the tree, right-click an object or a list, or press the menu key or Shift+F10 on it. **Show as a diagram from here** draws only that part, such as one package of a lock file, and **Whole file** goes back. **Copy path** copies the row's path, such as `$.packages["node_modules/mermaid"]`.

![A workflow's nightly check drawn as boxes, with the old and new schedule in an outlined row and the three added settings washed rose](../img/preview-yaml-changes-light.webp#gh-light-mode-only)
![A workflow's nightly check drawn as boxes, with the old and new schedule in an outlined row and the three added settings washed rose](../img/preview-yaml-changes-dark.webp#gh-dark-mode-only)

A drawing holds at most 4,000 rows, which Mermaid draws in about a second. Past that, choose fewer levels or draw from a row. Removed rows count too while they're drawn; when they alone would make the file too big to draw, they're left out and **Changes** says so. If the top box alone is too big, the diagram says so, and the tree still shows everything. YAML tags, `?` keys and files of several documents draw too, since every format is drawn from the same reading the tree uses.

### Jobs and services

Some files describe a graph: what runs before what. For those, the preview has a third view beside **Tree** and **Diagram**, and the app remembers whether you used it, apart from the choice for other data files.

- **Jobs**, for a workflow in `.github/workflows` (or Gitea's or Forgejo's folder of the same kind). Each job is a box with its name, what it runs on, how many steps it has, its matrix, its `if:`, and the workflow it calls when it calls one. An arrow goes from each job to the ones that `needs` it. The header says what starts the workflow.
- **Services**, for a Compose file: `compose.yaml`, `docker-compose.yml` or a variant such as `compose.dev.yaml`. Each service is a box with its image or where it's built from, its ports and its profiles. An arrow goes from each service to the ones that depend on it, and says *healthy* or *finished* when they wait for more than its start, and *optional* when they can do without it.

A name that `needs` or `depends_on` gives, but the file doesn't have, is drawn dashed as "not in this file". In a Compose file it may come from another file it's used with. Zoom, search and **Changes** work as they do in **Diagram**: a changed job or service is outlined, an added one washed, and a removed one drawn dashed and struck through, with its arrows. To see what changed inside one, use **Diagram**. A drawing holds at most 200 boxes and 400 arrows.

The file is only read, never run, so an expression such as `${{ matrix.os }}` shows as `matrix.os`, and a matrix is one box however many jobs it makes.

## File history and blame

From a file's diff, **History** lists every commit that changed it, and **Blame** shows who last changed each line and in which commit.

![Blame: each line with the commit and author that last changed it, under the track through the file's versions](../img/blame-light.webp#gh-light-mode-only)
![Blame: each line with the commit and author that last changed it, under the track through the file's versions](../img/blame-dark.webp#gh-dark-mode-only)

### Commits blame looks past

Some commits only move code around: a formatter's run, a change of indentation. A project can list them in a file called `.git-blame-ignore-revs` at the top of the repository, one full commit ID on each line, with `#` starting a comment. Blame then credits each line they touched to whoever had it before. The files that `blame.ignoreRevsFile` names in your git config count too.

- **Skip commits**, at the top of the blame view, says it's on. Press it to blame every commit, the listed ones too. It's there only when there's a list, and the choice is kept for each repository on this computer.
- **A hop** beside a line's number marks a line that a skipped commit changed. Who had it before is git's best match, so it can be wrong.
- **A ring** marks a line that a skipped commit added. There's nobody earlier to credit, so it keeps that commit's ID.
- Press a mark to see which commit was skipped, and **Show in graph** to go to it.
- **In [Blame through time](#blame-through-time)**, older versions follow today's list. A skipped version has a hollow mark on the track and says "skipped in blame". **Rewind these lines** still lists it, because it did change the lines, and says the same.
- **When you resolve a conflict**, who last changed each side follows the list and the switch too, and says "(past a skipped commit)" when it looked past one.

To add a commit, right-click it in the graph and choose **Skip this commit in blame**. Its full ID goes at the end of the list, under a comment with its subject, and the file is made if there isn't one. **Stop skipping this commit in blame** takes it off again. Either way it's a change in your working tree, to look over and commit like any other. A project that has no `.git-blame-ignore-revs`, but keeps its list in a file of its own that `blame.ignoreRevsFile` names, gets the change in that file. The menu item is off, and says why, when the list is a link or can't be read, or when the commit is listed in a file outside the project.

Git 2.98 and newer reads `.git-blame-ignore-revs` by itself, and stops at a line it can't read. Git Revenge reads it with every version of git, and leaves out only that line: a notice above the code says which one, and **Open the list** opens it in your editor. The file isn't used when it's a link to another file.

### Blame through time

Above the code, a track runs through the file's versions: one mark for each commit that changed it, coloured by its author and taller the more lines it changed, with the years under it. Drag the handle, use the buttons either side or the arrow keys on it, Home and End, or **[** and **]** from anywhere in the view, to read the file as it was at each version. Each step washes what that version changed and brings it into view, and says which version it is ("Version 9 of 24"), with the commit, its author and date, and how many lines it added and took out. Changes not committed yet are the last step.

![The demo's src/alerts/sms.js at version 9 of 24: the line that version changed washed, and the track with the handle partway along](../img/blame-track-light.webp#gh-light-mode-only)
![The demo's src/alerts/sms.js at version 9 of 24: the line that version changed washed, and the track with the handle partway along](../img/blame-track-dark.webp#gh-dark-mode-only)

The text of a version shows as soon as you reach it. Who wrote each line fills in once the handle rests, and a version next to one already read is worked out from it, so stepping through a long history stays quick.

A version reads three ways, from the switch on the track, and the choice is kept for each repository:

- **Who wrote it**: the blame at that version.
- **What changed**: that version against the one before, with what it took out struck through where it was, marked − and +.
- **How old**: each line washed by how many versions back it last changed, from this one to more than ten back, with a key. A bar at the line's start tells the steps apart as well: widest for this version.

**Rewind these lines** gives a block of lines its own history. Select the lines, or use the button that shows at the start of a blame block, and a panel beside the code lists only the versions that changed them, newest first, each with what it did to them. It follows them as they move down the file, as `git log -L` does. **Show the whole file at …** moves the file's track to that version.

**Restore this version**, on the track, writes the file as it was into the working tree, and **Restore these lines**, in a block's history, puts just those lines back where they are now. Either becomes a change to commit or throw away: no commit changes, and the index is left alone. It asks first, saying how many lines it adds and takes out, and if the file has changes you haven't committed, it says so: **Undo**, in the note afterwards, brings back what was there.

The track follows no renames: it stops at the version where the file got its name, which says what it was called before, with **Carry on under the old name**. A version restored from there is written under the file's name today. Blame, like the track, is for text: a version where the file was binary says so.

Besides the blame view, **Blame at this commit** in a commit's files, and **Blame at …** in a file's history, open it at that commit: the track still runs to the newest version, with the handle on that commit's. It opens on what that commit changed, washed and in view, as a step brings a version's change. **Blame** at the top of a commit's diff opens it at that commit too. In a [partial clone](big-repositories.md#when-a-file-isnt-here-yet), the versions the track needs that were never downloaded come in one download, after asking.


## The reflog

The reflog is git's record of where HEAD and each branch have been. It's how you find a commit you thought you'd lost to a reset or a rebase. Choose **Show the reflog…** in the command palette for HEAD's, or right-click a branch for its own.

![The reflog](../img/reflog-light.webp#gh-light-mode-only)
![The reflog](../img/reflog-dark.webp#gh-dark-mode-only)

[Undo a mistake](../walkthroughs/undo-a-mistake.md) walks through recovering a commit with it.

## Finding the commit that broke something

When something worked once and doesn't now, a bisect finds the commit that changed it. You name one commit where it's broken and one where it worked, and Git Revenge checks out commits in between for you to try, halving the range with each answer.

Right-click the broken commit and choose **Find what broke it, up to here…**, or choose **Find the commit that broke it…** in the command palette to start from the commit you're on. The dialog takes the two ends. It suggests the last tag as the good one, and says how many commits lie between them and about how many steps that is. Your working tree has to be clean enough for git to check out other commits.

While a bisect runs, a strip under the tabs asks about the commit that's checked out. Build it, try the thing that's broken, then answer:

- **Good** (<kbd>G</kbd>) if it works there.
- **Bad** (<kbd>B</kbd>) if it's broken there.
- **Can't tell** (<kbd>S</kbd>) if that commit won't build or can't be tested. Git picks another nearby.

**Undo last** takes back your last answer and checks that commit out again. **Stop…** ends the bisect and returns you to where you started.

The graph shows where things stand. Commits you've answered for carry a tick or a cross, the commit under test has a ring and the note "testing this one", the commits still in question have a teal band, and everything that's been ruled out fades. The panel on the right has the same three answers in words, what the commit changed, and your answers so far.

When the answer is known, the strip says how many steps it took and the graph marks the commit "it broke here". The panel shows what that commit changed and offers to open its changes, start a branch for the fix, or revert it. **Copy the log** copies your answers as text for an issue. **Done** returns you to your branch. If the commits you skipped hide the answer, you're told which commits it could be instead.

![A bisect in progress: the strip asks about the commit under test, and the graph marks the answers so far](../img/bisect-step-light.webp#gh-light-mode-only)
![A bisect in progress: the strip asks about the commit under test, and the graph marks the answers so far](../img/bisect-step-dark.webp#gh-dark-mode-only)

The walkthrough [Find what broke it](../walkthroughs/find-what-broke.md) goes through one from start to finish.

A bisect lives in the repository, not the app: one started with `git bisect` in a terminal shows up here, and one started here carries on in a terminal.

## Notes

Git notes attach extra text to a commit without changing it. The details panel shows a selected commit's notes, and lets you add, edit or remove one. A note is shown as Markdown, the way a commit message is: issue numbers, SHAs and links in it are clickable, and a single line break stays a line break.

In the graph, a commit with a note wears a folded-page mark. Hover over the mark to read the note, or click it to open the commit with its notes in view. Notes in every notes ref count. Type `has:note` in the graph's [search](graph.md#searching) to step through the commits that have one.

git doesn't fetch or push notes on its own. To share them, turn on [syncing notes](branch-care.md#syncing-notes) for the repository.

## Signatures

A signed commit shows a badge in its details:

| Badge | Meaning |
|---|---|
| Verified | The signature is good, from a key you trust. |
| Can't verify | The signature may be fine, but your machine has no trusted key to check it against. |
| Bad signature | The commit doesn't match its signature. |
| Expired | The signature or its key has expired. |
| Revoked | The key has been revoked. |

### Why a signature says "Can't verify"

Git checks signatures with your own keys and settings, so this usually means something is missing locally rather than wrong with the commit.

- **SSH-signed commits** need an allowed-signers file listing whose key is whose. Point git at one with `gpg.ssh.allowedSignersFile`, and add a line for each signer:

  ```sh
  git config --global gpg.ssh.allowedSignersFile ~/.ssh/allowed_signers
  echo "you@example.com $(cat ~/.ssh/id_ed25519.pub)" >> ~/.ssh/allowed_signers
  ```

- **Commits merged on GitHub** are signed by GitHub's own GPG key. Import it, then tell GPG you trust it:

  ```sh
  curl -s https://github.com/web-flow.gpg | gpg --import
  gpg --edit-key noreply@github.com trust
  ```

The commit's details show the result as soon as git can verify it.

# The commit graph

The graph is the main view of a repository: every commit, the branches and tags that point at it, and the lines connecting them.

![The commit graph of the Tidewater repository, with branches, a stash and uncommitted changes](../img/repository-light.webp#gh-light-mode-only)
![The commit graph of the Tidewater repository, with branches, a stash and uncommitted changes](../img/repository-dark.webp#gh-dark-mode-only)

It doesn't load the whole history when you open a repository. It loads the commits just ahead of where you're looking, and more as you scroll, search or jump. That's what keeps it quick on repositories with a million commits or more.

Commits are in date order, newest at the top, so work that happened side by side, such as a `gh-pages` site and `main`, is interleaved as it happened. Every commit still sits below the commits built on it.

Your **Trunk** branch (`main`, `master` or `develop`) runs straight down the left-hand column in rose, and other lines branch off it to the right. A second Trunk branch, such as `develop` beside `main`, gets the next column.

## Reading the graph

A line is drawn thin and faint where it's idle, and thickens around its commits. Trunk is always the left-hand line, and Docs lines are drawn faded, since they're meant to recede.

### Days

In the timeline, each day has a line of its own above its first commit, with the day's name (**Today**, **Yesterday**, then the date) and a count of its commits, and of the people who made them once there's more than one. The line of the day you're looking at stays at the top of the graph while that day scrolls past. When more than a week went by before a day, its line says so, such as "3 weeks earlier", and after a pull it says how many commits just arrived.

A commit takes a second line, with its author and time, only when it starts a run: the checked-out commit, a merge, the first commit of a day, a change of author, or a commit made two hours or more after the one before. The commits that carry a run on take one line, with the time at the right, and their circle shrinks from the author's initials to a dot. About twice as many commits fit on screen that way.

### On a busy history

A team that merges often, and keeps its branches up to date with the trunk, makes a lot of lines. The graph keeps them readable:

- **Keeping up is a small ring.** A merge that only brings a branch up to date, such as "Merge branch 'main' into topic" in git's own words, or a pull that merges a branch's own remote copy, is a small open ring on the branch's line. No line runs from it across the graph to what it took in, and it opens no line of its own down to the trunk commit it took. Its parents are all still there when you select it. When the trunk's own line never gets to that commit, such as a main pulled in from someone else's fork, or a trunk rewritten since, the merge is drawn as an ordinary one, with its line down to what it took in.
- **Merges say what came in.** That merge's row reads **Brought in main** in a quiet ink, a pull reads **Pulled origin/main**, and a merge into the trunk reads **Merged feature/x**, since the lines already show where it went. A merge with words of its own keeps them. Hover over a row to see the subject as written.
- **Ticket keys lead.** A key your [smart links](settings.md#links) know, at the start of a subject, is set apart before the rest of it, so a run of one ticket's commits reads at a glance.
- **Idle lines step aside.** A branch keeps its line open until the commit it started from, which can be hundreds of commits down. A line with no commit near the screen, and nothing turning into or out of it, moves to the right of the busy ones, packed close to the other idle lines, and moves back as one of its commits comes near. Trunk lines keep their place.

### Branch and tag labels

When there's room, branches and tags have their own column to the left of the graph. The column fits the labels in view. Drag its right edge to set a width, which is kept for the repository, and double-click the edge to fit it again. In a narrow window, labels sit in front of the commit message instead.

In the column, labels sit against the graph, with a dotted line in the line's colour to their commit. A long name is cut at its end, so a ticket number at its start stays, as in `SC2-25402-keyc…`. A label that shows its branch's kind leaves out the folder that kind is defined by: `feature/SC2-25402-keycloak` reads `SC2-25402-keycloak` beside the feature icon. Which folders those are comes from your [branch kinds](branch-care.md#branch-kinds). A commit shows one label and a count of the rest. Hover over them for the full list, or press the label button on the row, where each branch and tag opens its own menu. The same list is in the commit's details on the right.

Labels are ranked so the one you'd most want to see comes first: the checked-out branch, Trunk, Release, tags, Environment, Feature, then the rest.

A cloud marks a name that's on a remote, and the prefix of your main remote is left off. Your main remote is the one the checked-out branch tracks, else `origin`, else the only remote. A local branch shares a label with the remote branch it tracks when both are on the commit. A branch on several remotes takes one label, with a count beside the cloud, and a branch on just one other remote keeps its name, such as `fork/x`.

### Marks on a commit

- The selected commit has a bar in its line's colour at the left edge of its row, and the row is washed in that colour, fading to the right.
- A hairline in the line's colour underlines each row, so you can follow a commit across to its message.
- The checked-out commit's row carries a handwritten "you're here" before its label, when there's room.
- A commit with a [git note](history.md#notes) wears a folded-page mark. Hover over the mark to read the note, or click it to open the commit with its notes in view.
- A signed commit wears a seal; its [signature](history.md#signatures) is in the commit's details.
- A commit that says an AI tool helped write it wears a spark in a ring. Hover over it to see which tool. A commit without it doesn't say, which isn't the same as no help: [Help marks](help-marks.md) has what counts.
- After a pull, or anything else that moves your branch, each commit that arrived wears a teal bar at the right edge until you select something else.

![The selected row, washed in its line's colour, and the hairline under every row](../img/graph-row-marks-light.webp#gh-light-mode-only)
![The selected row, washed in its line's colour, and the hairline under every row](../img/graph-row-marks-dark.webp#gh-dark-mode-only)

## Moving around

Jumping to a commit, from a branch in the sidebar, a parent link or a search match, glides there when it's close and cuts when it's far, and the commit lands under a wash that fades so you can find it. If your system asks for reduced motion, everything moves at once instead.

- Scroll, or use the arrow keys to move the selection one commit at a time.
- <kbd>Page Up</kbd> and <kbd>Page Down</kbd> move a page at a time.
- <kbd>Home</kbd> and <kbd>End</kbd> go to the newest and oldest commits.
- <kbd>Alt</kbd>+<kbd>Home</kbd> goes back to the commit you have checked out.

### Back to where you are

Whenever the checked-out commit is out of view, a button at the foot of the graph goes back to it. It names the branch, or the short SHA when you aren't on a branch, and points the way. It selects nothing, so the commit you were reading stays in the panel on the right. After a fetch it also counts what's new on the upstream. Under a [smart filter](#filtering-by-a-trailer) that takes commits out, it says instead when the checked-out commit isn't one the filter keeps.

The graph follows a branch you move. After a pull, checkout, merge, rebase, reset, cherry-pick or revert, the view goes to the branch's new tip. A commit you had selected stays selected. A fetch, or a change made outside the app, leaves the view where it was.

### The ruler

A ruler stands at the graph's right edge, where a scrollbar would be. Its box is the part of the history in view: drag it, and the month you're passing shows beside it, or press anywhere on the ruler to go there.

![The ruler at the graph's right edge, with ticks for branches, tags and the checked-out commit](../img/graph-ruler-light.webp#gh-light-mode-only)
![The ruler at the graph's right edge, with ticks for branches, tags and the checked-out commit](../img/graph-ruler-dark.webp#gh-dark-mode-only)

Ticks mark the checked-out commit, branches, tags, commits with notes and search matches, and a faint line marks each month. With more branches than the ruler has room for a tick each, they're a wash instead, darker where there are more of them, under the other ticks. Under a [smart filter](#filtering-by-a-trailer) that highlights, they mark its matches too. Point at a tick to see what's there. On a very long history, a hatched foot is the part that hasn't been read yet, or, with a filter on, the part whose trailers haven't.

### The panel on the right

Drag the left edge of the panel on the right to resize it, or use the arrow keys on it, and double-click the edge to reset it. Git Revenge remembers the width for each repository. Once it's wide enough, the panel lays out in two columns. To give the graph the room, hide the panel with the button at the right end of the toolbar, or <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>B</kbd>.

Selecting a commit shows it on the right. The top of the panel has its subject, author, a button to copy its SHA, a link to its parent, and an **Actions** menu. Tabs under that show the **Message**, the **Files** it changed with their line counts, its **Trailers** such as `Co-authored-by` and `Closes`, grouped by what they're for with long `Cc` lists collapsed (**Grouped** switches to the trailers as written), and **Details** such as [notes](history.md#notes), its [signature](history.md#signatures), and where it stands among the tags: its `git describe` name, such as `v1.1.0-12-gabc1234` (12 commits after v1.1.0), and the first tag that has it. The tab you pick stays picked as you move between commits. Once the panel is wide enough, the files stay beside the other tabs.

Ticket keys and web addresses in a message or trailer are links when a [smart link](settings.md#links) matches them.

![A selected commit, with its message, trailers, author, a git note and the files it changed](../img/commit-details-light.webp#gh-light-mode-only)
![A selected commit, with its message, trailers, author, a git note and the files it changed](../img/commit-details-dark.webp#gh-dark-mode-only)

## Selecting several commits

The graph can select several commits at once, to compare them, see them as one change, or act on them together.

- <kbd>Ctrl</kbd>+click (<kbd>⌘</kbd>+click on macOS) adds a commit to the selection, or takes it out.
- <kbd>Shift</kbd>+click takes every row shown between the last one clicked and this one.
- <kbd>Shift</kbd> with an arrow key, or with <kbd>Page Up</kbd> and <kbd>Page Down</kbd>, grows or shrinks the selection from the last row clicked.
- <kbd>Esc</kbd> goes back to the one last clicked.

The [horizontal view](experimental-views.md) takes the same clicks and keys.

### The panel for several

The panel on the right shows them together, in one of three ways:

- **Two, side by side:** their difference, from the older one's files to the newer one's, as `git diff A B` shows it. A line says how they stand to each other, such as "c0e582a is 3 commits after df840f3", and **Swap sides** turns it round.
- **One line of history:** three or more, each the parent of the next, show **all together**, as one diff from before the oldest to the newest. That's what squashing them would make. A line that starts at the history's first commit, or where a [shallow clone](big-repositories.md#where-a-shallow-history-stops) stops, shows its files as added.
- **Picked here and there:** any others. The panel lists the files they change, with how many of them change each. A file opens to the commits that changed it, each with its own diff.

![Three commits of one line selected: the panel shows them all together, as one diff](../img/selection-light.webp#gh-light-mode-only)
![Three commits of one line selected: the panel shows them all together, as one diff](../img/selection-dark.webp#gh-dark-mode-only)

Every way says who wrote them and when, and lists the commits, oldest first, each with **×** to take it out of the selection. A file opens in the [diff view](diffs.md), with the code read and moves found as in any diff, and the commits named beside it. The panel lists the first 100 commits, and reads the files from the first 500.

### What you can do with them

Right-click a selected row, or use the buttons on the panel:

- **Cherry-pick** them onto your branch, oldest first, whatever order you clicked them in.
- **Revert** them, newest first, so each undoes cleanly. A merge among them is reverted on its own, from its own menu.
- **Squash into one…**, for one line on the branch you're on, opens the [interactive rebase editor](branches.md#interactive-rebase) with the line marked to squash, so you see the plan and the combined message before anything runs. For anything else it says why not, such as "c0e582a is on origin/main too."
- [Save as patches…](patches.md#saving-commits-as-patches), or **Copy as patches**.
- **Copy their ids**, oldest first.

Anything that would act on more than 100 commits asks first.

When the graph reloads, after a fetch, a commit or a change made in a terminal, the selection follows its commits to their new rows. Commits that are gone, after a rebase or a reset, or that a filter hides, drop out of it.

## Authors

The name on a commit is the one `git log` shows: if the repository has a [mailmap](people.md), someone who has committed under several names or addresses appears under one. A repository with no mailmap shows each commit's author as written.

A mailmap changes what's shown and never the commit. When a commit was written under another name or address, the panel on the right says so under the author, as **This commit says** with the name and address the commit has.

### The card about an author

![The card about an author: who they are, what this commit says, how much they wrote, and the ways on from there](../img/author-card-light.webp#gh-light-mode-only)
![The card about an author: who they are, what this commit says, how much they wrote, and the ways on from there](../img/author-card-dark.webp#gh-dark-mode-only)

A small card says who wrote a commit. Open it any of these ways:

- click the author's name in the panel on the right;
- click the author's name on a row, where the row has one;
- select a commit and press <kbd>Enter</kbd>;
- right-click a commit and choose **About** with their name, at the end of the menu.

The card shows:

- **Who:** the name and address they're shown as, and a **bot** mark for a [bot author](settings.md#bot-authors).
- **This commit says:** what the commit has, when the mailmap reads it as someone else, and the line of the mailmap that decides it.
- **How much:** their commits across the repository's branches and tags, and how many more credit them as co-author. On a long history the count takes a moment the first time.

From the card you can:

- **Search the timeline for them**, which fills the search with their name;
- **Open People**, which shows them in the [People](people.md) tab;
- **Same person as…**, which opens People ready for you to choose who else they are.

<kbd>Esc</kbd> closes the card, and so does a click anywhere else.

## Searching

Press <kbd>Ctrl</kbd>+<kbd>F</kbd> to search. You can search by commit message, author or SHA. An author is found under every name they've used: the one shown and the one each commit was written with. A search with an `@` in it is taken as an address. `has:note` finds the commits that have a git note, and `has:help` those that say an AI tool helped ([more](help-marks.md#searching-and-filtering)).

<kbd>Enter</kbd> goes to the next match and <kbd>Shift</kbd>+<kbd>Enter</kbd> to the previous one. Matches further back than what's loaded are found too; the graph loads up to them. Each match has a tick on the [ruler](#the-ruler). [Find a commit](../walkthroughs/find-a-commit.md) shows it in action.

The box also reaches into the files. Under it, as you type, the second row is **Find "…" in the files**, with how many lines that finds, and the third is **Commits that add or remove "…"**, which filters the graph to the commits that brought the text in or took it out. [Searching the code](searching-code.md) covers both.

### Searching by a trailer

A [trailer](smart-filters.md) is a line such as `Reviewed-by: Jessica Nguyen` or `Closes: #12` at the end of a commit message, and search finds commits by any trailer key the history uses:

| Search | Finds |
|---|---|
| `Co-authored-by: Tyler` | Commits with that value. A person is found by any name the mailmap joins to them. |
| `Closes: #12` | That ticket, whole: never `#120`. `closed: #12` finds it too, since a key's endings are one key. |
| `Changelog:` or `has:changelog` | Every commit with the key. |
| `-has:changelog` | Every commit without it. |
| `-changelog: none` | Every commit but those with that value. |

As you type, a list under the box offers the trailer keys and values that contain what you've typed, each with how many commits have it. The first row is the plain search, so <kbd>Enter</kbd> still goes to the next match. Press <kbd>↓</kbd> to a suggestion and <kbd>Enter</kbd> to filter the graph by it, or <kbd>Tab</kbd> to complete it in the box. <kbd>Backspace</kbd> in an empty box takes the last value out of the filter.

![The search box with reviewed-by: typed, and the reviewers it offers, each with how many commits](../img/search-suggestions-light.webp#gh-light-mode-only)
![The search box with reviewed-by: typed, and the reviewers it offers, each with how many commits](../img/search-suggestions-dark.webp#gh-dark-mode-only)

## Filtering by a trailer

Search moves between matches. A **smart filter** changes what the graph shows: pick a value in the sidebar's **Smart filters** panel, or from the search box's suggestions, and the graph filters to the commits that have it.

A strip above the graph says how many commits the filter keeps, with a chip for each value, **+ Filter**, and **Clear**. It has two modes:

- **Only these**, the default, takes the other commits out. Those that stay are strung on one dashed line, and each day's line says how many it kept of how many the day had.
- **Highlight** leaves everything, fades what doesn't match, and ticks each match on the [ruler](#the-ruler). The arrows in the strip step from match to match.

![A filter on as Only these: the strip above the graph, and only the commits it keeps](../img/smart-filter-only-light.webp#gh-light-mode-only)
![A filter on as Only these: the strip above the graph, and only the commits it keeps](../img/smart-filter-only-dark.webp#gh-dark-mode-only)

A filter stacks with a focus on a [branch](#focusing-on-a-branch) or a [folder or file](#focusing-on-a-folder-or-file), and with hidden branches. [Smart filters](smart-filters.md) covers the panel, combining values, pinning a key so its values show on every row, and Trailer care.

## Branches and tags

The sidebar has an icon rail and one panel at a time: **Branches**, **Remotes**, **Tags**, **Stashes** and **Repository**. Click an icon to switch panels, or click the active one to hide the panel and give the graph the width. Drag the panel's right edge to resize it, and double-click the edge to reset it. Git Revenge remembers all of this for each repository.

![The Branches panel: main first, then feature and release folders, and three other branches](../img/sidebar-branches-light.webp#gh-light-mode-only)
![The Branches panel: main first, then feature and release folders, and three other branches](../img/sidebar-branches-dark.webp#gh-dark-mode-only)

Names with a `/` form folders, so `release/v0.8` and `release/v0.7` sit in a `release` folder. A folder holding one branch is shown as that branch, with its full name. **Name** or **Recent**, at the top of the panel, sorts by name or by most recently updated. The checked-out branch always comes first, marked with a rose dot and in bold, and other branches are muted. A branch shows one status at a time (**parent merged**, **gone**, or how far ahead or behind it is); hover over it for the rest. Hovering or tabbing to a row also shows a **…** button with the same menu as right-click.

Type in **Filter all panels** to narrow the lists. The filter stays on as you switch panels, and the rail shows how many matches each panel has. Without a filter, the rail shows a number for how many stashes you have, and a rose dot on a panel that has something needing attention, such as a branch that needs care.

![The sidebar filtered to "v0", with a count on each panel that has a match](../img/sidebar-filter-light.webp#gh-light-mode-only)
![The sidebar filtered to "v0", with a count on each panel that has a match](../img/sidebar-filter-dark.webp#gh-dark-mode-only)

**Needs care**, in the Branches panel, shows branches whose upstream is gone or whose stack parent was merged. Click a branch or tag to jump to its commit.

![Needs care, showing one branch whose upstream is gone](../img/sidebar-needs-care-light.webp#gh-light-mode-only)
![Needs care, showing one branch whose upstream is gone](../img/sidebar-needs-care-dark.webp#gh-dark-mode-only)

The sidebar works from the keyboard. <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>B</kbd> jumps to the filter, and <kbd>↓</kbd> moves from there into the list. In the list, the arrow keys move and open folders, <kbd>Enter</kbd> shows a branch in the graph, <kbd>Space</kbd> checks it out, the <kbd>Menu</kbd> key or <kbd>Shift</kbd>+<kbd>F10</kbd> opens its menu, and typing jumps to a name. The rail is one <kbd>Tab</kbd> stop, and <kbd>↑</kbd> and <kbd>↓</kbd> move along it.

A [kind](branch-care.md#branch-kinds)'s icon marks a folder, or a branch on its own, and a branch's chip in the graph carries its kind's colour and icon. Branches built on other branches sit under them as a [stack](branch-care.md#stacked-branches).

## Filtering by kind

When a repository has branches of any [kind](branch-care.md#branch-kinds), the bar above the graph has a **Kinds** dropdown with a checkbox for each one. Clear a box to hide every branch of that kind, and the button says how many kinds are hidden. Other branches can be hidden too; see [hiding branches](branch-care.md#hiding-branches).

### Folded lanes

Bot and Docs lines are mostly noise: a dependency bot's branches, or a published site rebuilt on every merge. In the timeline, each such line's commits of a day take one line, such as "11 Docs commits". Click the line, or press <kbd>→</kbd> on it, to see the commits, and <kbd>←</kbd> to close it again. The line's tip, the selected commit and search matches always show.

**Fold**, beside Bot or Docs in the **Kinds** menu, chooses between one line a day and every commit. The choice is kept in the repository's git config, as `gitrevenge.showKind`. The counts on the day lines leave folded commits out.

## Focusing on a branch

Focus is the opposite of [hiding a branch](branch-care.md#hiding-branches): it shows only that branch. Right-click a branch, in the sidebar or the graph, and choose **Focus on …**. A branch in a [stack](branch-care.md#stacked-branches) also offers **Focus on the stack of …**, and a stack's own menu offers **Focus on this stack**, which shows every branch in it.

The graph then shows the branch, its remote-tracking copies, and the history they're built on. Other branches' labels stay on commits that are still showing, so you can see where the branch left them. A trunk keeps its line at the left only when the branch holds the trunk's newest commit; otherwise the branch's merges of the trunk keep their lines to what they took in. Stashes and the checked-out branch's other commits leave the view, and the commit panel and working tree still work as usual.

One branch is focused at a time, and choosing another replaces it. It can stack with a [folder or file](#focusing-on-a-folder-or-file). The bar above the graph says what's focused. To go back to everything, click the **×** there, or right-click the branch and choose **Stop focusing**. A focus lasts until you close the tab, or until its branch is deleted.

## Focusing on a folder or file

The timeline can show only the commits that changed something under a folder, or in one file, as `git log -- src/alerts/` does. Each of those commits joins its nearest ancestor that also touched the path, so the lanes still show where work branched off and came back through a merge.

Ways in:

- Right-click a folder or file in the working tree's changes, or in a commit's files, and choose **Focus the timeline on …**.
- On a folder's card in the [Map's Authors mode](experimental-views.md#authors), choose **Focus the timeline on it**.
- In the command palette, choose **Focus the timeline on a folder or file…** and type. It suggests the folders and files at the checked-out commit as you go. A name without a slash that's a folder is taken as the folder.

![The timeline focused on src/alerts/: the chip in the bar, the commits that changed the folder, and main labelled, faded, where it last touched it](../img/path-focus-light.webp#gh-light-mode-only)
![The timeline focused on src/alerts/: the chip in the bar, the commits that changed the folder, and main labelled, faded, where it last touched it](../img/path-focus-dark.webp#gh-dark-mode-only)

The bar above the graph says "Focused on `src/alerts/`", and the count says how many of the history's commits touched it: "290 of 1,512 commits". In a narrower window the count moves into the search field, as it always does ("Search 290 commits"). The working tree's row counts only what's changed under the path. With a branch focus as well, the chip says "Focused on feature/offline-cache, in `src/alerts/`", and the graph shows that branch's commits that touched the path. The chip's **×** ends both, and **Stop focusing** in the command palette does the same.

A branch whose tip changed nothing under the path would have no row of its own. Its label sits, faded, on the newest commit in its history that did, and says how far back that is: **main · 26 later**. Hover over it for "main's tip is 26 commits later; none of them touched src/alerts/". Its menu acts on the branch itself.

[Smart filters](#filtering-by-a-trailer) and the [history search](searching-code.md) narrow the focused history further, and the filter's count is of the commits it keeps under the path. A history search started while the timeline is focused starts with **Only in** set to the folder; clear it there to search every file.

The timeline doesn't follow renames, as `git log -- <path>` doesn't: git can follow a rename for one file's own history, never across a graph. When the file you're focused on was renamed in the oldest commit that shows, a note under the bar says what it was called before, and that its history from then isn't here. **File history**, in the note, follows renames.

A path no commit in the history touched says so, rather than leaving the timeline blank: it may be spelled differently, or be on a branch that's hidden. **Stop focusing** is beside it. Like a branch focus, a folder or file focus lasts until you close the tab.

## Views

The default **Timeline** view is the one described above: a line for each day, and a second line for a commit that starts a run. **Compact** fits one commit per line with no day lines, under column headings, so you see more history at once. In Compact with enough width, the filter button beside **Author** searches for the selected commit's author, an author carrying on a run on the same line is written in a faint ink, and the **When** column holds how long ago each commit was made. A [trailer key pinned to rows](smart-filters.md#pinning-a-key-to-rows) has a column of its own in Compact, left of Author, while the window has room; in the timeline its values follow the subject as chips.

Switch between them with the view menu in the bar above the graph. Its button shows the view in use; click it, or press <kbd>Enter</kbd> on it, and pick another. Settings and the command palette switch views too.

Two more views, **Horizontal** and **Map**, are experimental. They're off until you switch them on in [Settings › Views](settings.md#views), and then join the view menu under a handwritten "experimental" label. [Experimental views](experimental-views.md) covers both.

The graph's commit count, **Kinds**, the view menu and the search share that bar with Undo, Redo, Fetch, Pull and Push, and the bar stays on one line at every width. As it narrows, the commit count moves into the search field ("Search 411 commits") and the view menu shows only its icon, then the search becomes an icon that opens the field over the bar, then Undo and Redo lose their words, then Fetch, Pull and Push. In a very narrow panel the view menu goes too; Settings and the command palette still have it. While a file is open, the bar steps aside for the file's own header.

## Right-click menus

Right-click a commit, branch or tag for what you can do with it: check it out, create a branch or tag there, merge, rebase, cherry-pick, revert, reset, fold your staged changes into it, or see its reflog. [Branches, merges and rebases](branches.md) covers these.

You don't have to right-click. Rest the pointer on a commit, or select one from the keyboard, and two small buttons appear at the right of its row: one copies its SHA, the other opens the same menu. <kbd>Tab</kbd> reaches them after the graph.

A commit's menu starts with what you can do with the commit itself, ending with **About** and its author's name, which opens [the card about them](#the-card-about-an-author). Below that, each branch and tag on it has its own submenu, so what you do to `main` stays apart from what you do to `origin/main`. Hover over one to open it, or use the arrow keys.

![A commit's menu, with the submenu of a branch on it open](../img/commit-menu-light.webp#gh-light-mode-only)
![A commit's menu, with the submenu of a branch on it open](../img/commit-menu-dark.webp#gh-dark-mode-only)

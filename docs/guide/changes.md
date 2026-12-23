# Changes and commits

The graph's first row, above the newest commit, is your working tree. When you have uncommitted changes it says how many files changed and on which branch; otherwise it says the tree is clean. It scrolls with the history. Click it (or choose **Show uncommitted changes** in the command palette) to see what's changed in your working tree.

## Staging

Your changes are in two lists, by filename under their folders, with line counts: **Staged**, going in the commit, and **Unstaged**, not yet.

- Hover over a file for its buttons. The up arrow stages it, and the down arrow unstages it. Unstaged files also have a discard button, and every file has a stash button (see [Stashing](#stashing)).
- A file with only some of its changes staged is in both lists, marked **part**, each with the line counts of its own part. Open it from either list to see that part's changes.
- **Stage all**, over the unstaged list, and **Unstage all**, over the staged one, do every file at once. **Discard all…** throws away everything unstaged, after asking; like every action that throws something away, it's drawn in the danger colour.
- The checkbox on a row selects the file. A <kbd>Shift</kbd>-click selects every file between the one you last ticked and this one, in the same list and in the order shown; on a ticked file, it clears them instead. With files selected, a bar under the lists offers **Stage**, **Unstage**, **Stash…** and **Discard…** for all of them. **Discard…** says how many files it throws away and asks first, like **Discard all…**. A partly staged file is selected in each list on its own.
- The line under the heading and the commit button both say what's next: stage a file, describe the commit, then **Commit 3 files to main**. While there are conflicts, the button says how many are left.
- On a filesystem that ignores letter case, such as Windows, files whose names differ only by case show as changed when nobody edited them. The panel says so and marks them **case clash**, and **Stage all** leaves them out.
- If you aren't on a branch, the panel says so and offers **Create a branch here**, since a commit made there is easy to lose.
- Five or more changed files get a filter, and **Tree** switches between folders listed by their whole path and a tree whose folders open and close. The commit panel's **Files** tab has the same tools.
- The arrow keys move through a list, <kbd>Space</kbd> selects a file, <kbd>Shift</kbd>+<kbd>Space</kbd> selects a range and <kbd>Enter</kbd> opens it. With a diff open, <kbd>Alt</kbd>+<kbd>↓</kbd> and <kbd>Alt</kbd>+<kbd>↑</kbd> move to the next and previous file in its list, here and in a commit's **Files** tab.
- Conflicts come first, under **Fix these first**.
- Right-click a file or a folder's heading to [ignore it](ignoring.md). **Ignored**, above the list, shows the files git is leaving out and the rule behind each.
- A file's right-click menu also has **Open in editor** and **Show in Explorer**, and a folder heading's has **Show in Explorer**: see [In other apps](repositories.md#in-other-apps).
- Open a file to stage part of it. In the **Unified** diff, each hunk has a **Stage hunk** button, and you can select individual lines and stage just those. In **Split**, a bar under the diff stages the change you're on, while it's on screen: <kbd>F7</kbd> steps to the next, and a click in a change picks it. Lines you select, on either side, are staged instead. Staged changes can be unstaged the same way, and unstaged ones discarded. Once nothing of the file is left on that side, the diff moves on to the next file in the same list, and back to the graph when there are none.

![A unified diff with Stage hunk and Discard hunk buttons](../img/diff-unified-light.webp#gh-light-mode-only)
![A unified diff with Stage hunk and Discard hunk buttons](../img/diff-unified-dark.webp#gh-dark-mode-only)

**Trailer**, in the commit form, adds lines such as `Co-authored-by` and `Closes` to the end of your description in the right format. It suggests the keys and people from your repository's recent history.

After a commit, the panel shows its SHA with an **Undo** button, which brings the changes back staged and restores the message, unless you've started a new one. Undoing the commit with <kbd>Ctrl</kbd>+<kbd>Z</kbd> or the toolbar's **Undo** restores it the same way, and a redo takes it out again. An undone amend comes back with **Amend** ticked. The SHA goes away once something else is done.

Discarding asks you to confirm first, since it throws your changes away. What it throws away is kept, though, and a message in the corner says what went. **Undo** in that message, the toolbar's **Undo** or <kbd>Ctrl</kbd>+<kbd>Z</kbd> brings it back, byte for byte, as long as nothing has changed those files since. Each discard is one step of Undo: a file, **Discard all…**, or a hunk or lines from the diff. The copies are kept in the repository's git folder while their step can still be undone, and for a day after the repository's tab closes. A discard takes files only: a folder that holds a repository of its own is left for you to delete yourself. The walkthrough [Stage and commit](../walkthroughs/first-commit.md) goes through it from start to finish.

## Committing

Write a **Summary** (required) and, if you like, a longer **Description**. Keep the summary under about 72 characters; the app warns you when it's longer. Press <kbd>Ctrl</kbd>+<kbd>Enter</kbd> to commit, in the box or anywhere outside a text box. While a merge or rebase waits for its **Continue**, that key outside the box presses Continue instead.

You can also amend the last commit. Staged changes that belong in an older commit on your branch can be folded into it from the graph: see [Folding changes into an earlier commit](branches.md#folding-changes-into-an-earlier-commit).

If your git config signs commits (`commit.gpgsign`), commits made in Git Revenge are signed too, with GPG or SSH as your config says.

### A commit template

If your git config names a commit template (`commit.template`), an empty box starts from it, as git's editor does: its first line is the summary and the rest the description. Lines that start with the comment character (`#` unless `core.commentChar` says otherwise) are notes for writing the message rather than part of it, so they're kept apart, under **Notes from your commit template**. A message that's still the template's, as it came, can't be committed: say something of your own first, as git asks. **Amend** starts from the last commit's message instead, and a message you've already begun stays as it is.

Only a template your own config names is used: your global or system git config. A repository's config can't name one, since it could name any file on your computer and have its text put in the box. Your template is read only when it's a plain text file on this computer's own drives that no link leads to, neither the file itself nor a folder on the way to it, so a repository can't point a link of its own somewhere else; when yours isn't used, the box says why. Git Revenge only ever reads it: it never runs the file or opens it in another program. git itself reads a repository's template for some commits made without a message, such as amending with `--no-edit`, so the git that Git Revenge runs is told there's none.

## Stashing

**Stash…** sets uncommitted changes aside, with a message if you want one. It lists every changed file with a tick, so you can stash some files and keep working on the rest. The selected files start ticked, or all of them when none are selected, and a file's own stash button, or **Stash** in its right-click menu, starts with just that file.

- Each file says what goes in: what's staged, what's unstaged, both, or a new file.
- A partly staged file goes in whole, both parts, and comes back unstaged.
- A new file goes in too, and comes back as a new file.
- With every file ticked, it's a plain `git stash`. Otherwise it's `git stash push` with those files.

After stashing, **Undo** in the message that appears pops the stash straight back. Stashes are listed in the **Stashes** panel of the sidebar. Right-click one to **Apply**, **Pop** or **Drop** it.

## From the command palette

The panel's buttons are in the command palette too, under **Changes**: **Stage all changes**, **Unstage all changes**, **Discard all unstaged changes…**, **Stash changes…**, **Pop the latest stash**, **Apply the latest stash**, **Amend the last commit** and **Commit**. Each one is listed only while it would do something, so **Pop the latest stash** is there while you have a stash. Each brings up the changes panel, where the result shows.

- **Discard all unstaged changes…** asks first, as the button does, with the focus on **No**.
- **Stash changes…** opens the stash sheet with the cursor in its message.
- **Amend the last commit** ticks **Amend** and puts the cursor in the summary.
- **Commit** commits as the button does. With no summary written yet, it puts the cursor in the summary.

Any of them can be given a key in [Customize keyboard shortcuts](shortcuts.md#changing-them). Commit's <kbd>Ctrl</kbd>+<kbd>Enter</kbd> can be changed there too, and the commit box shows the new key beside the commit button.

## Undo and redo

Commits, checkouts, merges, cherry-picks, rebases, resets, reverts and pulls can be undone. Press <kbd>Ctrl</kbd>+<kbd>Z</kbd> to undo and <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd> to redo. The command palette names what the next undo will reverse, such as *Undo: Commit "Fix the login form"*.

Undo only ever changes your copy, and never the remote. If what you're undoing is already pushed, it asks first and lists the commits, because the remote keeps them and your next push would be refused. From there you can undo anyway, or **Revert**, which adds commits undoing them, so they're gone for everyone. The same goes for Redo. Undoing a pull doesn't ask, since it only puts your branch behind.

Undo is only offered while the repository is exactly where that operation left it. If anything has moved since, whether in the app or in a terminal, it refuses rather than guess. Nothing is lost either way: the [reflog](history.md#the-reflog) keeps every earlier state.

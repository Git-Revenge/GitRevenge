# Branches, merges and rebases

## Branches and tags

- **New branch** (<kbd>Ctrl</kbd>+<kbd>B</kbd>, or the **+** at the top of the Branches panel in the sidebar) creates a branch from HEAD and can check it out.
- Right-click any commit for **Create branch here…** or **Create tag here…**. Give a tag a message to make it an annotated tag.
- Double-click a branch in the sidebar to check it out. Checking out a remote branch offers to create a local branch that tracks it.
- When uncommitted changes are in the way of a checkout, because the branch changes the same files, the banner names them and offers **Stash and switch**. It stashes those files, checks the branch out and puts them back, staged as they were. An untracked file the branch also has comes back as a change to the branch's copy. If they clash with the branch's changes, the stash is kept and the conflicted files wait in the changes panel, as after **Pop**. One **Undo** goes back the same way. Untracked files in a folder where the branch has a file, or the other way round, have to be moved first.
- Right-click a branch to rename it, delete it, set its upstream, or delete it from the remote. Deleting a branch whose work is already on a Trunk branch or the checked-out branch just asks you to confirm, including when it was squash-merged or rebased. Deleting a branch with unmerged commits says how many and asks you to confirm first.
- **Push** in a branch's right-click menu pushes that one branch to the same place the toolbar's Push would, and names it: **Push fix/gauge-drift to origin**. [Where a push goes](remotes.md#where-a-push-goes) has the rules. It works whether or not the branch is checked out. **Always push … to ▸** sends one branch to another remote from now on.
- **Pull** in the menu of the checked-out branch is the toolbar's Pull. **Pull** on a branch that isn't checked out brings it up to date with its upstream. You stay on your current branch and your uncommitted changes aren't touched. This only fast-forwards: if the branch has diverged from its upstream, check it out to merge or rebase. Undo moves the branch back.
- **Set upstream** suggests the remote branches git knows about, and you can also type any name. Leave it empty to stop tracking.

  ![The upstream dialog for feature/metric-units](../img/set-upstream-light.webp#gh-light-mode-only)
  ![The upstream dialog for feature/metric-units](../img/set-upstream-dark.webp#gh-dark-mode-only)

- Right-click a branch to mark it as a kind (**Mark `name` as…**), **Hide** it, or say what it's stacked on (**Stack `name` on…**). [Branch care](branch-care.md) explains these.
- Force pushing a Trunk, Release or Environment branch, and deleting a Trunk or Environment branch, ask first and name the kind.
- Force pushing any branch asks first when it would lose commits from the remote, and lists them with who wrote them, as far as your last fetch knows. Commits you rebased or amended with the same changes don't count.

## Merging, rebasing and cherry-picking

Right-click a branch or commit, and the menu offers what makes sense for it against the branch you have checked out. In the graph, the branches and tags on a commit each have a [submenu](graph.md#right-click-menus), which is where you'll find merging and rebasing:

- **Merge** *it* **into** *your branch*…
- **Rebase** *your branch* **onto** *it*…
- **Cherry-pick** *it* **onto** *your branch*.
- **Revert** a commit. Reverting a merge asks which parent to keep.

You can also drag. Drop a branch or commit onto the checked-out branch to merge, rebase or cherry-pick it in, or drag the checked-out branch onto another commit. A menu asks which you meant.

### Before a merge or rebase runs

Merge and rebase first show what they would do. Nothing has happened yet: **Cancel** leaves everything as it was, and <kbd>Enter</kbd> goes ahead.

The preview says whether files will conflict, and names them with how many places in each. For a file in a language it [reads as code](diffs.md#reading-the-code), it also says how many of those places look combinable: the conflict tool will [suggest them](conflicts.md#suggestions) when you get there. It works this out in memory, without touching your files, your index or any branch. It's a forecast: the operation itself still has the last word. If the conflicts can't be checked, the preview says so and you can still go ahead.

A merge preview also lists the commits and the number of files coming in, and asks **how** to merge:

- **Fast-forward only** moves your branch forward with no merge commit. It's chosen for you when it's possible, and turned off when your branch has commits of its own.
- **Merge commit** always makes a merge commit.
- **Squash into one** stages everything the other branch changed as one change for you to commit. Nothing is committed, and the other branch isn't recorded as merged. It's turned off when files would conflict.

The button says what it will do, such as **Fast-forward main** or **Merge, and resolve 2 conflicts**.

![A merge preview that names one file that will conflict](../img/merge-preview-light.webp#gh-light-mode-only)
![A merge preview that names one file that will conflict](../img/merge-preview-dark.webp#gh-dark-mode-only)

A rebase preview lists the commits that will be written again, oldest first, and says which commit it would first stop on. Later commits can't be tried until that one is settled, so there may be more. It also offers:

- **Fold the fixups into the commits they name**, when the branch has `fixup!` or `squash!` commits. It's on to begin with.
- **Let me reorder, reword or drop commits first**, which opens the [interactive rebase editor](#interactive-rebase) instead.

If the branch is already pushed, the preview warns that it will need a force push afterwards.

Cherry-pick and revert run straight away: they're one commit, and Undo takes them back.

## Resetting

Right-click a commit and choose **Reset** to move your branch there. You pick the mode:

- **Soft:** keep changes staged.
- **Mixed:** keep changes, unstaged.
- **Hard:** discard all changes.

## Interactive rebase

Right-click a commit and choose **Interactive rebase … from here…**, or tick **Let me reorder, reword or drop commits first** in a rebase's preview. The editor lists every commit after that point, oldest first, the order git applies them in.

Each commit has a menu for what happens to it. The menu says what each choice does, and the letter beside it sets it from the keyboard when the commit has focus:

| Choice | Key | What it does |
|---|---|---|
| **Keep** | <kbd>P</kbd> | Keeps the commit as it is. |
| **Reword** | <kbd>R</kbd> | Keeps the changes and changes the message. The subject is edited in place: <kbd>Enter</kbd> keeps it, <kbd>Esc</kbd> puts the old one back, and <kbd>Ctrl</kbd>+<kbd>Enter</kbd> opens the whole message. |
| **Squash** | <kbd>S</kbd> | Folds the commit into the one above and keeps both messages, which you can edit. |
| **Fixup** | <kbd>F</kbd> | Folds the commit into the one above and discards its message. |
| **Drop** | <kbd>D</kbd> | Throws the commit's changes away. The row says which files go with it. |

A commit that folds into another sits indented under it. Drag a commit by its grip to reorder, or press <kbd>Alt</kbd>+<kbd>↑</kbd> or <kbd>Alt</kbd>+<kbd>↓</kbd> to move the focused one. When the list has `fixup!` or `squash!` commits for others in it, **Fold it in for me** moves each under the commit it names.

A panel beside the plan shows the branch as it will be afterwards: the commits that will exist, marked *folded* or *reworded*, what is dropped and how many lines go with it, and whether this order would stop on a conflict. The forecast follows the plan as you change it. If the branch is already pushed, the panel says it will need a force push.

The button says the outcome, such as **Rewrite as 3 commits**. **Reset the plan** puts every row back, and **Cancel** goes back to the graph with nothing changed. One Undo brings the whole branch back as it was.

Once a rebase has run, **What changed?** on its message pairs each commit from before with the one it became: see [Two versions of a branch](two-versions.md).

![The interactive rebase editor](../img/rebase-editor-light.webp#gh-light-mode-only)
![The interactive rebase editor](../img/rebase-editor-dark.webp#gh-dark-mode-only)

The walkthrough [Tidy a branch before you share it](../walkthroughs/tidy-a-branch.md) shows a full clean-up.

## Folding changes into an earlier commit

When the change you've staged belongs in a commit further back on your branch, right-click that commit in the graph and choose **Fold the staged changes into this commit…**. It's offered while something is staged, for a commit on the branch you have checked out.

A preview says what will happen first. The commit takes the staged changes and keeps its message, and the commits after it are written again on top. The preview names any staged file that won't apply to the commit as it is, and the first later commit that would stop on a conflict. Your unstaged changes are set aside while it runs and put back after. If the branch is already pushed, it warns that it will need a force push. Folding into the branch's newest commit simply amends it.

It commits the staged changes as a `fixup!` commit, so your hooks and signing run as for any commit, then rebases the branch from the commit's parent with the fixup placed under it. One **Undo** puts the branch back where it was, with the changes staged again.

If it stops on a conflict, the strip says *Folding the staged changes into* the commit. Resolve it and continue as for any rebase. **Abort** puts the branch back where it was, with the changes staged again.

The item is there but off, and says why, for a commit it can't fold into:

- a merge, or a commit with a merge after it, which rebasing the commits after it would flatten;
- the repository's first commit, which has nothing before it to rebase from;
- a commit that's also on the branch yours is stacked on, or on the remote's default branch, whose history folding into it would rewrite.

**Commit the staged changes as a fixup for it** makes the `fixup!` commit and nothing more, to fold in later: a rebase's preview offers to fold it in, and so does **Fold it in for me** in the [interactive rebase editor](#interactive-rebase).

## Conflicts

When a merge, rebase or cherry-pick stops on conflicts, a strip at the top says where things stand, and the conflict tool helps you settle each file place by place. Where both sides changed different parts of the same line, it reads the code and suggests the two combined. See [Resolving conflicts](conflicts.md).

Any of these can be undone afterwards; see [Undo and redo](changes.md#undo-and-redo).

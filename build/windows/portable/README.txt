Git Revenge, portable

This copy of Git Revenge keeps everything it saves in the data folder beside
gitrevenge.exe: its settings, its caches, and the window's layout. It writes
nothing to the computer it runs on, so the folder can live on a USB drive.
Delete the data folder and it becomes an ordinary install that uses the
computer's own folders.

What it needs from the computer:

- git 2.50 or newer. Git Revenge uses the git on the PATH. To use a portable
  git instead, such as PortableGit from https://git-scm.com, set gitPath in
  data\settings.json. A relative path is taken from this folder, so a git on
  the same drive is found wherever the drive is mounted:

      "gitPath": "PortableGit\\cmd\\git.exe"

- Microsoft Edge WebView2, which comes with Windows 10 and 11.

git itself still reads its global settings, such as your name and email, from
your user folder, as it always does.

To update, replace gitrevenge.exe with the one from a newer download and keep
the data folder.

https://gitrevenge.com/docs/guide/install

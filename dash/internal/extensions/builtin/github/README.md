# GitHub

The app's built-in GitHub extension: the picked project's pull requests, issues and milestones, and a
detail panel for the one picked. It reads and changes GitHub only through the `gh` program you signed
in to, with the actions its `forge-extension.json` declares: the app holds no GitHub token, and asks
before each change, showing its gh command line.

It is off until you accept its card in the Extensions panel.

With forge: the run picked in the app shows its branch's pull request above the list (or offers to
open one), a pull request, an issue or a milestone lists the runs tied to it (by branch, or by the
issue numbers a run's goal names), and an issue can start a run with its text written in. Nothing is
stored for these ties: a run started from an issue names it in its goal.

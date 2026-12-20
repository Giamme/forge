# GitHub

The app's built-in GitHub extension: the picked project's pull requests, issues and milestones, and a
detail panel for the one picked. It reads and changes GitHub only through the `gh` program you signed
in to, with the actions its `forge-extension.json` declares: the app holds no GitHub token, and asks
before each change, showing its gh command line.

It is off until you accept its card in the Extensions panel.

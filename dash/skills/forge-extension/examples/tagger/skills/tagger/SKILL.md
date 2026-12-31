---
name: tagger
description: Tag a commit of a project with a version, with Tagger, an extension of the Forge dashboard. Use when asked to tag a release, or which version was tagged last.
allowed-tools: ["Bash(forge dash ext tools*)", "Bash(forge dash ext call tagger__*)"]
---

# Tagger

Two tools, named `tagger__…` among your own. With a shell instead:

```sh
forge dash ext call tagger__tags                                     # the last tags
forge dash ext call tagger__tag name=v1.2.0 commit=4f2a9c1           # tag a commit
```

1. `tagger__tags` first: the new version comes after the newest one there.
2. `tagger__tag` shows the person the exact `git tag` in the app, and waits until they confirm it. When they say no, leave
   it at that: do not tag it with git yourself.

A tag stays on this computer. Pushing it is another step, which the person asks for.

Exit 1 says that the app is not open: ask the person to open it. If no `tagger__…` tool is listed, the extension is off, and
turning it on is for them.

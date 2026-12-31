---
name: forge-speak
description: Write what is said aloud and make the sound of it, with captions, for a project, with Speak, an app in the Forge dashboard whose voices run on the person's own computer. A welcome, a voice-over, a tutorial, a dialogue, a notice in an app. Work through its tools while the app is open, or write the script as a file without it. Use when asked for a voice-over, narration, spoken audio or text to speech in a project, or to tell the person something aloud.
allowed-tools: [Read, Write, Edit, Grep, Glob, "Bash(forge dash ext tools*)", "Bash(forge dash ext call speak__*)"]
---

# Forge Speak

The person has the project's scripts before them in **Speak**, an app inside the Forge dashboard. A script is a Markdown
file, `voice/<name>.md`, that voices on their computer speak, and the sound of it becomes a file of the project. What you
write shows there at once, in your name, as one step that they can take back. The voices speak English.

## Two ways to work

**With Speak's tools, while the app is open.** Prefer them: they number the lines, say what will be hard to follow by ear,
and only they make sounds. Look for tools named `speak__…` among your own. With a shell instead:

```sh
forge dash ext tools                                       # what there is
forge dash ext call speak__voices                          # the voices, and whether they are on this computer yet
forge dash ext call speak__record script=welcome file=assets/voice/welcome.ogg captions=vtt
forge dash ext call speak__write_script --fields - <<'JSON'   # fields as JSON
{"name": "Welcome", "cast": {"Host": "Kenzie"}, "text": "Host: Welcome to the shop. Ask for a feature in plain words."}
JSON
```

They work in the folder you are in. Exit 1 says that the app is not open, and exit 4 with "none is open" that it has no
window: ask the person to open one. If no `speak__…` tool is listed, Speak is off or not installed: the person sees to that
under Extensions in the app, and you must not try to.

**On the files, while it is closed.** Write `voice/<name>.md` in the form that
[references/voice.md](references/voice.md) shows. No sound can be made then: say so, and that one key in Speak makes it.

## How to make one

1. **Know what you talk about.** Read the files that it is about first: what is said aloud sounds certain. Say for whom it
   is and how long: 150 words are a minute.
2. **Read [references/voice.md](references/voice.md)** before you write: how one writes for the ear, who speaks, the form of
   a script, how a sound goes into a page.
3. `speak__scripts` says what is there, `speak__read_script` has one with its numbers. "This" and "these lines" are what
   `speak__selection` answers.
4. **`speak__write_script`** a new one whole. Change what is there with `speak__change_script`, by the numbers, and leave the
   rest.
5. **`speak__check`**, and mend what it finds. `speak__pronounce` tells how the names sound that the voices would guess.
6. **`speak__record`** when the sound is wanted: it answers the file, and when each line is heard. `speak__say` is for a
   single sentence without a script. After a change the same call makes the sound anew.
7. `speak__show` opens it for the person.

`speak__tell` says a sentence to the person through their speakers, if they switched that on: once, when long work is done
or you need them. Not for every step.

## Hard rules

- You cannot hear it. Never say that it sounds good: say what you made sure of, and which line they should listen to.
- Do not delete a script or a sound, or write one anew that the person wrote, unless they ask. `speak__undo` takes back your
  own steps only.
- Nothing plays by itself in a page, and what a sound tells stands there in words too.
- Put no words into the mouth of a person who exists, and do not pass a sound off as somebody's recording.

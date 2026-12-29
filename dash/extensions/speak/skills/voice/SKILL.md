---
name: voice
description: Writing what is said aloud so that it is clear the first time it is heard, giving it voices, and putting the sound with its captions into a project. Use before writing a welcome, a voice-over, a tutorial, a notice or a dialogue, or when a text is to be read aloud.
---

# Writing for the ear

Nobody can look back at a spoken sentence: it is clear the first time, or lost. You cannot hear what you write
either. You know it by its numbers, and by what `check` says.

## Before the first line

- Say in one line who hears it, where, and what they do after it.
- Know how long it may be. **150 words are a minute.** A notice is one sentence. A welcome in an app is 20 to 40
  seconds, 50 to 100 words. A tutorial shows one task, in two to four minutes. A voice-over is as long as its
  pictures: count first.
- Names, numbers and claims come from the project's files: read them. What is said aloud sounds certain.

## Each line

- One thought to a sentence, 8 to 16 words, and a very short one now and then. What matters stands at the end.
- Write as one talks: "you", "it's", "don't", in the present. Where you would need a second breath, make two
  sentences.
- First what for, then how: "To take a change back, press Control Z." Otherwise the how is over before they
  listen.
- Say how many things come, and let it be three at most: "Two things matter here."
- Say a name again instead of "it", as soon as a second thing was named.
- Round the numbers, unless the exact one matters: "about two thousand", not 2,047.
- Leave on the page what belongs there: code, paths, addresses, brackets, tables, "as shown above". Say what it is,
  and where it stands: "The command is under this video."
- Begin with what they get. No "in this video we will", no praise, no "simply" or "just".

A comma is a short breath, a full stop a longer one, and a question mark lifts the voice. Capitals and stars make
nothing louder, and an emoji is not heard. `[pause 1]` is for a change of subject, or before the thing that they
should remember.

## What the voices read

They read English. Dates, times, percentages, money, versions (v2.5.1), "e.g." and units come out as a person
says them. Code and paths come out sign by sign. They know many names, and have to guess the others: `check` lists
those. Tell `pronounce` how such a word sounds, in plain English words: `{"Supabase": "super base", "Saoirse": "seer
shah", "i3wm": "I three W M"}`. It holds for the whole project, so write the word itself in the script, as it is
spelled.

## Who speaks

- One voice explains, tells or reports. Two talk: one who knows, and one who asks what the listener would ask.
  More than three nobody can tell apart.
- `voices` says what each is good for. Two of one script should differ: British and American, deep and bright.
- Give the people names of their own in `cast` (Host, Guest, Ada). Then one voice can be changed for all their
  lines, and the script still reads well.
- The voices are made up. Never pass a sound off as somebody's recording, and put no words into the mouth of a
  person who exists, unless the user has their consent.

## The form

A script is a Markdown file, `voice/<name>.md`, that the user can read and git keeps:

```markdown
---
cast: Host = Kenzie, Guest = Owen
file: assets/voice/welcome.ogg
---
# Welcome

Host: Welcome to the shop. Ask for a feature in plain words.

It is planned while you watch.

[pause 1]

Guest: And who does the work?

## The second part

<!-- Nobody hears this. -->
```

A paragraph is a line. A name before it says who speaks from there on, and before any name it is the first of the
cast. Keep a line to a few sentences: it is what one plays, moves and changes at a time. The tools number everything
in it; the numbers are those that the user sees.

## From the script to the sound

1. `write_script` answers the script with its numbers, what is hard to follow, and which words were guessed. Mend
   that first, with `change_script` and `pronounce`.
2. Change single lines, several in one call where they belong together: that is one step for the user to look at,
   or to take back.
3. `record` makes the sound, and says when each line is heard: use it to place pictures, slides or highlights.
   With `each: true` there is a file for each line, named in their order: better where something goes along with
   every line. After a change, the same call makes it anew.

`say` is for a single sentence that needs no script: a notice in an app, a test.

## In the project

- `.ogg` (Opus) is small, about 360 KB a minute, and plays in every browser of today, in Safari from 18.4 on.
  `.wav` is 3 MB a minute, for video editors and for work on the sound.
- Nothing should play by itself: a browser refuses it until somebody has clicked, and people do too.
- An `<audio>` element shows no captions, so whoever cannot hear needs the words beside it:

  ```html
  <audio controls preload="none" src="/voice/welcome.ogg"></audio>
  <details><summary>Read it</summary><p>Welcome to the shop. …</p></details>
  ```

- With pictures, use `<video>` and `<track kind="captions" srclang="en" src="welcome.vtt">`. `.srt` is what video
  editors take.
- What a sound tells must stand on the screen too: many people have theirs off.

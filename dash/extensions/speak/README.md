# Speak

An extension of forge's dashboard app that says things aloud, with ten voices that run on your computer. It is a small
studio for spoken words: write a script, give its people voices, hear it, and save it into your project as a sound with
captions. Your AI does the same work through fourteen tools, and Forge can tell you aloud when a run ends or has a
question for you.

- **Nothing you write leaves the computer.** The voices are [Kale TTS 1 tiny](https://huggingface.co/KaleComputer/kale-tts-1-tiny),
  a model of 111 MB with its files (Apache-2.0). The app fetches it from Hugging Face once, when you press **Get the
  voices**, and checks each file. After that Speak works with the network off.
- **No graphics card.** The model runs on the processor, beside the page: about seven times as fast as one listens, and
  twice as fast as that in Chrome and Edge, which let it use several cores at once. While it is loaded it takes some
  500 MB of memory; a few minutes after the last word it gives them back.
- **The voices are made up.** They read English, British or American, and are nobody's.

```bash
forge dash ext add speak        # from the index, or from a clone: forge dash ext add dash/extensions/speak
```

## What you can do with it

**Say something.** Type on the first page and press Enter. Paste a text to hear it, or a dialogue, whose people get a
voice each. **Make it a script** keeps the words.

**Write a script.** A script reads like a screenplay: who speaks stands above what they say, and a line is a paragraph
you write in. Under each line is its sound as it will be. It is made while you write, so Play begins at once, and the
word that is said stands out.

| | |
|---|---|
| A paragraph | a line |
| `Host: Welcome.` | the Host says this line and the next ones |
| `## Next part` | a part, with a title that nobody hears |
| `[pause 1]` | one second of silence |
| Enter, Backspace | a new line; back to the line before |
| Escape, then the arrows, Shift too | pick lines; Enter writes in the first of them again |
| Alt and an arrow | move the lines that are picked, or drag one by its number |
| Space | play and pause, when nothing is being written |
| Ctrl Z | take the last step back, your AI's too |

**Say a name right.** The voices know many names and guess the others. A guessed word has a dotted line: press it and
write how it sounds, as you would tell a friend ("super base"). It holds for the whole project.

**Save the sound.** As `.ogg`, small enough for a page or an app, or as `.wav` for a video editor. In one file, or one for each
line. With captions, `.vtt` or `.srt`, that say who speaks. It goes where the project keeps its sounds already, or in
`voice/`.

**Listen to a document.** The first page lists the project's `.md` and `.txt` files, the newest first. Speak leaves out
code, tables and addresses, and reads the rest. What you want to keep and change becomes a script with one key.

**Hear what a run changed.** The page of a run shows the sounds that it changed, and what each weighs now. A press lets
one be heard as it is, and **Before** as it was. A project's page has its sounds, too, with how long each is.

**Let Forge tell you.** Under **Announcements** you choose what is said while you look elsewhere: that a run has ended,
that one has a question for you, what your AI has to tell. All of it is off at first, and it never talks over something
you listen to.

## Your AI

**Write with AI** opens a chat with the Narrator beside the script. Any other AI that works in the project can use the
same tools: `forge dash ext tools` lists them, and `forge dash ext call speak__say text="The build is green."` runs one.
It writes and changes scripts, makes the sounds, and tells the voices how a name is said. What it does shows in the
script at once, in its name, as one step that you can take back. An AI cannot hear, so each answer tells it what it
would: how long it takes, when each line is heard, which words were guessed, what is hard to follow.

For an AI in a terminal it brings a skill, [`forge-speak`](skills/forge-speak/SKILL.md), which tells it how to work with the
tools: the card that turns Speak on offers it. Its reference is the Narrator's own skill: after a change of that,
`UPDATE_SKILLS=1 go test ./skills` in `dash` writes it again.

A task of a run may say "a welcome of 20 seconds as `assets/voice/welcome.ogg`, with captions", and the file is there when
the run ends.

## The file

A script is Markdown, in the project's `voice/` folder. Anybody can write one by hand, and git keeps it.

```markdown
---
cast: Host = Kenzie, Guest = Owen
file: assets/voice/welcome.ogg
---
# Welcome

Host: Welcome to the shop.

[pause 1]

Guest: And who does the work?

<!-- Nobody hears this. -->
```

Before the first name, the first of the cast speaks. What the project says its own way is in `voice/words.json`, like `"Supabase": "super base"`.

## What it does not do

- It reads English only, and it cannot copy a voice. That is meant.
- It does not mix music or effects with the words. Save a `.wav` and take it into an editor.
- Whispering, shouting or laughing on request: the voices take their tone from the sentence.
- Safari plays `.ogg` from version 18.4 on. For older ones save a `.wav`.

Please do not pass its sound off as a recording of a person. Its files say of themselves that voices of a computer made
them.

## How it is built

Plain ES modules without a build step, on the kit of the app (`~kit/`). Each folder knows those above it:

| Folder | What it is |
|---|---|
| `engine/` | The voices. `voice.js` runs the model in a thread (`worker.js`) and finds when each word is said; `engine.js` starts and ends that thread; `sounds.js` has the sound of any line at hand |
| `sound/` | From samples to files: loudness, `.wav`, `.ogg` with Opus, captions, several lines as one |
| `doc/` | A script. `script.js` reads and writes the Markdown, `edit.js` is what hands do with it, `doc.js` an open script that several write in, `cast.js` its people, `check.js` what is hard to follow, `text.js` other texts and documents, `library.js` what the project has |
| `aloud/` | What Forge says by itself |
| `ai/` | The fourteen tools |
| `view/` | The page |
| `vendor/` | The model's own library and ONNX Runtime, unchanged |

`index.html` is the page. `background.html` runs unseen: it answers the tools and makes the announcements, with an engine
of its own. `samples/` are the ten voices saying their names, so that they can be heard before the model is there.

What holds it together:

- **The file is the truth.** A script is what its Markdown says. A change writes the lines that it is about, and the
  rest stays to the byte.
- **A sound follows from its line**: from its words, its voice, and how the project says some of them. So it is made when
  somebody is about to need it, never by a key, and none is ever out of date.
- **A hand and an AI can be in one script.** What an AI writes waits while a hand drags something, and the line that
  somebody writes in keeps their words. A person takes back everybody's steps, an AI only its own.
- **Nothing plays by itself**, but the announcements that were switched on.
- **When a word is said** comes from the model, which knows how long each sound lasts (`voice.js`, `align.js`). "87%" is
  one word on the page and three in the sound.

To take another build of the model, change its files in the manifest and in `engine/about.js`, and measure the voices'
loudness again (`gain` in `engine/voices.js`).

### Trying it

- `forge dash ext dev dash/extensions/speak` loads this folder in the running app and reloads it at every save.
- `npx vitest run src/extensions/speak` in `dash/web`: the scripts, the sounds, the engine, the tools, the page's parts.
- `npm run e2e:extensions` in `dash/web`: Speak in a real browser with the other extensions, with a tone in the place of
  the voices.

## Licence

MIT, as forge. What it is built on, the model with it, has its own licences: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

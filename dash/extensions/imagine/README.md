# Imagine

An extension of forge's dashboard app that draws pictures from words, on your computer. It is a small studio for the
pictures of a project: say what should be on one, pick a look, draw it, change a few words, and keep it as a file in the
shape and the weight that the page needs. It sees to the pictures that are in the project already, too, and makes the
heavy ones light. Your AI does the same work through fourteen tools.

- **Nothing you write leaves the computer.** The model is [Bonsai Image 4B](https://huggingface.co/prism-ml/bonsai-image-ternary-4B-mlx-2bit)
  by Prism ML (3.9 GB, Apache-2.0). The app fetches it from Hugging Face once, when you press **Get the model**, and
  checks each file. After that Imagine draws with the network off.
- **It runs on your graphics card**, through WebGPU, in the window of the app. It takes 4 GB of the card's memory for a
  small picture and 6 GB for one of a million pixels, and gives them back five minutes after the last one. On a computer
  with 8 GB of memory or less it takes 2 to 4 GB: the half that reads the words and the half that paints take turns,
  which costs some seconds for new words. Safari, and forge's own window on a Mac, end a page that takes much more than
  others, and sooner while nobody sees its window. Imagine stays below that: there it reads the half that paints again for
  a large picture, and for each one that it draws out of sight.
- **ComfyUI, if you have it.** While [ComfyUI](https://github.com/Comfy-Org/ComfyUI) runs on this computer, Imagine
  draws with it: with the workflows you ran there last, or with any checkpoint it has.

```bash
forge dash ext add imagine      # from the index, or from a clone: forge dash ext add dash/extensions/imagine
```

## What you can do with it

**Draw.** Write what should be on the picture and press Enter. **Look** says how it is drawn: sixteen come with Imagine,
each with the same lighthouse to compare, and you can write your own. **In all of** a project makes one look the look of
everything new in it. You see the picture after the first of its four steps, and it is kept as soon as it is there: you
need no project, and nothing has to be decided first. A set that is not done when its window closes goes on: by itself in
another window of the app, or once you say **Go on** when you open the app again later.

**Go on from one.** **Change the words** puts them before you again. The seed keeps the composition, so where one word
changes, little else does. **Compare** holds two of a kind against each other.

**Keep it.** A picture becomes a file of the project as WebP, JPEG or PNG, as wide and as light as you say, cut to a
shape when you want that; the weight that shows is the weight that is written. It goes where the project has its
pictures already. From there you copy the path, the HTML or the Markdown, or start a run that puts it in a page.

**Make a project's pictures lighter.** At the left are all pictures of the project, by folder, with what each weighs.
**Heavy** has those of 300 KB and more. Pick some, or all, and see what they come to before anything is written: a
slider shows before and after. When a file gets another ending, Imagine offers a run that changes the pages which name
it.

**See what a run changed.** The page of a run shows the pictures that it changed, half as they were and half as they are.
A press opens them in Imagine, large: one over the other with a line to drag, or side by side where their shapes differ.
Once the run's work is in your project, one press puts the old picture back. A project's page has its pictures, too, and
**Attach a picture** over any message takes some along.

| | |
|---|---|
| N | a new picture |
| Arrows, Enter | go over the wall, open one |
| Space, Shift and an arrow, Ctrl A | pick some |
| S, K, Delete | star, keep, delete |
| Ctrl C | copy the picture |
| Ctrl Z, Ctrl Shift Z | take the last step back, your AI's too, and do it again |
| + − 0 1 | larger, smaller, all of it, dot for dot |
| Ctrl \\ | put both side panes away |

## Your AI

The chat beside the pictures is with the Art director, who finds the words, draws, looks at what came out and draws
again. Any other AI that works in the project can use the same tools: `forge dash ext tools` lists them, and `forge dash
ext call imagine__draw words="A harbor at dawn" shape=banner` runs one. Every answer with a picture in it shows the
picture, so an AI looks at what it drew. What it keeps or makes lighter is one step in its name, which you can take back.

For an AI in a terminal it brings a skill, [`forge-imagine`](skills/forge-imagine/SKILL.md), which tells it how to work with
the tools: the card that turns Imagine on offers it. Its reference is the Art director's own skill: after a change of that,
`UPDATE_SKILLS=1 go test ./skills` in `dash` writes it again.

A task of a run may say "a calm picture for the top of the page, as `public/hero.webp`, under 150 KB", and the file is
there when the run ends.

## What it does not do

- Letters, hands and more than two or three of a thing come out wrong often: it is a small model. Look closely, and draw
  again.
- It draws from words only. It changes no photograph, and copies nobody's face.
- It needs a graphics card that the window can use. Where there is none, it says so, and draws with ComfyUI.
- Pictures have no transparent parts. For logos, icons and diagrams there is SVG Studio.
- Safari writes no WebP, and neither does forge's own window on a Mac and on Linux. There Imagine offers JPEG and PNG, to
  you and to an AI.

Every file says in its metadata that a model made it (`trainedAlgorithmicMedia`, the term of the IPTC). Please do not pass
one off as a photograph of something real.

## How it is built

Plain ES modules without a build step, on the kit of the app (`~kit/`):

| Folder | What it is |
|---|---|
| `engine/` | What draws. `room.js` is the line in which one drawing follows the other, `bonsai.js` the own model, `comfy.js` and `graph.js` ComfyUI, `preview.js` the picture as it is becoming, `door.js` the way from the page to there |
| `library/` | What was made: `library.js` keeps it in the extension's own folder on this computer, `names.js` names files by what is on them |
| `pictures/` | Files for a project: shapes, cut, size, weight, the mark that a model made them; `project.js` has the project's own pictures |
| `looks/` | The looks: some words each, and a lighthouse |
| `ai/` | The fourteen tools |
| `view/` | The page |
| `vendor/` | The library that runs the model, and its kernels for the graphics card |

`index.html` is the page. `background.html` runs unseen, once in the whole app: it draws, keeps what was drawn, and
answers the tools, whichever window asked.

What holds it together:

- **The card gets short portions.** The library asks for a whole step of a picture at once. The kit's `card.js` hands it
  to the card in parts of a twentieth of a second: the screen stays quick, Stop works at once, and neither the system nor
  the browser takes the card away from a slow computer for keeping it too long.
- **One page draws.** The model fills the graphics card's memory once, however many windows are open. The others ask it
  over the extension's bus (`door.js`, on the kit's `background.js`), and a question that came too early is asked again.
- **What was drawn is there.** Each picture is a file before the next one begins. A failure loses the one that failed.
- **A step is a step.** Every change to the project goes through the kit's `steps.js`, so a person takes back everybody's
  steps, an AI only its own. Where one of several files cannot be written, none is.
- **What is chosen is what is written.** The files are made while one chooses, so no weight is ever a guess.

The library asks huggingface.co for its kernels. Imagine brings them along (`vendor/kernels.json`), and answers from
there (`engine/diffusers.js`). For another version of the library, put its `diffusers.min.js` there and run `node
scripts/imagine-kernels.mjs` in `dash/web`.

### Trying it

- `forge dash ext dev dash/extensions/imagine` loads this folder in the running app and reloads it at every save.
- `npx vitest run src/extensions/imagine` in `dash/web`: the line, the engines, the library, the files, the tools, the
  page's parts.
- `npm run e2e:extensions` in `dash/web`: Imagine in a real browser with the other extensions, with a stand-in for
  ComfyUI (`e2e/comfy.mjs`, which also runs by itself).

## Licence

MIT, as forge. What it is built on, the model with it, has its own licences: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

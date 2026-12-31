# __NAME__

An app of its own inside forge's dashboard app: plain web files, no build step. It keeps the project's notes
as Markdown files in its `notes/` folder. You write them on its page, and an AI writes them in the chat beside
it. Start from it: keep what you need, and put your own document where the notes are.

| File | What it is |
|---|---|
| `forge-extension.json` | What it is and what it may do: its icon and page, its tools for AIs, its chat, what it adds to forge's own panels, its permissions. The app runs nothing it does not declare |
| `notes.js` | The document: read, change, take a change back. Both pages use it |
| `index.html`, `main.js`, `style.css` | The page |
| `background.html`, `background.js` | The page that runs with no panel open: it answers the AI's tools, and says what the mark on a run's row shows |
| `agents/writer.md` | The instructions of the AI in its chat |
| `skills/writing/` | A skill that loads for that chat only |
| `skills/__ID__/` | The skill for your other agents, those in a terminal: how to work with its tools, and without them. The app offers it with the card |

The pages import the kit from `./~kit/`, which the app serves: `forge` (the bridge to the app), the `fd-*`
elements, `html.js` (templates), `history.js` (undo) and `stage.js` (a surface that pans and zooms).

Commands:

- `forge dash ext check .` checks it as the app will (exit 5 when it has problems); `--live` also loads its
  pages in the running app and says what they met.
- `forge dash ext dev .` loads this folder in the running app, reloads its pages on every save, and prints what
  goes wrong there.
- `forge dash ext tools` lists its tools, and `forge dash ext call __ID____write name=Hello text='# Hello'`
  calls one as an AI does.
- `forge dash ext add .` copies it into the extensions folder. The app then shows its card, and it runs only
  once the card is accepted.
- `forge dash ext schema` prints the manifest's schema, the bridge's methods, the kit's elements and icons, and
  the places a piece may show.

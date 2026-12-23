# __NAME__

An extension for forge's dashboard app: plain web files, no build step.

- `forge-extension.json` says what it is and what it may do: its panel, its two actions (a fixed
  `git log` and a fixed `git show`) and its permissions. The app runs nothing it does not declare.
- `index.html`, `main.js` and `style.css` are the panel. They import the kit from `./~kit/`, which the
  app serves: `forge` (the bridge to the app) and the `fd-*` elements, styled with the app's theme.

Commands:

- `forge dash ext check .` checks it as the app will (exit 5 when it has problems); `--live` also loads
  its panel in the running app and says what it met.
- `forge dash ext dev .` loads this folder in the running app, reloads its panel on every save, and
  prints what goes wrong there.
- `forge dash ext add .` copies it into the extensions folder. The app then shows its card, and it
  runs only once the card is accepted.
- `forge dash ext schema` prints the manifest's schema, the bridge's methods and the kit's elements.

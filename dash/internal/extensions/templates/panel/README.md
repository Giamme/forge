# __NAME__

An extension for forge's dashboard app: plain web files, no build step.

- `forge-extension.json` says what it is and what it may do: its panel, its one action (a fixed
  `git log` line) and its permissions. The app runs nothing it does not declare.
- `index.html` and `main.js` are the panel. They import the kit from `./~kit/`, which the app serves:
  `forge` (the bridge to the app) and the `fd-*` elements, styled with the app's theme.

Commands:

- `forge dash ext check .` checks it as the app will (exit 5 when it has problems).
- `forge dash ext dev .` loads this folder in the running app and reloads its panel on every save.
- `forge dash ext add .` copies it into the extensions folder. The app then shows its card, and it
  runs only once the card is accepted.
- `forge dash ext schema` prints the manifest's schema, the bridge's methods and the kit's elements.

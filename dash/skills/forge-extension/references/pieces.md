# Pieces: keys, marks and sections in forge's own panels

A piece puts what the extension knows where the person already looks: a pull request's state on a run's row,
"File as an issue" on a finding, a Checks section on a run's page. Add one only where it saves a trip.

```json
"pieces": [
  { "id": "pr", "slot": "runs.row", "kind": "mark", "title": "Its pull request" },
  { "id": "file", "slot": "finding.row", "kind": "key", "title": "File as an issue", "icon": "circle-dot",
    "act": "file", "fields": { "title": "{context.title}" }, "when": { "status": "open" } },
  { "id": "open", "slot": "runs.row", "kind": "menu", "title": "Open its pull request", "open": "detail" },
  { "id": "checks", "slot": "run.sections", "kind": "section", "title": "Checks", "page": "checks.html" }
]
```

The schema's `slots` lists each place, the kinds it takes and its context: `project`, `run`, `status`,
`branch`, `goal` and so on.

- **key, menu**: `act` runs an action, its `fields` filled from the context (`{context.branch}`); one that
  changes something asks first. `open` opens a panel or a chat about the row. A page that was not open finds
  the context in `(await forge.hello).context`; one that was hears `opened`. Handle both.
- **when** shows it only where those values of the context hold. It is a test for equality, nothing more.
- **mark**: a lamp, up to 24 characters, or both. The background page says what it shows.
- **a key with `"state": true`** asks the background page too, for whether it shows (`hidden`), can be pressed
  (`disabled`) and what it says (`lamp`, `text`).
- **section**: a small page of yours under a heading the app draws. Leave out `height`, and it is as high as its
  page, up to 320 pixels. It hears `context.changed` when the panel shows another run.
- **provider**: a key of a text box (New run, a chat). It opens a panel of yours, where
  `hello.piece.kind` is `provider`; what the person picks goes with `forge.pieces.pick({ items })`.

```js
forge.pieces.handle('pr', async (rows, call) => {
  const open = await pullRequests(call) // of the rows' project: use call, not forge
  return rows.map(({ branch }) => (open.has(branch) ? { lamp: 'green', text: `#${open.get(branch)}` } : null))
})
forge.on('files.changed', () => forge.pieces.changed({ piece: 'pr' }))
```

- One answer for each row, in order, or null for nothing there. 50 rows at most, all of one project.
- The app keeps an answer for 30 seconds, or until `pieces.changed`. Read once for all the rows, not once a
  row, and keep what a slow program told you for a minute.
- The rows are drawn without waiting for you, so a mark may come late. It must never be the only place to
  learn something.
- Two keys of an extension show in a place; the rest are under More. Every piece can be switched off, so
  nothing may depend on one being there.

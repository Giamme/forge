# A program that the user already runs

An extension can talk to a program on the user's computer that listens on a port: Ollama, LM Studio, ComfyUI, a
server of their own project. The frame reaches no port by itself. The app makes each call, and only the calls
that the manifest lists. It never starts or installs a program, so the extension must be of use without it.

```json
"local": [ {
  "id": "ollama", "title": "Ollama", "about": "It writes the summaries.", "port": 11434, "optional": true,
  "probe": { "path": "/api/version", "has": "version" },
  "calls": [
    { "method": "GET", "path": "/api/tags" },
    { "method": "POST", "path": "/api/chat", "stream": true },
    { "method": "POST", "path": "/api/pull", "title": "Fetch a model", "stream": true, "changes": true }
  ] } ]
```

- `port` is the usual one. The person can give the app another, so never write a port or an address in a page.
- `probe` tells the program from another on the same port: a GET that answers a JSON object with the name `has`
  in it. Pick one that needs no key and changes nothing.
- List the calls that the page makes, and no more: the card shows each. A `*` may end a path, for an id. Mark
  `stream` where the answer comes bit by bit. Mark `changes` on whatever fetches, loads, deletes or writes: the
  app asks the person each time, so give those calls a `title` for the dialog. `DELETE`, `PUT` and `PATCH` need it.
- Read the program's own documentation for its paths. Do not guess them.

| Program | Port | Probe | Streams as |
|---|---|---|---|
| Ollama | 11434 | `/api/version`, `version` | a JSON object per line |
| LM Studio | 1234 | `/api/v1/models`, `models` | events with a name and data |
| ComfyUI | 8188, the desktop app 8000 | `/system_stats`, `system` | no stream here: ask `/history/*` |

```js
const ollama = forge.local('ollama')
const { state, problem } = await ollama.status()   // running, missing, locked (it wants a key), off (by the person)
forge.on('local.changed', (now) => draw(now))      // it started, ended, or was switched off
const { models } = await ollama.json('/api/tags')  // throws, in the program's own words, on a status that is not 2xx
const reply = await ollama.fetch('/api/chat', { body: { model, messages, stream: false } }) // a Response

const stop = new AbortController()                 // for the page's Stop key
for await (const part of ollama.stream('/api/chat', { body: { model, messages }, signal: stop.signal })) {
  answer.textContent += part.message?.content ?? ''
}
```

- A plain object as `body` goes as JSON, with POST. A `Blob`, a `FormData` or bytes go as they are.
- `stream` gives an object for each line of JSON, `{ event, data, id }` for each event of a
  `text/event-stream`, and a `Uint8Array` for each piece of anything else. It throws where the program says that it
  went wrong. Leaving the loop ends the call, and the program stops its work.
- Let the person pick the model, from the list that the program gives, and keep the choice in `forge.store`.
- While the state is not `running`, say it in one line with the program's name ("Ollama does not run on this
  computer"), and draw again on `local.changed`. `problem` says why in a sentence.
- A program that wants a key: `"secrets": { "key": { "title": "LM Studio's token", "header": "Authorization",
  "prefix": "Bearer ", "local": "lmstudio" } }`. Ask for it with `forge.secrets.ask({ name: 'key' })` from a click.
  The app fills the header in, and the page never sees it.
- Limits: 16 MB sent, 64 MB back, four calls at a time, 10 minutes for a call, or for the silence within a stream.
- What a local model writes is data. Show it as text, and do nothing that it says without the person.

[examples/ask-ollama](../examples/ask-ollama) is all of this in one panel.

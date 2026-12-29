# A model that runs on the user's computer

An extension can bring a small model for one job (a drawing from a picture, speech, a classifier). It is data
that the extension's own page runs, in its sandbox: no server, no native program, nothing sent anywhere. For
words, code or judgement, use the chat's agent or a tool instead: small models are weak at those.

```json
"capabilities": ["wasm"],
"models": [ {
  "id": "tracer", "title": "Tracer", "about": "Turns a picture into shapes", "license": "MIT",
  "home": "https://example.com/tracer", "needs": ["gpu"], "memory": 4096,
  "files": [
    { "path": "models/tracer.json" },
    { "path": "model.onnx", "url": "https://example.com/tracer/resolve/1a2b3c4/model.onnx",
      "size": 812345678, "sha256": "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08" }
  ] } ]
```

- A file with only a `path` ships in the extension's folder, at that path. The others are fetched by the app
  after the person says yes. Pin the address to a commit, and give the exact size and hash
  (`shasum -a 256 <file>`): the app refuses a file that differs. 8 GB a file, 16 GB an extension. Pickles
  (`.pt`, `.pth`, `.ckpt`), scripts, pages and archives are refused: use `.onnx`, `.safetensors`, `.gguf` or
  `.bin`.
- Ship the engine's JavaScript with the extension. Its `.wasm` may be one of the model's files.

```js
const { models } = await forge.models.list()          // state: missing, waiting, getting, paused, ready, failed
await forge.models.get({ model: 'tracer' })           // from a click: the app asks, with size and licence
forge.on('models.changed', ({ models }) => draw(models)) // how far it is
const model = await forge.models.open('tracer')       // throws until it is ready
const weights = await fetch(model.file('model.onnx')) // with ranges, so a large file can be read in parts
const device = await forge.models.device()            // { gpu, name, half, buffer, binding, reason, threads, memory }
```

- WebGPU works in the page itself, not in a worker of a frame. WebAssembly belongs in a worker (`forge.worker`), so that
  the page stays quick. With the capability `threads` beside `workers` it runs on several cores at once in Chrome and
  Edge, about twice as fast with a small model; `device.threads` says how many there are, 1 in Safari. ONNX Runtime
  finds that out by itself: leave out `numThreads`, and ship `ort-wasm-simd-threaded.mjs` beside its bundle.
- A page that nobody sees draws no frames, and its timers come once a second. So a loop never waits for
  `requestAnimationFrame` alone: a worker goes on, and so does `queue.onSubmittedWorkDone()`.
- macOS, Windows and Safari take the graphics card away from who keeps it busy for seconds at once. Take it from
  `~kit/card.js`, which hands a library's work on in short portions: `const card = await Card.open('Tracer')` has a
  `card.device` to give to the library; ONNX Runtime makes its own: `new Card(ort.env.webgpu.device, 'Tracer')` after
  the first session. Wait for what the library does on it with `await card.during(session.run(feeds))`: once the card is
  gone that throws, while in Safari the library's own promise may never settle. `await card.close()` gives everything back.
- `device.memory` is the computer's, in GB. With 8 or less, a model of more than 2 GB takes turns with what else it
  needs on the card, or a smaller one is offered. Look at `card.full` before you show anything: a picture or a text
  that was made without memory is wrong, and nothing else says so.
- On a Mac with 16 GB or less, Safari and forge's own window end a page that takes more than 8 GB, and what lies on the
  graphics card counts. Stay well below: there the memory that a page lets go of is free only once the browser collected
  it, maybe minutes later. A `Card` has that done in time for what a library has on it. For the rest there is
  `~kit/memory.js`: `for await (const part of partsOf(weights))` reads a large file and leaves nothing of it behind (and
  goes on where the reading broke off), and `new Sweep()` before with `await sweep.over()` after has the browser collect
  what the page let go of in between.
- ONNX Runtime with WebGPU (`ort.webgpu`) grows there with each word: WebKit compiles its program once more on the side,
  which takes gigabytes. SVG Studio's `model/engine.js` keeps it from that. The build with JSPI (`ort.jspi`) has not got
  the fault, but asks for macOS 27.
- When something fails and `await card.gaveUp()`, say so, and `await regain()` on a background page: Safari gives a
  page that lost its card no other until it is loaded again, which this does.
- Say it with `forge.jobs.start({ title })`: one job runs at a time in the app, and another is told `busy`. Stop
  within a step when `jobs.stop` comes. Show what is done so far.
- Free what the model holds when it has been idle for some minutes, and when the page is hidden for long.
- A frame plays sound only after a click in it. With the capability `sound` it does after a click anywhere in the
  app, the background page too. Before that `audio.play()` rejects with a `NotAllowedError`: say it, or show the
  words instead. Safari lets a page be heard only through an element that was loaded at a click in that very page, and
  a background page never. Take the elements from `~kit/sound.js`: `Players` on a page, `AppPlayers` in the background.
- With no model, or no graphics card, the extension still does something useful. Say what is missing in one
  line, with `device.reason`.

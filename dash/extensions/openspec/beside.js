// The panel beside the OpenSpec page: what was said about the change that is open there. The page tells it over the bus, in
// this window alone (view/telling.js), and does what is pressed here: nothing is read or written in the panel itself.
import { forge } from './~kit/forge-kit.js'
import { Beside } from './view/beside.js'
import { soon } from './view/news.js'
import { startBeside } from './view/start-beside.js'

const hello = await forge.hello
const kept = (await forge.state.get()).state ?? {}
const keep = soon(() => forge.state.set({ state: { typed: pane.typed } }).catch(() => {}), 400)
const pane = startBeside(forge, (draw) => new Beside({ forge, readOnly: hello.read_only, typed: kept.typed, draw, keep }), () => document.getElementById('said'))
setInterval(() => pane.draw(), 30_000) // the times go on

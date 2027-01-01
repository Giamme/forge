// The panel beside the OpenSpec page: what was said about the change that is open there. The page tells it over the bus, in
// this window alone (view/telling.js), and does what is pressed here: nothing is read or written in the panel itself.
import { forge } from './~kit/forge-kit.js'
import { render } from './~kit/html.js'
import { Beside } from './view/beside.js'
import { Place } from './view/keys.js'
import { soon } from './view/news.js'
import { Press } from './view/press.js'

const hello = await forge.hello
const kept = (await forge.state.get()).state ?? {}
const keep = soon(() => forge.state.set({ state: { typed: pane.typed } }).catch(() => {}), 400)

const place = new Place()
const pressed = new Press()
let drawing = false
let afters = []
// draw has the panel drawn once, however many ask in one go, and not while the mouse is down on something.
function draw(after) {
  if (after) afters.push(after)
  if (drawing) return
  drawing = true
  pressed.over(() => {
    drawing = false
    render(pane.shows(), document.body)
    place.mend(document.getElementById('said'))
    for (const one of afters.splice(0)) one()
  })
}
const pane = new Beside({ forge, readOnly: hello.read_only, typed: kept.typed, draw, keep })

forge.on('bus.message', ({ topic, data }) => {
  if (topic === 'beside') pane.hears(data)
  else if (topic === 'did') pane.did(data)
})
// It may have missed something while it was away.
forge.on('visible.changed', ({ visible }) => visible && pane.ask())
forge.on('project.changed', () => pane.ask())
setInterval(draw, 30_000) // the times go on
draw()
pane.ask()
Object.assign(window, { pane }) // for the pass that drives the app in a browser

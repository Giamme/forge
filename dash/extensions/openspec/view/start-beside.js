// start-beside.js: starts a panel beside the OpenSpec page (with-page.js): it is drawn once, however many ask for it in one go,
// and not while the mouse is down on something; and it hears the page again once it was away.
import { render } from '../~kit/html.js'
import { Place } from './keys.js'
import { Press } from './press.js'

// startBeside takes the panel that make(draw) answers. pane() is what of it has the keyboard when nothing is left of what had it.
export function startBeside(forge, make, pane) {
  const place = new Place()
  const pressed = new Press()
  const afters = []
  let drawing = false
  function draw(after) {
    if (after) afters.push(after)
    if (drawing) return
    drawing = true
    pressed.over(() => {
      drawing = false
      render(own.shows(), document.body)
      place.mend(pane())
      for (const one of afters.splice(0)) one()
    })
  }
  const own = make(draw)
  forge.on('bus.message', (message) => own.heard(message))
  forge.on('visible.changed', ({ visible }) => visible && own.ask()) // it may have missed something
  forge.on('project.changed', () => own.ask())
  draw()
  own.ask()
  return Object.assign(window, { pane: own }).pane // for the pass that drives the app in a browser
}

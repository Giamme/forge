// tabs.js: a document of an extension in a tab of its own: a board, a drawing, a model (docs/extensions.md, "Several
// documents at once"). A page that is open for one has that alone before the person. All of them, and what else the
// extension has, are at its page without a document.
import { html, nothing } from './html.js'
import { touches } from './steps.js'

// openTab opens a document in a tab, or brings the one that it has to the front. of says which page shows it and what a
// person calls one: {panel, title(name)}. name is what the page knows it by, such as its path. look is how this page is
// set up, such as how wide its panes are: one that opens finds that in hello.context.look, and begins as this one is. more
// is what else it is told in its context, such as what to show of it.
export function openTab(bridge, of, name, look, more) {
  const context = { ...(look && { look }), ...more }
  return bridge.ui.open({ panel: of.panel, document: name, title: of.title(name), ...(Object.keys(context).length > 0 && { context }) })
}

// Tab is what such a page is open for. name is hello.document, and on says how the page has documents:
//
//   panel, title(name)   as for openTab
//   all                  the words on the key to all of them, such as "All drawings"
//   find(name)           whether there is one of that name
//   open(name, more)     shows it; more is what show was given
//   names(name)          the names that it may have by now (Steps.names), if a person can give it another
//   why()                why it is not there, when the page knows better than that it was deleted or moved
//   look()               how this page is set up, for one that it opens
//   draw()               has the page drawn again
export class Tab {
  constructor(bridge, name, on) {
    this.bridge = bridge
    this.name = name
    this.on = on
    this.empty = null // why there is nothing to see: {heading, description}
  }

  // show opens what the tab is for, by the name that it has now. It may be there again after it was gone, so a page calls
  // it for as long as it has none open, each time the files are others.
  async show(more) {
    const { on } = this
    const now = [this.name, ...(on.names?.(this.name) ?? [])].find((name) => on.find(name))
    if (now === undefined) return this.lost()
    this.name = now
    this.empty = null
    try {
      await on.open(now, more)
    } catch (error) {
      this.empty = { heading: `${on.title(now)} does not open`, description: error.message }
      on.draw()
    }
    return undefined
  }

  // lost says that it is not there any more.
  lost() {
    const { on, name } = this
    const why = on.why?.() || 'It was deleted, or moved to another place. Undo brings back what was deleted here.'
    this.empty = { heading: `${on.title(name)} is not there any more`, description: why }
    on.draw()
  }

  // is says whether the tab is for this one. other opens one that it is not for, in a tab of its own, and answers null:
  // nothing is open here then.
  is = (name) => this.name === name
  async other(name) {
    await openTab(this.bridge, this.on, name, this.on.look?.())
    return null
  }

  // home brings the page without a document to the front, which is where they all are. context says what else to do there.
  home = (context = { home: true }) => this.bridge.ui.open({ panel: this.on.panel, context })

  // own says whether a step (steps.js) is about what the tab is for.
  own = (step) => touches(this.name)(step)

  // page is what shows while there is nothing to see. reads says that it is on its way, and more is what else there is to
  // press, before the key to all of them.
  page(reads = false, more = nothing) {
    const { on, empty, name } = this
    if (!empty) return reads ? html`<fd-empty heading=${`Reading ${on.title(name)}`}></fd-empty>` : nothing
    return html`<fd-empty heading=${empty.heading} description=${empty.description}>
      <div class="fd-line">${more}<button type="button" class="fd-key" @click=${() => this.home()}>${on.all}</button></div>
    </fd-empty>`
  }
}

const CAME = 'kit.came'

// cameLast tells a page whether it is the one of the extension's that the person came to last. What an AI's tools are told
// is open, or picked, is that page's to say, and no other's: there may be one for each document. here(true) says that the
// person came to this one, and here(false) that they are at another. hello is what forge.hello answered, and key what the
// extension's store has it under. A page may still write there as they leave it: this one then hears here(true) once more.
export function cameLast(bridge, hello, here, key) {
  let last
  const turn = (to) => here((last = to))
  const came = () => {
    turn(true)
    bridge.bus.send({ topic: CAME }).catch(() => {}) // the panel is closing
  }
  bridge.on('bus.message', ({ topic }) => topic === CAME && turn(false))
  bridge.on('visible.changed', ({ visible }) => visible && came())
  bridge.on('store.changed', (value) => last && key && value.key === key && came())
  window.addEventListener('focus', came)
  // It may have had the keyboard all along, while another one came into sight beside it.
  for (const press of ['pointerdown', 'keydown']) window.addEventListener(press, () => last || came(), { capture: true })
  if (hello.visible === false) turn(false)
  else came()
}

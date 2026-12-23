// tab.js: Model's page in a tab of its own, for one model or one 3D file of the project (ui.open with a document). It has
// that one alone before the person: the wall is the page's, and every other model opens in a tab of its own.
import { html, nothing } from '../~kit/html.js'
import { touches } from '../~kit/steps.js'
import { baseOf, wordsOf } from '../doc/library.js'
import { viewFile } from './viewed.js'

const nameOf = (path) => (path.includes('.') ? baseOf(path) : wordsOf(baseOf(path)))

// openTab opens a model or a file in a tab of its own, or brings the one that it has to the front.
export const openTab = ({ bridge }, path) => bridge.ui.open({ panel: 'studio', document: path, title: nameOf(path) })

export class Tab {
  constructor(studio, path) {
    this.studio = studio
    this.path = path
    this.empty = null // why there is nothing to see: { heading, description }
  }

  // show opens what the tab is for, where that is by now: under another name, or there again after it was gone.
  async show() {
    const { studio, path } = this
    const { library, steps } = studio
    const at = [path, ...steps.names(path)].find((one) => library.model(one) ?? library.file(one))
    if (!at) return this.lost()
    this.path = at
    this.empty = null
    try {
      await (library.model(at) ? studio.open(at) : viewFile(studio, at))
    } catch (error) {
      this.empty = { heading: `${nameOf(at)} does not open`, description: error.message }
      studio.draw()
    }
  }

  // lost says that it is not there any more.
  lost() {
    const { studio, path } = this
    const why = studio.library.missing || 'It was deleted, or moved to another place. Undo brings back what was deleted here.'
    this.empty = { heading: `${nameOf(path)} is not there any more`, description: why }
    studio.draw()
  }

  // other opens another model than the tab's, in a tab of its own: here nothing else is open then.
  async other(path) {
    await openTab(this.studio, path)
    return null
  }

  wall = () => this.studio.bridge.ui.open({ panel: 'studio', context: { wall: true } })

  // own says whether a step is about what the tab is for.
  own = (step) => touches(this.path)(step)

  // page is what shows while nothing is open here.
  page() {
    const { studio, empty, path } = this
    if (!empty) return studio.coming ? html`<fd-empty heading=${`Reading ${nameOf(path)}`}></fd-empty>` : nothing
    return html`<fd-empty heading=${empty.heading} description=${empty.description}>
      <button type="button" class="fd-key" @click=${() => studio.go('wall')}>All models</button>
    </fd-empty>`
  }
}

// theirs.js: what an AI does while the page is open (background.js says it on the bus): it shows a part, a road or a
// comparison, or writes on the map. A line over the map tells it, and the map goes along, unless the person has a hand
// on it.
import { html, nothing } from '../~kit/html.js'

const STAYS = 12_000
const HANDS = 4000 // ms after a person last touched the map in which it is theirs

export class Theirs {
  constructor(studio) {
    this.studio = studio
    this.told = null
    this.touched = -Infinity
    for (const type of ['pointerdown', 'wheel', 'keydown']) studio.map.el.addEventListener(type, () => (this.touched = performance.now()), { capture: true, passive: true })
  }

  // take is told of what an AI did: {project, by, title, parts, road, compare}.
  async take({ project, by, title, ...where }) {
    const { studio } = this
    if (project !== studio.project?.id || !studio.desk) return
    this.told = { by, title, where }
    if (await studio.desk.book.read()) studio.use()
    if (performance.now() - this.touched > HANDS) await this.go(where)
    studio.draw()
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.done(), STAYS)
  }

  async go({ parts = [], road = null, compare = null, flow = null }) {
    const { studio } = this
    if (compare && !(studio.compare?.one === compare.one && studio.compare?.two === compare.two)) await studio.compareWith(compare)
    if (road) studio.pickRoad(...road.map((path) => studio.atlas.at(path) ?? path), { show: true })
    else if (parts.length) studio.pick(parts.map((path) => studio.atlas.at(path) ?? path), { show: true })
    else if (flow) studio.pickStep(flow, 0)
  }

  done() {
    clearTimeout(this.timer)
    this.told = null
    this.studio.draw()
  }

  line() {
    const { told, studio } = this
    if (!told) return nothing
    const { parts, road, compare, flow } = told.where
    return html`<div class="strip" role="status">
      <fd-icon name="sparkles" size="14"></fd-icon><span><b>${told.by}</b> ${told.title}</span>
      ${parts?.length || road || compare || flow ? html`<button type="button" class="fd-key" data-size="small" data-variant="ghost" @click=${() => studio.attempt(() => this.go(told.where))}>Show it</button>` : nothing}
      <button type="button" class="fd-tool" aria-label="Close" @click=${() => this.done()}><fd-icon name="x" size="14"></fd-icon></button>
    </div>`
  }
}

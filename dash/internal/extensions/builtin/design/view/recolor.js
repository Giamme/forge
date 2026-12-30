// recolor.js: the colours of what is picked and of all that is in it, as rows of the right pane: another colour goes wherever
// those things say that one, and a press picks the things that do.
import { html, live, nothing } from '../~kit/html.js'
import { colorsIn, recolor } from '../doc/colors.js'
import { hexed } from './fields.js'

const FEW = 8 // colours shown before "more"

const count = (n, one, more) => `${n} ${n === 1 ? one : more}`
const named = (value) => /^(?:\w+\()?var\(--([\w-]+)\)+$/.exec(value)?.[1] ?? value

export class Recolor {
  constructor(pane) {
    this.pane = pane
    this.studio = pane.studio
    this.kept = null // what was found, and for what
    this.moving = null // the row whose colour is being pulled, and to which
    this.all = false
  }

  // tops are what is picked: of a frame its page, once for each page.
  tops() {
    const { studio } = this
    const { items, frames, board } = studio
    if (items.length) return items
    return [...new Map(frames.map((frame) => [frame.file, frame])).values()].flatMap((frame) => {
      const { body } = board.page(frame.file) ?? {}
      const view = body && studio.canvas.viewOf(frame.id)
      return view?.page ? [{ frame, file: frame.file, view, node: body.parent?.tag === 'html' ? body.parent : body }] : []
    })
  }

  // list is found once for a board as it is: while a colour moves, what it was stays the start of it.
  list(tops) {
    const { studio } = this
    const { board, tokens, scheme, modes } = studio
    const said = `${board.turns} ${JSON.stringify([scheme, modes])} ${tops.map(({ frame, node }) => `${frame.id} ${node.key}`)}`
    if (this.kept?.said !== said || this.kept.board !== board) {
      const views = Map.groupBy(tops, ({ frame }) => frame)
      const found = [...views].flatMap(([frame, all]) => colorsIn(all[0].view, all.map(({ node }) => node.key), tokens).map((one) => ({ ...one, frame })))
      const list = [...Map.groupBy(found, ({ is }) => is)].map(([is, parts]) => ({ value: parts.every(({ value }) => value === parts[0].value) ? parts[0].value : is, parts, n: parts.reduce((sum, { keys }) => sum + keys.length, 0) }))
      this.kept = { said, board, list: list.sort((a, b) => b.n - a.n) }
    }
    return this.kept.list
  }

  part() {
    const { studio, pane } = this
    const tops = this.tops()
    // One thing with nothing in it says its colours in the parts above.
    if (!tops.length || studio.state || (tops.length === 1 && !tops[0].node.children.some(({ type }) => type === 'element'))) return nothing
    return pane.part('Colours in it', () => {
      if (tops.length > 1 && !studio.items.length) pane.fields.start(tops.map((one) => ({ ...one, key: one.node.key })))
      const list = this.list(tops)
      return html`
        ${list.length ? html`<div class="recolor">${list.slice(0, this.all ? Infinity : FEW).map((one, i) => this.row(one, i))}</div>` : html`<p class="fd-caption">Nothing in it has a colour of its own.</p>`}
        ${list.length > FEW ? html`<button type="button" class="more" @click=${() => ((this.all = !this.all), studio.draw())}>${this.all ? 'Fewer' : `${list.length - FEW} more`}</button>` : nothing}
      `
    }, { shut: 'colors' })
  }

  // row is one colour. While another one is pulled for it, the row shows that, as the board does.
  row({ value, parts, n }, i) {
    const { studio } = this
    const { fields } = this.pane
    const places = count(n, 'place', 'places')
    const moves = this.moving?.parts === parts && studio.board.over ? this.moving.to : null
    const work = (to) => (draft) => parts.forEach((part) => recolor(draft, part, to))
    const pull = (to) => {
      this.moving = { parts, to }
      studio.preview(work(to))
    }
    const set = (to) => {
      this.moving = null
      return studio.attempt(() => studio.act(`Another colour for ${named(value)} in ${places}`, work(to), { join: `recolor ${i}` }))
    }
    return html`<fd-color label=${`${named(value)}, in ${places}`} ?disabled=${studio.readOnly} .resolve=${(one) => fields.shows(one)} .swatches=${fields.swatches()} .value=${live(moves ?? hexed(value))} @input=${({ detail }) => detail.value && pull(detail.value)} @change=${({ detail }) => detail.value && set(detail.value)}></fd-color>
      <button type="button" class="fd-tool" aria-label=${`Pick the ${count(n, 'thing', 'things')} with ${named(value)}`} data-tip=${n === 1 ? 'Pick the one that has it' : `Pick the ${n} that have it`} @click=${() => this.pick(parts)}>${n}</button>`
  }

  // pick picks what says a colour: a drawing for its lines, and a frame for its page.
  pick(parts) {
    const picks = parts.flatMap(({ frame, view: { page }, keys }) => {
      const all = keys.map((key) => {
        let node = page.node(key)
        while (node.svg && node.tag !== 'svg' && node.parent) node = node.parent
        return node === page.body || node.tag === 'html' ? null : node.key
      })
      const things = [...new Set(all.filter((key) => key !== null))]
      return things.length ? things.map((key) => ({ frame: frame.id, key })) : [{ frame: frame.id, key: null }]
    })
    this.studio.pick(picks, { show: true })
  }
}

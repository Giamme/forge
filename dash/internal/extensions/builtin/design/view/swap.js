// swap.js: the panel that puts another thing in the place of what is picked: another icon, or another component for a copy.
// What is under the pointer shows on the board, and a press takes it. The words, the pictures and the links of a copy stay.
import { html, live, nothing, render, repeat } from '../~kit/html.js'
import { findIcons, icons } from '../~kit/lucide.js'
import { touch, union } from '../~kit/snap.js'
import { componentsOf, fits } from '../doc/components.js'
import { isOutdated } from '../doc/contract.js'
import { kinOf } from '../doc/icons.js'
import { value } from '../doc/markup.js'
import { swapCopy, swapIcon } from '../doc/swap.js'
import { sayLost } from './lost.js'
import { among, drawn, looks, stop } from './tiles.js'

const MOST = 210 // icons shown at once
const FEW = 8 // components that need no field to find one
const GAP = 14 // px between the panel and what it stands beside
const BELOW = 100 // px down the page, for as long as no key says where
const nameIn = ({ node }) => value(node, 'data-component')

// swaps says for what is picked what can stand in its place: 'icon', 'component', or null for nothing.
export function swaps({ items }) {
  if (!items.length) return null
  if (items.every(({ node }) => node.tag === 'svg')) return 'icon'
  return items.every(nameIn) ? 'component' : null
}

// swapKey is the key in the pane that asks for the panel: it has the name of what is there now.
export const swapKey = (studio, name, title) => html`<button type="button" class="swaps" data-swap data-tip=${title} aria-label=${`${name}: ${title.toLowerCase()}`} aria-haspopup="dialog" ?disabled=${studio.readOnly} @click=${(event) => studio.canvas.onswap(event.currentTarget)}><b>${name}</b><fd-icon name="chevron-down" size="12"></fd-icon></button>`

// ofIcons is what the pane says of drawings that are picked.
export function ofIcons(studio, items) {
  const [first, ...others] = items.map(({ node }) => value(node, 'data-icon'))
  const said = others.length ? `${items.length} drawings` : first ? 'Icon' : 'Its own drawing'
  return html`<div class="made"><fd-icon name="shapes" size="14"></fd-icon><span>${said}</span>${swapKey(studio, !first ? 'Take an icon' : others.every((name) => name === first) ? first : 'Mixed', 'Another icon')}<span class="fd-spacer"></span></div>`
}

export class Swap {
  // pane is the one that it stands beside, null where there is none and it opens at the key that asks for it.
  constructor(studio, { pane = '#right' } = {}) {
    this.studio = studio
    this.beside = pane
    this.at = null // what it is open for: {kind, items, now}, with now the name that all of them have
    this.find = ''
    this.library = null // the icons, once they are read
    this.tried = null // the name that shows on the board and is not taken
    this.placed = false // it stands by the key of the pane, which comes a moment after a thing is picked
  }

  get popover() {
    if (!this.panel) {
      this.panel = Object.assign(document.createElement('fd-popover'), { className: 'swap' })
      this.panel.setAttribute('role', 'dialog')
      this.panel.addEventListener('close', () => this.done())
      this.panel.addEventListener('keydown', among)
      document.body.append(this.panel)
    }
    return this.panel
  }

  // open shows what there is, beside the key of the pane that asks for it, or else beside what is picked. of are the things in
  // that it is for, where it is not for the picked ones themselves.
  open(anchor = null, of = null) {
    const { studio } = this
    const kind = swaps({ items: of ?? studio.items })
    if (!kind || studio.readOnly) return
    const items = (of ?? studio.items).map(({ frame, file, key, node }) => ({ frame: frame.id, file, key, name: kind === 'icon' ? value(node, 'data-icon') : nameIn({ node }) }))
    this.at = { kind, items, picked: studio.picked, now: items.every((one) => one.name === items[0].name) ? items[0].name : null }
    this.find = ''
    if (kind === 'icon' && !this.library) {
      icons().then(
        (all) => {
          this.library = all
          this.draw()
          this.place()
        },
        (error) => studio.fail(error),
      )
    }
    this.anchor = anchor
    this.placed = false
    this.draw()
    this.place()
    this.popover.querySelector('fd-search, [data-tile]')?.focus()
  }

  // place has the panel stand beside the pane, by the key that asks for it. Where it would hide what is picked, which is to
  // show what is tried, it goes to the other side of that.
  place() {
    if (!this.at) return undefined
    const { popover } = this
    if (!this.beside) return ((this.placed = true), popover.open(this.anchor))
    const pane = document.querySelector(this.beside)
    const beside = pane?.checkVisibility() ? pane.getBoundingClientRect().left : innerWidth
    const key = this.anchor ?? pane?.querySelector('[data-swap]')
    const by = key?.checkVisibility() ? key.getBoundingClientRect() : null
    popover.open(by ? key : { x: beside, y: BELOW }, { side: 'left', gap: GAP + (by ? by.left - beside : 0) })
    this.placed = !!by
    const own = popover.getBoundingClientRect()
    const box = this.around()
    if (!box || !touch(box, own)) return undefined
    const left = [box.x - GAP - own.width, box.x + box.width + GAP].find((x) => x >= GAP && x + own.width <= beside)
    if (left !== undefined) popover.style.left = `${left}px`
    return undefined
  }

  // around is the box, on the screen, of all that is picked.
  around() {
    const { canvas } = this.studio
    const box = union(this.at.items.map((item) => canvas.boxOf(item)))
    if (!box) return null
    const { left, top } = canvas.el.getBoundingClientRect()
    const { x, y, width, height } = canvas.screen(box)
    return { x: left + x, y: top + y, width, height }
  }

  close() {
    this.panel?.close()
  }

  // done is told that the panel has closed: what was only tried goes.
  done() {
    if (!this.at) return
    this.at = null
    this.tried = null
    this.studio.preview(null)
  }

  // work writes a name in the place of all that is picked. What a copy said that has no place in the other component goes to left.
  work = (name, left = []) => (draft) => this.at.items.forEach(({ file, key }) => (this.at.kind === 'icon' ? swapIcon(draft, file, key, name, this.library) : left.push(...swapCopy(draft, file, key, name))))

  // try shows one on the board for as long as it is pointed at. The pointer may go over many: the last one counts.
  try(name) {
    if (!this.at || name === this.tried) return
    this.tried = name
    cancelAnimationFrame(this.soon)
    this.soon = requestAnimationFrame(() => this.at && this.studio.attempt(() => this.studio.preview(name === null || name === this.at.now ? null : this.work(name))))
  }

  take(name) {
    const { studio, at } = this
    cancelAnimationFrame(this.soon)
    const left = []
    const work = this.work(name, left)
    const title = at.kind === 'icon' ? `Show the icon ${name}` : `Swap ${at.now ?? `${at.items.length} copies`} for ${name}`
    studio.attempt(() => {
      if (name === at.now) return studio.preview(null)
      const done = studio.act(title, work)
      sayLost(studio, left, name)
      return done
    })
    this.at = null
    this.tried = null
    this.close()
  }

  // draw follows the board: what is gone, or picked no more, is not to be swapped.
  draw() {
    const { at, studio, popover } = this
    if (!at) return
    if (at.picked !== studio.picked && !at.items.every(studio.isPicked)) return this.close()
    if (!at.items.every(studio.isThere)) return this.close()
    const { kind } = at
    const all = kind === 'icon' ? null : componentsOf(studio.board).filter(({ name }) => at.items.every(({ file }) => fits(studio.board, name, file)))
    popover.setAttribute('aria-label', `Another ${kind}`)
    render(
      html`<header><b>Another ${kind}</b></header>
        ${kind === 'icon' || all.length > FEW ? html`<fd-search placeholder=${`Find ${kind === 'icon' ? 'an icon' : 'a component'}`} .value=${live(this.find)} @input=${({ detail }) => ((this.find = detail.value), this.draw())}></fd-search>` : nothing}
        <div class="choices">${kind === 'icon' ? this.icons() : this.components(all)}</div>`,
      popover,
    )
    if (popover.opened && !this.placed) this.place()
  }

  // tile is one of them: it shows on the board while the pointer is over it, or the focus on it.
  tile(name, i, what, more = nothing) {
    return html`<button type="button" class=${more === nothing ? '' : 'fd-card'} data-tile tabindex=${stop(i)} aria-label=${name} data-tip=${more === nothing ? name : nothing} aria-pressed=${name === this.at.now}
      @pointerenter=${() => this.try(name)} @pointerleave=${() => this.try(null)} @focus=${() => this.try(name)} @blur=${() => this.try(null)} @click=${() => this.take(name)}>${what}${more}</button>`
  }

  icons() {
    const { library, find, at } = this
    if (!library) return html`<p class="fd-caption">The icons are being read.</p>`
    const grid = (names) => html`<div class="icons">${repeat(names, (name) => name, (name, i) => this.tile(name, i, drawn(library.get(name)[1])))}</div>`
    const found = findIcons(library, find)
    if (find) return html`${found.length ? grid(found.slice(0, MOST)) : html`<p class="fd-caption">No icon shows that.</p>`}${found.length > MOST ? html`<p class="fd-caption">${found.length - MOST} more fit.</p>` : nothing}`
    const kin = at.now ? kinOf(library, at.now) : []
    return html`${kin.length ? html`<p class="fd-caption">Like it</p>${grid(kin)}<p class="fd-caption">Often used</p>` : nothing}${grid(found.filter((name) => !kin.includes(name)))}`
  }

  components(all) {
    const found = all.filter(({ name }) => name.includes(this.find.trim().toLowerCase().replace(/\s+/g, '-')))
    if (!found.length) return html`<p class="fd-caption">No component is called that.</p>`
    return html`<div class="gallery">${repeat(found, ({ name }) => name, (one, i) => this.tile(one.name, i, looks(this.studio, one), html`<span class="fd-caption"><b>${one.name}</b>${isOutdated(this.studio.board, one.name) ? html`<small>outdated</small>` : nothing}</span>`))}</div>`
  }
}

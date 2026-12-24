// layers.js: the open drawing as a list, the front first: groups with what they hold, shapes, texts, pictures. What is
// picked here is picked on the canvas, and the other way round; a drop puts a thing elsewhere, where it looks the same.
import { html, render } from '../~kit/html.js'
import { moveInto } from '../doc/edit.js'
import { locksOf } from '../doc/lock.js'
import { drawnKids, isGroup, kindOf } from '../doc/measure.js'
import { iconOf, kindName, nameOf } from '../doc/names.js'
import { attr, isElement, walk } from '../doc/xml.js'
import { hide, lock } from './commands.js'

const LESS = '#less' // the row of all that is not drawn where it stands

export class Layers {
  constructor(studio, el) {
    this.studio = studio
    this.el = el
    this.opened = new Set()
    this.find = ''
    this.told = ''
  }

  draw() {
    const { studio } = this
    const { doc } = studio
    if (this.path !== doc.path) {
      this.path = doc.path
      this.fresh(doc.drawing)
    }
    const drawing = doc.shown
    const moved = this.where !== this.told
    if (moved) {
      this.told = this.where
      for (const node of studio.nodes) this.reveal(node)
    }
    const rows = drawing.root ? (this.find ? this.found(drawing) : this.rows(drawing)) : []
    render(
      html`<div class="find"><fd-search placeholder="Find a layer" .value=${this.find} @input=${({ detail }) => ((this.find = detail.value), studio.draw())}></fd-search></div>
        ${rows.length
          ? html`<fd-tree
              label="Layers"
              ?renames=${!studio.readOnly}
              ?moves=${!studio.readOnly && !this.find}
              .rows=${rows}
              .selected=${studio.picked}
              .hovered=${studio.over}
              @select=${({ detail }) => this.pick(detail, rows)}
              @toggle=${({ detail }) => this.toggle(detail)}
              @hover=${({ detail }) => this.hover(detail.id)}
              @rename=${({ detail }) => studio.attempt(() => studio.rename(detail.id, detail.title))}
              @action=${({ detail }) => studio.attempt(() => ({ hide, lock })[detail.action](studio, [detail.id]))}
              @move=${({ detail }) => studio.attempt(() => this.move(detail))}
              @menu=${({ detail }) => studio.canvas.onmenu({ x: detail.x, y: detail.y })}
              @open=${() => studio.canvas.fit({ picked: true })}
            ></fd-tree>`
          : html`<fd-empty heading=${this.find ? 'No layer is called that' : 'Nothing on it yet'} description=${this.find ? '' : 'Draw with the pen or a shape, paste a drawing, or ask your AI for one.'}></fd-empty>`}`,
      this.el,
    )
    if (moved && studio.picked.length) this.tree?.show(studio.picked.at(-1))
  }

  get tree() {
    return this.el.querySelector('fd-tree')
  }

  // where is what is picked and the groups that it stands in: a row that comes to stand in another is shown there.
  get where() {
    const keys = (node) => (node?.kind === 'element' ? [...keys(node.parent), node.key] : [])
    return this.studio.nodes.map((node) => keys(node).join('/')).join('|')
  }

  // fresh opens the groups of another drawing, where that is no long list.
  fresh(drawing) {
    this.find = ''
    this.opened = new Set()
    let n = 0
    for (const node of drawing?.elements.values() ?? []) if (isGroup(node) && node !== drawing.root && (n += drawnKids(node).length) <= 40) this.opened.add(node.key)
  }

  reveal(node) {
    for (let up = node.parent; up?.kind === 'element'; up = up.parent) this.opened.add(up.key)
  }

  // edit has the name of an element typed in its row.
  edit(key) {
    this.find = ''
    this.reveal(this.studio.doc.drawing.get(key))
    this.draw()
    this.tree.show(key)
    this.tree.rename(key)
  }

  row(node) {
    const hidden = attr(node, 'display') === 'none'
    const locks = locksOf(node)
    const name = nameOf(node)
    const kind = kindName(node)
    return {
      id: node.key,
      title: name,
      icon: iconOf(node),
      note: name === kind || kindOf(node) === 'text' ? '' : kind.toLowerCase(),
      dim: hidden,
      actions: this.studio.readOnly
        ? []
        : [
            { id: 'lock', icon: locks.length ? 'lock' : 'lock-open', title: locks.length ? 'Unlock it' : 'Lock it', on: locks[0] === node },
            { id: 'hide', icon: hidden ? 'eye-off' : 'eye', title: hidden ? 'Show it' : 'Hide it', on: hidden },
          ],
    }
  }

  rows(drawing) {
    const list = []
    const add = (node, depth) => {
      const kids = isGroup(node) ? drawnKids(node) : []
      const open = this.opened.has(node.key)
      list.push({ ...this.row(node), depth, open: kids.length ? open : undefined, takes: isGroup(node) })
      if (open) for (const kid of kids.toReversed()) add(kid, depth + 1)
    }
    for (const kid of drawnKids(drawing.root).toReversed()) add(kid, 0)
    // What is used by the others, or says something of them, is in the code.
    const less = drawing.root.kids.filter((kid) => isElement(kid) && !drawnKids(drawing.root).includes(kid))
    if (less.length) list.push({ id: LESS, title: 'Definitions, styles, title', icon: 'code', depth: 0, note: `${less.length}`, dim: true })
    return list
  }

  found(drawing) {
    const wanted = this.find.toLowerCase()
    const list = []
    walk(drawing.root, (node) => {
      if (node === drawing.root) return
      const { title, note, ...row } = this.row(node)
      if ([title, note, node.name, attr(node, 'class') ?? ''].some((words) => words.toLowerCase().includes(wanted))) list.push({ ...row, title, note, depth: 0 })
    })
    return list.reverse()
  }

  // ---- what a person does

  pick({ id, add, range, from }, rows) {
    const { studio } = this
    if (id === LESS) return studio.openCode(studio.doc.drawing.root.kids.find((kid) => isElement(kid) && !drawnKids(studio.doc.drawing.root).includes(kid)))
    const { picked } = studio
    if (add) studio.pick(picked.includes(id) ? picked.filter((key) => key !== id) : [...picked, id])
    else if (range && picked.length) {
      const ids = rows.map((row) => row.id).filter((key) => key !== LESS)
      // It begins at the row that was picked last on its own, where that still shows.
      const start = [from, picked[0], id].map((one) => ids.indexOf(one)).find((at) => at >= 0)
      const [a, b] = [start, ids.indexOf(id)].sort((x, y) => x - y)
      studio.pick(ids.slice(a, b + 1))
    } else studio.pick([id])
    this.told = this.where
    return undefined
  }

  toggle({ id, all }) {
    const open = !this.opened.has(id)
    const set = (key) => (open ? this.opened.add(key) : this.opened.delete(key))
    set(id)
    if (all) walk(this.studio.doc.drawing.get(id), (node) => set(node.key))
    this.studio.draw()
  }

  hover(id) {
    const { studio } = this
    if (!studio.gesture && !studio.editing) studio.look(id === LESS ? null : id)
  }

  move({ ids, to, where }) {
    const { studio } = this
    const { drawing } = studio.doc
    const onto = drawing.get(to)
    const keys = ids.filter((key) => key !== LESS && drawing.get(key))
    if (!keys.length) return undefined
    return studio.edit(`Order ${studio.called(keys)}`, (draft) => {
      const { root } = draft.drawing
      if (!onto) return moveInto(draft, keys, root.key, 0)
      if (where === 'into') return moveInto(draft, keys, onto.key)
      // The list has the front first: before a row is over it.
      const parent = draft.get(onto.key).parent
      const at = parent.kids.filter(isElement).indexOf(draft.get(onto.key))
      return moveInto(draft, keys, parent.key, where === 'before' ? at + 1 : at)
    }, { pick: keys })
  }
}

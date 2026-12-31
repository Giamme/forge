// layers.js: what is on the board as a list: its frames, and under each the elements of its page as they
// stand in one another. What is picked here is picked on the canvas, and the other way round; a drop moves a
// thing as a drag there does.
import { html, live, nothing, render } from '../~kit/html.js'
import { union } from '../~kit/snap.js'
import { flowOf } from '../doc/box.js'
import { calledFrame } from '../doc/components.js'
import { GAP, isRoot, kindOf, locksOf, nameOf } from '../doc/edit.js'
import { isHome } from '../doc/framing.js'
import { moveIn } from '../doc/looks.js'
import { classes, elements, inside, isText, takes, texts, value, walk } from '../doc/markup.js'
import { framesIn, pageOf, pagesOf, ROOM, sectionOf, sectionsOf, setSection } from '../doc/leaves.js'
import { replaceWords, wordsOn } from '../doc/replace.js'
import { sheetOf } from '../doc/sizes.js'
import { clip } from '../doc/text.js'
import { rename as renameSection } from './areas.js'
import { hide, isHidden, lock } from './commands.js'
import { call, callFrame } from './copies.js'
import { carry } from './gestures.js'
import { Leaves } from './leaves.js'
import { holderOf, slotAt } from './slots.js'

const ICONS = { a: 'link', button: 'square-mouse-pointer', img: 'image', picture: 'image', video: 'video', svg: 'pen-tool', input: 'text-cursor-input', textarea: 'text-cursor-input', select: 'chevrons-up-down', ul: 'list', ol: 'list-ordered', table: 'table', hr: 'minus', iframe: 'app-window' }

// iconOf says what kind of thing an element is; a box, how it lays out what it holds.
export function iconOf(view, page, node) {
  if (value(node, 'data-component') || isRoot(page, node)) return 'component'
  if (ICONS[node.tag]) return ICONS[node.tag]
  if (/^h[1-6]$/.test(node.tag)) return 'heading'
  if (isText(page.text, node)) return 'type'
  if (kindOf(node) === 'Ellipse') return 'circle'
  const flow = flowOf(view, node.key)
  return flow.kind === 'grid' ? 'layout-grid' : flow.kind === 'flex' ? (flow.along === 'x' ? 'columns' : 'rows') : 'square'
}
export const frameIcon = (frame) => (isHome(frame) ? 'component' : sheetOf(frame)?.icon ?? (frame.width < 300 ? 'frame' : frame.width < 600 ? 'smartphone' : frame.width < 1100 ? 'tablet' : 'monitor'))

// hintOf is what stands beside a name that only says the kind, such as those of three copies of one card: the first words in it.
function hintOf(page, node) {
  const copy = value(node, 'data-component')
  if (isRoot(page, node) || nameOf(page, node) !== (copy ?? kindOf(node))) return ''
  for (const one of walk(node)) if (one.type === 'element' && isText(page.text, one)) return clip(texts(page.text, one), 18)
  return ''
}

// A section's row goes by its id behind a mark that no id has.
const SECTION = '§'
const idOf = ({ frame, key, section }) => (section ? `${SECTION}${section}` : key ? `${frame} ${key}` : frame)
const itemOf = (id) => {
  if (id.startsWith(SECTION)) return { frame: null, key: null, section: id.slice(SECTION.length) }
  const at = id.indexOf(' ')
  return at < 0 ? { frame: id, key: null } : { frame: id.slice(0, at), key: id.slice(at + 1) }
}

export class Layers {
  constructor(studio, el) {
    this.studio = studio
    this.el = el
    this.opened = new Set() // the rows whose children show
    this.find = ''
    this.instead = '' // the words to say in place of those looked for
    this.told = ''
    this.leaves = new Leaves(studio, el)
    this.folded = new Set() // the sections whose frames do not show
  }

  // fresh is for another board: nothing is open but the only frame of one.
  fresh() {
    const { frames } = this.studio.board
    this.opened = new Set(frames.length === 1 ? [frames[0].id] : [])
    this.find = ''
    this.folded = new Set()
  }

  draw() {
    const { studio } = this
    const ids = studio.picked.map(idOf)
    const moved = ids.join('|') !== this.told
    if (moved) {
      this.told = ids.join('|')
      for (const item of studio.picked) this.reveal(item)
    }
    const rows = this.find ? this.found() : this.rows()
    const { n } = studio.readOnly || this.find.trim().length < 2 ? { n: 0 } : wordsOn(studio.board, this.find)
    render(
      html`<div class="find"><fd-search placeholder="Find a layer or words" .value=${this.find} @input=${({ detail }) => this.look(detail.value)} @change=${() => this.next()}></fd-search></div>
        ${n
          ? html`<form class="find instead" @submit=${(event) => (event.preventDefault(), this.replace())}>
              <input class="fd-input grows" data-size="small" aria-label="Say instead" placeholder="Say instead" maxlength="400" .value=${live(this.instead)} @input=${(event) => ((this.instead = event.target.value), studio.draw())} />
              <button type="submit" class="fd-key" data-size="small" ?disabled=${!this.instead.trim() || this.instead.trim() === this.find.trim()} data-tip="On every frame and in every component">Replace ${n}</button>
            </form>`
          : nothing}
        ${this.find ? nothing : this.leaves.draw()}
        ${rows.length
          ? html`<fd-tree
              label="Layers"
              ?renames=${!studio.readOnly}
              ?moves=${!studio.readOnly && !this.find}
              .rows=${rows}
              .selected=${ids}
              .hovered=${studio.over ? idOf(studio.over) : null}
              @select=${({ detail }) => this.pick(detail)}
              @toggle=${({ detail }) => this.toggle(detail)}
              @hover=${({ detail }) => this.hover(detail.id)}
              @rename=${({ detail }) => this.rename(detail)}
              @action=${({ detail }) => studio.attempt(() => ({ hide, lock })[detail.action](studio, [this.itemAt(detail.id)]))}
              @move=${({ detail }) => studio.attempt(() => this.move(detail))}
              @menu=${({ detail }) => studio.canvas.onmenu({ x: detail.x, y: detail.y })}
              @open=${({ detail }) => studio.canvas.show(itemOf(detail.id), { zoom: true })}
            ></fd-tree>`
          : html`<fd-empty heading=${this.find ? 'No layer is called that' : pagesOf(studio.board).length > 1 ? 'Nothing on this page yet' : 'Nothing on the board yet'} description=${this.find ? '' : 'Press F and draw a frame, or ask the Designer for a screen.'}></fd-empty>`}`,
      this.el,
    )
    if (moved && ids.length) this.tree?.show(ids.at(-1))
  }

  get tree() {
    return this.el.querySelector('fd-tree:not(.pages)')
  }

  look(find) {
    this.find = find
    this.studio.draw()
  }

  // next picks the first of what was found, and then one after the other.
  next() {
    const rows = this.find ? this.found() : []
    const ids = (rows.some((row) => row.depth) ? rows.filter((row) => row.depth) : rows).map((row) => row.id)
    const [last] = this.studio.picked.slice(-1)
    if (ids.length) this.studio.pick([itemOf(ids[(ids.indexOf(last && idOf(last)) + 1) % ids.length])], { show: true })
  }

  // replace has the whole board say other words instead of those looked for, and looks for the new ones.
  replace() {
    const { studio, find, instead } = this
    const [from, to] = [find.trim(), instead.trim()]
    if (!to || from === to) return undefined
    this.find = to
    this.instead = ''
    return studio.attempt(() => studio.act(`Say “${clip(to, 24)}” instead of “${clip(from, 24)}”`, (draft) => void replaceWords(draft, from, to)))
  }

  // edit has the name of an item typed in its row.
  edit(item) {
    this.find = ''
    this.reveal(item)
    this.draw()
    this.tree.show(idOf(item))
    this.tree.rename(idOf(item))
  }

  // reveal opens what an element stands in.
  reveal({ frame, key }) {
    const at = this.studio.board.frame(frame)
    const around = at && sectionOf(this.studio.board, at)
    if (around) this.folded.delete(around.id)
    if (!key) return
    const page = at && this.studio.board.page(at.file)
    this.opened.add(frame)
    for (let up = page?.node(key)?.parent; up && up !== page.body; up = up.parent) this.opened.add(idOf({ frame, key: up.key }))
  }

  // ---- the rows

  // rows are the frames of the page that shows, those of a section under it, each with what is open of its elements.
  rows() {
    const { studio } = this
    const { board, areas, placed } = studio
    const of = areas.length ? Map.groupBy(placed, (frame) => sectionOf(board, frame)?.id ?? null) : new Map([[null, placed]])
    return [
      ...areas.flatMap((area) => {
        const mine = of.get(area.id) ?? []
        const open = !this.folded.has(area.id)
        const row = { id: `${SECTION}${area.id}`, depth: 0, title: area.title, icon: 'square-dashed', note: mine.length ? '' : 'empty', open: mine.length ? open : undefined, takes: true }
        return [row, ...(open ? mine.flatMap((frame) => this.rowsOf(frame, 1)) : [])]
      }),
      ...(of.get(null) ?? []).flatMap((frame) => this.rowsOf(frame, 0)),
    ]
  }

  rowsOf(frame, depth) {
    const { studio } = this
    const page = studio.board.page(frame.file)
    const open = this.opened.has(frame.id)
    const kids = page ? elements(page.body) : []
    const row = { id: frame.id, depth, title: calledFrame(frame), icon: frameIcon(frame), note: page ? '' : 'no file', open: kids.length ? open : undefined, takes: true }
    if (!open || !kids.length) return [row]
    const view = studio.canvas.viewOf(frame.id)
    const list = [row]
    const add = (node, deep) => {
      const id = idOf({ frame: frame.id, key: node.key })
      const inner = this.inner(page, node)
      const shown = this.opened.has(id)
      // What stands in a row that is open says it below.
      const note = shown && inner.length ? '' : hintOf(page, node)
      list.push({ ...this.row(frame, view, page, node), id, depth: deep, note, open: inner.length ? shown : undefined, takes: takes(page.text, node) })
      if (shown) for (const kid of inner) add(kid, deep + 1)
    }
    for (const kid of kids) add(kid, depth + 1)
    return list
  }

  // inner are the elements a row opens on: a text and a drawing are one thing.
  inner = (page, node) => (node.tag === 'svg' || isText(page.text, node) ? [] : elements(node))

  row(frame, view, page, node) {
    const hidden = isHidden({ view, key: node.key })
    const locks = locksOf(node)
    return {
      title: nameOf(page, node),
      icon: iconOf(view, page, node),
      dim: hidden,
      actions: this.studio.readOnly
        ? []
        : [
            { id: 'lock', icon: locks.length ? 'lock' : 'lock-open', title: locks.length ? 'Unlock it' : 'Lock it', on: locks[0] === node },
            { id: 'hide', icon: hidden ? 'eye-off' : 'eye', title: hidden ? 'Show it' : 'Hide it', on: hidden },
          ],
    }
  }

  // found are the layers whose name, words, class or tag say what is looked for, under their frames, on every page of the board.
  found() {
    const { studio } = this
    const pages = new Map(pagesOf(studio.board).map(({ id, title }) => [id, title]))
    const wanted = this.find.toLowerCase()
    const says = (...words) => words.some((word) => word.toLowerCase().includes(wanted))
    return studio.board.frames.flatMap((frame) => {
      const page = studio.board.page(frame.file)
      if (!page) return []
      const hits = [...walk(page.body)].filter((node) => node.type === 'element' && !node.svg && (says(nameOf(page, node), node.tag, ...classes(node)) || (isText(page.text, node) && says(texts(page.text, node)))))
      if (!hits.length && !says(frame.title || frame.id)) return []
      const view = studio.canvas.viewOf(frame.id)
      return [
        { id: frame.id, depth: 0, title: calledFrame(frame), icon: frameIcon(frame), note: pages.get(pageOf(studio.board, frame)) ?? '', locked: true },
        ...hits.map((node) => ({ ...this.row(frame, view, page, node), id: idOf({ frame: frame.id, key: node.key }), depth: 1, note: hintOf(page, node) })),
      ]
    })
  }

  // ---- what a person does

  itemAt(id) {
    const { frame: name, key } = itemOf(id)
    const { board, canvas } = this.studio
    const frame = board.frame(name)
    const page = board.page(frame.file)
    return { frame, key, page, node: page.node(key), file: frame.file, view: canvas.viewOf(name) }
  }

  pick({ id, add, range, from }) {
    const { studio } = this
    const item = itemOf(id)
    if (add) studio.toggle(item)
    else if (range && studio.picked.length) {
      const ids = (this.find ? this.found() : this.rows()).map((row) => row.id)
      // It begins at the row that was picked last on its own, where that still shows.
      const start = [from, idOf(studio.picked[0]), id].map((one) => ids.indexOf(one)).find((at) => at >= 0)
      const [a, b] = [start, ids.indexOf(id)].sort((x, y) => x - y)
      const all = ids.slice(a, b + 1).map(itemOf).filter((one) => !!one.key === !!studio.picked[0].key && !one.section === !studio.picked[0].section)
      // Of a thing and what stands in it, the thing.
      const page = item.key && studio.board.page(studio.board.frame(item.frame).file)
      studio.pick(all.filter((one) => !page || (one.frame === item.frame && !all.some((other) => other !== one && other.frame === one.frame && inside(page.node(one.key), page.node(other.key))))))
    } else studio.pick([item], { show: true })
    this.told = studio.picked.map(idOf).join('|')
  }

  toggle({ id, all }) {
    const { section } = itemOf(id)
    if (section) {
      if (!this.folded.delete(section)) this.folded.add(section)
      return this.studio.draw()
    }
    const open = !this.opened.has(id)
    const set = (one) => (open ? this.opened.add(one) : this.opened.delete(one))
    set(id)
    if (all) {
      const { frame, page, node } = this.itemAt(id)
      for (const kid of walk(node ?? page.body)) if (kid.type === 'element') set(idOf({ frame: frame.id, key: kid.key }))
    }
    return this.studio.draw()
  }

  hover(id) {
    const { studio } = this
    if (studio.gesture || studio.editing) return
    studio.over = id && itemOf(id)
    studio.draw()
  }

  rename({ id, title }) {
    const { frame, key, section } = itemOf(id)
    const { studio } = this
    if (section) return title.trim() && studio.attempt(() => renameSection(studio, sectionsOf(studio.board).find((area) => area.id === section), title.trim()))
    const one = studio.board.frame(frame)
    if (!key) return studio.attempt(() => callFrame(studio, one, title))
    const page = studio.board.page(one.file)
    return studio.attempt(() => call(studio, { frame: one, file: one.file, key, page, node: page.node(key) }, title))
  }

  move({ ids, to, where }) {
    const { studio } = this
    const { board } = studio
    const moved = ids.map(itemOf)
    const onto = itemOf(to)
    if (moved[0].section) return undefined
    if (!moved[0].key) {
      if (onto.section) return this.enter(moved.map((one) => one.frame), onto.section)
      // Frames among frames: the last one lies over the others.
      if (onto.key) return undefined
      const rest = board.frames.filter((f) => !moved.some((m) => m.frame === f.id))
      const at = rest.findIndex((f) => f.id === onto.frame) + (where === 'before' ? 0 : 1)
      return studio.act('Order the frames', (draft) => draft.order(rest.map((f) => f.id).toSpliced(at, 0, ...moved.map((m) => m.frame))))
    }
    if (onto.section) return undefined
    const items = moved.filter((m) => m.key && m.frame === moved[0].frame).map((m) => this.itemAt(idOf(m)))
    const place = this.itemAt(to)
    const { body } = place.page
    const beside = !place.node ? body : where === 'into' ? place.node : place.node.parent
    // Into a copy, or among what its component gives it, is into its slot.
    const copy = holderOf(beside)
    const holder = (copy && place.view?.page && slotAt(place.view, copy)?.node) || beside
    const index = !place.node || where === 'into' || holder !== beside ? Infinity : elements(holder).indexOf(place.node) + (where === 'after' ? 1 : 0)
    if (place.file === items[0].file && items.some((item) => inside(holder, item.node))) return undefined
    const names = items.length === 1 ? studio.called(items[0]) : `${items.length} things`
    this.told = '' // what they went into opens, though the same things stay picked
    const picks = (keys) => keys.map((key) => ({ frame: place.frame.id, key }))
    if (place.file !== items[0].file) return carry(studio.canvas, items, { frame: place.frame, parent: holder.key, index }, names)
    return studio.act(`Move ${names}`, (draft) => moveIn(draft, items[0], items.map((item) => item.key), holder.key, index), { pick: () => picks(items.map((item) => item.key)) })
  }

  // enter has frames stand in a section: right of what is in it, and it grows for them.
  enter(ids, id) {
    const { studio } = this
    const { board } = studio
    const area = sectionsOf(board).find((one) => one.id === id)
    const inside = framesIn(board, area).filter((frame) => !ids.includes(frame.id))
    const frames = ids.map((one) => board.frame(one))
    const last = inside.length ? union(inside) : { x: area.x + ROOM - GAP, y: area.y + ROOM, width: 0 }
    return studio.act(`Move ${frames.length === 1 ? calledFrame(frames[0]) : `${frames.length} frames`} into ${area.title}`, (draft) => {
      let x = last.x + last.width + GAP
      for (const frame of frames) {
        draft.set(frame.id, { x, y: last.y })
        x += frame.width + GAP
      }
      const all = union([area, { x, y: last.y, width: ROOM - GAP, height: Math.max(...frames.map(({ height }) => height)) + ROOM }])
      setSection(draft, id, all)
    }, { pick: () => ids.map((frame) => ({ frame })) })
  }
}

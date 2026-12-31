// places.js: where something of a design system is used, a token or a component, over all boards of the project, each place to go
// to; and another one in its place everywhere. The sheet of a token (token.js), the pane of a component (component.js) and the
// page of a design system (book.js) say it alike.
import { html, live, nothing } from '../~kit/html.js'
import { isShared, SHARED } from '../doc/board.js'
import { copiesOf, fileOf } from '../doc/components.js'
import { refOf } from '../doc/edit.js'
import { replaceOnOthers } from '../doc/spread.js'
import { replaceToken } from '../doc/tokens.js'
import { placesOf, placesOfCopies } from '../doc/uses.js'
import { edit, pickCopies } from './copies.js'
import { times } from './values.js'

const MOST = 60 // places listed of a board
const FEW = 8 // of another board, until somebody asks for all

// isTheirs says that a thing is of the project's design system, whichever board shows it.
export const isTheirs = (board, one) => board.isSystem || !!one.system || !!one.over

// quietly answers null for what fails, such as a selector that this browser does not know.
export function quietly(work) {
  try {
    return work()
  } catch {
    return null
  }
}

const isOwn = (file) => !isShared(file)

export class Places {
  constructor(studio) {
    this.studio = studio
    this.kept = new WeakMap() // a board -> {turns, places: Map}: to look through all files takes a while
    this.open = new Set() // the boards of which all places show, with the thing that they are of
  }

  // on is where one board uses a thing: kind is token or component. Another board holds the design system's files too, and those
  // were counted once.
  on(board, kind, name) {
    const { studio, kept } = this
    if (kept.get(board)?.turns !== board.turns) kept.set(board, { turns: board.turns, places: new Map() })
    const { places } = kept.get(board)
    const key = `${kind} ${name}`
    if (!places.has(key)) {
      const isOpen = board === studio.board
      const isMeant = isOpen ? undefined : isOwn
      const ofSystem = !isOpen && fileOf(name)
      const mine = () => (ofSystem && board.text(ofSystem) !== null ? { frames: [], components: [], tokens: [], rules: [], n: 0 } : placesOfCopies(board, name, { isMeant, ...(ofSystem && { of: SHARED + ofSystem }) }))
      places.set(key, kind === 'token' ? placesOf(board, name, isMeant) : mine())
    }
    return places.get(key)
  }

  // of is that over the open board and, for a thing of the design system, the others that use it: {n, boards: [{board, places}]},
  // those alone that do.
  of(kind, thing) {
    const { studio } = this
    const boards = [studio.board, ...(isTheirs(studio.board, thing) ? studio.users.all : [])]
    const all = boards.map((board) => ({ board, places: this.on(board, kind, thing.name) }))
    return { n: all.reduce((sum, { places }) => sum + places.n, 0), boards: all.filter(({ places }) => places.n) }
  }

  // pick picks some elements on a frame of the open board, and shows them.
  pick(id, keys, selectors) {
    const { studio } = this
    const view = studio.canvas.viewOf(id)
    const found = [...new Set([...keys, ...selectors.flatMap((selector) => quietly(() => view?.find(selector)) ?? [])])]
    studio.pick(found.length ? found.map((key) => ({ frame: id, key })) : [{ frame: id }], { show: true })
  }

  // rows are the places on a board: {icon, title, n, go}. show(name) has another token shown, of those that are made of one.
  rows(board, { frames, components, rules, tokens }, kind, show) {
    const { studio } = this
    if (board !== studio.board) {
      const to = (where) => () => studio.ongo(board.name, where)
      const first = ({ id, keys, selectors }) => {
        const { file } = board.frame(id)
        const page = board.page(file)
        const node = keys.length ? page.node(keys[0]) : null
        return { frame: id, element: node ? refOf(page, node) : (selectors[0] ?? null) }
      }
      return [
        ...frames.map((one) => ({ icon: 'frame', title: one.title, n: one.n, go: () => to(one.id ? first(one) : {})() })),
        ...components.map((one) => ({ icon: 'component', title: one.name, n: one.n, go: to({ file: `components/${one.name}.html` }) })),
        ...rules.map((one) => ({ icon: 'braces', title: one.selector, n: one.n, go: to(board.start ? { frame: board.start.id, element: one.selector } : {}) })),
        ...tokens.map((name) => ({ icon: 'diamond', title: name.slice(2), n: 1, go: to({}) })),
      ]
    }
    // The elements of a rule that several frames have are picked where the first of them is.
    const ofRule = (selector) => {
      const frame = board.frames.find(({ id }) => quietly(() => studio.canvas.viewOf(id)?.find(selector))?.length)
      if (!frame) throw new Error(`Nothing on the canvas is ${selector}`)
      this.pick(frame.id, [], [selector])
    }
    // A component that says a token is shown by its copies, where it has some; one that holds another is opened itself.
    const isSeen = (name) => kind === 'token' && !board.isSystem && copiesOf(board, name).some(({ file }) => board.frames.some((frame) => frame.file === file))
    return [
      ...frames.map((one) => ({ icon: 'frame', title: one.title, n: one.n, go: () => one.id && this.pick(one.id, one.keys, one.selectors) })),
      ...components.map((one) => ({ icon: 'component', title: one.name, n: one.n, go: () => (isSeen(one.name) ? pickCopies(studio, one.name) : edit(studio, one.name)) })),
      ...rules.map((one) => ({ icon: 'braces', title: one.selector, n: one.n, go: () => ofRule(one.selector) })),
      ...tokens.map((name) => ({ icon: 'diamond', title: name.slice(2), n: 1, go: () => show?.(name) })),
    ]
  }

  // part is what is said of it. With one board there is no word of which.
  part(kind, thing, { show = null, found = this.of(kind, thing), bare = false } = {}) {
    const { studio, open } = this
    const { n, boards } = found
    const isMany = isTheirs(studio.board, thing) && studio.users.names.length > 0
    const row = ({ icon, title, n: some, go }) => html`<button type="button" class="row" @click=${() => studio.attempt(go)}><fd-icon name=${icon} size="13"></fd-icon><span>${title}</span>${some > 1 ? html`<small>${some}</small>` : nothing}</button>`
    const list = ({ board, places }) => {
      const rows = this.rows(board, places, kind, show)
      const key = `${board.name} ${kind} ${thing.name}`
      const most = open.has(key) || !isMany ? MOST : FEW
      const more = rows.length - most
      return html`${isMany ? html`<h4><span>${board.title}</span><small>${places.n}</small></h4>` : nothing}
        ${rows.slice(0, most).map(row)}
        ${more > 0 && !open.has(key) && isMany ? html`<button type="button" class="more" @click=${() => (open.add(key), studio.draw())}>${more} more</button>` : more > 0 ? html`<p class="fd-caption">And in ${more} more places.</p>` : nothing}`
    }
    const reading = isMany && !studio.users.isWhole ? html`<p class="fd-reading">Reading the other boards</p>` : nothing
    return html`${bare ? nothing : html`<h3>${kind === 'component' ? (n ? `${n} ${n === 1 ? 'copy' : 'copies'}` : 'No copies yet') : n ? `Used ${times(n)}` : 'Not used'}${isMany && boards.length > 1 ? `, on ${boards.length} boards` : ''}</h3>`}
      ${boards.length ? html`<div class="places">${boards.map(list)}</div>` : nothing}${reading}`
  }
}

// placesFor are those of the page: whoever shows them has the same.
const held = new WeakMap() // a studio -> its places
export function placesFor(studio) {
  if (!held.has(studio)) held.set(studio, new Places(studio))
  return held.get(studio)
}

// anotherPart is the choice of another one in the place of a thing, everywhere: kin are those that there are, {value, title}, and
// replace(value) does it.
export function anotherPart(studio, { kin, chosen, choose, replace }) {
  return html`<div class="another">
    <fd-select label="Another in its place" .options=${[{ value: '', title: 'Another in its place…' }, ...kin]} .value=${live(chosen ?? '')} @change=${({ detail }) => choose(detail.value)}></fd-select>
    <button type="button" class="fd-key" data-size="small" ?disabled=${!chosen || studio.readOnly} @click=${() => studio.attempt(() => replace(chosen))}>Replace it everywhere</button>
  </div>`
}

// replaceEverywhere has another token stand wherever one does. Where both are of the design system it is so on the other boards too,
// a step on each.
export async function replaceEverywhere(studio, token, to) {
  const { board, users } = studio
  const title = `${to.name.slice(2)} in the place of ${token.name.slice(2)}`
  const work = (draft) => replaceToken(draft, token.name, to.name)
  if (!isTheirs(board, token) || !isTheirs(board, to)) return studio.act(title, work)
  return users.everywhere(title, work, (bridge, from, made) => replaceOnOthers(bridge, from, token.name, to.name, title, made))
}

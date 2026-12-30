// leaves.js: the pages of a board as a list over its layers: to go to one, to add, name, order and delete them, and to move
// what is picked to another (doc/leaves.js).
import { html, live, nothing } from '../~kit/html.js'
import { addPage, dropPage, on, orderPages, pagesOf, renamePage, toPage } from '../doc/leaves.js'

const titleOf = (studio, id) => pagesOf(studio.board).find((one) => one.id === id)?.title ?? 'The page'

// add makes another page and goes there.
export function add(studio, { edit = () => {} } = {}) {
  let id
  studio.act('Add a page', (draft) => void (id = addPage(draft)))
  studio.toPage(id)
  edit(id)
}

export async function remove(studio, id) {
  const { board } = studio
  const frames = on(board, board.frames, id).length
  const title = titleOf(studio, id)
  if (frames) {
    const { confirmed } = await studio.bridge.ui.confirm({ title: `Delete ${title}`, text: `Its ${frames === 1 ? 'frame goes' : `${frames} frames go`} with it. Ctrl Z brings all of it back.`, confirm: 'Delete it', danger: true })
    if (!confirmed || board !== studio.board) return
  }
  const pages = pagesOf(board).map((one) => one.id)
  if (studio.page === id) studio.toPage(pages[pages.indexOf(id) + 1] ?? pages[pages.indexOf(id) - 1])
  studio.act(`Delete the page ${title}`, (draft) => dropPage(draft, id))
}

// move takes the frames and sections that are picked to another page, or to a new one, and goes along.
export function move(studio, to = null) {
  const { frames, sections, picked } = studio
  const what = sections.length + frames.length === 1 ? (sections[0]?.title ?? frames[0].title ?? frames[0].id) : `${sections.length + frames.length} things`
  const work = (draft) => toPage(draft, to ?? addPage(draft), { frames: frames.map(({ id }) => id), sections: sections.map(({ id }) => id) })
  studio.act(`Move ${what} to ${to ? titleOf(studio, to) : 'a new page'}`, work, { pick: () => picked })
  studio.canvas.show(picked[0], { smooth: false })
}

// moves are the entries of a menu for that.
export function moves(studio) {
  const { board, page, readOnly } = studio
  const run = (to) => () => studio.attempt(() => move(studio, to))
  return { title: 'Move to page', icon: 'files', disabled: readOnly, items: [...pagesOf(board).map(({ id, title }) => ({ title, checked: id === page, disabled: id === page, run: run(id) })), ...(pagesOf(board).length ? [null] : []), { title: 'A new page', icon: 'plus', run: run() }] }
}

export class Leaves {
  constructor(studio, el) {
    this.studio = studio
    this.el = el // what it stands in, for the row whose name is typed
  }

  // edit has the name of a page typed.
  edit = (id) => {
    this.studio.now()
    this.el.querySelector('fd-tree.pages')?.rename(id)
  }

  menu({ id, x, y }) {
    const { studio } = this
    const off = studio.readOnly
    const run = (work) => () => studio.attempt(work)
    studio.bridge.menu({ x, y }, [
      { title: 'Go to it', icon: 'arrow-right', disabled: id === studio.page, run: () => studio.toPage(id) },
      { title: 'Rename', icon: 'pencil', keys: 'F2', disabled: off, run: run(() => this.edit(id)) },
      { title: 'Add a page', icon: 'plus', disabled: off, run: run(() => add(studio, this)) },
      null,
      { title: 'Delete', icon: 'trash', danger: true, disabled: off || pagesOf(studio.board).length < 2, run: run(() => remove(studio, id)) },
    ])
  }

  order({ ids, to, where }) {
    const rest = pagesOf(this.studio.board).map(({ id }) => id).filter((id) => !ids.includes(id))
    const at = rest.indexOf(to) + (where === 'before' ? 0 : 1)
    this.studio.act('Order the pages', (draft) => orderPages(draft, rest.toSpliced(at, 0, ...ids)))
  }

  draw() {
    const { studio } = this
    const { board, readOnly, page } = studio
    const pages = pagesOf(board)
    if (!pages.length && readOnly) return nothing
    return html`<section class="leaves" aria-label="Pages">
      <header><h3>${pages.length ? 'Pages' : 'One page'}</h3><button type="button" class="fd-tool" aria-label="Add a page" data-tip="Add a page" ?disabled=${readOnly} @click=${() => studio.attempt(() => add(studio, this))}><fd-icon name="plus" size="14"></fd-icon></button></header>
      ${pages.length
        ? html`<fd-tree
            class="pages"
            label="Pages"
            style=${`height: ${Math.min(pages.length, 7) * 27}px`}
            ?renames=${!readOnly}
            ?moves=${!readOnly}
            .rows=${pages.map(({ id, title }) => ({ id, depth: 0, title, icon: 'file', note: String(on(board, board.frames, id).length), takes: false }))}
            .selected=${live([page])}
            @select=${({ detail }) => studio.toPage(detail.id)}
            @rename=${({ detail }) => detail.title.trim() && studio.attempt(() => studio.act('Rename a page', (draft) => renamePage(draft, detail.id, detail.title)))}
            @move=${({ detail }) => studio.attempt(() => this.order(detail))}
            @menu=${({ detail }) => this.menu(detail)}
          ></fd-tree>`
        : nothing}
    </section>`
  }
}

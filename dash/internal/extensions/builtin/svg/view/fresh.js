// fresh.js: the form of a new drawing with nothing on it: what it is called, how large it is, whether it is drawn with
// lines, and where it goes. It begins with what the drawings of its folder have.
import { html, live, nothing, render } from '../~kit/html.js'
import { add } from './files.js'

const SIZES = [
  { id: 'icon', title: 'Icon', width: 24, height: 24, lines: true },
  { id: 'logo', title: 'Logo', width: 128, height: 128 },
  { id: 'picture', title: 'Illustration', width: 480, height: 320 },
]
const BOX = 30 // px of the longer side of the shape that shows the largest of these sizes
const LINES = { lines: '2', ends: 'round', corners: 'round' }
const SAYS = { butt: 'flat', round: 'round', square: 'square' }
const ELSEWHERE = '\n' // no folder is called that

// A size is shown smaller the smaller it is, but an icon is not shown as a dot beside an illustration.
const shapeOf = ({ width, height }) => {
  const longer = Math.max(width, height)
  const by = (BOX * Math.min(1, Math.max(0.4, Math.log(longer) / Math.log(480)))) / longer
  return `width: ${Math.max(3, width * by)}px; height: ${Math.max(3, height * by)}px`
}
const folderOf = (words) => words.trim().replace(/^\.?\/+|\/+$/g, '')
const attributes = ({ lines, ends, corners }) => ` fill="none" stroke="currentColor" stroke-width="${lines}" stroke-linecap="${ends}" stroke-linejoin="${corners}"`

// pageOf is the text of a drawing with nothing on it.
export const pageOf = ({ width, height, lines }) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}"${lines ? attributes(lines) : ''}>\n</svg>`

// likeIn is what a new drawing begins with in a folder: {width, height, lines, own}, own where its size is that of the
// others there. lines are how they are drawn, null where the others have none.
export function likeIn(library, folder) {
  const { size, lines, ends, corners } = library.usual(folder)
  const [width, height] = (size ?? '24 × 24').split(' × ').map(Number)
  const drawn = size ? !!lines && lines !== 'none' : true
  return { width, height, own: !!size, lines: drawn ? { lines: lines && lines !== 'none' ? lines : LINES.lines, ends: ends ?? LINES.ends, corners: corners ?? LINES.corners } : null }
}

// askFresh opens the form, and makes the drawing once it is sent.
export function askFresh(studio) {
  const { library } = studio
  if (document.querySelector('dialog.ask')) return
  const dialog = Object.assign(document.createElement('dialog'), { className: 'ask' })
  dialog.setAttribute('aria-label', 'New drawing')
  const folders = [...new Set([studio.folder, studio.home, ...library.folders.map((one) => one.path)])].slice(0, 40)
  const said = { name: '', folder: studio.folder, other: '', touched: false }
  const begin = () => {
    said.like = likeIn(library, said.folder)
    if (!said.touched) Object.assign(said, { width: said.like.width, height: said.like.height, lines: said.like.lines })
  }
  begin()

  const sizes = () => [
    ...(said.like.own && !SIZES.some(({ width, height }) => width === said.like.width && height === said.like.height) ? [{ id: 'like', title: 'As the others', ...said.like, lines: !!said.like.lines }] : []),
    ...SIZES,
  ]
  const chosen = () => sizes().find(({ width, height }) => width === said.width && height === said.height)?.id
  const choose = ({ id, width, height, lines }) => {
    // An icon is drawn with lines as the others there are, or as most are.
    const own = said.like.own && (id === 'like' || (width === said.like.width && height === said.like.height))
    Object.assign(said, { width, height, lines: own ? said.like.lines : lines ? (said.like.lines ?? LINES) : null, touched: true })
    show()
  }
  const make = (event) => {
    event.preventDefault()
    const folder = said.folder === ELSEWHERE ? folderOf(said.other) : said.folder
    if (!said.name.trim() || dialog.busy) return
    dialog.busy = true
    studio.attempt(async () => {
      try {
        await add(studio, [{ name: said.name, text: pageOf(said) }], { folder, open: true })
        dialog.close()
        // The next key is one of the canvas, which has to be on the page for that.
        studio.now('all')
        studio.canvas.el.focus({ preventScroll: true })
      } finally {
        dialog.busy = false
      }
    })
  }

  const side = (name, label, tip) => html`<fd-number label=${label} tip=${tip} min="1" max="100000" step="1" digits="2" .value=${live(said[name])} @change=${({ detail }) => detail.value > 0 && ((said[name] = detail.value), (said.touched = true), show())}></fd-number>`
  const show = () => {
    const now = chosen()
    render(
      html`<form method="dialog" @submit=${make}>
        <header><h2>New drawing</h2><button type="button" class="fd-tool" aria-label="Close" @click=${() => dialog.close()}><fd-icon name="x" size="16"></fd-icon></button></header>
        <fd-field label="Its name"><input required maxlength="80" placeholder="arrow-left" .value=${live(said.name)} @input=${({ target }) => ((said.name = target.value), show())} /></fd-field>
        <div class="sizes" role="radiogroup" aria-label="How large it is">
          ${sizes().map((size) => html`<label><input type="radio" name="size" value=${size.id} .checked=${live(size.id === now)} @change=${() => choose(size)} /><span class="shape" style=${shapeOf(size)}></span><b>${size.title}</b><small>${size.width} × ${size.height}</small></label>`)}
        </div>
        <div class="fd-props">${side('width', 'W', 'How wide it is')}${side('height', 'H', 'How high it is')}</div>
        <label class="tick"><input type="checkbox" .checked=${live(!!said.lines)} @change=${({ target }) => ((said.lines = target.checked ? (said.like.lines ?? LINES) : null), (said.touched = true), show())} /><span>Drawn with lines${said.lines ? html`<small>${said.lines.lines} wide, with ${SAYS[said.lines.ends] ?? said.lines.ends} ends</small>` : html`<small>Otherwise its shapes are filled</small>`}</span></label>
        <fd-field label="Its folder"><select .value=${live(said.folder)} @change=${({ target }) => ((said.folder = target.value), said.folder === ELSEWHERE || begin(), show())}>
          ${folders.map((path) => html`<option value=${path}>${path || 'The project’s own folder'}</option>`)}
          <option value=${ELSEWHERE}>Another folder</option>
        </select></fd-field>
        ${said.folder === ELSEWHERE ? html`<fd-field label="From the project’s own folder"><input required maxlength="200" placeholder="art/icons" .value=${live(said.other)} @input=${({ target }) => (said.other = target.value)} /></fd-field>` : nothing}
        <footer><button type="submit" class="fd-key" data-variant="primary" ?disabled=${!said.name.trim()}>Make the drawing</button></footer>
      </form>`,
      dialog,
    )
  }
  show()
  dialog.addEventListener('close', () => dialog.remove())
  document.body.append(dialog)
  dialog.showModal()
  dialog.querySelector('input').focus()
}

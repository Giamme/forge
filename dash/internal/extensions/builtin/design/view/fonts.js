// fonts.js: the board's typefaces among its assets, each drawn in itself. A press sets what is picked in one.
import { html, repeat } from '../~kit/html.js'
import { addFonts, dropFont, facesSay, firstOf, fontsOf, isFontUsed, looseFonts, valueOf } from '../doc/fonts.js'
import { setToken } from '../doc/tokens.js'
import { keepFiles } from './files.js'

export const FONTS = '.woff2,.woff,.ttf,.otf'

// A typeface is drawn in the list by a name of the list's own: the frames may not use it, or not yet.
const samples = new Map() // the address of a file -> the name it is drawn by
function sampleOf(board, { faces }) {
  const [regular] = faces.filter(({ path }) => path && board.assets.some((asset) => asset.path === path)).sort((a, b) => offOf(a) - offOf(b))
  if (!regular) return null
  const address = board.address(regular.path)
  if (!samples.has(address)) {
    samples.set(address, `sample-${samples.size}`)
    document.fonts.add(new FontFace(samples.get(address), `url("${address}")`, { weight: '1 1000' }))
  }
  return samples.get(address)
}
// offOf is how far a face is from the plain one.
function offOf({ weight, style }) {
  const [least, most = least] = weight.split(/\s+/).map((one) => parseInt(one, 10) || 400)
  return Math.max(least - 400, 400 - most, 0) + (/italic|oblique/.test(style) ? 1000 : 0)
}

// valueFor is what an element says to have a typeface: the token that is this one, or its name.
const valueFor = ({ tokens }, family) => {
  const token = tokens.list.find(({ kind, shows }) => kind === 'font' && firstOf(shows) === family)
  return token ? `var(${token.name})` : valueOf(family)
}

// nameFor is what a font file is called in the board's folder: as it was, for its name says which weight and style
// it holds.
function nameFor(file) {
  const [, name, ending] = /^(.*)(\.\w+)$/.exec(file.name)
  return `${name.replace(/[^\w.-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '') || 'font'}${ending.toLowerCase()}`
}

// bringFonts keeps font files, makes typefaces of the board of them, and answers their names.
export async function bringFonts(studio, files) {
  const paths = await keepFiles(studio, files, nameFor)
  return setUp(studio, paths, (draft) => draft.assets.push(...paths))
}

// setUp has the board's pages know font files of its folder.
function setUp(studio, paths, more = () => {}) {
  const draft = studio.board.draft()
  more(draft)
  const families = addFonts(draft, paths)
  studio.commit(draft, `Add the font${families.length > 1 ? 's' : ''} ${families.join(', ')}`)
  return families
}

// fontRows are the rows of the list: the board's typefaces, then the files no page knows of.
export function fontRows(studio, says) {
  const { board, readOnly } = studio
  const rows = [...fontsOf(board).map((font) => ({ ...font, id: font.family })), ...looseFonts(board).map((font) => ({ ...font, id: `loose ${font.family}`, loose: true }))].filter(({ family }) => says(family))
  if (!rows.length) return null
  return html`<div class="faces">
    ${repeat(rows, ({ id }) => id, (font) => {
      const sample = sampleOf(board, font)
      const about = font.loose ? 'not set up' : facesSay(font)
      return html`<button type="button" class="face" ?disabled=${readOnly} @click=${(event) => press(studio, font, event)} @contextmenu=${(event) => (event.preventDefault(), event.stopPropagation(), menu(studio, font, event))}>
        <span style=${sample ? `font-family: ${sample}` : ''}>${font.family}</span> <small>${about}</small>
      </button>`
    })}
  </div>`
}

// press sets what is picked in a typeface. With nothing picked, it says what else can be done with it.
function press(studio, font, event) {
  if (font.loose || !studio.styled.length) return menu(studio, font, event.currentTarget)
  return studio.attempt(() => studio.style(`Set it in ${font.family}`, { 'font-family': valueFor(studio, font.family) }))
}

function menu(studio, font, at) {
  const { board, bridge, readOnly, tokens } = studio
  const { family, faces, loose } = font
  const act = (title, work) => () => studio.attempt(() => studio.act(title, work))
  const uses = loose
    ? [{ title: 'Set it up for every page', icon: 'check', disabled: readOnly, run: () => studio.attempt(() => setUp(studio, faces.map(({ path }) => path))) }]
    : [
        { title: 'Set what is picked in it', icon: 'type', disabled: readOnly || !studio.styled.length, run: () => studio.attempt(() => studio.style(`Set it in ${family}`, { 'font-family': valueFor(studio, family) })) },
        ...tokens.list
          .filter(({ kind, shows }) => kind === 'font' && firstOf(shows) !== family)
          .slice(0, 6)
          .map(({ name }) => ({ title: `Use it for ${name.slice(2)}`, icon: 'palette', disabled: readOnly, run: act(`Set ${name.slice(2)} to ${family}`, (draft) => setToken(draft, tokens.path, name, valueOf(family))) })),
      ]
  bridge.menu(at, [
    ...uses,
    null,
    { title: !loose && isFontUsed(board, family) ? 'Delete, though the board uses it' : 'Delete', icon: 'trash', danger: true, disabled: readOnly, run: act(`Delete the font ${family}`, (draft) => dropFont(draft, font)) },
  ])
}

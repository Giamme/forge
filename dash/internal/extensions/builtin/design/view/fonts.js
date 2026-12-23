// fonts.js: the board's typefaces among its assets, each drawn in itself. A press sets what is picked in one.
import { html, repeat } from '../~kit/html.js'
import { addFonts, askedFor, dropFont, facesSay, firstOf, fontsOf, isFontUsed, looseFonts, valueOf } from '../doc/fonts.js'
import { setToken } from '../doc/tokens.js'
import { askFiles, fontName, keepFiles, takeIn } from './files.js'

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

// isHere says whether this computer has a typeface: words set in it are not as wide as in what would stand in for it.
// The app's own typefaces need not be loaded yet to be here.
const PLAIN = ['monospace', 'serif']
let pen
function isHere(family) {
  pen ??= document.createElement('canvas').getContext('2d')
  const wide = (font) => ((pen.font = `72px ${font}`), pen.measureText('mmmwwwiiillljjj0123').width)
  return !pen?.measureText || [...(document.fonts ?? [])].some((face) => firstOf(face.family) === family) || PLAIN.some((other) => wide(`${JSON.stringify(family)}, ${other}`) !== wide(other))
}

const hasFile = (board, { faces }) => faces.some(({ path }) => !path || board.assets.some((asset) => asset.path === path))

// missing are the typefaces that the board asks for and nobody has, neither its folder nor this computer:
// [{family, shows, file}], shows what its words are set in instead, and file the one that a stylesheet names for it.
export function missing(board) {
  const fonts = fontsOf(board)
  const own = new Set(fonts.filter((font) => hasFile(board, font)).map(({ family }) => family))
  return [...askedFor(board)]
    .filter(([family]) => !own.has(family) && (fonts.some((font) => font.family === family) || !isHere(family)))
    .map(([family, others]) => ({ family, shows: others.find((other) => own.has(other) || isHere(other)) ?? null, file: fonts.find((font) => font.family === family)?.faces[0].path ?? null }))
}

// valueFor is what an element says to have a typeface: the token that is this one, or its name.
const valueFor = ({ tokens }, family) => {
  const token = tokens.list.find(({ kind, shows }) => kind === 'font' && firstOf(shows) === family)
  return token ? `var(${token.name})` : valueOf(family)
}

// bringFonts keeps font files, makes typefaces of the board of them, and answers their names.
export async function bringFonts(studio, files) {
  const paths = await keepFiles(studio, files, (file) => fontName(file.name))
  return setUp(studio, paths, (draft) => draft.assets.push(...paths))
}

// takeFonts does so with font files of the project.
export async function takeFonts(studio, files) {
  const { board } = studio
  const { names, added } = await takeIn(studio, files)
  return studio.board === board ? setUp(studio, [...names.values()], (draft) => draft.assets.push(...added)) : []
}

// setUp has the board's pages know font files of its folder.
function setUp(studio, paths, more = () => {}) {
  const draft = studio.board.draft()
  more(draft)
  const families = addFonts(draft, paths)
  studio.commit(draft, `Add the font${families.length > 1 ? 's' : ''} ${families.join(', ')}`)
  return families
}

// fontRows are the rows of the list: the board's typefaces, then the files no page knows of, then what has no file.
export function fontRows(studio, says) {
  const { board, readOnly } = studio
  const rows = [...fontsOf(board).filter((font) => hasFile(board, font)).map((font) => ({ ...font, id: font.family })), ...looseFonts(board).map((font) => ({ ...font, id: `loose ${font.family}`, loose: true })), ...missing(board).map((font) => ({ ...font, id: `gone ${font.family}`, gone: true, faces: [] }))].filter(({ family }) => says(family))
  if (!rows.length) return null
  return html`<div class="faces">
    ${repeat(rows, ({ id }) => id, (font) => {
      const sample = sampleOf(board, font)
      const about = font.gone ? 'no file here' : font.loose ? 'not set up' : facesSay(font)
      return html`<button type="button" class="face" ?disabled=${readOnly} @click=${(event) => press(studio, font, event)} @contextmenu=${(event) => (event.preventDefault(), event.stopPropagation(), menu(studio, font, event))}>
        <span style=${sample ? `font-family: ${sample}` : ''}>${font.family}</span> <small>${about}</small>
      </button>`
    })}
  </div>`
}

// press sets what is picked in a typeface. With nothing picked, it says what else can be done with it.
function press(studio, font, event) {
  if (font.gone) return askFiles(FONTS, (files) => studio.attempt(() => bringFonts(studio, files)))
  if (font.loose || !studio.styled.length) return menu(studio, font, event.currentTarget)
  return studio.attempt(() => studio.style(`Set it in ${font.family}`, { 'font-family': valueFor(studio, font.family) }))
}

function menu(studio, font, at) {
  if (font.gone) return studio.bridge.menu(at, [{ title: 'Bring its file', icon: 'plus', disabled: studio.readOnly, run: () => press(studio, font) }])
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

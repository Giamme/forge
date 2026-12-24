// bring.js: what comes from outside the project: a drawing becomes a file of it, and of several pictures the tracer makes
// a drawing each, which wait under Results.
import { html } from '../~kit/html.js'
import { mended } from '../doc/acts.js'
import { Draft, Drawing } from '../doc/drawing.js'
import { svgIn } from '../doc/export.js'
import { plainly } from '../doc/xml.js'
import { NORMAL } from '../trace/trace.js'
import { add } from './files.js'
import { addressOfCopy, forget, kindOf, pixelsOf, read } from './pixels.js'
import { YOU } from './studio.js'
import { Tracing } from './tracing.js'
import { drawings, upper } from './words.js'

const PICTURES = 'image/png,image/jpeg,image/webp,image/gif,image/avif,image/bmp'
const MANY = 40 // pictures at once
const HEAVY = /^(\..*|node_modules|__MACOSX)$/ // folders and files that nobody means

export const isDrawing = (file) => /\.svg$/i.test(file.name) || file.type === 'image/svg+xml'
export const isPicture = (file) => /^image\/(png|jpeg|webp|gif|avif|bmp|x-icon|vnd\.microsoft\.icon)$/.test(file.type)
// foldersOf are the folders that a file is in below the one that was picked.
const foldersOf = (file) => (file.webkitRelativePath || file.name).split('/').slice(1, -1)
const isMeant = (file) => ![...foldersOf(file), file.name].some((name) => HEAVY.test(name))

// ---- drawings

// textOf is what a file says, read in the encoding that it names. The text says that it is UTF-8, as a project's files are,
// and has no names of its own for texts.
export async function textOf(file) {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const wide = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : null
  const named = /^[^<]*<\?xml[^>]*\bencoding\s*=\s*["']([\w.:-]+)["']/.exec(new TextDecoder('latin1').decode(bytes.subarray(0, 200)))?.[1]
  let reader
  try {
    reader = new TextDecoder(wide ?? named ?? 'utf-8')
  } catch {
    reader = new TextDecoder() // a name that nobody knows
  }
  const text = plainly(reader.decode(bytes))
  return reader.encoding === 'utf-8' ? text : text.replace(/^([^<]*<\?xml[^>]*\bencoding\s*=\s*["'])[\w.:-]+/, '$1UTF-8')
}

// still is a drawing without what runs in it, {text, ran}: the app lets no extension bring code into a project.
export function still(text) {
  if (!/<\s*(script|handler|listener|iframe|object|embed)\b|\bon\w+\s*=|script:/i.test(text)) return { text }
  const drawing = new Drawing(text)
  if (!drawing.root || drawing.problem) return { text }
  const draft = new Draft(drawing)
  mended(draft, 'script')
  return { text: draft.drawing.text, ran: draft.drawing.text !== text }
}

// bring takes the drawings among files that a person let go of, pasted or picked. Those of a picked folder stay in the
// folders that they have in it. One that does not read stays out, and the others come in.
export async function bring(studio, files, folder = studio.folder) {
  const mine = files.filter((file) => isDrawing(file) && isMeant(file))
  if (!mine.length) throw new Error('SVG files go here, and a picture that one is drawn from')
  const texts = await Promise.all(mine.map(async (file) => ({ name: file.name, folder: [folder, ...foldersOf(file)].filter(Boolean).join('/'), ...still(await textOf(file)) })))
  const paths = await add(studio, texts, { folder, some: texts.length > 1 })
  tellRan(studio, texts.filter((one) => one.ran))
  const pictures = files.filter((file) => isPicture(file) && isMeant(file)).length
  if (pictures) studio.say(pictures === 1 ? 'The picture was left out' : `${pictures} pictures were left out`, 'By themselves, pictures are drawn again as SVG.', 'amber')
  return paths
}

const tellRan = (studio, those) => those.length && studio.say(those.length === 1 ? `${those[0].name} came in without its script` : `${upper(drawings(those.length))} came in without their scripts`, 'A drawing of a project runs nothing.', 'amber')

// pasted makes a file of the drawing in a text: an SVG, a component that draws one, or an answer with words around it.
export async function pasted(studio, text) {
  const found = svgIn(text)
  if (!found) throw new Error('There is no SVG in what was copied')
  const one = { name: 'pasted', ...still(found) }
  const paths = await add(studio, [one], { title: 'Paste a drawing' })
  tellRan(studio, one.ran ? [one] : [])
  return paths
}

// ---- several pictures

// Several has the tracer draw pictures again one after another, each as what it looks like.
export class Several {
  constructor(studio) {
    this.studio = studio
    this.tracing = new Tracing(() => studio.bridge.worker('./trace/worker.js', { name: 'tracer' }))
    this.all = 0 // how many it is at work on, and how many of them are done
    this.done = 0
    this.stopped = false
  }

  stop() {
    this.stopped = true
    this.tracing.stop()
  }

  // draw takes files, or entries of the library's pictures.
  async draw(pictures) {
    const { studio } = this
    studio.must()
    if (this.all) throw new Error('The pictures before them are still being drawn')
    const { takes } = studio
    const mine = pictures.slice(0, MANY)
    const [made, wrong] = [[], []]
    Object.assign(this, { all: mine.length, done: 0, stopped: false })
    if (!studio.tab) studio.showTakes([])
    try {
      // From the last one on: each goes before those that are there, and so they stand in their order in the end.
      for (const from of mine.toReversed()) {
        const take = await this.one(from, takes).catch((error) => void wrong.unshift(error.message))
        if (this.stopped || studio.takes !== takes) break
        if (take) made.unshift(take.id)
        this.done++
        studio.draw()
      }
    } finally {
      this.all = 0
      this.tracing.stop()
      studio.draw()
    }
    if (studio.takes !== takes) return // the person went to another project
    const here = made.filter((id) => takes.get(id))
    if (studio.place === 'gallery' && studio.shelf.kind === 'takes' && !studio.marked.size) studio.mark(here)
    else if (here.length) studio.say(`${upper(drawings(here.length))} made`, 'They wait under Results.')
    if (wrong.length) studio.say(wrong.length === 1 ? wrong[0] : `${wrong.length} pictures were left out`, wrong.length === 1 ? undefined : `${wrong.slice(0, 3).join('. ')}.`, 'red')
    if (here.length < made.length) studio.say(`Only ${here.length} of ${made.length} found room`, 'The results of a project hold about 2 MB: add these, and draw the others then.', 'amber')
    if (pictures.length > MANY && !this.stopped) studio.say(`The first ${MANY} of ${pictures.length} pictures are drawn`, 'Bring in the others after them.', 'amber')
  }

  // one is the result of one picture, or undefined where it was stopped.
  async one(from, takes) {
    const picture = await read(from)
    try {
      const done = !this.stopped && (await this.tracing.trace(pixelsOf(picture, kindOf(picture)), { ...NORMAL, kind: kindOf(picture) }))
      if (!done) return undefined
      if (!done.shapes) throw new Error(`There is nothing to draw in ${picture.name}`)
      const [take] = await takes.add({ text: done.text, title: picture.name.replace(/\.\w+$/, ''), engine: 'tracer', by: YOU, from: picture.path ?? picture.name, settings: NORMAL, ...(picture.path ? {} : { picture: await addressOfCopy(picture) }) })
      return take
    } finally {
      forget(picture)
    }
  }
}

// ---- picking them

// chooser are two keys that have the person pick files, or a folder with all that is in it; take gets the files.
export function chooser(studio, take) {
  const picked = ({ target }) => {
    const files = [...target.files]
    target.value = ''
    if (files.length) studio.attempt(() => take(files))
  }
  const key = (title, icon, tip, input) => html`<label class="fd-key picks" ?data-off=${studio.readOnly} data-tip=${tip}>${input}<fd-icon name=${icon} size="14"></fd-icon>${title}</label>`
  return html`${key('Bring in files', 'file-plus', 'SVG files, or pictures to draw again', html`<input type="file" multiple accept=".svg,image/svg+xml,${PICTURES}" ?disabled=${studio.readOnly} @change=${picked} />`)}
    ${key('A folder', 'folder-input', 'All the drawings in it, or its pictures', html`<input type="file" webkitdirectory aria-label="Bring in a folder" ?disabled=${studio.readOnly} @change=${picked} />`)}`
}

// pictures.js: the pictures of a board: files that a person brings, put on a page, in the place of another picture, or
// beside the pages in frames of their own.
import { SIDE } from '../doc/board.js'
import { addFrame, clean, insertHtml, setAttribute } from '../doc/edit.js'
import { add, spotOf, target } from './adding.js'
import { extensionOf } from './clipboard.js'
import { askFiles, keepFiles, pictureName, takeIn } from './files.js'
import { placeAt } from './gestures.js'

// addressFrom is how a page of the board, one folder down, says where a picture is.
const addressFrom = (path) => `../${path.split('/').map(encodeURIComponent).join('/')}`
const pictureHtml = (path, { width, height } = {}) => `<img src="${addressFrom(path)}" alt=""${width ? ` width="${width}" height="${height}"` : ''} style="max-width: 100%; max-height: 100%${width ? '; height: auto' : ''}; object-fit: cover" />`
// fillHtml is one that fills the box it is let go in.
const fillHtml = (path) => `<img src="${addressFrom(path)}" alt="" style="display: block; width: 100%; height: 100%; object-fit: cover" />`
// wholeHtml is one that is all of a frame.
const wholeHtml = (path) => `<img src="${addressFrom(path)}" alt="" style="position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover" />`

// pictureOf is a picture of the board as a thing to put on a page (gestures.js).
export const pictureOf = (studio, path) => {
  const title = path.split('/').at(-1)
  return { title, html: pictureHtml(path), fill: fillHtml(path), alone: (at) => ownFrames(studio, [path], { title: `Add ${title}`, at }) }
}

// keepPictures writes pictures into the board's folder and answers their paths, none when the person left the board
// meanwhile. What the browser cannot show is no picture. into is the page that is to show them (keepFiles).
export async function keepPictures(studio, files, into = '') {
  const { board } = studio
  for (const file of files) {
    const address = URL.createObjectURL(file)
    const shows = await sizeOf(address)
    URL.revokeObjectURL(address)
    if (!shows) throw new Error(`${file.name} is no picture that a browser can show`)
  }
  if (studio.board !== board) return []
  const paths = await keepFiles(studio, files, (file) => {
    const ending = extensionOf(file) ?? /\.(\w+)$/.exec(file.name)?.[1].toLowerCase()
    return ending && pictureName(`${file.name.replace(/\.\w+$/, '')}.${ending}`)
  }, into)
  return studio.board === board ? paths : []
}

const adding = (paths) => (paths.length === 1 ? `Add ${paths[0].split('/').at(-1)}` : `Add ${paths.length} pictures`)

// bringPictures keeps picture files among the board's assets, on no page yet.
export async function bringPictures(studio, files) {
  const paths = await keepPictures(studio, files)
  if (paths.length) studio.act(adding(paths), (draft) => draft.assets.push(...paths))
}

// sizeOf is how large the picture at an address is, in CSS pixels; null when there is none to show.
async function sizeOf(address) {
  const image = new Image()
  image.src = address
  try {
    await image.decode()
    return { width: image.naturalWidth, height: image.naturalHeight }
  } catch {
    return null
  }
}

// placePictures keeps picture files and puts them on a page: at the pointer, or where the next thing goes. Beside the
// pages, each gets a frame of its own.
export async function placePictures(studio, files, event = null) {
  const where = whereOf(studio, event)
  const paths = await keepPictures(studio, files, pageAt(studio, where))
  return paths.length ? putPictures(studio, paths, where, { added: paths }) : undefined
}

// placeTheirs does so with pictures of the project (doc/library.js). A small drawing that takes the colour of the words
// around it, as an icon does, stands on the page itself, where it can.
export async function placeTheirs(studio, entries, event = null) {
  const { board } = studio
  const where = whereOf(studio, event)
  const drawn = new Map() // a path in the project -> the HTML of the drawing
  for (const { path, href, modified, size } of entries) {
    if (!/\.svg$/i.test(path) || size > SMALL) continue
    const answer = await fetch(`${href}?v=${modified}`)
    const html = answer.ok ? inkOf(await answer.text(), titleOf(path)) : null
    if (html) drawn.set(path, html)
  }
  const { names, added } = await takeIn(studio, entries.filter(({ path }) => !drawn.has(path)), pageAt(studio, where))
  if (studio.board !== board) return undefined
  const lost = entries.find(({ path }) => !drawn.has(path) && !names.has(path))
  if (lost) throw new Error(`${lost.path} is not there any more`)
  return putPictures(studio, entries.map(({ path }) => names.get(path) ?? path), where, { added, drawn })
}

const SMALL = 16_000 // bytes of a drawing that stands on the page itself
const titleOf = (path) => path.split('/').at(-1).replace(/\.\w+$/, '')
// inkOf is a drawing's SVG as a page holds it, under its name, when it takes the colour of the words around it; else null.
function inkOf(text, name) {
  const [svg] = /<svg\b[\s\S]*<\/svg>/i.exec(text) ?? []
  if (!svg || !/currentcolor/i.test(svg)) return null
  const root = new DOMParser().parseFromString(text, 'image/svg+xml').documentElement
  if (root.localName !== 'svg') return null
  const [, , width, height] = (root.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number)
  // Without a size of its own it would be as large as the page lets it.
  const size = root.hasAttribute('width') || !(width > 0 && height > 0) ? '' : ` width="${width}" height="${height}"`
  return clean(svg).replace(/^<svg\b/i, `<svg data-name="${name.replace(/[&"<]/g, '')}"${size}`)
}

// whereOf is where the pointer is: the page may have moved on by the time the files are written.
const whereOf = ({ canvas }, event) => ({ spot: event && { clientX: event.clientX, clientY: event.clientY }, at: event && canvas.stage.world(event) })

// pageAt is the file of the page that is there.
const pageAt = (studio, { spot }) => (spot ? placeAt(studio.canvas, spot) : target(studio))?.frame.file

// putPictures puts pictures of the board, by their paths, where whereOf said, in one step with the files that were added
// for it. drawn has the HTML of those that stand on the page themselves.
async function putPictures(studio, paths, { spot, at }, { added, drawn = new Map() }) {
  const { board, canvas } = studio
  const title = adding(paths)
  const dress = (draft) => draft.assets.push(...added)
  if (!(spot ? placeAt(canvas, spot) : target(studio))) return ownFrames(studio, paths, { title, at, dress, drawn })
  const html = []
  for (const path of paths) html.push(drawn.get(path) ?? pictureHtml(path, (await sizeOf(board.address(path))) ?? {}))
  if (studio.board !== board) return undefined
  const fill = paths.length === 1 && !drawn.size ? fillHtml(paths[0]) : null
  return add(studio, { title, html: html.join('\n'), fill, dress }, { title, event: spot })
}

const WIDE = 1440 // px: a frame of a picture is no wider
const SEEN = 96 // px: a drawing is no smaller, for an icon would be a speck beside the pages
const APART = 80 // px between two of them

// ownFrames gives pictures frames of their own, as large as they are, to look at beside the pages: in a row from a point
// of the board, where the first has its middle, or in what a person sees.
async function ownFrames(studio, paths, { title, at = null, dress = () => {}, drawn = new Map() }) {
  const { board, canvas } = studio
  const frames = []
  for (const path of paths) {
    const { width, height } = (await sizeOf(drawn.has(path) ? `data:image/svg+xml,${encodeURIComponent(drawn.get(path))}` : board.address(path))) ?? { width: 800, height: 600 }
    const scale = /\.svg$/i.test(path) ? Math.min(Math.max(1, Math.ceil(SEEN / Math.max(width, height))), WIDE / width) : Math.min(1, WIDE / width)
    const side = (length) => Math.min(SIDE.most, Math.max(SIDE.least, Math.round(length * scale)))
    frames.push({ path, width: side(width), height: side(height) })
  }
  if (studio.board !== board) return undefined
  const [first] = frames
  const from = at ? { x: Math.round(at.x - first.width / 2), y: Math.round(at.y - first.height / 2) } : spotOf(studio, { width: frames.reduce((sum, one) => sum + one.width + APART, -APART), height: Math.max(...frames.map((one) => one.height)) })
  let { x } = from
  const made = await studio.act(
    title,
    (draft) => {
      dress(draft)
      return frames.map(({ path, width, height }) => {
        const id = addFrame(draft, { title: titleOf(path), width, height, ...(x === undefined ? {} : { x, y: from.y }) })
        if (x !== undefined) x += width + APART
        const { file } = draft.data.frames.find((frame) => frame.id === id)
        insertHtml(draft, file, null, 0, drawn.has(path) ? drawn.get(path).replace(/^<svg\b/i, '<svg style="position: absolute; inset: 0; width: 100%; height: 100%"') : wholeHtml(path))
        return id
      })
    },
    { pick: (ids) => ids.map((frame) => ({ frame })) },
  )
  if (!at) canvas.show(studio.picked[0])
  return made
}

// swapPicture has a picture on a page show another file.
export function swapPicture(studio, one) {
  askFiles('image/*', (files) => studio.attempt(async () => {
    const [path] = await keepPictures(studio, files)
    if (path) studio.act(`Change ${studio.called(one)}`, (draft) => {
      draft.assets.push(path)
      setAttribute(draft, one.file, one.key, 'src', addressFrom(path))
    })
  }), { multiple: false })
}

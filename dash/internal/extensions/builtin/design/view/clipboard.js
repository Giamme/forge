// clipboard.js: copy and paste. Elements and whole frames go from page to page and from board to board as they look, and
// what comes from elsewhere is put on a page: pictures, HTML, words.
import { union } from '../~kit/snap.js'
import { filesOf, packPage, sent, unpackPage } from '../doc/abroad.js'
import { pack, unpack } from '../doc/carry.js'
import { addFrame, clean, relink } from '../doc/edit.js'
import { outer } from '../doc/markup.js'
import { add, over } from './adding.js'
import { copyFiles } from './files.js'
import { tops } from './studio.js'

const OURS = 'application/x-forge-design'
// What was copied last, by type: a menu cannot reach the system's clipboard, and some browsers hand back from
// it only the text.
let kept = new Map()
let from = null
export const hasCopied = () => kept.size > 0
// isForeign says that what was copied comes from another board.
export const isForeign = ({ board, project }) => !!from && !!board && (from.board !== board.name || from.project !== project?.id)
// hasThings says that elements were copied, not frames.
export const hasThings = () => !!from?.things

export function copy(studio, data = null) {
  const said = copied(studio)
  if (!said) return false
  kept = said
  from = { board: studio.board.name, project: studio.project?.id, things: studio.frames.length === 0 }
  if (data) for (const [type, text] of said) data.setData(type, text)
  else studio.bridge.ui.copy({ text: said.get('text/plain') }).catch(() => {})
  return true
}

function copied({ frames, items, board, project }) {
  const as = (own, text) => new Map([[OURS, JSON.stringify({ ...own, project: project?.id })], ['text/plain', text]])
  if (frames.length) return as({ board: board.name, frames: frames.map((frame) => ({ ...frame, html: board.text(frame.file), page: packPage(board, frame.file) })) }, frames.map((frame) => board.text(frame.file)).join('\n'))
  const mine = tops(items)
  if (!mine.length) return null
  const [{ view, page }] = mine
  return as(pack(view, mine.map((item) => item.key)), mine.map((item) => outer(page.text, item.node)).join('\n'))
}

const PICTURES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/svg+xml': 'svg', 'image/avif': 'avif' }
export const pictures = (data) => [...(data?.files ?? [])].filter((file) => PICTURES[file.type])
export const extensionOf = (file) => PICTURES[file.type]

// paste puts what was copied beside what is picked, into it, or with an event of the pointer where that is. What comes
// from another board looks as it did there; with match, its tokens say what they say here.
export async function paste(studio, data = null, event = null, { match = false } = {}) {
  const files = pictures(data)
  if (files.length) return studio.canvas.onpictures(files, event)
  const text = data ? data.getData('text/plain') : (kept.get('text/plain') ?? '')
  const own = data?.getData(OURS) || (text === kept.get('text/plain') ? kept.get(OURS) : '')
  const at = event && studio.canvas.stage.world(event)
  if (own) return pasteOurs(studio, JSON.parse(own), { event, at, match })
  const html = htmlOf(text)
  if (!html) return undefined
  if (/^<!doctype|^<html/i.test(html)) return pasteFrames(studio, [{ title: titleOf(html), width: 1280, height: 800, html }], at)
  return add(studio, { title: 'what was copied', html }, { title: 'Paste', event })
}

// pasteOver puts what was copied in the place of each thing that is picked now, though the files of another board take a moment.
export function pasteOver(studio) {
  const { picked } = studio
  return pasteOurs(studio, JSON.parse(kept.get(OURS)), { put: (thing) => over(studio, studio.itemsOf(picked), thing, `Paste in ${picked.length > 1 ? 'their' : 'its'} place`) })
}

// pasteOurs puts what Design copied: on another board the files that it shows come along. put says where elements go.
async function pasteOurs(studio, said, { event = null, at = null, match = false, put = (thing) => add(studio, thing, { title: 'Paste', event }) }) {
  const { board, project } = studio
  const same = said.project === project?.id
  if (same && said.board === board.name) {
    if (said.frames) return pasteFrames(studio, said.frames, at)
    return put({ title: 'what was copied', html: said.html, sizes: said.sizes, unpack: (...place) => unpack(...place, said) })
  }
  const packs = said.frames ? said.frames.map((frame) => frame.page) : [said]
  // The app reads no project but the one that is picked: the files of another stay behind.
  const { names, added } = same ? await copyFiles(studio, said.board, [...new Set(packs.flatMap(filesOf))]) : { names: new Map(), added: [] }
  if (studio.board !== board) return undefined
  const come = packs.map((packed) => ({ ...sent(packed, packed.file, names), board: null }))
  const dress = (draft) => draft.assets.push(...added)
  if (said.frames) return pasteFrames(studio, said.frames.map((frame, i) => ({ ...frame, html: undefined, page: come[i] })), at, { dress, match })
  const [one] = come
  one.html = clean(one.html)
  return put({ title: 'what was copied', html: one.html, sizes: one.sizes, dress, unpack: (...place) => unpack(...place, one, { match }) })
}

// pasteFrames puts frames on the board: html is one's page as it is, page what packPage took of it on another board. Two
// that showed one page at two sizes still do, and links between them lead from new to new.
function pasteFrames(studio, frames, at, { dress = () => {}, match = false } = {}) {
  const from = at && union(frames.map((frame) => ({ x: 0, y: 0, ...frame })))
  const place = ({ x = 0, y = 0 }) => (at ? { x: Math.round(at.x + x - from.x), y: Math.round(at.y + y - from.y) } : {})
  const title = `Paste ${frames.length === 1 ? frames[0].title || 'a frame' : `${frames.length} frames`}`
  const work = (draft) => {
    dress(draft)
    const files = new Map() // the page a frame had -> the one it gets
    const ids = frames.map(({ title: called, width, height, note, guides, grid, file, html, page, x, y }) => {
      const there = files.get(file)
      const id = addFrame(draft, { title: called, width, height, note, guides, grid, ...place({ x, y }), ...(there ? { file: there } : { html }) })
      const made = draft.data.frames.find((frame) => frame.id === id).file
      if (html === undefined && !there) unpackPage(draft, made, page, { match })
      if (file) files.set(file, made)
      return id
    })
    relink(draft, files)
    return ids
  }
  return studio.act(title, work, { pick: (ids) => ids.map((frame) => ({ frame })) })
}

const titleOf = (html) => /<title>([^<]*)<\/title>/i.exec(html)?.[1].trim() || 'Pasted page'
const htmlOf = (text) => {
  const said = text.trim()
  if (!said || said.startsWith('<')) return said
  const words = said.replace(/&/g, '&amp;').replace(/</g, '&lt;')
  return `<p>${words.replace(/\n+/g, '<br />')}</p>`
}

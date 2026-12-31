// export.js: what is picked as files: pictures, SVG and PDF, one as it is and several in a zip, and as text to paste elsewhere: a
// page that stands alone, CSS, SVG. Each frame is as the canvas shows it, in its scheme and the modes of its tokens.
import { html, live, nothing } from '../~kit/html.js'
import { pictureOf, svgOf, toBlob } from '../~kit/picture.js'
import { alone, cssOf, drawingOf, isDrawing } from '../doc/alone.js'
import { slug } from '../doc/board.js'
import { calledFrame } from '../doc/components.js'
import { nameOf } from '../doc/edit.js'
import { framesIn } from '../doc/leaves.js'
import { shownIn, wearing } from '../doc/modes.js'
import { tokensOf } from '../doc/tokens.js'
import { writtenAs } from '../doc/written.js'
import { zipOf } from '../doc/zip.js'
import { FrameView } from './frame.js'
import { openSheet } from './sheet.js'
import { tops } from './studio.js'
import { writesWebp } from './webp.js'

const KINDS = [
  { value: 'png', title: 'PNG', type: 'image/png' },
  { value: 'jpg', title: 'JPG', type: 'image/jpeg', quality: 0.9 },
  { value: 'webp', title: 'WebP', type: 'image/webp', quality: 0.9 },
  { value: 'svg', title: 'SVG' },
  { value: 'pdf', title: 'PDF' },
]
const SCALES = ['1', '2', '3', '4'].map((value) => ({ value, title: `${value}×` }))
const MOST = 8192 // dots that a picture is wide or high at most (~kit/picture.js)
const GROUND = { light: ['#eceeeb', '#1c211e'], dark: ['#1b1f1d', '#e6eae7'] } // a section's ground, and the names on it

const last = { kind: 'png', scale: '2' } // as the person had it

// thingsOf are what is to be saved, {name, width, height, frames, …}: what is picked, or all frames of the page.
export function thingsOf(studio) {
  const { sections, items, board } = studio
  const ofFrame = (frame) => ({ name: calledFrame(frame), frame, frames: [frame], width: frame.width, height: frame.height })
  const some = [
    ...sections.map((section) => ({ name: section.title, section, frames: framesIn(board, section), width: section.width, height: section.height })),
    ...studio.frames.map(ofFrame),
    ...tops(items).map((item) => {
      const { width, height } = item.view.ink(item.key) ?? { width: 0, height: 0 }
      return { name: nameOf(item.page, item.node), item, frames: [], width, height }
    }),
  ]
  return some.length ? some : studio.placed.map(ofFrame)
}

const drawnOf = (studio, { frame, item }) => (item ? { element: item.view.view, box: item.view.ink(item.key) } : { element: studio.canvas.viewOf(frame.id).view, box: null })

// picture is a thing as a canvas. A section is drawn with its ground, its frames where they stand, and their names.
async function picture(studio, thing, scale, background) {
  if (!thing.section) {
    const { element, box } = drawnOf(studio, thing)
    return pictureOf(element, { box, scale, background })
  }
  const { section } = thing
  const by = Math.min(scale, MOST / section.width, MOST / section.height)
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(section.width * by), height: Math.round(section.height * by) })
  const context = canvas.getContext('2d')
  const [ground, ink] = GROUND[studio.scheme]
  context.fillStyle = ground
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.fillStyle = ink
  context.font = `600 ${20 * by}px system-ui, sans-serif`
  context.textBaseline = 'bottom'
  for (const frame of thing.frames) {
    const [x, y] = [(frame.x - section.x) * by, (frame.y - section.y) * by]
    context.fillText(calledFrame(frame), x, y - 8 * by, frame.width * by)
    context.drawImage(await pictureOf(studio.canvas.viewOf(frame.id).view, { scale: by }), x, y, frame.width * by, frame.height * by)
  }
  return canvas
}

const svg = async (studio, thing) => {
  if (thing.item && isDrawing(thing.item.node)) return drawingOf(thing.item.view.el(thing.item.key))
  const { element, box } = drawnOf(studio, thing)
  return svgOf(element, { box })
}

// pdf has the browser of this computer print frames, a sheet for each.
async function pdf(studio, frames) {
  const { board, bridge } = studio
  await board.busy
  const tokens = tokensOf(board)
  const looks = Object.fromEntries(frames.map((frame) => {
    const look = shownIn(frame, studio)
    return [frame.id, { dark: look.scheme === 'dark', wears: wearing(tokens, look) }]
  }))
  const said = JSON.stringify(looks).replace(/[^ -~]/g, (one) => `\\u${one.charCodeAt(0).toString(16).padStart(4, '0')}`)
  const { code, data, stderr } = await bridge.act('print', { board: board.place, frames: frames.map(({ id }) => id).join(','), looks: said }, { base64: true })
  if (code || !data) throw new Error((stderr || 'The PDF could not be made').trim().replace(/^forge[^:]*: /, '').slice(0, 400))
  return Uint8Array.from(atob(data), (one) => one.charCodeAt(0))
}

const bytes = async (blob) => new Uint8Array(await blob.arrayBuffer())

// filesOf makes the files, [{name, data}]; two things of one name both have one.
export async function filesOf(studio, things, { kind, scale }) {
  const names = new Set()
  const called = (name, ending) => {
    const own = slug(name) || 'frame'
    let to = own
    for (let n = 2; names.has(to); n++) to = `${own}-${n}`
    names.add(to)
    return `${to}.${ending}`
  }
  if (kind === 'pdf') {
    const frames = [...new Set(things.flatMap((thing) => thing.frames))]
    return [{ name: called(frames.length === 1 ? things[0].name : studio.board.title, 'pdf'), data: await pdf(studio, frames) }]
  }
  const files = []
  if (kind === 'svg') {
    // Each frame of a section is a file: nothing else would be in one of them all but pictures.
    const single = things.flatMap((thing) => (thing.section ? thing.frames.map((frame) => ({ name: calledFrame(frame), frame })) : [thing]))
    for (const thing of single) files.push({ name: called(thing.name, 'svg'), data: new TextEncoder().encode(await svg(studio, thing)) })
    return files
  }
  const { type, quality } = KINDS.find(({ value }) => value === kind)
  for (const thing of things) {
    const canvas = await picture(studio, thing, scale, kind === 'jpg' ? '#ffffff' : null)
    files.push({ name: called(thing.name, kind), data: await bytes(await toBlob(canvas, type, quality)) })
  }
  return files
}

const about = (things, { kind }) => {
  if (kind === 'pdf') return 'A sheet for each frame, in its size, and the words stay words. Chrome, Edge, Brave or Chromium prints it.'
  if (kind !== 'svg') return things.some(({ section }) => section) ? 'A section is one picture, with its frames where they stand.' : ''
  if (things.every(({ item }) => item && isDrawing(item.node))) return 'Its shapes as they are, for any program that draws.'
  return 'The page stands in it as HTML, in a <foreignObject>: browsers show that, most drawing programs do not. A drawing that you pick by itself is saved with its real shapes.'
}

// openExport asks as what, and saves.
export function openExport(studio) {
  const things = thingsOf(studio)
  if (!things.length) return null
  const { board, bridge } = studio
  const canPrint = things.some(({ frames }) => frames.length)
  const kinds = KINDS.filter(({ value }) => value !== 'webp' || writesWebp())
  if (last.kind === 'pdf' && !canPrint) last.kind = 'png'
  const isPicture = () => !['svg', 'pdf'].includes(last.kind)
  let isBusy = false
  let made = null // the file, while it waits for a press to be saved
  const set = (what) => (Object.assign(last, what), (made = null), sheet.draw())
  const size = ({ width, height }) => {
    const by = Math.min(Number(last.scale), MOST / width, MOST / height)
    return `${Math.round(width * by)} × ${Math.round(height * by)}`
  }
  const sheet = openSheet(studio, {
    title: things.length === 1 ? `Save ${things[0].name}` : `Save ${things.length} things`,
    body: () => html`<fd-segmented label="As what" .options=${kinds.map(({ value, title }) => ({ value, title, disabled: value === 'pdf' && !canPrint }))} .value=${live(last.kind)} @change=${({ detail }) => set({ kind: detail.value })}></fd-segmented>
      ${isPicture() ? html`<fd-segmented label="How large" .options=${SCALES} .value=${live(last.scale)} @change=${({ detail }) => set({ scale: detail.value })}></fd-segmented>` : nothing}
      <ul class="saves">${things.slice(0, 6).map((thing) => html`<li><span>${thing.name}</span>${isPicture() ? html`<small>${size(thing)}</small>` : nothing}</li>`)}${things.length > 6 ? html`<li><span>and ${things.length - 6} more</span></li>` : nothing}</ul>
      ${about(things, last) ? html`<p class="fd-caption">${about(things, last)}</p>` : nothing}`,
    foot: () => html`<button type="submit" class="fd-key" data-variant="primary" value="save" ?disabled=${isBusy}>${isBusy ? 'Making it…' : made ? `Save ${made.name}` : things.length > 1 && last.kind !== 'pdf' ? 'Save as a zip' : 'Save'}</button>${made ? html`<span class="fd-caption" role="status">It is ready.</span>` : nothing}`,
    async done() {
      if (made) return void (await bridge.ui.save(made))
      if (isBusy) return true
      isBusy = true
      sheet.draw()
      const asked = JSON.stringify(last)
      try {
        const files = await filesOf(studio, things, { kind: last.kind, scale: Number(last.scale) })
        const file = files.length === 1 ? { name: files[0].name, data: files[0].data.buffer } : { name: `${slug(board.title) || 'board'}.zip`, data: zipOf(files).buffer }
        // A file is saved from a press, and one that took long to make has outlived it: it takes another.
        const isLate = navigator.userActivation?.isActive === false
        if (!isLate) return void (await bridge.ui.save(file))
        if (asked === JSON.stringify(last)) made = file
        return true
      } finally {
        isBusy = false
        sheet.draw()
      }
    },
  })
  return sheet
}

// ---- as text

// dataOf is a file of the board as a data: address.
async function dataOf(board, path) {
  const answer = await fetch(board.address(path)).catch(() => null)
  if (!answer?.ok) return null
  const blob = await answer.blob()
  return new Promise((resolve, reject) => {
    const reader = Object.assign(new FileReader(), { onload: () => resolve(reader.result), onerror: () => reject(reader.error) })
    reader.readAsDataURL(blob)
  })
}

// asPage is a frame, or the elements picked in one, as a page that stands alone.
export function asPage(studio) {
  const { board } = studio
  const items = tops(studio.items)
  const [frame] = items.length ? [items[0].frame] : studio.frames
  const view = studio.canvas.viewOf(frame.id)
  const mine = items.filter((item) => item.frame === frame)
  return alone(view, items.length ? mine.map(({ key }) => key) : null, { title: items.length === 1 ? nameOf(items[0].page, items[0].node) : calledFrame(frame), data: (path) => dataOf(board, path) })
}

// codeOf is a thing of a page that is on no canvas as a component of a project (written.js): it is drawn for that, out of sight.
export function codeOf({ board, file, key, ...size }, as) {
  const host = document.body.appendChild(document.createElement('div'))
  host.style.cssText = 'position: absolute; top: 0; width: 0; height: 0; overflow: hidden; visibility: hidden'
  const view = new FrameView(host)
  try {
    view.draw(board, file, size)
    return writtenAs(view, [key], as).text
  } finally {
    view.stop()
    host.remove()
  }
}

// copies are the ways to copy what is picked for somewhere else.
export function copies(studio) {
  const { one, items, frames } = studio
  const put = (work) => () => studio.attempt(async () => studio.canvas.oncopy(await work()))
  if (!items.length && frames.length !== 1) return []
  return [
    { title: 'HTML and CSS that stand alone', icon: 'code', run: put(() => asPage(studio)) },
    one && { title: 'CSS', icon: 'braces', run: put(() => cssOf(one.view, one.key)) },
    (one || frames.length === 1) && { title: one && isDrawing(one.node) ? 'SVG' : 'SVG, for a browser', icon: 'shapes', run: put(() => svg(studio, one ? { item: one } : { frame: frames[0] })) },
  ].filter(Boolean)
}

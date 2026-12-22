// files.js: what a person does with the project's drawings as files: brings them in, copies, moves and saves them, has
// them tidied, and puts results among them.
import { svgIn } from '../doc/export.js'
import { folderOf, nameOf } from '../doc/library.js'
import { drawn } from './picture.js'
import { YOU } from './studio.js'
import { tidied } from './tidied.js'
import { bytes, drawings, sizeAt, upper } from './words.js'

export const isDrawing = (file) => /\.svg$/i.test(file.name) || file.type === 'image/svg+xml'
export const isPicture = (file) => /^image\/(png|jpeg|webp|gif|avif|bmp|x-icon|vnd\.microsoft\.icon)$/.test(file.type)

const pathsOf = (entries) => entries.map((entry) => entry.path)
const ended = (text) => (text.endsWith('\n') ? text : `${text}\n`)

// add makes files of texts, {name, text}, in a folder or in one of their own, and shows them there: unless the person goes
// on where they are, or has gone somewhere else before the files were there. Then it says so.
export async function add(studio, files, { folder = studio.folder, title = null, open = false, stay = false } = {}) {
  const { went } = studio
  const { paths } = await studio.act((at) => studio.acts.create(at, folder, files.map((file) => ({ ...file, text: ended(file.text) })), YOU, title))
  const left = went !== studio.went
  if (open && !left) await studio.open(paths[0])
  else if (stay || left) {
    const folders = [...new Set(paths.map(folderOf))]
    studio.say(paths.length === 1 ? `${nameOf(paths[0])} added` : `${upper(drawings(paths.length))} added`, folders.length > 1 ? `In ${folders.length} folders.` : `In ${folders[0] || 'the project’s own folder'}.`)
  } else studio.show(paths)
  return paths
}

// bring takes the drawings among files that a person let go of or pasted.
export async function bring(studio, files, folder) {
  const mine = files.filter(isDrawing)
  if (!mine.length) throw new Error('SVG files go here, and a picture that one is drawn from')
  return add(studio, await Promise.all(mine.map(async (file) => ({ name: file.name, text: await file.text() }))), { folder })
}

// pasted makes a file of the drawing in a text: an SVG, a component that draws one, or an answer with words around it.
export async function pasted(studio, text) {
  const found = svgIn(text)
  if (!found) throw new Error('There is no SVG in what was copied')
  return add(studio, [{ name: 'pasted', text: found }], { title: 'Paste a drawing' })
}

// empty asks for a name and opens a drawing with nothing on it, of the size and the lines that its folder has.
export async function empty(studio) {
  const { folder, library, bridge } = studio
  const shared = library.set(folder)?.shared ?? {}
  const [width, height] = (shared.size?.value ?? '24 × 24').split(' × ')
  const { value } = await bridge.ui.prompt({ title: 'An empty drawing', text: `${width} × ${height}, in ${folder || 'the project’s own folder'}.`, label: 'Its name', placeholder: 'arrow-left', confirm: 'Draw it' })
  if (!value?.trim()) return
  const lines = shared.lines && shared.lines.value !== 'none' ? shared.lines.value : shared.size ? null : 2
  const look = lines ? ` fill="none" stroke="currentColor" stroke-width="${lines}" stroke-linecap="${shared.ends?.value ?? 'round'}" stroke-linejoin="${shared.corners?.value ?? 'round'}"` : ''
  await add(studio, [{ name: value, text: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}"${look}>\n</svg>` }], { folder, open: true })
}

// keep puts results into the project, each into the folder that it was drawn for.
export async function keep(studio, takes, { open = false } = {}) {
  const files = takes.map((take) => ({ name: take.title, text: take.text, folder: take.folder ?? studio.home }))
  const paths = await add(studio, files, { folder: files[0].folder, open, stay: studio.place === 'make' })
  for (const [i, take] of takes.entries()) await studio.takes.set(take.id, { kept: paths[i] })
  studio.draw()
  return paths
}

// openTake opens a result on the canvas: it is a file of the project from then on.
export const openTake = (studio, take) => (studio.fileOf(take) ? studio.open(take.kept) : keep(studio, [take], { open: true }))

export async function drop(studio, takes) {
  await studio.takes.remove(...takes.map((take) => take.id))
  studio.mark([])
}

export async function copyText(studio, entries) {
  const texts = await Promise.all(entries.map((entry) => studio.library.text(entry)))
  await studio.bridge.ui.copy({ text: texts.map((text) => text.trim()).join('\n') })
  studio.say(entries.length === 1 ? 'Copied' : `${upper(drawings(entries.length))} copied`)
}

export const copyFiles = async (studio, entries) => studio.show(await studio.act((at) => studio.acts.copyAll(at, pathsOf(entries), YOU)))
export const moveTo = async (studio, paths, folder) => studio.show(await studio.act((at) => studio.acts.moveTo(at, paths, folder, YOU)))
export const mend = (studio, entries) => studio.act((at) => studio.acts.mend(at, pathsOf(entries), null, YOU))

export async function moveElsewhere(studio, paths) {
  const { value } = await studio.bridge.ui.prompt({ title: 'Move to another folder', label: 'The folder, from the project’s own', value: `${folderOf(paths[0]) || studio.home}/`, confirm: 'Move' })
  const folder = value?.trim().replace(/^\.?\/+|\/+$/g, '')
  if (folder) await moveTo(studio, paths, folder)
}

export async function remove(studio, entries) {
  const paths = new Set(pathsOf(entries))
  // What stood behind it is marked next, so that the keys go on.
  const all = studio.library.entries.map((entry) => entry.path)
  const next = entries.length === 1 ? all.slice(all.indexOf(entries[0].path) + 1).find((path) => !paths.has(path) && folderOf(path) === entries[0].folder) : null
  await studio.act((at) => studio.acts.removeAll(at, [...paths], YOU))
  studio.mark(next ? [next] : [])
}

// tidyAll writes the drawings again without what is in them for nothing, as long as they look the same.
export async function tidyAll(studio, entries) {
  const before = entries.reduce((sum, entry) => sum + entry.size, 0)
  const { changed } = await studio.act((at) => studio.acts.change(at, pathsOf(entries), { title: (changed) => `Tidy ${changed.length === 1 ? nameOf(changed[0]) : drawings(changed.length)}`, by: YOU }, async (draft) => (await tidied(studio.aside, draft.drawing)).drawing))
  const after = entries.reduce((sum, { path }) => sum + (studio.library.entry(path)?.size ?? 0), 0)
  if (!changed.length) studio.say('Tidy already')
  else if (entries.length > 1) studio.say(`${upper(drawings(changed.length))} tidied`, `${bytes(before)} are now ${bytes(after)}, and they look the same.`)
}

// savePicture gives the person a drawing as a PNG, by times its size.
export async function savePicture(studio, drawing, path, by) {
  const canvas = await drawn(drawing, sizeAt(drawing, by))
  const blob = await new Promise((done) => canvas.toBlob(done, 'image/png'))
  await studio.bridge.ui.save({ name: `${nameOf(path)}${by === 1 ? '' : `@${by}x`}.png`, data: await blob.arrayBuffer() })
}

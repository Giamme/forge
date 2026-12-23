// files.js: what a person does with the project's drawings as files: makes, copies, moves and saves them, has them tidied,
// and puts results among them. What comes from outside the project is bring.js.
import { folderOf, nameOf } from '../doc/library.js'
import { drawn } from './picture.js'
import { YOU } from './studio.js'
import { tidied } from './tidied.js'
import { bytes, drawings, sizeAt, upper } from './words.js'

const pathsOf = (entries) => entries.map((entry) => entry.path)
const ended = (text) => (text.endsWith('\n') ? text : `${text}\n`)

// add makes files of texts, {name, text}, in a folder or in one of their own, and shows them there: unless the person goes
// on where they are, or has gone somewhere else before the files were there. Then it says so. With some, those that the
// app does not take stay out, and it says which.
export async function add(studio, files, { folder = studio.folder, title = null, open = false, stay = false, some = false } = {}) {
  const { went } = studio
  const { paths, left: out } = await studio.act((at) => studio.acts.create(at, folder, files.map((file) => ({ ...file, text: ended(file.text) })), YOU, title, { some }))
  const left = went !== studio.went
  if (open && !left) await studio.open(paths[0])
  else if (stay || left) {
    const folders = [...new Set(paths.map(folderOf))]
    studio.say(paths.length === 1 ? `${nameOf(paths[0])} added` : `${upper(drawings(paths.length))} added`, folders.length > 1 ? `In ${folders.length} folders.` : `In ${folders[0] || 'the project’s own folder'}.`)
  } else studio.show(paths)
  if (out.length) studio.say(out.length === 1 ? `${out[0].name} was left out` : `${out.length} files were left out`, `${out.slice(0, 3).map(({ error }) => error.message).join('. ')}.`, 'amber')
  return paths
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
  // The open drawing says already what its file, or the library, may not yet.
  const { doc, library } = studio
  const texts = await Promise.all(entries.map((entry) => (doc?.path === entry.path ? doc.text : library.text(entry))))
  await studio.bridge.ui.copy({ text: texts.map((text) => text.trim()).join('\n') })
  studio.say(entries.length === 1 ? 'Copied' : `${upper(drawings(entries.length))} copied`)
}

export const copyFiles = async (studio, entries) => studio.show(await studio.act((at) => studio.acts.copyAll(at, pathsOf(entries), YOU)))

// copyFor makes one of a drawing that is seen on the other ground, light or dark, beside it. In the editor it shows next.
export async function copyFor(studio, entry, ground) {
  const editing = studio.place === 'edit'
  const paths = await studio.act((at) => studio.acts.copyAll(at, [entry.path], YOU, { ground }))
  if (editing) await studio.open(paths[0])
  else studio.show(paths)
}

export async function moveTo(studio, paths, folder) {
  const there = await studio.act((at) => studio.acts.moveTo(at, paths, folder, YOU))
  // A page for one drawing goes along with that.
  if (studio.tab) studio.say(`Moved to ${folder || 'the project’s own folder'}`)
  else studio.show(there)
}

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
  if (!studio.tab) studio.mark(next ? [next] : [])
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

// menu.js: what the menus offer: in the gallery for drawings, results, pictures, a folder, and the wall itself; on the
// canvas for what is picked; and the ways to have a drawing as something else.
import { CODES } from '../doc/export.js'
import { folderOf, other } from '../doc/library.js'
import { isLocked } from '../doc/lock.js'
import { iconOf, nameOf } from '../doc/names.js'
import { entry } from './bar.js'
import { allLocked, command, paste } from './commands.js'
import { copyFiles, copyFor, copyText, drop, keep, mend, moveElsewhere, moveTo, openTake, remove, savePicture, tidyAll } from './files.js'
import { WAYS } from './gallery.js'
import { openAlone } from './tab.js'
import { sizeAt, sizeWords, upper } from './words.js'

const run = (studio, work) => () => studio.attempt(() => work())

// waysMenu are the ways to a new drawing. What the clipboard holds comes with the app's own Paste.
export const waysMenu = (studio, make) =>
  Object.entries(WAYS).map(([id, { title, icon, paste }]) => ({ ...(paste ? { paste } : { title, icon }), disabled: studio.readOnly, run: (text) => make(id, paste && text) }))

// toBoard puts files of the project on a board, while the app has an extension for them.
const DESIGN = { extension: 'design', panel: 'design' }
const toBoard = (studio, paths) => (studio.design ? [{ title: `Put ${paths.length === 1 ? 'it' : 'them'} on a board in ${studio.design.title}`, icon: studio.design.icon, run: run(studio, () => studio.bridge.ui.open({ ...DESIGN, context: { put: paths } })) }] : [])

// findDesign learns whether it has.
export const findDesign = (studio) =>
  studio.bridge.ui.openers(DESIGN).then(
    ({ openers }) => (studio.design = openers[0] ?? null),
    () => (studio.design = null),
  )

// drawingsMenu is for drawings in the gallery; with open for the one that is on the canvas, where the gallery's keys do
// something else.
export function drawingsMenu(studio, entries, { rename, ask, open = false }) {
  const { readOnly, tab } = studio
  const one = entries.length === 1 ? entries[0] : null
  const paths = entries.map((entry) => entry.path)
  const better = one && studio.library.known(one)?.better
  const lost = better && other(better)
  const wall = (keys) => (open ? undefined : keys)
  const ways = [
    ...(one && !open ? [{ title: readOnly ? 'Open' : 'Edit', icon: 'square-pen', keys: 'Enter', run: run(studio, () => studio.open(one.path)) }] : []),
    ...(one && !tab?.is(one.path) ? [{ title: 'Open in a new tab', icon: 'panel-top', keys: wall('Ctrl Enter'), run: run(studio, () => openAlone(studio, one.path)) }] : []),
  ]
  return [
    ...(ways.length ? [...ways, null] : []),
    { title: one ? 'Copy the SVG' : 'Copy them as SVG', icon: 'copy', keys: wall('Ctrl C'), run: run(studio, () => copyText(studio, entries)) },
    { title: one ? 'Copy where it is' : 'Copy where they are', icon: 'link', run: run(studio, () => studio.bridge.ui.copy({ text: paths.join('\n') })) },
    null,
    { title: one ? 'Make a copy' : 'Make copies', icon: 'copy-plus', keys: wall('Ctrl D'), disabled: readOnly, run: run(studio, () => copyFiles(studio, entries)) },
    ...(lost ? [{ title: `Make one for a ${lost} ground`, icon: lost === 'dark' ? 'moon' : 'sun', disabled: readOnly, run: run(studio, () => copyFor(studio, one, lost)) }] : []),
    ...(one ? [{ title: 'Rename', icon: 'pencil', keys: 'F2', disabled: readOnly, run: rename }] : []),
    { title: 'Move to', icon: 'folder-input', disabled: readOnly, items: foldersFor(studio, paths) },
    null,
    { title: 'Tidy up', icon: 'wand-sparkles', disabled: readOnly, run: run(studio, () => tidyAll(studio, entries)) },
    { title: 'Mend what is wrong', icon: 'wrench', disabled: readOnly, run: run(studio, () => mend(studio, entries)) },
    ...(one ? [{ title: 'Make an app’s icons', icon: 'app-window', run: () => studio.make('pack', { path: one.path }) }] : []),
    ...toBoard(studio, paths),
    { title: `Ask your AI to change ${one ? 'it' : 'them'}`, icon: 'sparkles', disabled: readOnly, run: ask },
    null,
    { title: 'Delete', icon: 'trash', keys: wall('Del'), danger: true, disabled: readOnly, run: run(studio, () => remove(studio, entries)) },
  ]
}

const foldersFor = (studio, paths) => [
  ...studio.library.folders.slice(0, 24).map(({ path }) => ({ title: path || 'The project’s own folder', icon: 'folder', disabled: paths.every((one) => folderOf(one) === path), run: run(studio, () => moveTo(studio, paths, path)) })),
  null,
  { title: 'Another folder', icon: 'folder-plus', run: run(studio, () => moveElsewhere(studio, paths)) },
]

export function wallMenu(studio, { make, markAll }) {
  const { undo, redo } = studio.canBack
  return [
    ...waysMenu(studio, make),
    null,
    { title: 'Undo', icon: 'undo', keys: 'Ctrl Z', disabled: !undo || studio.readOnly, run: run(studio, () => studio.back()) },
    { title: 'Redo', icon: 'redo', keys: 'Ctrl Shift Z', disabled: !redo || studio.readOnly, run: run(studio, () => studio.back(false)) },
    { title: 'Mark all', icon: 'square-check', keys: 'Ctrl A', run: markAll },
    entry(studio, 'follow'),
  ]
}

// homeMenu is where new drawings go.
export function homeMenu(studio) {
  const { library, home, readOnly } = studio
  const to = (folder) => run(studio, async () => (await library.choose(folder), studio.draw()))
  const paths = [...new Set([home, ...library.folders.map((one) => one.path)])].slice(0, 24)
  const another = async () => {
    const { value } = await studio.bridge.ui.prompt({ title: 'New drawings go to', label: 'The folder, from the project’s own', value: home, confirm: 'Take it' })
    if (value !== null) await to(value.trim().replace(/^\.?\/+|\/+$/g, ''))()
  }
  return [
    ...paths.map((path) => ({ title: path || 'The project’s own folder', checked: path === home, disabled: readOnly, run: to(path) })),
    null,
    { title: 'Another folder', icon: 'folder-plus', disabled: readOnly, run: run(studio, another) },
    { title: 'Where most of them are', checked: library.chosen === null, disabled: readOnly, run: to(null) },
  ]
}

export const folderMenu = (studio, folder) => [
  { title: 'New drawings go here', icon: 'folder-plus', checked: studio.home === folder, disabled: studio.readOnly, run: run(studio, async () => (await studio.library.choose(studio.library.chosen === folder ? null : folder), studio.draw())) },
  null,
  { title: 'Copy where it is', icon: 'link', run: run(studio, () => studio.bridge.ui.copy({ text: folder || '.' })) },
  { title: 'Mark its drawings', icon: 'square-check', run: () => studio.show(studio.library.entries.filter((entry) => entry.folder === folder).map((entry) => entry.path)) },
]

export const takesMenu = (studio, takes, { work }) => [
  { title: 'Work on it', icon: 'sliders-horizontal', disabled: takes.length > 1, run: () => work(takes[0]) },
  { title: 'Add to the project', icon: 'folder-input', disabled: studio.readOnly || takes.every(studio.fileOf), run: run(studio, () => keep(studio, takes.filter((take) => !studio.fileOf(take)))) },
  { title: 'Edit it', icon: 'square-pen', disabled: studio.readOnly || takes.length > 1, run: run(studio, () => openTake(studio, takes[0])) },
  { title: 'Copy the SVG', icon: 'copy', keys: 'Ctrl C', run: run(studio, () => studio.bridge.ui.copy({ text: takes.map((take) => take.text.trim()).join('\n') })) },
  null,
  { title: 'Throw away', icon: 'trash', keys: 'Del', danger: true, disabled: studio.readOnly, run: run(studio, () => drop(studio, takes)) },
]

export const pictureMenu = (studio, entry, { trace }) => [
  { title: 'Draw it as an SVG', icon: 'pen-tool', keys: 'Enter', run: () => trace(entry) },
  ...toBoard(studio, [entry.path]),
  { title: 'Copy where it is', icon: 'link', run: run(studio, () => studio.bridge.ui.copy({ text: entry.path })) },
]

// lies lists what is under the pointer, the one in front first, each to pick: also what is locked, or lies under others.
function lies(studio, at) {
  if (!(at instanceof Event)) return []
  const { drawing } = studio.doc
  const nodes = studio.canvas.hits(at).slice(0, 12).map((key) => drawing.get(key))
  if (nodes.length < 2 && !nodes.some(isLocked)) return []
  return [{ title: 'What lies here', icon: 'layers', items: nodes.map((node) => ({ title: nameOf(node), icon: isLocked(node) ? 'lock' : iconOf(node), checked: studio.picked.includes(node.key), run: () => studio.pick([node.key]) })) }]
}

// canvasMenu is for what is picked in the open drawing, or for the drawing itself. at is where it opens.
export function canvasMenu(studio, { ask, rename, at = null }) {
  const some = studio.nodes.length > 0
  const here = lies(studio, at)
  const there = (ids) => ids.filter((id) => command(id).when(studio)).map((id) => entry(studio, id))
  const sub = (title, icon, ids) => {
    const items = there(ids)
    return items.length ? [{ title, icon, items }] : []
  }
  const paper = { paste: true, disabled: studio.readOnly, run: (text) => studio.attempt(() => paste(studio, text)) }
  if (!some) return [paper, entry(studio, 'copy'), entry(studio, 'all'), ...here, null, ...['zoom-fit', 'grid', 'keylines', 'snaps', 'checker', 'ground'].map((id) => entry(studio, id)), null, entry(studio, 'code'), { title: 'Ask your AI to change it', icon: 'sparkles', disabled: studio.readOnly, run: ask }, entry(studio, 'follow'), entry(studio, 'help')]
  return [
    entry(studio, 'copy'), entry(studio, 'cut'), paper, entry(studio, 'duplicate'),
    null,
    ...here,
    ...there(['points', 'words', 'group', 'ungroup', 'original', 'copies', 'detach']),
    ...sub('Join', 'squares-unite', ['union', 'subtract', 'intersect', 'exclude']),
    ...sub('Its path', 'spline', ['path', 'simplify', 'apart']),
    null,
    ...sub('Order', 'bring-to-front', ['front', 'forward', 'back', 'bottom']),
    ...sub('Align', 'align-start-vertical', ['left', 'center', 'right', 'top', 'middle', 'low', 'spread-x', 'spread-y']),
    ...sub('Turn and flip', 'rotate-cw', ['turn-right', 'flip-x', 'flip-y']),
    ...sub('Its style', 'paintbrush', ['wear', 'dress']),
    null,
    ...(studio.nodes.length === 1 ? [{ title: 'Rename', icon: 'pencil', keys: 'F2', disabled: studio.readOnly, run: rename }] : []),
    { ...entry(studio, 'lock'), ...(allLocked(studio.nodes) ? { title: 'Unlock', icon: 'lock-open' } : { title: 'Lock' }) },
    entry(studio, 'hide'),
    entry(studio, 'code'),
    { title: `Ask your AI to change ${studio.nodes.length === 1 ? 'it' : 'them'}`, icon: 'sparkles', disabled: studio.readOnly, run: ask },
    null,
    entry(studio, 'delete'),
  ]
}

// exportMenu is a drawing as code to copy, and as pictures to save.
export const exportMenu = (studio, drawing, path) => [
  ...CODES.map((code) => ({
    title: `Copy as ${code.title}`,
    icon: code.id === 'svg' ? 'shapes' : 'code',
    run: run(studio, async () => {
      await studio.bridge.ui.copy({ text: code.write(drawing, path) })
      const left = code.left?.(drawing) ?? []
      if (left.length) studio.say(`Copied as ${code.title}`, `Without its ${left.join(', ')}, which cannot be said there.`, 'amber')
      else studio.say(`Copied as ${code.title}`, `${upper(code.about)}.`)
    }),
  })),
  null,
  ...[1, 2, 4].map((by) => ({ title: `Save as a PNG, ${sizeWords(sizeAt(drawing, by))}`, icon: 'file-image', run: run(studio, () => savePicture(studio, drawing, path, by)) })),
  { title: 'Make an app’s icons', icon: 'app-window', run: () => studio.make('pack', { drawing, path }) },
]

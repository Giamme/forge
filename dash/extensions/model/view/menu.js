// menu.js: what the menus offer: in the view for what is picked or for the view itself, on the wall for models and
// files, and the ways to have a model as something else.
import { MOTIONS } from '../anim/motions.js'
import { highsIn } from '../doc/pair.js'
import { walk } from '../doc/scene.js'
import { VIEWS } from './eye.js'
import { command, lined, moveBy, spread } from './commands.js'
import * as files from './files.js'
import { openFilming } from './filming.js'
import { openHanding } from './handing.js'
import { game } from './pairing.js'
import { openShowing } from './showing.js'
import { openAlone } from './tab.js'
import { viewFile } from './viewed.js'
import { WAY_COMMANDS } from './way-commands.js'
import { WAYS } from './ways.js'

// The app draws its menus with its own icons: the page's own ones have one there that means about the same.
const THEIRS = { 'to-ground': 'chevrons-down', pivot: 'crosshair', 'axis-3d': 'move', 'move-3d': 'move', 'scale-3d': 'scaling', 'skip-back': 'chevrons-left', record: 'circle-dot', repeat: 'refresh-cw', swing: 'move-horizontal', once: 'chevron-right', turntable: 'rotate-cw' }
// What only this page draws, the app's menus have not.
export const signFor = (name) => (/^(way|brush|op|tool|map|flow|lay)-|^mirrored$/.test(name) ? undefined : icon(name))
const icon = (name) => (name?.startsWith('shape-') ? 'box' : (THEIRS[name] ?? name))

const run = (studio, work) => () => studio.attempt(() => work())

// pasteHere is the app's own Paste, which gives the text of the clipboard.
const pasteHere = (studio, paste) => ({ paste: true, disabled: studio.readOnly, run: (text) => studio.attempt(() => paste(text)) })

// entry is a command as a line of a menu.
export function entry(studio, id, title) {
  const one = command(id)
  return { title: title ?? one.title, icon: icon(one.icon), keys: one.shown ?? one.keys?.replace('Delete', 'Del'), checked: one.check?.(studio), danger: one.danger, disabled: !one.when(studio), run: run(studio, () => one.run(studio)) }
}
const there = (studio, ids) => ids.filter((id) => command(id).when(studio)).map((id) => entry(studio, id))
// tidy leaves out the lines that part nothing.
const tidy = (items) => items.filter((one, i) => one || (items.slice(0, i).some(Boolean) && items[i + 1]))
const under = (title, sign, items) => (items.filter(Boolean).length ? [{ title, icon: sign, items }] : [])

// motionsMenu are the ready movements.
export const motionsMenu = (studio) => Object.entries(MOTIONS).map(([kind, { label }]) => ({ title: label, disabled: studio.readOnly || !studio.tops.length, run: run(studio, () => moveBy(studio, kind)) }))

const LINES = [['x', ['To the left', 'Middle, across', 'To the right']], ['y', ['By their feet', 'Middle, in height', 'By their tops']], ['z', ['To the back', 'Middle, in depth', 'To the front']]] // prettier-ignore
export const linesMenu = (studio) => [
  ...LINES.flatMap(([, titles], axis) => [...(axis ? [null] : []), ...titles.map((title, i) => ({ title, run: run(studio, () => lined(studio, axis, i - 1)) }))]),
  ...(studio.tops.length > 2 ? [null, ...['Space evenly across', 'Space evenly in height', 'Space evenly in depth'].map((title, axis) => ({ title, run: run(studio, () => spread(studio, axis)) }))] : []),
]

export const modesMenu = (studio, modes) => Object.entries(modes).map(([id, { label }]) => ({ title: label, checked: studio.mode === id, run: () => ((studio.mode = id), studio.stage.update(), studio.draw()) }))

// mapsMenu is which map of a texture shows alone, on the body and laid flat.
export const mapsMenu = (studio, singles) => {
  const line = (map, title) => ({ title, checked: (studio.map ?? null) === map, run: () => studio.showMap(map) })
  const all = Object.entries(singles).map(([map, { label }]) => line(map, label))
  // The last two are of the body, and in no picture of a texture.
  return [line(null, 'All maps'), null, ...all.slice(0, -2), null, ...all.slice(-2)]
}

export const waysMenu = (studio) => Object.entries(WAYS).map(([way, { title, icon: sign, keys }]) => ({ title, icon: signFor(sign), keys, checked: studio.ways.way === way, disabled: way !== 'objects' && !!studio.ways.why(), run: run(studio, () => studio.ways.go(way)) }))

export function viewsMenu(studio) {
  const { stage } = studio
  const cameras = [...(stage.world?.nodes.keys() ?? [])].filter((name) => stage.world.objectOf(name).camera)
  return [
    entry(studio, 'fit'),
    entry(studio, 'fit-picked'),
    null,
    ...Object.entries(VIEWS).map(([name, { label }]) => ({ title: label, keys: command(`view-${name}`)?.keys, run: () => stage.view(name) })),
    ...(cameras.length ? [null, ...cameras.slice(0, 12).map((name) => ({ title: `Through ${name}`, icon: 'video', checked: stage.through === name, run: () => stage.lookThrough(stage.through === name ? null : name) }))] : []),
    null,
    entry(studio, 'flat'),
    entry(studio, 'grid'),
    entry(studio, 'follow'),
    ...(studio.objects.length ? [] : ((own) => (own.length ? [null, ...own] : []))(there(studio, ['see-light', 'see-high', 'see-both']))),
  ]
}

// pairMenu is about high-poly bodies and their light versions.
const pairMenu = (studio) => tidy([...there(studio, ['light', 'edge-flow', 'flow-other', 'lay-light', 'bake-again']), null, ...there(studio, ['see-light', 'see-high', 'see-both']), null, ...there(studio, ['high'])])

// objectMenu is for what is picked.
export function objectMenu(studio, { ask, rename, paste }) {
  if (studio.ways?.on) return wayMenu(studio, { ask })
  if (!studio.objects.length) return viewMenu(studio, { ask, paste })
  const one = studio.objects.length === 1
  return tidy([
    entry(studio, 'copy'), entry(studio, 'cut'), pasteHere(studio, paste), entry(studio, 'duplicate'), // prettier-ignore
    null,
    ...there(studio, ['group', 'ungroup']),
    ...under('One body of them', 'squares-unite', there(studio, ['union', 'subtract', 'intersect', 'hull', 'apart'])),
    ...there(studio, ['unpack', 'separate']),
    ...under('For a game', 'feather', pairMenu(studio)),
    ...(studio.readOnly ? [] : [...under('Line up', 'ruler', linesMenu(studio)), ...under('Have it move', 'play', motionsMenu(studio))]),
    ...there(studio, ['set', 'set-many', 'ground', 'pivot', 'pivot-foot']),
    null,
    entry(studio, 'fit-picked', `Fill the view with ${one ? 'it' : 'them'}`),
    ...there(studio, ['alike']),
    ...(one ? [{ title: 'Rename', icon: 'pencil', keys: 'F2', disabled: studio.readOnly, run: rename }] : []),
    entry(studio, 'hide'),
    entry(studio, 'lock'),
    { title: `Ask your AI to change ${one ? 'it' : 'them'}`, icon: 'sparkles', disabled: studio.readOnly, run: ask },
    null,
    entry(studio, 'delete'),
  ])
}

// wayMenu is for the body that is worked on in another way than as an object.
function wayMenu(studio, { ask }) {
  const own = WAY_COMMANDS.filter((one) => one.icon && one.id !== 'way-objects' && one.when(studio))
  return tidy([
    ...own.map((one) => ({ title: one.title, icon: signFor(one.icon), keys: one.keys, checked: one.check?.(studio), danger: one.danger, run: run(studio, () => one.run(studio)) })),
    null,
    ...waysMenu(studio),
    null,
    ...under('The view', 'scan-eye', viewsMenu(studio)),
    { title: 'Ask your AI to change it', icon: 'sparkles', disabled: studio.readOnly, run: ask },
    { title: 'The keys', icon: 'keyboard', keys: '?', run: () => studio.openHelp() },
  ])
}

function viewMenu(studio, { ask, paste }) {
  return [
    pasteHere(studio, paste),
    { title: 'Add', icon: 'plus', keys: 'Shift A', disabled: studio.readOnly, run: () => studio.openAdd() },
    entry(studio, 'all'),
    entry(studio, 'box'),
    null,
    ...viewsMenu(studio),
    null,
    { title: 'Ask your AI to change it', icon: 'sparkles', disabled: studio.readOnly, run: ask },
    { title: 'The keys', icon: 'keyboard', keys: '?', run: () => studio.openHelp() },
  ]
}

// blind says that there is no view to take a picture of, bodied that the model has something to be seen in one.
const blind = ({ stage }) => !!stage.problem
function bodied(scene) {
  let bodies = 0
  walk(scene, (object) => (object.hidden ? false : void (object.shape && bodies++)))
  return bodies > 0
}

// exportMenu is the open model as something else.
export const exportMenu = (studio) => [
  { title: 'Into the project, as .glb', icon: 'package', keys: 'Ctrl E', disabled: studio.readOnly, run: run(studio, () => files.exportInto(studio)) },
  { title: 'Into another folder of it…', icon: 'folder-input', disabled: studio.readOnly, run: run(studio, () => files.exportTo(studio)) },
  { title: 'Textures for Unity, Unreal, Godot or the web…', icon: 'layers', disabled: studio.readOnly || !bodied(game(studio.scene).scene), run: () => openHanding(studio) },
  { title: 'Download .glb', icon: 'download', run: run(studio, () => files.save(studio, 'glb')) },
  ...(highsIn(studio.scene).size ? [{ title: 'Download .glb with the high-poly bodies', icon: 'download', run: run(studio, () => files.save(studio, 'glb', { high: true })) }] : []),
  { title: 'Download .stl, to print', icon: 'download', run: run(studio, () => files.save(studio, 'stl')) },
  null,
  { title: 'Picture of the view', icon: 'file-image', disabled: blind(studio), run: run(studio, () => files.savePicture(studio)) },
  { title: 'Picture, see-through behind', icon: 'file-image', disabled: blind(studio), run: run(studio, () => files.savePicture(studio, { clear: true })) },
  { title: 'Sheet of several views…', icon: 'layout-grid', disabled: blind(studio) || !bodied(studio.scene), run: () => openShowing(studio) },
  { title: 'Picture that moves', icon: 'film', disabled: blind(studio) || !bodied(studio.scene), run: () => openFilming(studio) },
  null,
  { title: 'Copy it as JSON', icon: 'code', run: run(studio, () => studio.bridge.ui.copy({ text: studio.doc.text })) },
]

// inTab offers a model or a file a tab of its own, unless this is it.
const inTab = (studio, { path }, keys) => (studio.tab?.is(path) ? [] : [{ title: 'Open in a new tab', icon: 'panel-top', keys, run: run(studio, () => openAlone(studio, path)) }])

// modelMenu is for models on the wall, or with open for the one that is: there the keys of the wall are for what is picked.
export function modelMenu(studio, models, { rename, ask, open = false }) {
  const one = models.length === 1 ? models[0] : null
  const { readOnly } = studio
  const wall = (keys) => (open ? undefined : keys)
  return tidy([
    ...(one && !open ? [{ title: readOnly ? 'Look at it' : 'Open', icon: 'box', keys: 'Enter', run: run(studio, () => studio.open(one.path)) }] : []),
    ...(one ? inTab(studio, one, wall('Ctrl Enter')) : []),
    null,
    { title: one ? 'Make a copy' : 'Make copies', icon: 'copy-plus', keys: wall('Ctrl D'), disabled: readOnly, run: run(studio, () => files.copyModels(studio, models)) },
    ...(one ? [{ title: 'Rename', icon: 'pencil', keys: 'F2', disabled: readOnly, run: rename }] : []),
    { title: 'Copy where it is', icon: 'link', run: run(studio, () => studio.bridge.ui.copy({ text: models.map((model) => model.path).join('\n') })) },
    { title: `Ask your AI to change ${one ? 'it' : 'them'}`, icon: 'sparkles', disabled: readOnly, run: ask },
    null,
    { title: 'Delete', icon: 'trash', keys: wall('Del'), danger: true, disabled: readOnly, run: run(studio, () => files.removeModels(studio, models)) },
  ])
}

export const fileMenu = (studio, file) => [
  { title: 'Look at it', icon: 'eye', keys: 'Enter', run: run(studio, () => viewFile(studio, file.path)) },
  ...inTab(studio, file, 'Ctrl Enter'),
  { title: 'Make a model of it', icon: 'box', disabled: studio.readOnly, run: run(studio, () => files.modelOf(studio, file.path)) },
  { title: 'Copy where it is', icon: 'link', run: run(studio, () => studio.bridge.ui.copy({ text: file.path })) },
]

export const wallMenu = (studio, { fresh, markAll }) => {
  const { undo, redo } = studio.canBack
  return [
    { title: 'An empty model', icon: 'plus', disabled: studio.readOnly, run: () => fresh('empty') },
    { title: 'Undo', icon: 'undo', keys: 'Ctrl Z', disabled: !undo || studio.readOnly, run: run(studio, () => studio.back()) },
    { title: 'Redo', icon: 'redo', keys: 'Ctrl Shift Z', disabled: !redo || studio.readOnly, run: run(studio, () => studio.back(false)) },
    { title: 'Mark all', icon: 'square-check', keys: 'Ctrl A', disabled: !studio.library.models.length, run: markAll },
    entry(studio, 'follow'),
  ]
}

// menu.js: what the right button offers for a part, a road, or the ground of the map. The app draws the menu.
import { refOf, titleOf } from '../map/names.js'
import { fileOf } from '../map/things.js'
import { command } from './commands.js'
import { together } from './group.js'

export const entryOf = (studio, id, more) => {
  const { title, icon, keys, when, on, run } = command(id)
  return { title, icon, keys, disabled: !when(studio), ...(on && { checked: !!on(studio) }), run: () => studio.attempt(() => run(studio)), ...more }
}

// menuOf answers the entries for what is under the pointer: {part, roads}, as the map says it.
export function menuOf(studio, { part = null, roads = [] }) {
  const { atlas, readOnly, picked } = studio
  const run = (work) => () => studio.attempt(work)
  if (roads.length) {
    const [{ from, to }] = roads
    const names = [titleOf(atlas, from), titleOf(atlas, to)]
    return [
      ...roads.slice(0, 8).map((road) => ({ title: `${titleOf(atlas, road.from)} → ${titleOf(atlas, road.to)}`, icon: 'arrow-right', run: () => studio.pickRoad(road.from, road.to) })),
      null,
      ![from, to].some((id) => atlas.get(id).kind === 'thing' || atlas.get(id).group) && { title: `Never let ${names[0]} use ${names[1]}`, icon: 'ban', disabled: readOnly || roads.length > 1, run: run(() => studio.forbid(from, to)) },
      { title: 'Ask why it is there', icon: 'sparkles', disabled: readOnly || roads.length > 1, run: () => studio.talk(`Why does ${refOf(atlas, from)} need ${refOf(atlas, to)}? Could it do without?`) },
    ]
  }
  if (part === null) {
    return [
      entryOf(studio, 'whole'),
      entryOf(studio, 'find'),
      null,
      entryOf(studio, 'layers'),
      entryOf(studio, 'tests'),
      entryOf(studio, 'packages'),
      entryOf(studio, 'minimap'),
      null,
      entryOf(studio, 'compare'),
      entryOf(studio, 'rescan'),
      null,
      ...saves(studio),
    ]
  }
  if (!picked.includes(part)) studio.pick([part])
  const one = atlas.get(part)
  const several = studio.picked.length > 1
  const name = titleOf(atlas, part)
  const { layers } = studio.book
  const thing = one.kind === 'thing'
  const inner = one.parts.length || one.kind === 'file'
  // What stands together only on the map has no name, layer or place of its own.
  const own = !one.outside && !studio.picked.some((id) => atlas.get(id).group)
  return [
    !several && inner && { title: 'Look inside', icon: 'maximize', keys: 'Enter', run: run(() => studio.go(part)) },
    !several && (thing || one.kind === 'file') && entryOf(studio, 'read'),
    studio.opened.includes(fileOf(part)) && entryOf(studio, 'fold', { title: several ? 'Close their files' : 'Close the file' }),
    entryOf(studio, 'out'),
    null,
    !several && own && !thing && { title: 'Name it', icon: 'pencil', disabled: readOnly, run: () => studio.nameIt() },
    one.kind === 'folder' && own && layers.length > 0 && { title: several ? 'Put them in the layer' : 'Put it in the layer', icon: 'layers', disabled: readOnly, items: layers.map((layer) => ({ title: layer.title, checked: studio.atlas.said(part).layer === layer.id, run: run(() => studio.say('Put a part in a layer', studio.picked.map((id) => [['parts', studio.atlas.keyOf(id), 'layer'], layer.id]))) })) },
    !thing && own && entryOf(studio, 'hide'),
    null,
    { title: several ? 'Ask about them' : `Ask about ${name}`, icon: 'sparkles', disabled: readOnly, run: () => studio.talk(several ? `How do ${studio.picked.map((id) => refOf(atlas, id)).join(' and ')} work together?` : one.group ? together(atlas, part) : `Explain ${refOf(atlas, part)} to me: what it does, what it leans on, and what to know before changing it.`) },
    { title: several ? 'Start a run on them' : 'Start a run on it', icon: 'rocket', disabled: readOnly, run: run(() => studio.startRun()) },
    null,
    entryOf(studio, 'copy'),
  ]
}

export const saves = (studio) => ['save-png', 'save-svg', 'save-mermaid', 'save-text'].map((id) => entryOf(studio, id))

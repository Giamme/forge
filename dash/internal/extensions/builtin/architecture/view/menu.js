// menu.js: what the right button offers for a part, a road, or the ground of the map. The app draws the menu.
import { titleOf } from '../map/names.js'
import { command } from './commands.js'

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
      { title: `Never let ${names[0]} use ${names[1]}`, icon: 'ban', disabled: readOnly || roads.length > 1, run: run(() => studio.forbid(from, to)) },
      { title: 'Ask why it is there', icon: 'sparkles', disabled: readOnly || roads.length > 1, run: () => studio.talk(`Why does \`${from}\` need \`${to}\`? Could it do without?`) },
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
  return [
    !several && one.kind === 'folder' && { title: 'Look inside', icon: 'maximize', keys: 'Enter', run: () => studio.go(part) },
    !several && one.kind === 'file' && { title: 'Read it', icon: 'file-code', keys: 'Enter', run: run(() => studio.peek({ path: part })) },
    entryOf(studio, 'out'),
    null,
    !several && !one.outside && { title: 'Name it', icon: 'pencil', disabled: readOnly, run: () => studio.nameIt() },
    one.kind === 'folder' && !one.outside && layers.length > 0 && { title: several ? 'Put them in the layer' : 'Put it in the layer', icon: 'layers', disabled: readOnly, items: layers.map((layer) => ({ title: layer.title, checked: studio.atlas.said(part).layer === layer.id, run: run(() => studio.say('Put a part in a layer', studio.picked.map((id) => [['parts', studio.atlas.keyOf(id), 'layer'], layer.id]))) })) },
    entryOf(studio, 'hide'),
    null,
    { title: several ? 'Ask about them' : `Ask about ${name}`, icon: 'sparkles', disabled: readOnly, run: () => studio.talk(several ? `How do ${studio.picked.map((id) => `\`${id}\``).join(' and ')} work together?` : `Explain \`${part}\` to me: what it does, what it leans on, and what to know before changing it.`) },
    { title: several ? 'Start a run on them' : 'Start a run on it', icon: 'rocket', disabled: readOnly, run: run(() => studio.startRun()) },
    null,
    entryOf(studio, 'copy'),
  ]
}

export const saves = (studio) => ['save-png', 'save-svg', 'save-mermaid', 'save-text'].map((id) => entryOf(studio, id))

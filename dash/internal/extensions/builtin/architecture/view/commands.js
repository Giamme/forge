// commands.js: what one can do on the page, by a key, a menu, the palette or a control: each once, with its words,
// its keys and when it is there.
import { fileOf } from '../map/things.js'
import { steady } from '../~kit/controls.js'
import { toExplain } from './goal.js'

const compared = (studio) => !!studio.compare && !studio.film.on
const shown = (studio) => !!studio.atlas
const solid = (studio) => shown(studio) && studio.view.solid
const one = (studio) => studio.picked.length === 1 && studio.picked[0] !== ''
const written = (studio) => shown(studio) && !studio.readOnly
// over is what the picked part stands in on the map, or the folder one is in.
const over = ({ scene, map, picked }) => {
  const [at] = scene.atlas.standing(picked.length === 1 && picked[0] !== '' ? picked[0] : map.here)
  return at ? scene.atlas.get(at).over : null
}

const SHOWS = ['before', 'both', 'after']

// step goes to the change or finding after the one that is open, or before it; in an open flow to its next step.
function step(studio, by) {
  if (studio.openFlow) return studio.play({ by })
  if (studio.talks.on) return studio.talks.step(by)
  if (studio.film.on) return studio.film.step(by)
  const list = studio.compare ? studio.compare.changes : studio.findings
  if (!list.length) return undefined
  const open = list.findIndex((item) => item.id === (studio.compare ? studio.change : studio.finding))
  const next = list[open < 0 ? (by > 0 ? 0 : list.length - 1) : (open + by + list.length) % list.length]
  studio.tab(studio.compare ? 'changes' : 'health')
  if (studio.compare) studio.pickChange(next.id)
  else studio.pickFinding(next.id)
  return undefined
}

export const COMMANDS = [
  { id: 'find', title: 'Find a part or a name', icon: 'search', keys: '/', group: 'The map', when: shown, run: (studio) => studio.seek() },
  { id: 'whole', title: 'See the whole project', icon: 'maximize', keys: '0', group: 'The map', when: shown, run: (studio) => studio.whole() },
  { id: 'near', title: 'Go to what is picked', icon: 'focus', keys: 'F', group: 'The map', when: (studio) => shown(studio) && (studio.picked.length > 0 || !!studio.road), run: (studio) => (studio.road ? studio.map.fit([studio.road.from, studio.road.to]) : studio.picked.length === 1 ? studio.go(studio.picked[0]) : studio.map.fit(studio.picked)) },
  { id: 'out', title: 'Go out one level', icon: 'corner-up-left', keys: 'Backspace', group: 'The map', when: (studio) => shown(studio) && over(studio) !== null, run: (studio) => {
    const to = over(studio)
    if (studio.picked.length) studio.pick(to === '' ? [] : [to])
    studio.map.fit(to === '' ? '' : (studio.scene.atlas.get(to).over ?? ''))
  } },
  { id: 'zoom-in', title: 'Zoom in', icon: 'zoom-in', keys: '+', group: 'The map', when: shown, run: (studio) => studio.map.zoomIn() },
  { id: 'zoom-out', title: 'Zoom out', icon: 'zoom-out', keys: '-', group: 'The map', when: shown, run: (studio) => studio.map.zoomOut() },
  { id: 'solid', title: 'See it in 3D', icon: 'box', keys: 'D', group: 'The map', when: shown, on: (studio) => studio.view.solid, run: (studio) => studio.set({ solid: !studio.view.solid }) },
  { id: 'spin', title: 'Have it turn by itself', icon: 'rotate-3d', keys: 'Shift D', group: 'The map', when: solid, on: (studio) => !!studio.map.spinning, run: (studio) => {
    studio.map.spin()
    studio.draw()
  } },
  { id: 'layers', title: 'Stand the parts in their layers', icon: 'layers', keys: 'L', group: 'The map', when: shown, on: (studio) => studio.view.layers, run: (studio) => studio.byLayer() },
  { id: 'tests', title: 'Show the tests', icon: 'flask-conical', keys: 'T', group: 'The map', when: shown, on: (studio) => studio.view.tests, run: (studio) => studio.set({ tests: !studio.view.tests }) },
  { id: 'packages', title: 'Show the packages it imports', icon: 'package', keys: 'P', group: 'The map', when: shown, on: (studio) => studio.view.packages, run: (studio) => studio.set({ packages: !studio.view.packages }) },
  { id: 'groups', title: 'Group the parts of crowded folders', icon: 'group', keys: 'J', group: 'The map', when: shown, on: (studio) => studio.view.groups, run: (studio) => studio.set({ groups: !studio.view.groups }) },
  { id: 'every', title: 'Show every road, not only the main ones', icon: 'waypoints', keys: 'A', group: 'The map', when: shown, on: (studio) => studio.view.every, run: (studio) => studio.set({ every: !studio.view.every }) },
  { id: 'minimap', title: 'Show the small map', icon: 'map', keys: 'M', group: 'The map', when: shown, on: (studio) => studio.view.minimap, run: (studio) => studio.set({ minimap: !studio.view.minimap }) },
  { id: 'system', title: 'See the system it belongs to', icon: 'network', keys: 'S', group: 'The map', when: (studio) => shown(studio) && !studio.home, on: (studio) => !!studio.system, run: (studio) => studio.turn(studio.system ? null : true) },
  { id: 'rescan', title: 'Scan the project again', icon: 'refresh-cw', keys: 'R', group: 'The map', when: (studio) => !!studio.desk, run: (studio) => studio.refresh({ said: true }) },

  { id: 'compare', title: 'Compare two versions', icon: 'git-compare', keys: 'C', group: 'What changed', when: shown, run: (studio) => (studio.system ? studio.tab('changes') : studio.ask('two')) },
  { id: 'side', title: 'Before, both, after', icon: 'columns', keys: 'B', group: 'What changed', when: compared, run: (studio) => {
    studio.compare.show = SHOWS[(SHOWS.indexOf(studio.compare.show) + 1) % 3]
    studio.draw()
  } },
  { id: 'only', title: 'Only what changed', icon: 'funnel', keys: 'O', group: 'What changed', when: compared, on: (studio) => studio.compare?.only, run: (studio) => {
    studio.compare.only = !studio.compare.only
    studio.draw()
  } },
  { id: 'reach', title: 'See what it reaches', icon: 'radar', keys: 'W', group: 'What changed', when: (studio) => compared(studio) || (one(studio) && /file|thing/.test(studio.atlas.get(studio.picked[0]).kind)), on: (studio) => !!studio.radius, run: (studio) => studio.reach() },
  { id: 'next', title: 'The next change, finding or step', icon: 'arrow-down', keys: 'N', group: 'What changed', when: shown, run: (studio) => step(studio, 1) },
  { id: 'last', title: 'The one before', icon: 'arrow-up', keys: 'Shift N', group: 'What changed', when: shown, run: (studio) => step(studio, -1) },
  { id: 'play', title: 'Play, or have it rest', icon: 'play', keys: 'K', group: 'What is picked', when: (studio) => !!studio.openFlow || studio.film.shown, run: (studio) => (studio.openFlow ? studio.play() : studio.film.toggle()) },
  { id: 'grew', title: 'See how it grew', icon: 'history', keys: 'G', group: 'What changed', when: (studio) => shown(studio) && !studio.home && !studio.system, on: (studio) => studio.film.on, run: (studio) => (studio.film.on ? studio.film.leave() : studio.film.open()) },
  { id: 'talk', title: 'Open the last presentation', icon: 'presentation', group: 'What changed', when: (studio) => shown(studio) && studio.talks.list.length > 0 && !studio.talks.on, run: (studio) => studio.talks.open(studio.talks.list[0].id) },
  { id: 'explain', title: 'Explain what changed', icon: 'sparkles', keys: 'E', group: 'What changed', when: (studio) => !!studio.compare && !studio.mute, run: (studio) => studio.talk(toExplain(studio.compare)) },
  { id: 'leave', title: 'Leave the comparison', icon: 'x', group: 'What changed', when: (studio) => studio.canLeave && !studio.film.on, run: (studio) => studio.leaveCompare() },

  { id: 'read', title: 'Read its code', icon: 'file-code', keys: 'Shift Enter', group: 'What is picked', when: (studio) => one(studio) && /file|thing/.test(studio.atlas.get(studio.picked[0]).kind), run: (studio) => studio.read(studio.picked[0]) },
  { id: 'fold', title: 'Close the file', icon: 'chevrons-down-up', group: 'What is picked', when: (studio) => shown(studio) && studio.picked.some((id) => studio.opened.includes(fileOf(id))), run: (studio) => studio.leave(studio.picked.map(fileOf)) },
  { id: 'copy', title: 'Copy its path', icon: 'copy', keys: 'Ctrl C', group: 'What is picked', when: (studio) => studio.picked.length > 0, run: (studio) => studio.copy(studio.picked.map((id) => studio.atlas.get(id)).flatMap((part) => (part.group ? part.parts.map((id) => studio.atlas.get(id)) : [part])).map(({ path, thing }) => (thing ? `${path}:${thing.line}` : path || '.')).join('\n')) },
  { id: 'hide', title: 'Leave it off the map', icon: 'eye-off', group: 'What is picked', when: (studio) => written(studio) && studio.picked.length > 0 && studio.picked.map((id) => studio.atlas.get(id)).every(({ id, kind, outside, group }) => id !== '' && kind !== 'thing' && !outside && !group), run: (studio) => studio.say('Leave a part off the map', studio.picked.map((id) => [['hidden', studio.atlas.get(id).path], studio.atlas.get(id).path])) },

  { id: 'undo', title: 'Undo', icon: 'undo', keys: 'Ctrl Z', group: 'The words on the map', when: (studio) => written(studio) && studio.desk.book.canUndo, takes: written, run: async (studio) => studio.tell(await studio.undo(), 'Undone') },
  { id: 'redo', title: 'Redo', icon: 'redo', keys: 'Ctrl Shift Z', group: 'The words on the map', when: (studio) => written(studio) && studio.desk.book.canRedo, takes: written, run: async (studio) => studio.tell(await studio.redo(), 'Done again') },

  { id: 'tab-parts', title: 'The parts', keys: '1', group: 'The panes', when: shown, run: (studio) => studio.tab('parts') },
  { id: 'tab-changes', title: 'The changes', keys: '2', group: 'The panes', when: shown, run: (studio) => studio.tab('changes') },
  { id: 'tab-health', title: 'The findings', keys: '3', group: 'The panes', when: shown, run: (studio) => studio.tab('health') },
  { id: 'tab-flows', title: 'The flows', keys: '4', group: 'The panes', when: shown, run: (studio) => studio.tab('flows') },
  { id: 'tab-specs', title: 'The specs', keys: '5', group: 'The panes', when: (studio) => shown(studio) && !!studio.specced, run: (studio) => studio.tab('specs') },
  { id: 'panes', title: 'Show or hide the panes', icon: 'panel-left', keys: 'Ctrl \\', group: 'The panes', when: () => true, run: (studio) => studio.panes() },
  { id: 'help', title: 'All keys', icon: 'keyboard', keys: '?', group: 'The panes', when: () => true, run: (studio) => studio.help() },

  { id: 'save-png', title: 'Save the map as a picture', icon: 'image', group: 'Take it along', when: shown, run: (studio) => studio.save('png') },
  { id: 'save-svg', title: 'Save the map as SVG', icon: 'file-image', group: 'Take it along', when: shown, run: (studio) => studio.save('svg') },
  { id: 'save-mermaid', title: 'Copy the map as Mermaid', icon: 'copy', group: 'Take it along', when: shown, run: (studio) => studio.save('mermaid') },
  { id: 'save-text', title: 'Save the architecture as Markdown', icon: 'file-text', group: 'Take it along', when: shown, run: (studio) => studio.save('text') },
]
export const command = (id) => COMMANDS.find((one) => one.id === id)

// chord writes a key as the list above does.
export function chord(event) {
  const mods = `${event.ctrlKey || event.metaKey ? 'Ctrl ' : ''}${event.altKey ? 'Alt ' : ''}`
  const key = event.key.length === 1 ? event.key.toUpperCase() : event.key
  // Shift is part of a sign such as ? and +, not of a letter.
  return `${mods}${event.shiftKey && (event.key.length > 1 || /[A-Z]/i.test(event.key)) ? 'Shift ' : ''}${key}`
}
const ALSO = { '=': '+', '_': '-', 'Ctrl F': '/', 'Ctrl Y': 'Ctrl Shift Z', H: '0', Home: '0' }
// placed is the key as a keyboard with Latin letters has it in that place: others write their own letters there, and some
// write the digits only with Shift.
function placed(event) {
  const [, kind, key] = /^(Key|Digit)(\w)$/.exec(event.code ?? '') ?? []
  const own = event.key.length === 1 && (kind === 'Digit' || event.key > '~')
  return key && own ? `${event.ctrlKey || event.metaKey ? 'Ctrl ' : ''}${event.altKey ? 'Alt ' : ''}${event.shiftKey ? 'Shift ' : ''}${key}` : null
}
const commandOf = (said) => said && COMMANDS.find((one) => one.keys === (ALSO[said] ?? said))

const ARROWS = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' }
// With Shift they turn a map that stands up, as if one pushed its near edge that way.
const TURNS = { 'Shift ArrowLeft': { yaw: 0.26 }, 'Shift ArrowRight': { yaw: -0.26 }, 'Shift ArrowUp': { tilt: 0.14 }, 'Shift ArrowDown': { tilt: -0.14 } }

// press carries out a key on the map; it answers whether there was something to do.
export function press(studio, event) {
  const said = chord(event)
  const found = commandOf(said) ?? commandOf(placed(event))
  if (found) {
    // Undo and redo wait for their turn: what there is to take back is known once the step before is over.
    if (!(found.takes ?? found.when)(studio)) return false
    studio.attempt(() => (found.takes ? steady(event, () => found.run(studio)) : found.run(studio)))
    return true
  }
  if (!studio.atlas) return false
  const { map, picked, atlas } = studio
  if (TURNS[said] && studio.view.solid) {
    map.nudge(TURNS[said])
    return true
  }
  if (ARROWS[said]) {
    // From nothing the arrows begin with the part nearest to the top of the folder one is in.
    const from = picked.at(-1)
    const next = from ? map.beside(from, ARROWS[said]) : map.firstIn(map.here)
    if (!next) return true
    studio.pick([next], { show: true })
    return true
  }
  if (said === 'Enter' && one(studio)) {
    // The first time it goes to the part, the second into it.
    const { id, kind, parts, outside } = atlas.get(picked[0])
    const again = map.lookedAt === id
    map.lookedAt = id
    if (again && parts.length) studio.pick([map.firstIn(id)], { show: true })
    else if (again && kind === 'thing') studio.read(id)
    else if (parts.length || !outside) studio.attempt(() => studio.go(id))
    return true
  }
  if (said === 'Escape') return studio.escape()
  return false
}

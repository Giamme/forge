// about.js: what the person has before them, as the page tells it to an AI: in words for the Architect, who reads them with
// the next message, and by name for the tools (ai/see.js), which may be asked from a terminal.
import { feltIn } from '../map/felt.js'
import { stepWords } from '../map/found.js'
import { nameOfThing, refOf } from '../map/names.js'
import { layerOf } from '../map/rules.js'
import { THINGS } from '../map/sorts.js'
import { answerWords } from '../map/talks.js'
import { noteKey } from '../map/told.js'
import { spelled } from '../read/hidden.js'
import { plainPictureOf } from './pictures.js'
import { plural } from './words.js'

const ITEMS = 7
const NAMED = 12

// openNow is what is open on the page, by the names that the tools take; here is the part in the middle of the map.
export function openNow(studio, here) {
  const { atlas, compare, picked, road, change, finding, step, view, ref, film, aimed, system, talks } = studio
  const isGroup = (id) => !!atlas.get(id)?.group
  // Who stands together the map alone knows: the tools hear of the parts themselves.
  const told = (id) => (isGroup(id) ? atlas.get(id).parts : [id])
  const way = wayNow(studio)
  const reach = aimed ?? (compare?.reach ? '' : null)
  return {
    ref: film.stop?.commit ?? ref,
    ...(system && { system: true }),
    ...(talks?.on && { talk: { id: talks.talk.id, scene: talks.at } }),
    at: isGroup(here) ? atlas.get(here).over : here,
    tab: view.tab,
    compare: compare && !film.first ? versionsOf(compare) : null,
    parts: picked.flatMap(told).slice(0, 20),
    road: road && ![road.from, road.to].some(isGroup) ? [road.from, road.to] : null,
    change,
    finding,
    ...(film.shown && { past: { stop: film.at + 1, stops: film.past.stops.length, title: compare.title } }),
    ...(way ? { way } : step && { flow: step.flow, step: step.step }),
    ...(reach !== null && { reach }),
  }
}
const versionsOf = ({ title, of, from, to, direct, run, task, plan }) => ({ title, ...(of && { of }), ...(plan && { plan }), from, to, ...(direct && { direct: true }), ...(run && { run }), ...(task && { task }) })

// wayNow is the way through the code that is open, and the step one is at; null while no such way is.
function wayNow({ openFlow: flow, openStep: step }) {
  if (!flow?.found) return null
  const { door, title, steps } = flow
  return {
    title,
    from: door.kind === 'function' ? `${door.path}#${door.at.id}` : door.text || `${door.path}:${door.line}`,
    steps: steps.length,
    ...(flow.felt && { felt: true }),
    ...(step && { step: steps.indexOf(step) + 1, name: step.name, at: `${step.path}:${step.line}` }),
  }
}

// aboutOf is the same for the Architect: { id, title, icon, text }, the most general first.
export function aboutOf(studio) {
  if (!studio.atlas) return []
  return [mapOf(studio), talkOf(studio), ...picksOf(studio), roadOf(studio), flowOf(studio), reachOf(studio), lineOf(studio)]
    .filter(Boolean)
    .slice(0, ITEMS)
    .map((item) => ({ ...item, id: item.id.slice(0, 120), title: item.title.slice(0, 80), text: spelled(item.text).slice(0, 1100) }))
}

function mapOf({ compare, film, ref, title, system }) {
  const project = { name: title }
  const other = system ? ` That is a system of several repositories (${system.members.map(({ id }) => id).join(', ')}): a path on it begins with the one it is in. Ask the tools with system for what goes on between them.` : ''
  if (film.shown) {
    const { first, past } = film
    return { id: 'past', title: compare.title, icon: 'history', text: `The Architecture page shows how ${project.name} grew, at stop ${film.at + 1} of ${past.stops.length}: ${first ? `its first code, at ${compare.to}` : `as it was at ${compare.to}, with what changed since the stop before, ${compare.from}. ${compare.headline}`}.` }
  }
  if (!compare) return { id: 'map', title, icon: 'waypoints', text: `The Architecture page shows the map of ${project.name}, ${ref === 'now' ? 'as it is on the disk' : `at ${ref}`}.${other}` }
  return { id: 'compare', title: compare.title, icon: 'git-compare', text: `The Architecture page compares two versions of ${project.name}${compare.of ? `, in which only ${compare.of} differs` : ''}: from ${compare.from} (${compare.one}) to ${compare.now ? 'now, with what is not committed' : `${compare.to} (${compare.two})`}. ${compare.headline}. Its note is kept under the key ${noteKey(compare)}.${other}` }
}

const picksOf = (studio) =>
  studio.picked
    .filter((id) => id !== '')
    .slice(0, 5)
    .map((id) => (studio.atlas.get(id).kind === 'thing' ? thingPicked(studio, id) : partPicked(studio, id)))

function thingPicked(studio, id) {
  const { path, sort, thing } = studio.atlas.get(id)
  const { uses, used } = studio.ties(id)
  const names = (some) => some.slice(0, NAMED).map((one) => `${one.thing ? nameOfThing(one.thing) : one.name || one.path} (${one.path}${one.thing ? `:${one.thing.line}` : ''})`).join(', ') || 'nothing'
  return { id, title: studio.nameOf(id), icon: 'code', text: `Picked: the ${THINGS[sort][0]} \`${studio.nameOf(id)}\` in ${path}, lines ${thing.line} to ${thing.end}. Uses: ${names(uses)}. ${used ? `Used by: ${names(used)}.` : 'Who uses it is still read.'}` }
}

function partPicked(studio, id) {
  const { atlas, title } = studio
  const part = atlas.get(id)
  const what = part.group
    ? `${part.parts.length} parts that the map shows together, as they have most to do with each other: ${part.first.slice(0, 40).join(', ')}`
    : `\`${part.path || title}\`, a ${part.kind}${part.files > 1 ? ` of ${part.files} files` : ''}`
  const layer = layerOf(atlas, id)
  const names = (side) => atlas.neighbours(id, side).slice(0, NAMED).map((one) => one.part).join(', ') || 'nothing'
  return { id, title: studio.nameOf(id), icon: plainPictureOf(atlas, id), text: `Picked: ${what}${layer ? `, in the layer ${layer.title}` : ''}. Uses: ${names('from')}. Used by: ${names('to')}.` }
}

function talkOf({ talks }) {
  if (!talks?.on) return null
  const { talk, at, scene } = talks
  return { id: 'talk', title: talk.title, icon: 'presentation', text: `Open: the presentation ${talk.title} (${talk.id}) by ${talk.by}, at scene ${at + 1} of ${talk.scenes.length}${scene.title ? `, ${scene.title}` : ''}. ${scene.ask ? `It asks: ${scene.ask.question} ${talk.answers[at] ? `The answer: ${answerWords(talk.answers[at])}.` : 'There is no answer yet.'}` : ''}` }
}

function roadOf(studio) {
  const { openRoad: road, atlas } = studio
  if (!road) return null
  const lines = road.links.slice(0, 20).flatMap(({ after, before }) => (after.length ? after : before).slice(0, 2).map((use) => `${use.from}:${use.line}${use.names ? ` ${use.names.join(', ')}` : ''}`))
  return { id: 'road', title: `${studio.nameOf(road.from)} → ${studio.nameOf(road.to)}`, icon: 'arrow-right', text: `Picked: what ${refOf(atlas, road.from)} uses of ${refOf(atlas, road.to)}:\n${lines.join('\n')}` }
}

function flowOf(studio) {
  const { openFlow: flow, openStep: step } = studio
  if (!flow) return null
  const { id, title, steps = [] } = flow
  const way = wayNow(studio)
  const what = way ? `the way the code takes from ${way.from}${way.felt ? ' down to what changed' : ''}` : `the flow ${title} (${id})`
  const says = () => (way ? [`${step.name} (${way.at})`, step.at?.path && `from ${step.at.path}:${step.at.line}, ${step.code}`, stepWords(step)].filter(Boolean).join('; ') : (step.says ?? ''))
  return { id: 'flow', title, icon: 'route', text: `Open: ${what}, ${plural(steps.length, 'step')}. ${step ? `At step ${steps.indexOf(step) + 1}: ${says()}` : `All of it shows: ${steps.slice(0, 30).map((one) => one.name ?? one.says).join(', ')}`}` }
}

function reachOf(studio) {
  const { radius, atlas } = studio
  if (!radius?.done) return null
  const { of, tests } = radius
  return {
    id: 'reach',
    title: of ? `What ${studio.nameOf(of)} reaches` : 'What the comparison reaches',
    icon: 'radar',
    text: `The map shows how far ${of ? `a change of ${refOf(atlas, of)} would be` : 'the comparison is'} felt. ${feltIn(radius) || 'No page, address or command leads to it'}. Tests that would notice: ${tests.slice(0, NAMED).map(({ path }) => path).join(', ') || 'none'}.`,
  }
}

function lineOf({ openChange, openFinding, openRequirement, specced }) {
  const one = openChange ?? openFinding
  if (!one && openRequirement) {
    const { id, at } = openRequirement
    const { path, line } = specced.joined.all.get(id) ?? specced.specs.changes.find((change) => `change ${change.id}` === id) ?? {}
    return { id: 'line', title: id.startsWith('change ') ? 'The open proposal' : 'The open requirement', icon: 'book-open', text: `Open: ${id}${path ? ` (${path}${line ? `:${line}` : ''})` : ''}${at.length ? `\n${at.slice(0, 20).map((ref) => `${ref.path}${ref.line ? `:${ref.line}` : ''}`).join('\n')}` : ''}` }
  }
  if (!one) return null
  const words = one.say.map((word) => (typeof word === 'string' ? word : (word.part ?? word.name ?? word.file))).join('')
  return { id: 'line', title: openChange ? 'The open change' : 'The open finding', icon: openChange ? 'git-compare' : 'activity', text: `Open: ${words}${one.at.length ? `\n${one.at.slice(0, 20).map(({ path, line }) => `${path}:${line}`).join('\n')}` : ''}` }
}

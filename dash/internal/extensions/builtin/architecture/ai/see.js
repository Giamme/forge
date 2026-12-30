// see.js: the tools that have to do with the map as people see it: what they have picked there, a picture of it for the AI
// to look at, and something the AI brings onto their map.
import { placeOf, wordsOf } from '../map/compare.js'
import { stepWords } from '../map/found.js'
import { findingsOf } from '../map/health.js'
import { many, nameOfThing, titleOf } from '../map/names.js'
import { thingWords } from '../map/tales.js'
import { fileOf } from '../map/things.js'
import { placesOf } from '../map/told.js'
import { foundWords, isKey, linkWords, list, nameOf, partWords } from '../map/words.js'
import { HEIGHTS } from '../view/heights.js'
import { around, still } from '../view/picture.js'
import { learn } from '../view/pictures.js'
import { compares, cut, nameOfAI, placeFor, quoted, SHOWN } from './answer.js'
import { atlasAt, comparisonOf, openOf, pairOf, partOf } from './ask.js'
import { allMeant, feltFrom, feltOf, meantBy, openIn, thingOf, wayFrom } from './code.js'

const PICTURE = { width: 1200, height: 800 } // of what there is to see: it is smaller where little is
const LEAST = { width: 480, height: 320 }
const SHARP = 1.25
const REACHED = 24 // folders with what a change reaches that a picture of it shows

// What the colours of a picture say, and how high its blocks are.
const LENSES = {
  language: 'the colours are the languages',
  busy: 'the warmer a part, the more often it changed in the last commits',
  tests: 'green is what a test comes to by the links, red what none does',
  coverage: 'by the coverage reports green is where the tests ran at least 80% of the lines, amber at least half, red less; what has no colour is in no report',
  layer: 'the colours are the layers',
  reach: 'the stronger the amber, the nearer to the change, and what is dim does not feel it',
}
const highWords = (solid, { felt, compare }) => `it stands up${felt ? ', the higher the nearer to the change' : compare ? ', the higher the more of it changed' : HEIGHTS.filter((one) => one.value === solid && one.legend).map((one) => `, ${one.legend}`).join('')}`

// flowNamed is one of the flows that were written down, by its id or its title; null for none.
const flowNamed = (atlas, name) => atlas.book.flows.find((one) => one.id === name || one.title === name) ?? null
// sayOf is what a step of a flow says, of one from the code too.
const sayOf = (step) => step.says ?? [step.name, stepWords(step)].filter(Boolean).join(': ')

export function seeingOf(desks, { picture, shown }) {
  return {
    selection: async (_input, call) => {
      const open = await openOf(call)
      return desks.at(call, async (desk, project) => {
        const there = await shown(call, { project: project.id }, SHOWN)
        if (!open) return 'The user has not looked at the map of this project yet.'
        const { past, way, reach } = open
        const user = (does, did) => (there ? `The user ${does}` : `The map is not open now. When it last was, the user ${did}`)
        const { atlas, compare } = open.compare ? await comparisonOf(desk, project, open.compare) : { atlas: await atlasAt(desk, project, open.ref), compare: null }
        const out = [
          past
            ? `${user('looks', 'looked')} at how the project grew, at stop ${past.stop} of ${past.stops}, ${quoted(past.title)}${compare ? `. Since the stop before: ${compare.headline}` : ', the first code there was'}. grew tells all of it.`
            : compare
              ? `${user('compares', 'compared')} two versions, ${quoted(compare.title)}: ${compare.headline}. changes tells all of it.`
              : desk.system
                ? `${user('looks', 'looked')} at the map of the system ${desk.title}, ${open.ref === 'now' ? 'as its repositories are on this computer' : 'as its repositories are shared'}. Ask the other tools with system for it.`
                : `${user('looks', 'looked')} at the map ${open.ref === 'now' ? 'as the project stands now' : `at ${open.ref}`}.`,
        ]
        const picked = await pickedIn(desk, atlas, open.parts)
        const change = compare?.changes.find((one) => one.id === open.change)
        const finding = open.finding && findingsOf(atlas, await desk.history()).find((one) => one.id === open.finding)
        const flow = open.flow && flowNamed(atlas, open.flow)
        if (open.road && atlas.road(...open.road)) out.push(`Picked: what one part uses of another.\n${linkWords(atlas, ...open.road)}`)
        else if (picked.length) out.push(`Picked: ${picked.map(({ name }) => name).join(', ')}.`, ...picked.slice(0, 3).map(({ tell }) => tell()))
        else if (change) out.push(`Open is the change: ${wordsOf(atlas, change.say)}\n${placesOf(change.at).slice(0, 30).map((at) => `- ${at}`).join('\n')}`)
        else if (finding) out.push(`Open is the finding:\n${foundWords(atlas, finding, { most: 20 })}`)
        else if (flow) out.push(`Open is the flow ${quoted(flow.title)} (${flow.id}), at step ${(open.step ?? 0) + 1} of ${flow.steps?.length ?? 0}.`)
        else if (way) out.push(`Open is a way through the code, ${quoted(way.title)}, ${way.step ? `at step ${way.step} of ${way.steps}: ${way.name} (${way.at})` : `all ${many(way.steps, 'step')} of it`}. follow with from ${quoted(way.from)} tells it.`)
        else out.push(`Nothing is picked.${open.at ? ` In the middle of the map is ${nameOf(atlas, partOf(atlas, open.at))}.` : ''}`)
        if (reach === '') out.push('The map shows how far the comparison is felt: reach tells it.')
        else if (reach) out.push(`The map shows what a change of ${reach} would reach: reach with of ${quoted(reach)} tells it.`)
        return cut(out.join('\n\n'), 'Read one part.')
      }, { system: !!open?.system })
    },

    look: ({ of, only, inside = false, show = 'both', layers = false, lens = '', health = false, solid = '', flow: name, step, open: asOpen = false, ref, ...asked }, call) =>
      desks.at(call, async (desk, project) => {
        const pair = asOpen ? (await openOf(call))?.compare : compares(asked) ? await pairOf(desk, call, asked) : null
        let { atlas, compare } = pair ? await comparisonOf(desk, project, pair) : { atlas: await atlasAt(desk, project, ref), compare: null }
        let [parts, felt] = [[], null]
        if (lens === 'reach') {
          if (of?.length > 1) throw new Error('Name one part in of: a picture shows what one change reaches.')
          if (!of && !compare) throw new Error('Say what is to change: one part in of, or a comparison.')
          if (of) ({ id: parts[0], felt } = await feltFrom(desk, atlas, of[0]))
          else ({ atlas, felt } = await feltOf(desk, project, atlas))
        } else if (of) ({ atlas, ids: parts } = await allMeant(desk, project, atlas, of))
        const some = only?.map((one) => partOf(atlas, one)) ?? null
        const flow = name ? (flowNamed(atlas, name) ?? (await wayFrom(desk, atlas, name))) : null
        const at = flow && step ? Math.min(step, flow.steps.length) - 1 : null
        const ends = (at === null ? (flow?.steps ?? []) : [flow.steps[at]]).flatMap(({ from, to }) => [from, to]).filter(Boolean)
        // Of a file one sees where it stands, or what is in it.
        const files = parts.length > 0 && parts.every((id) => /#/.test(id) || atlas.get(id).kind === 'file')
        await openIn(desk, atlas, [...(inside || felt ? parts.map(fileOf) : []), ...parts.filter((id) => fileOf(id) !== id).map(fileOf), ...(flow?.found ? ends.map((path) => atlas.at(fileOf(path))) : [])])
        parts = parts.filter((id) => atlas.get(id))
        const steps = ends.map((path) => atlas.at(path)).filter(Boolean)
        const spread = felt ? [...new Set([...felt.far.keys()].filter((id) => atlas.get(id)?.kind === 'file').map((id) => atlas.get(id).over || id))].slice(0, REACHED) : []
        const place = spread.length ? around(atlas, spread) : files && inside ? [...new Set(parts.map(fileOf))] : files ? around(atlas, parts) : parts.length ? parts : steps.length ? around(atlas, steps) : [compare ? placeOf(atlas) : '']
        const history = lens || health || solid ? await desk.history() : null
        const covered = lens === 'coverage' ? await desk.covered(atlas.after) : null
        await learn(desk.book.data)
        const canvas = still(document.createElement('canvas'), atlas, { size: PICTURE, least: LEAST, scale: SHARP, of: place, only: some, changes: compare ? show : '', layers, lens, health, history, covered, solid, flow, step: at, felt, parts: files ? parts : [], ground: 'desk' })
        const where = place.length === 1 && place[0] === '' ? 'the whole project' : list(place.map((id) => nameOf(atlas, id)), 4)
        const said = at === null ? '' : `, step ${at + 1} of ${flow.steps.length}, ${quoted(sayOf(flow.steps[at]))}`
        const what = some
          ? `${list(some.map((id) => nameOf(atlas, id)), 6)}, by ${some.length === 1 ? 'itself' : 'themselves'}`
          : flow
            ? `The flow ${quoted(flow.title)}${said}, on ${where}`
            : felt
              ? `What ${parts.length ? `a change of ${nameOf(atlas, parts[0])}` : quoted(compare.title)} reaches, on ${where}`
              : files
                ? `${inside ? 'What is in ' : ''}${list(parts.map((id) => nameOf(atlas, id)), 4)}${inside ? '' : ` in ${where}`}`
                : where.replace(/^the/, 'The')
        const keys = [
          flow && `the numbers are its steps${at === null ? '' : ', and what the step joins is bright'}`,
          files && !felt && 'blue is what it uses, orange what uses it',
          compare && `it compares two versions, ${quoted(compare.title)}: green is new, a broken red line is gone, a dot is changed inside, and ! goes against a rule, the layers, or closes a circle`,
          layers && (atlas.book.layers.length ? 'the rows are the layers, from the top' : 'this project has no layers yet, so it is drawn by folders'),
          health && 'a red dot is to be mended first, an amber one is worth a look, a grey one good to know, and a red line is what a circle or a broken rule is made of',
          LENSES[lens],
          solid && highWords(solid, { felt, compare }),
          'an arrow leads from a part to what it uses, thicker for more, broken where it is called over an address, dotted where it was only written on the map',
        ].filter(Boolean)
        return { content: [`${what}. In the picture ${keys.join('; ')}.`, await picture(canvas)] }
      }),

    show: ({ open: asOpen = false, say, ...asked }, call) =>
      desks.at(call, async (desk, project) => {
        const { where, says, two } = await whereOf(desk, project, call, { ...asked, open: asOpen })
        if (!says.length && !two && !desk.system) throw new Error('Say what to show: parts, a link, a file, a finding, a flow, what a change reaches, how the project grew, or a comparison.')
        const by = nameOfAI(call)
        const title = say ?? `shows ${says[0] ?? two?.title ?? `the system ${desk.title}`}`
        if (await shown(call, { project: project.id, by, title, where }, SHOWN)) return `On the user’s map is now ${says.length ? list(says, 4) : two ? quoted(two.title) : `the system ${desk.title}`}.`
        await call.ui.open({ panel: 'map', context: where })
        return 'The map is not open: the user has a key in the app that opens it there.'
      }),
  }
}

// pickedIn are those of the parts somebody picked that are there: { name, tell() }.
async function pickedIn(desk, atlas, parts = []) {
  const out = []
  for (const id of parts) {
    if (id === '') continue
    const file = fileOf(id)
    if (file === id) {
      if (atlas.get(id)) out.push({ name: nameOf(atlas, id), tell: () => partWords(atlas, id, { most: 12, lines: 2 }) })
      continue
    }
    const found = atlas.get(file) ? await thingOf(desk, atlas, id).catch(() => null) : null
    if (found) out.push({ name: `${nameOfThing(found.thing)} (${found.path}:${found.thing.line})`, tell: () => thingWords(atlas, found, { most: 12 }) })
  }
  return out
}

// whereOf is what the page is opened for to show something (view/wish.js): {where, says, two}, says being what each of it is
// called, the closest first, and two the comparison it is in. What is not there is said.
export async function whereOf(desk, project, call, { parts = [], link, file, finding, flow, step, reach, past, solid, layers, lens, open: asOpen = false, ...asked }) {
  if (past && (flow || reach || finding)) throw new Error('past goes by itself: a flow, a finding and what a change reaches are of the project as it is.')
  const pair = asOpen ? (await openOf(call))?.compare : compares(asked) ? await pairOf(desk, call, asked) : null
  const { atlas, compare: two } = pair ? await comparisonOf(desk, project, pair) : { atlas: await atlasAt(desk, project), compare: null }
  const where = { ...(two && placeFor(two)), ...(desk.system && { system: true }) }
  const says = [] // what each of these is called, the closest first
  const called = ({ id, thing }) => (thing ? nameOfThing(thing) : titleOf(atlas, id))
  if (link) {
    const road = [partOf(atlas, link.from), partOf(atlas, link.to)]
    if (!atlas.road(...road)) throw new Error(`${nameOf(atlas, road[0])} does not use ${nameOf(atlas, road[1])}: links tells how they are joined.`)
    where.road = road
    says.push(road.map((id) => titleOf(atlas, id)).join(' → '))
  } else if (parts.length) {
    const found = []
    for (const one of parts) found.push(await meantBy(desk, atlas, one))
    where.parts = found.map(({ id }) => id)
    says.push(list(found.map(called), 3))
  }
  if (file) {
    if (atlas.at(file.replace(/(:\d+)+$/, '')) === null) partOf(atlas, file) // says what is near
    where.file = file
    says.push(file.split('/').pop())
  }
  if (flow) {
    const one = flowNamed(atlas, flow) ?? (await wayFrom(desk, atlas, flow))
    const at = Math.min(step ?? (one.found ? 0 : 1), one.steps?.length ?? 1)
    Object.assign(where, one.found ? { way: one.id } : { flow: one.id }, at && { step: at - 1 })
    says.push(at ? `step ${at} of ${quoted(one.title)}` : `what happens from ${quoted(one.title)} on`)
  }
  if (reach === 'changes') {
    if (!two && !(await openOf(call))?.compare) throw new Error('Nothing is compared: say which two versions, or name the part that is to change.')
    where.reach = true
    says.push(`what ${two ? quoted(two.title) : 'the comparison'} reaches`)
  } else if (reach) {
    const found = await meantBy(desk, atlas, reach)
    where.reach = found.id
    says.push(`what a change of ${called(found)} reaches`)
  }
  if (finding) {
    if (!findingsOf(atlas, await desk.history()).some((one) => isKey(one.id, finding))) throw new Error(`There is no finding ${finding}: health tells them with their keys.`)
    where.found = findingsOf(atlas, await desk.history()).find((one) => isKey(one.id, finding)).id
    says.push('what is to be mended')
  }
  if (past) {
    where.past = past === 'start' || (await desk.resolve(past)).commit
    says.push(`the project ${past === 'start' ? 'when it began' : `as it was at ${past}`}`)
  }
  if (solid !== undefined) {
    where.solid = solid
    says.push(solid ? 'the map in 3D' : 'the map from above')
  }
  if (layers !== undefined) where.layers = layers
  if (lens !== undefined) where.lens = lens
  return { where, says, two, atlas }
}

// tales.js: what goes on inside the project in words, for an AI to read: where something comes in, a way through the
// code step by step, a function with what it uses and who uses it, how far a change is felt, how the parts of a crowded
// folder stand together, and how all of it came to be. As in words.js paths are whole, and a place is path:line.
import { wordsOf } from './compare.js'
import { crowded } from './crowds.js'
import { feltIn } from './felt.js'
import { passesWords, stepWords, titleOfDoor } from './found.js'
import { dayOf, grownWords } from './past.js'
import { many, nameOfThing, titleOf } from './names.js'
import { THINGS } from './sorts.js'
import { tiesOf } from './ties.js'
import { list, nameOf } from './words.js'
import { baseOf } from '../read/resolve.js'

const placeOf = ({ path, thing, line = thing?.line }) => (line ? `${path}:${line}` : path)
const calledOf = ({ path, thing, name }) => (thing ? nameOfThing(thing) : name ? `${name} of ${baseOf(path)}` : baseOf(path))
const linesOf = ({ line, end }) => (end > line ? `${line}-${end}` : line)
const some = (rows, most, more = '') => [...rows.slice(0, most), ...(rows.length > most ? [`- and ${rows.length - most} more${more}`] : [])]

// ---- where something comes in

const KINDS = { route: 'Addresses', page: 'Pages', command: 'Commands', rpc: 'Calls', take: 'Messages', start: 'Programs that start' }

// doorRow is one of them (found.js: doorsOf) in a line; under a title that says of what kind it is, by its name alone.
const doorRow = (atlas, door, { alone = false } = {}) => `- ${!alone ? titleOfDoor(atlas, door) : door.text || titleOf(atlas, door.path)} ${door.path}:${door.line}`

// doorsWords lists where something comes in, those that say most of the project first; like is what they were looked for by.
export function doorsWords(atlas, doors, { like = '', most = 40 } = {}) {
  if (!doors.length) return 'Nothing comes in here that the map knows of: no address, no page, no command, no message. follow takes a function too, as path#name.'
  const out = [`${many(doors.length, 'place')} where something comes in${like ? ` ${doors.length === 1 ? 'has' : 'have'} "${like}" in the name` : ''}. follow with one of them, by its name or its path:line, tells what happens from there on.`]
  for (const [kind, title] of Object.entries(KINDS)) {
    const own = doors.filter((door) => door.kind === kind)
    if (own.length) out.push('', `${title}, ${own.length}:`, ...some(own.map((door) => doorRow(atlas, door, { alone: true })), most, ': ask with a part of its name'))
  }
  return out.join('\n')
}

// ---- a way through the code

// flowWords tells a flow that was found in the code (found.js: flowOf): each step under the one that calls it, with the
// line that does. deep is what it was found in.
export function flowWords(atlas, deep, flow) {
  const { door, steps, left } = flow
  const rows = steps.flatMap((step, i) => {
    const room = '  '.repeat(step.far)
    const says = stepWords(step)
    const { path, line } = step.at
    // One line may lead to several.
    const again = i && steps[i - 1].at.path === path && steps[i - 1].at.line === line
    return [`${room}${i + 1}. ${step.name} (${step.path}:${step.line})${i ? `, from ${path}:${line}` : ''}${step.code && !again ? `: \`${step.code.replaceAll('`', "'")}\`` : ''}`, ...(says ? [`${room}   ${says}`] : [])]
  })
  return [
    `# ${flow.title}`,
    `${door.kind === 'function' ? `It begins at ${door.path}:${door.line}` : `It comes in at ${door.path}:${door.line}`} and goes through ${passesWords(atlas, flow)}. A step that stands further in is called by the one over it.`,
    '',
    ...rows,
    ...(left ? ['', `${many(left, 'smaller step')} left out: follow one of the functions to see what it does by itself.`] : []),
    ...(steps.length > 1 ? [] : ['', heldIn(deep, door) || 'Nothing in the code leads on from there. What it hands to a library, and the library calls, is not seen.']),
  ].join('\n')
}
// heldIn names the methods of a class that does nothing by itself; '' for what holds none.
function heldIn(deep, { at }) {
  const { things = [], places } = (at && deep.all.get(at.path)) ?? {}
  const own = things.filter(({ over }) => over >= 0 && over === places.get(at.id)).map(({ id }) => `${at.path}#${id}`)
  return own.length ? `It does nothing by itself: follow one of those in it, ${list(own, 12)}.` : ''
}

// ---- what is in a file

const USES = { http: 'asks', sent: 'sends' }
const usesWords = (names) => list([...new Set(names)], 6)

// insideRows lists what is in a file, those in a class under it: { one, deep } as desk.sides has it.
export function insideRows({ one, deep }) {
  const depth = ({ over }) => (over < 0 ? 0 : 1 + depth(one.things[over]))
  return one.things.map((thing) => {
    const { uses, used } = tiesOf(deep, one, thing.id)
    const kind = THINGS[thing.kind]?.[0]
    return `${'  '.repeat(depth(thing))}- ${thing.names ? list(thing.names, 6) : thing.name || kind}${thing.sign ?? ''} :${linesOf(thing)}${kind && !/^(function|method)$/.test(kind) && kind !== thing.name ? `, ${kind}` : ''}${uses.length ? `. Uses ${usesWords(uses.map(calledOf))}` : ''}${used?.length ? `. Used by ${usesWords(used.map(calledOf))}` : ''}`
  })
}

// thingWords tells all of one of them: { path, thing, one, deep }.
export function thingWords(atlas, { path, thing, one, deep }, { most = 40 } = {}) {
  const { uses, used, tests, left, systems, tables, bases, made } = tiesOf(deep, one, thing.id)
  const { wires } = atlas.after ?? atlas.before
  const file = atlas.at(path)
  const over = file === null ? null : atlas.get(file).kind === 'file' ? atlas.get(file).over : file
  const out = [
    `## ${nameOfThing(thing)}`,
    `${path}:${linesOf(thing)}: a ${THINGS[thing.kind]?.[0] ?? 'part'} of ${baseOf(path)}${over === null ? '' : `, in ${nameOf(atlas, over)}`}.`,
    ...(thing.sign ? [`\`${thing.name}${thing.sign.replaceAll('`', "'")}\``] : []),
    ...(thing.about ? [thing.about] : []),
  ]
  const section = (title, rows) => rows.length && out.push('', `${title}:`, ...some(rows, most))
  const inner = one.things.filter((own) => one.things[own.over] === thing)
  section('In it', inner.map((own) => `- ${own.name}${own.sign ?? ''} :${linesOf(own)}`))
  section('Uses', uses.map((use) => `- ${USES[use.how] && use.text ? `${USES[use.how]} ${use.text}, ` : ''}${calledOf(use)} (${placeOf({ path: use.path, thing: use.thing })}) on line ${use.line}`))
  section('Data', tables.map(({ table, verbs, line }) => `- ${verbs.map((verb) => ({ READ: 'reads', WRITE: 'writes' })[verb]).filter(Boolean).join(' and ') || 'names'} ${wires.tables.get(table)?.name ?? table} on line ${line}`))
  section('Talks to', systems.map(({ id, line }) => `- ${wires.systems.get(id)?.title ?? id} on line ${line}`))
  section('Made after', bases.map((base) => `- ${base.path ? `${calledOf(base)} (${placeOf(base)})` : base.name}`))
  section('Made after it', made.map((other) => `- ${calledOf(other)} (${placeOf(other)})`))
  section('Used by', (used ?? []).map((use) => `- ${calledOf(use)} (${use.path}:${use.line})${use.through ? `, over ${use.through}` : ''}`))
  if (!used?.length) out.push('', left ? 'Nothing that was looked into uses it by its name.' : 'Nothing in the project uses it by its name.')
  if (tests) out.push('', `${many(tests, 'test file')} ${tests === 1 ? 'uses' : 'use'} it.`)
  if (left) out.push('', `${many(left, 'file')} that ${left === 1 ? 'uses' : 'use'} its file ${left === 1 ? 'was' : 'were'} not looked into: search the files for its name.`)
  return out.join('\n')
}

// ---- how far a change is felt

// reachWords tells it (felt.js), of a comparison or of a part one may want to change: what says which.
export function reachWords(atlas, felt, what, { most = 40 } = {}) {
  const { of, doors, tests, untold, nodes, starts, left, unread } = felt
  const [read, all] = felt.some ?? [0, 0]
  const far = (calls) => (calls ? many(calls, 'call') + ' away' : of ? 'the place itself' : 'changed itself')
  const near = [...nodes.values()].filter((node) => node.far > 0).sort((a, b) => a.far - b.far)
  const nameAt = ({ path, id }) => {
    const { things, places } = felt.deep.all.get(path) ?? {}
    const thing = id ? things?.[places.get(id)] : null
    return `${thing ? nameOfThing(thing) : id || baseOf(path)} (${placeOf({ path, thing })})`
  }
  const out = [`# What ${of ? `a change of ${what}` : what} reaches`, `${feltIn(felt) || 'No page, address or command leads to it'}. ${near.length ? `${many(near.length, 'function')} ${near.length === 1 ? 'calls' : 'call'} it, up to ${many(near.at(-1).far, 'call')} away.` : unread ? 'Nothing that was looked into calls it.' : 'Nothing calls it.'}`]
  const section = (title, rows) => rows.length && out.push('', `${title}:`, ...some(rows, most))
  section('Where somebody comes in and feels it', doors.map(({ door, far: calls, was }) => `${doorRow(atlas, door)}, ${was === 'new' ? 'new' : far(calls)}`))
  section('Who calls it, the nearest first', near.map((node) => `- ${nameAt(node)}, ${far(node.far)}`))
  section('Tests that notice', tests.map(({ path, line, to }) => `- ${path}:${line}, by ${nameAt(to)}`))
  section('No test comes to', untold.map((start) => `- ${nameAt(start)}`))
  if (!starts.length) out.push('', of ? 'There is nothing in it that runs.' : 'No function changed in a way that can be felt: only words, comments or what no code calls.')
  if (left) out.push('', `${many(left, 'function')} more were not followed.`)
  if (unread) out.push('', `${many(unread, 'file')} that ${unread === 1 ? 'uses' : 'use'} a file on the way ${unread === 1 ? 'was' : 'were'} not looked into: search them for the names above.`)
  if (read < all) out.push('', `Of ${many(all, 'changed file')} ${read} were read.`)
  return out.join('\n')
}

// ---- a crowded folder

// groupWords says how the map has the parts of a crowded folder stand together, and which of these groups, by number, each
// uses the most; '' for a folder that is no crowd.
export function groupWords(atlas, id = '', { most = 24 } = {}) {
  const shown = crowded(atlas)
  const groups = shown.get(id).parts.filter((one) => shown.get(one).group)
  if (!groups.length) return ''
  const rows = groups.map((group, i) => {
    const { name, title, first } = shown.get(group)
    const leans = title === 'all' ? [] : shown.neighbours(group, 'from').filter(({ part, soft }) => !soft && groups.includes(part)).sort((a, b) => b.weight - a.weight)
    const uses = leans.slice(0, 5).map(({ part }) => groups.indexOf(part) + 1).join(', ')
    return `${i + 1}. ${title ? `${name}, ` : ''}${many(first.length, 'part')}: ${list(first.map((one) => titleOf(atlas, one)), 14)}.${uses ? ` Uses ${uses} the most.` : ''}`
  })
  return [`${id === '' ? 'The project' : nameOf(atlas, id)} holds ${many(atlas.get(id).parts.length, 'part')}. The map has those together that have most to do with each other:`, ...some(rows, most)].join('\n')
}

// ---- how it came to be

// pastWords tells the life of the project, or of one part of it, stop by stop: told[i] is { say, imports, systems,
// circles, broken } of each (past.js: storyOf, countsOf), and ever the map of all that was there at some time.
export function pastWords({ past, ever, told }, { of = '', name = '' } = {}) {
  const { stops, line } = past
  const [files, lines] = [past.files(of), past.lines(of)]
  const size = (i) => `${many(files[i], 'file')}, ${many(lines[i], 'line')}`
  const less = (i, count, one, more) => {
    const [was, now] = [i ? told[i - 1][count] : 0, told[i][count]]
    return now > was ? [`${many(now - was, `${i ? 'more ' : ''}${one}`, `${i ? 'more ' : ''}${more}`)}`] : now < was ? [`${many(was - now, `${one} less`, `${more} fewer`)}`] : []
  }
  const rows = stops.flatMap((stop, i) => {
    const day = `- ${dayOf(stop.time)}${stop.name ? ` (${stop.name})` : ''}, ${stop.commit.slice(0, 9)}`
    if (of !== '') {
      const by = lines[i] - (lines[i - 1] ?? 0)
      if (!by && files[i] === (files[i - 1] ?? 0)) return []
      return [`${day}: ${files[i] ? size(i) : 'gone'}${by && files[i] && files[i - 1] ? `, ${by < 0 ? '−' : '+'}${Math.abs(by).toLocaleString('en')}` : ''}`]
    }
    const news = [...less(i, 'circles', 'circle', 'circles'), ...less(i, 'broken', 'broken rule', 'broken rules')]
    return [`${day}: ${wordsOf(ever, told[i].say)}. ${size(i)}, ${many(told[i].imports, 'import')}${news.length ? `; ${news.join(', ')}` : ''}.`]
  })
  return [
    `# How ${name} grew`,
    `${of === '' ? `${grownWords(past)}. ` : ''}${many(line.length, 'commit')}${stops.length < line.length ? `, told at ${stops.length} of them: a release, or where much happened` : ''}.`,
    '',
    ...(rows.length ? rows : ['It was not there at any of these.']),
    '',
    'Each line tells what came and went since the one before. changes with from and to, two of these commits, tells all of it; show with past brings one onto the map.',
  ].join('\n')
}

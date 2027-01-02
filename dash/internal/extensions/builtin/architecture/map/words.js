// words.js: the architecture in words, for an AI to read and to go with a message: the whole project, one part of it,
// and what joins two. Paths are whole and a place is path:line, so that each can be opened.
import { wordsOf } from './compare.js'
import { findingsOf } from './health.js'
import { aboutOf, closed, KINDS, many, titleOf } from './names.js'
import { layerOf, ruleWords } from './rules.js'
import { languagesOf } from './sorts.js'
import { markdownOf, noteKey, placesOf } from './told.js'
import { filesBetween, wayBetween } from './ways.js'
import { hash } from '../read/keep.js'
import { baseOf } from '../read/resolve.js'

export const list = (some, most, more = 'more') => `${some.slice(0, most).join(', ')}${some.length > most ? ` and ${some.length - most} ${more}` : ''}`
const clip = (text, most) => {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > most ? `${line.slice(0, most - 1).replace(/\s+\S*$/, '')} …` : line
}

// nameOf is a part's name with its path: Orders (services/api/src/orders).
export function nameOf(atlas, id) {
  const title = titleOf(atlas, id)
  const part = atlas.get(id)
  if (!part || part.outside || id === '') return title
  return title === part.path ? part.path : `${title} (${part.path})`
}

// usesOf are the lines on which some links stand, the first of each file: 'path:4 insertOrder, holdStock'.
export function usesOf(links, most = 3) {
  const lines = links.flatMap((link) => (link.after.length ? link.after : link.before).map((use) => `${use.from}${use.line > 0 ? `:${use.line} ` : ': '}${use.names?.length ? list(use.names, 4) : (use.text ?? '')}`.replace(/:? $/, '')))
  return `${lines.slice(0, most).join('; ')}${lines.length > most ? `; ${lines.length - most} more` : ''}`
}
const roadLine = (atlas, { part, links, kind }, most) => `- ${nameOf(atlas, part)}${KINDS[kind] ? `, ${KINDS[kind]}` : ''}: ${usesOf(links, most)}`

// partWords tells all of one part. inside are the rows that tell what is in a file (tales.js), where that was read; else
// it is told by the names others know it by.
export function partWords(atlas, id, { most = 12, lines = 3, history = null, inside = null } = {}) {
  const part = atlas.get(id)
  const state = atlas.after ?? atlas.before
  const about = aboutOf(atlas, id)
  const layer = layerOf(atlas, id)
  const out = [`## ${titleOf(atlas, id)}`]
  if (part.outside) out.push(`Outside the project: ${part.sort ?? 'a package'}.`)
  else if (part.kind === 'file') out.push(`${part.path}: a file of ${many(part.lines, 'line')}, in ${nameOf(atlas, part.over)}.${layer ? ` Layer: ${layer.title}.` : ''}`)
  else out.push(`${part.path || 'The whole project'}: ${many(part.files, 'file')}, ${many(part.lines, 'line')}, ${list(languagesOf(part).map((one) => one.title), 3)}${part.over ? `, in ${nameOf(atlas, part.over)}` : ''}.${layer ? ` Layer: ${layer.title}.` : ''}${unreadOf(part)}`)
  if (about.text) out.push(about.text)
  if (part.was) out.push(`In this comparison it is ${part.was}.`)

  const section = (title, rows, room = most) => rows.length && out.push('', `${title}:`, ...rows.slice(0, room), ...(rows.length > room ? [`- and ${rows.length - room} more`] : []))
  // A system it talks to is told by itself, with every line.
  const files = atlas.under(id)
  const talks = [...(state?.wires.systems.values() ?? [])].map(({ title, at }) => ({ title, at: at.filter(([path]) => files.includes(path)) })).filter(({ at }) => at.length)
  const isTold = ({ part: other }) => atlas.get(other).outside && talks.some(({ title }) => title === atlas.get(other).name)
  if (id !== '') for (const [dir, title] of [['from', 'Uses'], ['to', 'Used by']]) section(title, atlas.neighbours(id, dir).filter((one) => !isTold(one)).map((one) => roadLine(atlas, one, lines)))
  if (part.kind === 'folder') section('Holds', part.parts.map((child) => ({ child, one: atlas.get(child) })).map(({ child, one }) => (one.kind === 'file' ? `- ${one.path}, ${many(one.lines, 'line')}` : one.outside ? `- ${one.name}` : `- ${nameOf(atlas, child)}, ${many(one.files, 'file')}, ${many(one.lines, 'line')}`)))

  // What its files say of themselves.
  const said = files.flatMap((path) => (atlas.files.get(path).after ?? atlas.files.get(path).before).said.offers.map(([line, kind, text]) => ({ kind, text, at: `${path}:${line}` })))
  for (const [kind, title] of [['route', 'Answers'], ['page', 'Shows the pages'], ['command', 'Has the commands'], ['rpc', 'Offers the calls'], ['take', 'Takes the messages'], ['table', 'Stores'], ['setting', 'Reads the settings']]) section(title, said.filter((one) => one.kind === kind).map((one) => `- ${one.text} ${one.at}`))
  if (inside) section('In it, by their lines', inside, most * 4)
  else if (part.kind === 'file') section('Defines', (atlas.files.get(id).after ?? atlas.files.get(id).before).said.names.map(([line, name]) => `- ${name} :${line}`))
  section('Talks to', talks.map(({ title, at }) => `- ${title}: ${at.slice(0, 3).map(([path, line]) => `${path}:${line}`).join(', ')}`))

  const rules = (atlas.book?.rules ?? []).filter((rule) => [rule.from, rule.never, rule.only, rule.to].some((named) => named && atlas.at(named) !== null && (atlas.holds(atlas.at(named), id) || atlas.holds(id, atlas.at(named)))))
  section('Rules', id === '' ? [] : rules.map((rule) => `- ${wordsOf(atlas, ruleWords(atlas, rule))}${rule.why ? `: ${rule.why}` : ''}`))
  const found = id === '' ? [] : findingsOf(atlas, history).filter((one) => one.parts.some((at) => atlas.holds(id, at)))
  section('Worth mending', found.map((one) => `- ${wordsOf(atlas, one.say)}`))
  return out.join('\n')
}

// unreadOf says how much of a part of a very large project the map has by name only.
const unreadOf = ({ files, unread, kind }) => (!unread ? '' : kind === 'file' ? ' It was not read yet.' : ` Of these ${files - unread} were read, and the lines of the rest are a guess. What the rest uses is missing here: ask for one folder of it as a part, and it is read too.`)

// overviewWords tells a project, or one folder of it, part by part down to a depth: what each is for, and what it uses.
// together says of a crowded one which of its parts have most to do with each other (tales.js).
export function overviewWords(atlas, { of = '', depth = 2, most = 90, together = '' } = {}) {
  const top = atlas.get(of)
  const out = [`# ${of === '' ? atlas.name : nameOf(atlas, of)}`, `${many(top.files, 'file')}, ${many(top.lines, 'line')}: ${list(languagesOf(top).map(({ title, share }) => `${title} ${Math.round(share * 100)}%`), 4)}. Tests are left out.${unreadOf(top)}`]
  const { text } = aboutOf(atlas, of)
  if (text) out.push(text)

  // From the top down, a level at a time, so that a large project is cut at its details.
  const rows = []
  let level = top.parts.filter((id) => !atlas.get(id).outside)
  let left = 0
  for (let deep = 0; deep < depth && level.length; deep++) {
    const room = most - rows.length
    if (deep && level.length > room) {
      left = level.length
      break
    }
    rows.push(...level.slice(0, most))
    left = Math.max(0, level.length - most)
    level = level.flatMap((id) => atlas.get(id).parts.filter((child) => atlas.get(child).kind === 'folder'))
  }
  const shown = new Set(rows)
  const tell = (id, deep) => {
    if (!shown.has(id)) return
    const part = atlas.get(id)
    const about = aboutOf(atlas, id).text
    const layer = layerOf(atlas, id)
    const uses = atlas.neighbours(id, 'from').filter((one) => !one.soft).map((one) => titleOf(atlas, one.part))
    out.push(`${'  '.repeat(deep)}- ${nameOf(atlas, id)}: ${part.kind === 'file' ? many(part.lines, 'line') : `${many(part.files, 'file')}, ${many(part.lines, 'line')}`}${layer ? `, layer ${layer.title}` : ''}.${about ? ` ${closed(clip(about, 180))}` : ''}${uses.length ? ` Uses ${list(uses, 6)}.` : ''}`)
    part.parts.forEach((child) => tell(child, deep + 1))
  }
  if (together) out.push('', '## Which parts stand together', together)
  out.push('', '## Parts')
  top.parts.forEach((id) => tell(id, 0))
  if (left) out.push(`- and ${many(left, 'part')} deeper down or beside them: ask for one with its path`)
  const bare = bareOf(atlas, of)
  if (bare.length) out.push('', `Nobody has said yet what ${bare.length === 1 ? 'this part is' : `these ${bare.length} parts are`} for: ${list(bare, 12)}. undescribed tells what their code says, describe writes it down.`)
  if (of !== '') return out.join('\n')

  const { layers = [], rules = [], flows = [] } = atlas.book ?? {}
  if (layers.length) {
    out.push('', '## Layers, from the top: each may use those under it')
    const own = Object.groupBy([...atlas.parts.keys()].filter((id) => atlas.said(id).layer), (id) => atlas.said(id).layer)
    layers.forEach((layer, i) => out.push(`${i + 1}. ${layer.title}${layer.about ? `, ${clip(layer.about, 140)}` : ''}: ${list((own[layer.id] ?? []).map((id) => nameOf(atlas, id)), 12) || 'no part yet'}`))
  }
  if (rules.length) out.push('', '## Rules', ...rules.map((rule) => `- ${wordsOf(atlas, ruleWords(atlas, rule))}${rule.why ? `: ${rule.why}` : ''} (${rule.id})`))
  const systems = atlas.outside().filter((one) => one.sort !== 'package')
  if (systems.length) out.push('', '## Talks to', ...systems.map((one) => `- ${one.title}: from ${list([...new Set(one.at.map(({ path }) => atlas.files.has(atlas.at(path)) && nameOf(atlas, atlas.get(atlas.at(path)).over)).filter(Boolean))], 5)}`))
  if (flows.length) out.push('', '## Flows', ...flows.map((flow) => `- ${flow.title} (${flow.id}), ${many(flow.steps?.length ?? 0, 'step')}${flow.about ? `: ${clip(flow.about, 140)}` : ''}`))
  const found = findingsOf(atlas).filter((one) => one.level !== 'low')
  out.push('', `## Health`, found.length ? `${many(found.length, 'thing')} worth mending, health tells them: ${list(found.map((one) => wordsOf(atlas, one.say)), 4)}.` : 'Nothing that needs mending: no circles, and nothing against a rule or a layer.')
  return out.join('\n')
}

// bareOf are the folders in a part that nobody described and that say nothing of themselves, the largest at the top. One
// with a single file in it says enough by that file's name.
export function bareOf(atlas, of = '') {
  const inner = atlas.within(of).filter((id) => atlas.get(id).kind === 'folder' && !atlas.get(id).outside && atlas.get(id).files > 1)
  return inner.filter((id) => !aboutOf(atlas, id).text).sort((a, b) => atlas.get(a).deep - atlas.get(b).deep || atlas.get(b).lines - atlas.get(a).lines)
}

// digestWords is what the code of a part says of it, in few lines: enough to say what it is for.
export function digestWords(atlas, id) {
  const part = atlas.get(id)
  const files = atlas.under(id).map((path) => ({ path, ...(atlas.files.get(path).after ?? atlas.files.get(path).before) }))
  const asked = new Map()
  for (const link of atlas.linksOf(id, 'to')) for (const use of link.after) for (const name of use.names ?? []) asked.set(name, (asked.get(name) ?? 0) + 1)
  const wanted = [...asked].sort((a, b) => b[1] - a[1]).map(([name]) => name)
  const defined = files.flatMap(({ said }) => said.names.map(([, name]) => name))
  const offers = (kind) => files.flatMap(({ said }) => said.offers.filter(([, sort]) => sort === kind).map(([, , text]) => text))
  const near = (dir) => atlas.neighbours(id, dir).filter((one) => !one.soft).map((one) => titleOf(atlas, one.part))
  const rows = [
    ['files', list([...files].sort((a, b) => b.lines - a.lines).map(({ path, lines }) => `${path.slice(part.path.length + 1)} ${lines}`), 10)],
    ['others ask it for', list(wanted, 10)],
    ['defines', list([...new Set(defined)].filter((name) => !asked.has(name)), wanted.length ? 8 : 14)],
    ['answers', list(offers('route'), 8)],
    ['shows the pages', list(offers('page'), 8)],
    ['has the commands', list(offers('command'), 8)],
    ['offers the calls', list(offers('rpc'), 8)],
    ['takes the messages', list([...new Set(offers('take'))], 8)],
    ['stores', list([...new Set(offers('table'))], 8)],
    ['reads the settings', list([...new Set(offers('setting'))], 6)],
    ['uses', list(near('from'), 8)],
    ['used by', list(near('to'), 8)],
  ]
  return [`## ${id}`, `${many(part.files, 'file')}, ${many(part.lines, 'line')}, ${list(languagesOf(part).map((one) => one.title), 2)}`, ...rows.filter(([, text]) => text).map(([what, text]) => `${what}: ${text}`)].join('\n')
}

// linkWords tells every line on which one part uses another, or how one comes to the other.
export function linkWords(atlas, from, to, { most = 60 } = {}) {
  const lines = (links) => links.flatMap((link) => (link.after.length ? link.after : link.before).map((use) => `- ${use.from}${use.line > 0 ? `:${use.line}` : ''} → ${atlas.get(link.to).outside ? titleOf(atlas, link.to) : use.to}${KINDS[use.kind] ? ` (${KINDS[use.kind]})` : ''}${use.names?.length ? `: ${list(use.names, 8)}` : use.text ? `: ${clip(use.text, 120)}` : ''}${link.was ? ` [${link.was}]` : ''}`))
  const one = (a, b) => {
    const road = atlas.road(a, b)
    if (!road) return null
    const all = lines(road.links)
    return [`${nameOf(atlas, a)} uses ${nameOf(atlas, b)}, on ${many(all.length, 'line')}:`, ...all.slice(0, most), ...(all.length > most ? [`- and ${all.length - most} more: name a part inside one of them`] : [])].join('\n')
  }
  const way = (a, b) => {
    const parts = wayBetween(atlas, a, b)
    return parts && `${titleOf(atlas, a)} comes to ${titleOf(atlas, b)} by way of others: ${wayWords(atlas, parts)}\n${stepWords(atlas, filesBetween(atlas, a, b))}`
  }
  const [there, back] = [one(from, to), one(to, from)]
  if (there && back) return `${there}\n\nAnd the other way, so they need each other:\n${back}`
  if (there || back) return there ?? `${titleOf(atlas, from)} does not use ${titleOf(atlas, to)} itself. It is the other way:\n${back}`
  return [way(from, to), way(to, from)].filter(Boolean).join('\n\n') || `Nothing in the code${atlas.root.unread ? ' that was read' : ''} joins ${nameOf(atlas, from)} and ${nameOf(atlas, to)}, in either direction, not even by way of others.`
}
const stepWords = (atlas, files) => files.slice(1).map((path, i) => `- ${usesOf((atlas.from.get(files[i]) ?? []).filter((link) => link.to === path), 1)} → ${path}`).join('\n')

// changeWords tells a comparison: what it does to the architecture, the note somebody wrote, and in which parts it
// changed how much.
export function changeWords(atlas, compare, { most = 6 } = {}) {
  const parts = atlas.root.parts.flatMap(function inner(id) {
    const part = atlas.get(id)
    if (!part.changed) return []
    const deeper = part.parts.filter((child) => atlas.get(child).kind === 'folder' && atlas.get(child).changed)
    const own = part.parts.filter((child) => atlas.get(child).kind === 'file' && atlas.get(child).changed)
    return [...(own.length || part.kind === 'file' ? [{ id, own }] : []), ...deeper.flatMap(inner)]
  })
  const say = ({ id, own }) => {
    const files = own.length ? own : [id]
    const [more, less] = files.reduce(([a, b], path) => [a + atlas.get(path).more, b + atlas.get(path).less], [0, 0])
    return `- ${nameOf(atlas, id)}: +${more} −${less}, ${list(files.map((path) => `${baseOf(path)}${atlas.get(path).was === 'changed' ? '' : ` (${atlas.get(path).was})`}`), 8)}`
  }
  const { bad, note } = { bad: compare.changes.filter((one) => one.tone === 'bad').length, note: atlas.book?.notes[noteKey(compare)] }
  return [markdownOf({ compare, atlas, book: atlas.book, most }).trimEnd(), '', '### Where its lines are', '', ...parts.slice(0, 40).map(say), ...(parts.length > 40 ? [`- and ${parts.length - 40} parts more`] : []), '', `${bad ? `${many(bad, 'change')} ${bad === 1 ? 'goes' : 'go'} against the architecture. ` : ''}${note ? 'It has a note already; explain writes another in its place.' : 'It has no note yet: explain writes one.'}`].join('\n')
}

// keyFor is a finding's name as an AI is told it, short enough to give back: that of a circle names all the files in it.
// isKey takes either.
export const keyFor = (id) => (id.length > 60 ? `${id.split(' ')[0].slice(0, 12)}~${hash(id).slice(0, 10)}` : id)
export const isKey = (id, key) => id === key || keyFor(id) === key

// foundWords is a finding: what it is, why it matters, what would mend it, and where.
export function foundWords(atlas, one, { most = 6 } = {}) {
  const say = (words) => (Array.isArray(words) ? wordsOf(atlas, words) : words)
  const at = placesOf(one.at)
  return [`- ${wordsOf(atlas, one.say)}`, `  Why: ${say(one.why)}`, `  To mend it: ${say(one.mend)}`, ...(at.length ? [`  At: ${list(at, most)}`] : []), `  Its key: ${keyFor(one.id)}`].join('\n')
}

// wayWords is a way through the project, part by part: 'a → b → c'.
export const wayWords = (atlas, way) => way.map((id) => (atlas.get(id).kind === 'file' ? baseOf(id) : titleOf(atlas, id))).join(' → ')

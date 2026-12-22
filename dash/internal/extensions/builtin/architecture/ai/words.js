// words.js: the architecture in words, for an AI to read and to go with a message: the whole project, one part of it,
// and what joins two. Paths are whole and a place is path:line, so that each can be opened.
import { wordsOf } from '../map/compare.js'
import { findingsOf } from '../map/health.js'
import { aboutOf, many, titleOf } from '../map/names.js'
import { layerOf, ruleWords } from '../map/rules.js'
import { languagesOf } from '../map/sorts.js'
import { placesOf } from '../map/told.js'
import { baseOf } from '../read/resolve.js'

const list = (some, most, more = 'more') => `${some.slice(0, most).join(', ')}${some.length > most ? ` and ${some.length - most} ${more}` : ''}`

// nameOf is a part's name with its path: Orders (services/api/src/orders).
export function nameOf(atlas, id) {
  const title = titleOf(atlas, id)
  const part = atlas.get(id)
  if (!part || part.outside || id === '') return title
  return title === part.path ? part.path : `${title} (${part.path})`
}

// usesOf are the lines on which some links stand, the first of each file: 'path:4 insertOrder, holdStock'.
export function usesOf(links, most = 3) {
  const lines = links.flatMap((link) => (link.after.length ? link.after : link.before).map((use) => `${use.from}${use.line > 0 ? `:${use.line}` : ''}${use.names?.length ? ` ${list(use.names, 4)}` : use.text ? ` ${use.text}` : ''}`))
  return `${lines.slice(0, most).join('; ')}${lines.length > most ? `; ${lines.length - most} more` : ''}`
}
const KINDS = { type: 'types only', call: 'over its addresses', said: 'written on the map', late: 'loaded when needed', name: 'by name in a text', const: 'text only' }
const roadLine = (atlas, { part, links, kind }, most) => `- ${nameOf(atlas, part)}${KINDS[kind] ? `, ${KINDS[kind]}` : ''}: ${usesOf(links, most)}`

// partWords tells all of one part.
export function partWords(atlas, id, { most = 12, lines = 3, history = null } = {}) {
  const part = atlas.get(id)
  const state = atlas.after ?? atlas.before
  const about = aboutOf(atlas, id)
  const layer = layerOf(atlas, id)
  const out = [`## ${titleOf(atlas, id)}`]
  if (part.outside) out.push(`Outside the project: ${part.sort ?? 'a package'}.`)
  else if (part.kind === 'file') out.push(`${part.path}: a file of ${many(part.lines, 'line')}, in ${nameOf(atlas, part.over)}.${layer ? ` Layer: ${layer.title}.` : ''}`)
  else out.push(`${part.path || 'The whole project'}: ${many(part.files, 'file')}, ${many(part.lines, 'line')}, ${list(languagesOf(part).map((one) => one.title), 3)}${part.over ? `, in ${nameOf(atlas, part.over)}` : ''}.${layer ? ` Layer: ${layer.title}.` : ''}`)
  if (about.text) out.push(about.text)
  if (part.was) out.push(`In this comparison it is ${part.was}.`)

  const section = (title, rows) => rows.length && out.push('', `${title}:`, ...rows.slice(0, most), ...(rows.length > most ? [`- and ${rows.length - most} more`] : []))
  if (id !== '') for (const [dir, title] of [['from', 'Uses'], ['to', 'Used by']]) section(title, atlas.neighbours(id, dir).map((one) => roadLine(atlas, one, lines)))
  if (part.kind === 'folder') section('Holds', part.parts.map((child) => ({ child, one: atlas.get(child) })).map(({ child, one }) => (one.kind === 'file' ? `- ${one.path}, ${many(one.lines, 'line')}` : one.outside ? `- ${one.name}` : `- ${nameOf(atlas, child)}, ${many(one.files, 'file')}, ${many(one.lines, 'line')}`)))

  // What its files say of themselves.
  const files = atlas.under(id)
  const said = files.flatMap((path) => (atlas.files.get(path).after ?? atlas.files.get(path).before).said.offers.map(([line, kind, text]) => ({ kind, text, at: `${path}:${line}` })))
  for (const [kind, title] of [['route', 'Answers'], ['rpc', 'Offers the calls'], ['table', 'Stores'], ['setting', 'Reads the settings']]) section(title, said.filter((one) => one.kind === kind).map((one) => `- ${one.text} ${one.at}`))
  if (part.kind === 'file') section('Defines', (atlas.files.get(id).after ?? atlas.files.get(id).before).said.names.map(([line, name]) => `- ${name} :${line}`))
  const talks = [...(state?.wires.systems.values() ?? [])].map(({ title, at }) => ({ title, at: at.filter(([path]) => files.includes(path)) })).filter(({ at }) => at.length)
  section('Talks to', talks.map(({ title, at }) => `- ${title}: ${at.slice(0, 3).map(([path, line]) => `${path}:${line}`).join(', ')}`))

  const rules = (atlas.book?.rules ?? []).filter((rule) => [rule.from, rule.never, rule.only, rule.to].some((named) => named && atlas.at(named) !== null && (atlas.holds(atlas.at(named), id) || atlas.holds(id, atlas.at(named)))))
  section('Rules', id === '' ? [] : rules.map((rule) => `- ${wordsOf(atlas, ruleWords(atlas, rule))}${rule.why ? `: ${rule.why}` : ''}`))
  const found = id === '' ? [] : findingsOf(atlas, history).filter((one) => one.parts.some((at) => atlas.holds(id, at)))
  section('Worth mending', found.map((one) => `- ${wordsOf(atlas, one.say)}`))
  return out.join('\n')
}

// foundWords is a finding: what it is, why it matters, what would mend it, and where.
export function foundWords(atlas, one, { most = 6 } = {}) {
  const say = (words) => (Array.isArray(words) ? wordsOf(atlas, words) : words)
  const at = placesOf(one.at)
  return [`- ${wordsOf(atlas, one.say)}`, `  Why: ${say(one.why)}`, `  To mend it: ${say(one.mend)}`, ...(at.length ? [`  At: ${list(at, most)}`] : []), `  Its key: ${one.id}`].join('\n')
}

// wayWords is a way through the project, part by part: 'a → b → c'.
export const wayWords = (atlas, way) => way.map((id) => (atlas.get(id).kind === 'file' ? baseOf(id) : titleOf(atlas, id))).join(' → ')

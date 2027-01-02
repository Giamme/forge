// delta.js: what a change says of a requirement, put into the change's file for that spec, in the section where OpenSpec
// looks for it, or taken out of it. All else in the file stays as it is.
import { linesOf, paperOf } from '../read/paper.js'
import { partsOf } from '../read/spec.js'
import { laid } from './lines.js'

const HEADS = { added: '## ADDED Requirements', modified: '## MODIFIED Requirements', removed: '## REMOVED Requirements', renamed: '## RENAMED Requirements' }
const ORDER = Object.keys(HEADS)
export const TITLE = '# Spec Delta' // as OpenSpec's own template begins

// ---- a requirement as text

const MARKED = /^(?:[-*+]\s+)?(?:(\*\*|__)(given|when|then|and|but):?\1:?|(GIVEN|WHEN|THEN|AND|BUT)\b:?)\s*/i
// stepLines are the lines of one step. What stands on further lines of it goes on as AND. Who writes the step's own word
// again in its words gets it once.
function stepLines(step, text) {
  return text.split('\n').map((line) => line.trim()).filter(Boolean).map((line, i) => {
    const [mark = '', , fat, loud] = MARKED.exec(line) ?? []
    const word = (fat ?? loud ?? '').toLowerCase()
    const isMark = fat || loud === word.toUpperCase() || (i ? /^(?:and|but)$/ : new RegExp(`^${step}$`)).test(word)
    const words = (isMark && mark ? line.slice(mark.length) : line.replace(/^[-*+]\s+/, '')).trim()
    return `- **${i ? (isMark && word === 'but' ? 'BUT' : 'AND') : step.toUpperCase()}** ${words}`
  })
}

// scenarioText is a scenario as it stands in a file: one that was read keeps its own letters.
export const scenarioText = ({ raw, name, ...steps }) => raw ?? [`#### Scenario: ${name}`, ...['given', 'when', 'then'].flatMap((step) => stepLines(step, steps[step] ?? ''))].join('\n')

export const requirementText = ({ name, text, scenarios }) => [`### Requirement: ${name}\n${text.trim()}`.trimEnd(), ...scenarios.map(scenarioText)].join('\n\n')

// blocksOf are the parts of the file that say something, each with the section that it belongs to: [{kind, block}]. One that
// gets another name and other words at once is said in two.
function blocksOf(one) {
  const { kind, name, was, reason, migration } = one
  const named = { kind: 'renamed', block: `- FROM: \`### Requirement: ${was}\`\n- TO: \`### Requirement: ${name}\`` }
  if (kind === 'renamed') return [named]
  if (kind === 'removed') return [{ kind, block: `### Requirement: ${name}\n**Reason**: ${reason.trim()}\n**Migration**: ${migration.trim()}` }]
  return [...(kind === 'modified' && was && was !== name ? [named] : []), { kind, block: requirementText(one) }]
}

// ---- where it stands

// dropped is the file without one of its parts. A section that has nothing left in it goes too.
function dropped(text, { line, end }) {
  const { paper, sections } = partsOf(text)
  const section = sections.find((one) => one.line < line && one.end >= line)
  const isAlone = section && !paper.lines.slice(section.line, line - 1).concat(paper.lines.slice(end, section.end)).some((own) => own.trim())
  return laid(paper.lines, isAlone ? section.line : line, isAlone ? section.end : end, []).join('\n')
}

// placed puts a part into its section: in the place of the one that is there, else after the last one. A section that is not
// there yet comes where OpenSpec has it in its own files.
function placed(text, { kind, block }, there) {
  const { paper, sections } = partsOf(text)
  const own = block.split('\n')
  if (there) return laid(paper.lines, there.line, there.end, own).join('\n')
  const section = sections.find((one) => one.kind === kind)
  if (section) return laid(paper.lines, section.end + 1, section.end, own).join('\n')
  const next = sections.find((one) => ORDER.indexOf(one.kind) > ORDER.indexOf(kind))
  const at = next?.line ?? paper.lines.length + 1
  return laid(paper.lines, at, at - 1, [HEADS[kind], '', ...own]).join('\n')
}

// about are the parts of a file that say something of a requirement, by any name that it has there: the old one or the new.
function about(deltas, ...names) {
  const all = new Set(names.filter(Boolean))
  for (const { was, name } of deltas) if (was && (all.has(was) || all.has(name))) all.add(was).add(name)
  return deltas.filter(({ name, was }) => all.has(name) || all.has(was))
}

// withRequirement is the file with what a change says of a requirement from now on, in place of all that it said of it
// before: {kind, name, was, text, scenarios}, and reason and migration for one that is removed. was is the name that it has
// in the spec, or had in this change, where that is another.
export function withRequirement(text, one) {
  const blocks = blocksOf(one)
  let now = text.trim() ? text : TITLE
  // What has no place any more goes first, and one that stood there twice. Of the rest each part gives way to its new words.
  const left = []
  for (;;) {
    const own = about(partsOf(now).deltas, one.name, one.was)
    const over = own.findLast(({ kind }, i) => !blocks.some((block) => block.kind === kind) || own.findIndex((other) => other.kind === kind) < i)
    if (!over) {
      left.push(...own.map(({ kind, name }) => `${kind} ${name}`))
      break
    }
    now = dropped(now, over)
  }
  for (const block of blocks) now = placed(now, block, partsOf(now).deltas.find(({ kind, name }) => kind === block.kind && left.includes(`${kind} ${name}`)))
  return now
}

// withoutRequirement is the file with nothing about a requirement, or '' where it says nothing of any then.
export function withoutRequirement(text, name) {
  let now = text
  const names = about(partsOf(text).deltas, name).flatMap((one) => [one.name, one.was])
  for (;;) {
    const all = partsOf(now).deltas
    const own = all.find((one) => names.includes(one.name))
    if (!own) return all.length ? now : ''
    now = dropped(now, own)
  }
}

// withName is the file with another name for a requirement of the spec: was is the one that it has there. With that very name
// the file says nothing of a new one any more.
export function withName(text, was, name) {
  const now = text.trim() ? text : TITLE
  const there = partsOf(now).deltas.find((one) => one.kind === 'renamed' && one.was === was)
  if (name !== was) return placed(now, blocksOf({ kind: 'renamed', was, name })[0], there)
  return there ? dropped(now, there) : now
}

// withPurpose is the file with what a new spec is for, in the section that comes first.
export function withPurpose(text, purpose) {
  const { lines, heads } = paperOf(text.trim() ? text : TITLE)
  const own = heads.find(({ depth, title }) => depth === 2 && /^purpose$/i.test(title))
  const first = heads.find(({ depth }) => depth === 2)?.line ?? lines.length + 1
  return laid(lines, own?.line ?? first, own?.end ?? first - 1, ['## Purpose', '', ...linesOf(purpose.trim())]).join('\n')
}

// ---- what nobody named

// filled has a requirement say all that it is to say. What is left out stays as the change has it so far, or as the spec
// does: a change replaces all of a requirement, so a scenario that it does not name would be lost.
//   one     {kind, name, was, text, scenarios: those that are new or others, drop: names of those that go}
//   own     what the change says of it now, or null
//   old     the requirement in the spec, or null
export function filled({ text, scenarios = [], drop = [], ...one }, own, old) {
  const so = own && ['added', 'modified'].includes(own.kind) ? own : null
  const now = new Map([...(one.kind === 'modified' ? (old?.scenarios ?? []) : []), ...(so?.scenarios ?? []), ...scenarios].map((scenario) => [scenario.name, scenario]))
  for (const name of drop) now.delete(name)
  return { ...one, text: text ?? so?.text ?? old?.text ?? '', scenarios: [...now.values()] }
}

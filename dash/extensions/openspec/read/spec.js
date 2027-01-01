// spec.js: what a spec says, and what a change does to one: requirements, each with its scenarios, and what becomes of them.
import { bare, between, paperOf, partOf } from './paper.js'

const REQUIREMENT = /^###\s*Requirement:\s*(.+)\s*$/i
const LISTED = /^\s*[-*+]\s*`?###\s*Requirement:\s*(.+?)`?\s*$/
const RENAMED = /^\s*[-*+]?\s*(FROM|TO):\s*`?###\s*Requirement:\s*(.+?)`?\s*$/
const SECTION = /^(added|modified|removed|renamed) requirements$/i
const FAT_STEP = /^\s*(?:[-*+]\s+)?(\*\*|__)(given|when|then|and|but):?\1:?\s*(.*)$/i
const BARE_STEP = /^\s*(?:[-*+]\s+)?()(GIVEN|WHEN|THEN|AND|BUT)\b:?\s*(.*)$/

// stepsIn reads the lines of a scenario: [{word, text, line}], word is given, when, then, and or but. What goes on in the
// lines below a step belongs to it. more is what stands before the first one, or all of it where there is none.
function stepsIn({ lines, code }, from, to) {
  const steps = []
  const more = []
  for (let n = from; n <= to; n++) {
    const line = lines[n - 1]
    const [, , word, text] = (!code[n - 1] && (FAT_STEP.exec(line) ?? BARE_STEP.exec(line))) || []
    if (word) steps.push({ word: word.toLowerCase(), text, line: n })
    else if (steps.length) steps.at(-1).text += `\n${line}`
    else more.push(line)
  }
  for (const step of steps) step.text = step.text.trimEnd().replace(/\n {1,4}/g, '\n')
  return { steps, more: more.join('\n').trim() }
}

// scenariosIn are those of a requirement: every heading of the fourth depth is one, as OpenSpec has it. One with nothing
// under it is not counted there, and is empty here. raw is all of it as it stands in the file.
function scenariosIn(paper, from, to) {
  return paper.heads
    .filter(({ depth, line }) => depth === 4 && line >= from && line <= to)
    .map(({ title, line, end }) => {
      const last = Math.min(end, to)
      const { steps, more } = stepsIn(paper, line + 1, last)
      return { name: title.replace(/^Scenario:\s*/i, '').trim(), line, end: last, raw: between(paper, line, last), steps, more, empty: !steps.length && !more }
    })
}

// requirementAt is the one that begins on a line and goes to another: {name, line, end, raw, text, scenarios}. raw is all of
// it as it stands in the file, text what stands before its first scenario.
function requirementAt(paper, name, line, end) {
  const head = paper.heads.find((one) => one.depth === 4 && one.line > line && one.line <= end)
  return { name, line, end, raw: between(paper, line, end), text: between(paper, line + 1, head ? head.line - 1 : end), scenarios: scenariosIn(paper, line + 1, end) }
}

// named are the requirements between two lines, each up to the next one.
function named(paper, from, to) {
  const at = []
  for (let n = from; n <= to; n++) {
    const [, name] = (!paper.code[n - 1] && REQUIREMENT.exec(paper.lines[n - 1])) || []
    if (name) at.push({ name: bare(name), line: n })
  }
  return at.map(({ name, line }, i) => requirementAt(paper, name, line, at[i + 1] ? at[i + 1].line - 1 : to))
}

// specOf reads openspec/specs/<spec>/spec.md: {purpose, requirements}. A heading of the third depth under Requirements is
// one there, also without the word.
export function specOf(text) {
  const paper = paperOf(text)
  const all = paper.heads.find(({ depth, title }) => depth === 2 && /^requirements$/i.test(title))
  const heads = all ? paper.heads.filter(({ depth, line }) => depth === 3 && line > all.line && line <= all.end) : []
  return {
    purpose: partOf(paper, 'purpose'),
    requirements: heads.map(({ title, line, end }) => requirementAt(paper, bare(title.replace(/^Requirement:\s*/i, '')), line, end)),
  }
}

const KINDS = { added: 'New', modified: 'Changed', removed: 'Removed', renamed: 'Renamed' }
export const titleOf = ({ kind, was }) => (was && kind === 'modified' ? 'Renamed and changed' : KINDS[kind])

// deltaOf reads openspec/changes/<change>/specs/<spec>/spec.md: what becomes of the requirements of that spec. purpose is
// there for a spec that is new, sections counts those of the four kinds, and wrong are requirements that OpenSpec would
// leave out: [{level, line, name, says}].
//   [{kind: added, modified, removed or renamed, name, was, line, end, text, scenarios}]
export function deltaOf(text) {
  const { paper, sections, deltas, wrong } = partsOf(text)
  return { purpose: partOf(paper, 'purpose'), deltas: joined(deltas), sections: sections.filter(({ kind }) => kind).length, wrong }
}

// partsOf takes such a file apart: {paper, sections: [{kind, title, line, end}], deltas, wrong}. kind is '' for a section that
// is none of the four, and a requirement that gets another name and other words at once is two deltas here, as in the file.
export function partsOf(text) {
  const paper = paperOf(text)
  const { lines, code, heads } = paper
  const deltas = []
  const wrong = []
  const own = heads.filter(({ depth }) => depth === 2)
  const sections = own.map(({ title, line }, i) => ({ kind: SECTION.exec(title)?.[1].toLowerCase() ?? '', title, line, end: (own[i + 1]?.line ?? lines.length + 1) - 1 }))
  const lost = (from, to, under, level = 'warning') => {
    for (const { name, line } of named(paper, from, to)) wrong.push({ level, line, name, says: `“${name}” stands ${under}, where OpenSpec does not look for it` })
  }
  lost(1, (sections[0]?.line ?? lines.length + 1) - 1, 'above the first section')
  const unpaired = ({ name, line }) => wrong.push({ level: 'error', line, name, says: `“${name}” is to be renamed, and no TO says into what` })
  for (const { kind, title, line, end } of sections) {
    // One that sounds like a section of OpenSpec's was meant as one.
    if (!kind) {
      lost(line + 1, end, `under “${title}”`, /\brequirements?$/i.test(title) ? 'error' : 'warning')
      continue
    }
    if (kind !== 'renamed') deltas.push(...named(paper, line + 1, end).map((one) => ({ kind, was: null, ...one })))
    let from = null
    for (let n = line + 1; n <= end; n++) {
      if (code[n - 1]) continue
      const [, listed] = (kind === 'removed' && LISTED.exec(lines[n - 1])) || []
      if (listed) deltas.push({ kind, was: null, name: bare(listed), line: n, end: n, raw: '', text: '', scenarios: [] })
      const [, side, name] = (kind === 'renamed' && RENAMED.exec(lines[n - 1])) || []
      if (!side) continue
      if (side === 'FROM') {
        if (from) unpaired(from)
        from = { name: bare(name), line: n }
      } else if (from) {
        deltas.push({ kind, was: from.name, name: bare(name), line: from.line, end: n, raw: '', text: '', scenarios: [] })
        from = null
      } else wrong.push({ level: 'error', line: n, name: bare(name), says: `“${bare(name)}” is a new name, and no FROM before it says of what` })
    }
    if (from) unpaired(from)
  }
  return { paper, sections, deltas, wrong }
}

// joined has one thing for a requirement that gets another name and other words at once: a change says both apart.
function joined(deltas) {
  const other = (one) => one.kind === 'renamed' && deltas.find(({ kind, name }) => kind === 'modified' && name === one.name)
  const names = new Map(deltas.filter(other).map(({ name, was }) => [name, was]))
  return deltas.filter((one) => !other(one)).map((one) => (one.kind === 'modified' && names.has(one.name) ? { ...one, was: names.get(one.name) } : one))
}

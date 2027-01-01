// check.js: what OpenSpec says of a change, by its own rules (openspec validate), so that the page says it while somebody
// types, and where the command is not installed. What the command says itself counts more (desk/command.js).
//
// A fault is {level, says, path, line, name}. An error is refused by both commands, validate and archive. What only archive
// refuses is "blocks": another change that is still open may mend it, by what it does to the same spec. A warning is refused
// only by who asks for it (--strict). of says that it is about the text of a requirement, and drops names the scenarios of the
// spec that it leaves out.
import { against, before } from './against.js'
import { codeIn } from './paper.js'

const WORD = /\b(?:SHALL|MUST)\b/
const LONG = 500 // letters of a requirement that OpenSpec finds too many
const named = (scenarios) => (scenarios.length === 1 ? `the scenario “${scenarios[0].name}”` : `the scenarios ${scenarios.map(({ name }) => `“${name}”`).join(', ')}`)

// bodyOf is what a requirement says by itself: no code, no empty line, and no line such as **Priority**: high, unless there is
// nothing else.
function bodyOf(text) {
  const lines = text.split('\n')
  const code = codeIn(lines)
  const all = lines.filter((line, i) => !code[i] && line.trim()).map((line) => line.trim())
  const own = all.filter((line) => !/^\*\*[^*]+\*\*:/.test(line))
  return (own.length ? own : all).join('\n')
}

// ofRequirement are the faults of one that is new or changed, by itself. old is the same as the spec has it, or null.
export function ofRequirement({ name, text, line, scenarios }, old = null) {
  const wrong = []
  const say = (level, says, at = line, more = {}) => wrong.push({ level, says, line: at, name, ...more })
  const ofText = (level, says) => say(level, says, line, { of: 'text' })
  const body = bodyOf(text)
  if (!body) ofText('error', 'It says nothing yet')
  else if (!WORD.test(body)) ofText('warning', 'It has no SHALL or MUST in it')
  if (body.length > LONG && body.length > (old ? bodyOf(old.text).length : 0)) ofText('warning', `It is longer than ${LONG} letters: say one thing in it, and the rest in scenarios`)
  if (!scenarios.some(({ empty }) => !empty)) say('error', 'It has no scenario')
  for (const { name: title, line: at, empty, steps } of scenarios) {
    const has = (...words) => steps.some(({ word }) => words.includes(word))
    if (empty) say('warning', `The scenario “${title}” says nothing`, at)
    else if (!has('when', 'given') || !has('then')) say('warning', `The scenario “${title}” has no ${has('when', 'given') ? 'THEN' : has('then') ? 'WHEN' : 'WHEN and no THEN'}`, at)
  }
  return wrong
}

// among are the faults of the requirements of one file among each other: the same one twice, or in two sections that
// say different things of it.
function among(deltas) {
  const wrong = []
  const by = Map.groupBy(deltas, ({ name }) => name)
  const olds = new Map(deltas.filter(({ was }) => was).map((one) => [one.was, one]))
  for (const [name, all] of by) {
    const [, again] = all
    const kinds = [...new Set(all.map(({ kind }) => kind))]
    if (again) wrong.push({ level: 'error', line: again.line, name, says: kinds.length > 1 ? `“${name}” is ${kinds.join(' and ')} in one file` : `“${name}” stands there twice` })
    const renamed = olds.get(name)
    if (renamed && renamed !== all[0]) wrong.push({ level: 'error', line: all[0].line, name, says: `“${name}” is called “${renamed.name}” from this change on: use the new name` })
  }
  return wrong
}

// clash says why a change cannot go into a spec as that is now, or ''. What the spec has already just so is no clash: it was
// written there before the change was archived.
const alike = (a, b) => a.toLowerCase().replace(/\s+/g, ' ') === b.toLowerCase().replace(/\s+/g, ' ')
function clash({ kind, name, was, raw }, spec, now) {
  const has = (one) => now?.requirements.find((other) => other.name === one)
  const near = (one) => now?.requirements.find((other) => other.name !== one && alike(other.name, one))
  const typed = (one) => (near(one) ? ` It has “${near(one).name}”.` : '')
  if (kind === 'added') {
    const own = has(name)
    return own ? (own.raw === raw ? '' : `The spec has “${name}” already, and says something else there`) : near(name) ? `The spec has “${near(name).name}” already, which is the same name` : ''
  }
  if (kind === 'removed') return has(name) || !near(name) ? '' : `The spec has no “${name}”.${typed(name)}`
  if (!now) return `There is no spec ${spec} yet, so nothing in it can be ${kind}`
  if (kind === 'renamed' || was) return has(was) || has(name) ? '' : `The spec has no requirement “${was}”.${typed(was)}`
  return has(name) ? '' : `The spec has no requirement “${name}”.${typed(name)}`
}

// ofChange are the faults of a whole one. specOf(id) is a spec as it is now, or null. stray are files under specs/ that
// OpenSpec does not read.
export function ofChange(change, specOf) {
  const wrong = []
  for (const path of change.stray ?? []) wrong.push({ level: 'error', path, line: 1, says: `OpenSpec does not read ${path}: what a change does to a spec stands in specs/<its name>/spec.md` })
  for (const { spec, path, deltas, sections, wrong: lost } of change.specs) {
    const now = specOf(spec)
    const say = (one) => wrong.push({ path, ...one })
    for (const one of lost) say(one)
    if (!deltas.length) say({ level: 'error', line: 1, says: sections ? 'Its sections name no requirement' : 'It has no section that says what becomes of a requirement, such as “## ADDED Requirements”' })
    for (const one of among(deltas)) say(one)
    for (const delta of deltas) {
      const { kind, name, line } = delta
      const old = before(delta, now)
      if (kind === 'added' || kind === 'modified') for (const one of ofRequirement(delta, old)) say(one)
      const gone = kind === 'modified' ? against(delta, now).scenarios.filter((one) => one.how === 'gone' || (one.old && one.old.name !== one.name)).map((one) => one.old) : []
      if (gone.length) say({ level: 'error', line, name, says: `It leaves out ${named(gone)} of the spec. OpenSpec lets nobody drop one that way: keep it, or remove the requirement and add one with another name`, drops: gone.map((one) => one.name) })
      const says = clash(delta, spec, now)
      if (says) say({ level: 'blocks', line, name, says })
    }
  }
  return wrong
}

export const isRefused = ({ level }) => level === 'error' || level === 'blocks'

// isOf says whether a fault is about a requirement. OpenSpec's own words have no name apart: they say it, or the line.
export const isOf = (delta) => ({ name, line, says }) => (name ? name === delta.name : line ? line >= delta.line && line <= delta.end : says.includes(`"${delta.name}"`))

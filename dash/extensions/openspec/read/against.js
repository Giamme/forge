// against.js: a change held against the specs as they are now: what a requirement said before, which of its scenarios are
// new, are others or go, and which other open change touches the same one.
import { deltasOf } from './change.js'

const same = (a, b) => a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim()
const stepsOf = ({ steps, more }) => [more, ...steps.map(({ word, text }) => `${word} ${text}`)].join('\n')

// before is the requirement that a delta is about, as the spec has it now, or null.
export const before = ({ kind, name, was }, spec) => (kind === 'added' ? null : (spec?.requirements.find((one) => one.name === (was ?? name)) ?? null))

// against says what a delta does to a requirement: {old, scenarios: [{how, old, ...}]}. how is new, other or same, and gone
// for one that the spec has and the change does not: what a change says of a requirement takes the place of all of it.
export function against(delta, spec) {
  const old = before(delta, spec)
  const left = [...(old?.scenarios ?? [])]
  const take = (test) => {
    const at = left.findIndex(test)
    return at < 0 ? null : left.splice(at, 1)[0]
  }
  if (delta.kind === 'removed' || delta.kind === 'renamed') return { old, scenarios: left.map((one) => ({ ...one, how: delta.kind === 'removed' ? 'gone' : 'same', old: one })) }
  const named = delta.scenarios.map((one) => ({ one, was: take(({ name }) => name === one.name) }))
  // One with another name and the same steps got that name.
  const scenarios = named.map(({ one, was }) => {
    const from = was ?? take((other) => same(stepsOf(other), stepsOf(one)))
    return { ...one, old: from, how: !from ? 'new' : from.name === one.name && same(stepsOf(from), stepsOf(one)) ? 'same' : 'other' }
  })
  if (!old) return { old, scenarios: scenarios.map((one) => ({ ...one, how: 'new' })) }
  return { old, scenarios: [...scenarios, ...left.map((one) => ({ ...one, how: 'gone', old: one }))] }
}

const keysOf = (change) => new Map(deltasOf(change).flatMap(({ spec, name, was }) => [name, was].filter(Boolean).map((one) => [`${spec}\n${one}`, { spec, name: one }])))

// shared are the other open changes that touch a requirement which this one touches too: [{change, requirements: [{spec, name}]}].
export function shared(change, others) {
  const own = keysOf(change)
  return others.filter((one) => one !== change && one.name !== change.name).flatMap((other) => {
    const both = [...keysOf(other)].filter(([key]) => own.has(key)).map(([, what]) => what)
    return both.length ? [{ change: other, requirements: both }] : []
  })
}

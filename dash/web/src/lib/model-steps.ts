// What the field that finds a model suggests for what is written in it (panels/spec-finder.tsx), a step at a time: models by
// any part of their names, then the efforts of the one that is written out, then where it runs, where several harnesses here
// have it. A name that no list here has is taken as it is written: it is asked where it runs, and then the effort that it
// takes there. Each row is a whole spec, so that Enter takes one at any step.
import { aboutChoice, findModels, type Found, type Models } from './model-search'
import { DEFAULT_EFFORT, specOf, startEffort, type Choice } from './profile-draft'
import { closeTo } from './words'

export interface Suggested extends Found {
  group?: string
  next?: string // what Tab writes, to go on from there
  own?: boolean // one that the person wrote down
  usual?: boolean // the one to begin with, where it is not the first
  name?: string // not a model yet: this name, taken as it is written
}

interface Lists {
  routed: readonly string[] // those of forge's profiles
  own: readonly string[]
  literal?: string // the name that is taken as it is written, whatever is called like it
}

const split = (text: string) => text.split(/[\s:]+/).filter(Boolean)

const aliasOf = (spec: string) => spec.split(':')[0]

// isKnown says whether a list here has a model of that name.
export const isKnown = (alias: string, { choices, scan }: Models): boolean => choices.some((one) => one.alias === alias) || !!scan?.models.some((one) => one.alias === alias)

// harnessesHere are those on this computer.
const harnessesHere = ({ scan }: Models): string[] => Object.entries(scan?.harnesses ?? {}).flatMap(([name, { path }]) => (path ? [name] : []))

// effortsOn are the efforts that a harness takes for a model that no list has: those of its model with the most.
export const effortsOn = (harness: string, { choices }: Models): string[] =>
  choices.filter((one) => one.harness === harness).reduce<string[]>((most, { efforts }) => (efforts.length > most.length ? efforts : most), [])

// placesOf are the harnesses that a name can run on, as choices: those that have it, or every one here for a name of the
// person's own.
function placesOf(alias: string, models: Models, literal: boolean): Choice[] {
  if (!literal) return models.choices.filter((one) => one.alias === alias)
  return harnessesHere(models).map((harness) => ({ key: `${alias}@${harness}`, alias, model: alias, harness, efforts: effortsOn(harness, models), named: true, older: false }))
}

// steps are the rows for a name that is written out, by what is written after it. null where that is none of its efforts or
// harnesses: then it is part of another's name.
function steps(alias: string, rest: string, models: Models, literal: boolean): Suggested[] | null {
  const places = placesOf(alias, models, literal)
  if (!places.length) return null
  const words = split(rest.toLowerCase())
  const open = /[^\s:]$/.test(rest) ? words.at(-1)! : '' // what is being written still
  const efforts = new Set(places.flatMap((one) => one.efforts))
  let effort = ''
  let harness = ''
  let part = ''
  for (const word of words) {
    if (!effort && efforts.has(word)) effort = word
    else if (!harness && places.some((one) => one.harness === word)) harness = word
    else if (word === open && !part) part = word
    else return null
  }
  const there = harness ? places.filter((one) => one.harness === harness) : places
  const row = (choice: Choice, at: string, more: Partial<Suggested>): Suggested => ({ spec: specOf(choice, at || (literal ? DEFAULT_EFFORT : '')), about: literal ? `on ${choice.harness}` : aboutChoice(choice), missing: false, older: false, routed: false, ...more })
  const before = [alias, harness, effort].filter(Boolean).join(' ')
  const more = (what: string, last: boolean) => `${before} ${what}${last ? '' : ' '}`

  // Where it runs says which efforts there are, where no list knows the model: that comes first then.
  const where = there
    .filter((one) => one.harness.startsWith(part) && (!effort || one.efforts.includes(effort) || !one.efforts.length))
    .map((one, n) => row(one, effort || startEffort(one), { group: `Run ${alias} on`, about: [one.harness, !literal && !n && 'forge’s own choice'].filter(Boolean).join(' · '), next: more(one.harness, !!effort || !one.efforts.length) }))
  const levels = (there[0]?.efforts ?? [])
    .filter((one) => one.startsWith(part))
    .map((one) => row(there[0], one, { group: `${alias} on ${there[0].harness}, at the effort`, about: one === startEffort(there[0]) ? 'the usual one' : '', usual: one === startEffort(there[0]), next: more(one, there.length < 2) }))
  const whole = [row(there[0], effort || startEffort(there[0]), {})]
  const rows = literal
    ? harness ? (effort || !there[0].efforts.length ? (part ? [] : whole) : levels) : where
    : effort || !there[0].efforts.length ? (there.length > 1 ? where : part ? [] : whole) : part ? [...levels, ...(harness ? [] : where)] : levels
  return rows.length ? rows : null
}

// suggest gives the rows for a text. Without one they are all the models, in groups.
export function suggest(typed: string, { routed, own, literal }: Lists, models: Models): Suggested[] {
  const text = typed.trimStart()
  const [, head, gap, rest] = /^([^\s:]*)([\s:]*)([^]*)$/.exec(text)!
  const mine = new Set(own)
  const lists = [...own, ...routed.filter((spec) => !mine.has(spec))]
  const mark = (one: Found): Suggested => ({ ...one, own: mine.has(one.spec), next: `${aliasOf(one.spec)} ` })
  if (!head) {
    return findModels('', lists, models).map((one) => ({ ...mark(one), group: mine.has(one.spec) ? 'Yours' : one.routed ? (own.length ? 'In your profiles' : undefined) : 'Also on this machine' }))
  }
  if (head === literal) return steps(head, rest, models, true) ?? []
  const known = isKnown(head, models)
  const further = gap && known ? steps(head, rest, models, false) : null
  if (further) return further
  const found = findModels(text, lists, models).map(mark)
  const written: Suggested = { spec: head, name: head, about: 'as it is written', missing: false, older: false, routed: false, next: `${head} ` }
  const other = !known && !gap && head.length > 2 && !!models.scan && !(head in models.scan.harnesses) && !models.choices.some((one) => one.family === head)
  if (found.length) return other ? [...found, written] : found
  if (!models.scan || known) return []
  const meant = gap ? [] : nearest(head, models).map((one) => ({ ...mark(one), group: 'Did you mean' }))
  return [...meant, ...(steps(head, rest, models, true) ?? [])]
}

// nearest are the models whose name somebody may have meant, with a letter or two wrong.
function nearest(head: string, models: Models): Found[] {
  if (head.length < 3) return []
  return findModels('', [], models).filter(({ spec, older }) => !older && closeTo(head.toLowerCase(), aliasOf(spec).toLowerCase(), head.length < 5 ? 1 : 2)).slice(0, 3)
}

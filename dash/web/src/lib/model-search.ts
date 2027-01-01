// Finding a model by typing, where one is picked at an effort (panels/spec-finder.tsx): by its name, its family or its
// harness. An effort typed with it picks that one: "opus high", or "opus:high" as forge writes it.
import { validSpec } from './chats'
import { harnessOf, specOf, startEffort, usableHere, type Choice, type ModelScan } from './profile-draft'

export interface Found {
  spec: string // as forge names it, with its effort
  about: string // the model behind the alias and what runs it, or why it does not run here
  missing: boolean // it does not run on this machine
  older: boolean // not the newest version of its family
  routed: boolean // one of forge's profiles gives it work
}

export interface Models {
  choices: Choice[]
  scan?: ModelScan | null
}

type Names = (string | null | undefined)[]
const namesOf = (choice: Choice): Names => [choice.alias, choice.model, choice.name, choice.family, choice.harness]

// effortIn is the effort that the words ask of a model with these names: '' when they ask for none, null when they are
// about another model. An effort counts from its first letters, so that its model stays in sight while it is typed.
function effortIn(words: string[], names: Names, efforts: string[]): string | null {
  const hay = names.filter(Boolean).join(' ').toLowerCase()
  let effort = ''
  for (const word of words) {
    if (hay.includes(word)) continue
    const asked = efforts.find((one) => one.startsWith(word))
    if (!asked || (effort && effort !== asked)) return null
    effort = asked
  }
  return effort
}

export const aboutChoice = (choice: Choice) =>
  [`${choice.alias === choice.model ? (choice.name ?? choice.family ?? '') : choice.model} on ${choice.harness}`.trim(), choice.older && 'older'].filter(Boolean).join(' · ')

// named is a model that somebody wrote down as a spec: what is known of it here, and which of the choices it is.
function named(spec: string, { choices, scan }: Models): { about: string; missing: boolean; names: Names; choice?: Choice } {
  const [alias, , written] = spec.split(':')
  const harness = written || (scan ? harnessOf(spec, scan) : undefined)
  if (!usableHere(spec, scan)) return { about: harness ? `${harness} is not on this machine` : 'forge does not know it', missing: true, names: [alias, harness] }
  const choice = choices.find((one) => one.alias === alias && (!harness || one.harness === harness))
  return { about: choice ? aboutChoice(choice) : harness ? `on ${harness}` : '', missing: false, names: [alias, harness, ...(choice ? namesOf(choice) : [])], choice }
}

// findModels are the models that the words are about: those that forge's profiles name first (routed), each at the effort
// it has there, then the others that run on this machine, at the effort that is asked for or else the one a model starts
// with. With words, one that is called like one of them comes first, then those whose name begins like it.
export function findModels(typed: string, routed: readonly string[], models: Models): Found[] {
  const words = typed.toLowerCase().split(/[\s:]+/).filter(Boolean)
  const found: Found[] = []
  const there = new Set<string>()
  for (const spec of routed) {
    const { names, choice, ...known } = named(spec, models)
    if (effortIn(words, names, [spec.split(':')[1]].filter(Boolean)) === null) continue
    found.push({ spec, ...known, older: false, routed: true })
    if (choice) there.add(choice.key)
  }
  for (const choice of models.choices) {
    const asked = effortIn(words, namesOf(choice), choice.efforts)
    if (asked === null || (!asked && there.has(choice.key))) continue
    const spec = specOf(choice, asked || startEffort(choice))
    if (!found.some((one) => one.spec === spec)) found.push({ spec, about: aboutChoice(choice), missing: false, older: choice.older, routed: false })
  }
  const rank = ({ spec }: Found) => {
    const alias = spec.split(':')[0].toLowerCase()
    return Math.min(2, ...words.map((word) => (alias === word ? 0 : alias.startsWith(word) ? 1 : 2)))
  }
  return found.sort((a, b) => rank(a) - rank(b))
}

// writtenModel is one that no list here has, written as forge names it: a model that forge knows on a harness that is not
// here, or any other with its harness. null for what forge could not run.
export function writtenModel(typed: string, models: Models): Found | null {
  const spec = typed.trim()
  if (!validSpec(spec) || (models.scan && !harnessOf(spec, models.scan))) return null
  const { about, missing } = named(spec, models)
  return { spec, about, missing, older: false, routed: false }
}

// cast.js: who speaks in a script. A person of it has a voice, and a name: their own ("Host", in the script's cast), or
// that of the voice as long as nobody gave them another.
import { VOICES, voiceOf } from '../engine/voices.js'
import { cleanName, lines, names, read, saidBy, voiceOfName } from './script.js'
import { nameIn } from './text.js'

// people are those who speak, in the order in which they first do.
export const people = (script) => [...new Set(lines(script).map(({ who }) => who))]

const rename = (script, from, to) => {
  for (const item of lines(script)) if (item.who === from) item.who = to
}
const is = (name, other) => name.toLowerCase() === other.toLowerCase()

// giveVoice has a person speak with another voice from now on, everywhere in the script. It answers what they are called.
export function giveVoice(script, name, { name: voice }) {
  if (name in script.cast) {
    script.cast[name] = voice
    return name
  }
  if (is(name, voice)) return name
  // One who goes by the voice's name takes the new one's, unless somebody has that already.
  if (!people(script).includes(voice)) {
    rename(script, name, voice)
    return voice
  }
  let n = 2
  while (`${voice} ${n}` in script.cast) n++
  const own = `${voice} ${n}`
  script.cast[own] = voice
  rename(script, name, own)
  return own
}

// call gives a person another name. The name of a voice goes back to that voice's own.
export function call(script, name, said) {
  const own = cleanName(said)
  if (!own || own === name) return name
  if (!is(own, name) && names(script).some((one) => is(one, own))) throw new Error(`${own} is the name of another one here`)
  const voice = voiceOfName(script, name).name
  const cast = Object.entries(script.cast).map(([one, its]) => (one === name ? [own, its] : [one, its]))
  if (!(name in script.cast)) cast.push([own, voice])
  script.cast = Object.fromEntries(cast)
  rename(script, name, own)
  return own
}

// someone is a person that the script does not have yet, by the name of a voice that nobody speaks with.
export function someone(script) {
  const taken = new Set(people(script).map((name) => voiceOfName(script, name).name))
  return (VOICES.find(({ name }) => !taken.has(name) && !people(script).includes(name)) ?? VOICES[0]).name
}

// A stage direction beside a name, "Host (laughs): …", which no voice can follow.
const DIRECTION = /^(\**\p{L}[^:*()\n]{0,40}?)\s*\([^()\n]*\)(?=\**:\**\s)/gmu

// understand reads a text that somebody brings in the form of a script's file. Names before its lines that nobody knows
// yet are people of it where it is a dialogue: where two of its rows begin with a name, or with `half` as many as half of
// its lines, for a text that may be anything. Each gets a voice that none of `taken` has. It answers {script, came: [their
// names]}.
export function understand(said, { cast = {}, who = null, taken = [], half = false } = {}) {
  const text = said.replace(DIRECTION, '$1')
  const script = read(text, { cast, who })
  const known = names(script)
  const named = text.split('\n').flatMap((row) => saidBy(script, row)?.who ?? nameIn(row)?.name ?? [])
  const came = [...new Set(named)].filter((name) => !known.some((one) => is(one, name)))
  if (named.length < 2 || !came.length || (half && named.length < lines(script).length / 2)) return { script, came: [] }
  const [first] = VOICES
  const all = read(text, { cast: { ...script.cast, ...Object.fromEntries(came.map((name) => [name, first.name])) }, who })
  const others = people(all).filter((name) => !came.includes(name)).map((name) => voiceOfName(all, name).name)
  const used = new Set([...taken, ...Object.values(script.cast), ...others])
  came.forEach((name, i) => {
    all.cast[name] = (VOICES.find((voice) => !used.has(voice.name)) ?? VOICES[i % VOICES.length]).name
    used.add(all.cast[name])
  })
  return { script: all, came }
}

// sayBy has lines said by a person.
export function sayBy(script, ids, name) {
  for (const item of lines(script)) if (ids.includes(item.id)) item.who = voiceOf(name)?.name ?? name
}

// block are the ids of the lines around one that the same person says without a break.
export function block(script, id) {
  const { items } = script
  const i = items.findIndex((item) => item.id === id)
  const same = (item) => item?.kind === 'line' && item.who === items[i].who
  let [from, to] = [i, i]
  while (same(items[from - 1])) from--
  while (same(items[to + 1])) to++
  return items.slice(from, to + 1).map((item) => item.id)
}

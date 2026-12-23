// cast.js: who speaks in a script. A person of it has a voice, and a name: their own ("Host", in the script's cast), or
// that of the voice as long as nobody gave them another.
import { VOICES, voiceOf } from '../engine/voices.js'
import { cleanName, lines, names, voiceOfName } from './script.js'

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

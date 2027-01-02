// where.js: where the words of a comment stand in their file now, for the list of them and for whoever goes through them.
import { Letters, lineAt, placeOf, seen } from '../read/again.js'
import { deltasOf } from '../read/change.js'

const MOST = 64
const known = new Map() // text -> its Letters, of the texts that were asked for last
function lettersIn(text) {
  const letters = known.get(text) ?? new Letters(seen(text))
  known.delete(text)
  known.set(text, letters)
  if (known.size > MOST) known.delete(known.keys().next().value)
  return letters
}

// whereIs says where a comment on a change is: {path, line, how}. how is as placeOf has it (read/again.js), or
//   all     it is on a requirement as a whole, or on a file
//   before  its words are in the spec as that is now, and the change takes them away
//   lost    nothing of them is there any more, nor of what stood around them
// specOf(id) is a spec as the desk has it, or null.
export function whereIs(comment, change, specOf = () => null) {
  const { file, requirement, words } = comment
  const path = `openspec/changes/${change.name}/${file}`
  const text = change.texts.get(file)
  const delta = requirement ? deltasOf(change).find((one) => one.path === file && (one.name === requirement || one.was === requirement)) : null
  const lost = { path, line: delta?.line ?? 0, how: 'lost' }
  if (text === undefined || (requirement && !delta && !words)) return lost
  if (!words) return { path, line: delta?.line ?? 1, how: 'all' }
  const within = (part, first, of = path) => {
    const place = placeOf(comment, lettersIn(part))
    return place && { path: of, line: first + lineAt(part, place.from) - 1, how: place.how }
  }
  // In its own requirement first: the same words can stand in another one too.
  const own = delta && within(delta.raw, delta.line)
  if (own?.how === 'same') return own
  const there = within(text, 1)
  if (there?.how === 'same' || !delta) return there ?? lost
  const spec = specOf(delta.spec)
  const old = spec?.requirements.find(({ name }) => name === (delta.was ?? delta.name))
  const before = old && within(old.raw, old.line, `openspec/${spec.path}`)
  return before?.how === 'same' ? { ...before, how: 'before' } : (own ?? lost)
}

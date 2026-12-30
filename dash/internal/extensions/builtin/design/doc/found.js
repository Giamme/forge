// found.js: what a check found, as one thing that a person and an AI speak of alike: each finding has a name that stays while it
// is there, and says how it is mended, where that is safe.

// idOf is a short name for some words that say what was found and where: the same words have the same name, today and tomorrow.
export function idOf(...words) {
  let hash = 0x811c9dc5
  for (const letter of words.join('\u0000')) hash = Math.imul(hash ^ letter.codePointAt(0), 0x01000193) >>> 0
  // What only its last letters tell apart is to be told apart from the first letter on.
  hash = Math.imul(hash ^ (hash >>> 15), 0x2c1b3c6d) >>> 0
  hash = (hash ^ (hash >>> 13)) >>> 0
  return hash.toString(36).padStart(5, '0').slice(-5)
}

// isMendable says that one press, or an AI's word, sees to it. What takes something away for that (takes) is asked for by itself,
// and never along with others.
export const isMendable = ({ mend }) => !!mend
export const goesAlong = ({ mend }) => !!mend && !mend.takes

// mendAll has a draft see to some findings, one after the other, and answers which it did. One that cannot be mended leaves
// nothing half done.
export function mendAll(draft, found) {
  const [done, left] = [[], []]
  for (const one of found) {
    const before = { texts: new Map(draft.texts), pages: new Map(draft.pages), assets: [...draft.assets], gone: [...draft.gone], reach: draft.reach }
    try {
      one.mend.work(draft, one.keys ?? [])
      done.push(one)
    } catch (error) {
      Object.assign(draft, before)
      left.push({ ...one, why: error.message })
    }
  }
  return { done, left }
}

// titleOf is what the step is called that sees to some of them.
export const titleOf = (found) => (found.length === 1 ? found[0].mend.title : `Mend ${found.length} things the check found`)

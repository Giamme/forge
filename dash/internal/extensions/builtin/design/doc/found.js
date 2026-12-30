// found.js: what a check found, as one thing that a person and an AI speak of alike: each finding has a name that stays while it
// is there, and says how it is mended, where that is safe.

import { isShared } from './board.js'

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
// nothing half done. seen are those that an earlier call for the same draft saw to. What would change the project's design system
// from a board that uses it, and so all the others, is left where nobody asked for just that (isNamed).
export function mendAll(draft, found, { seen = new Set(), isNamed = false } = {}) {
  const [done, left] = [[], []]
  for (const one of found) {
    // What the text of a page has wrong is found on each of its frames, and mended once.
    if (one.once && seen.has(one.once)) {
      done.push(one)
      continue
    }
    const before = { texts: new Map(draft.texts), pages: new Map(draft.pages), assets: [...draft.assets], gone: [...draft.gone], reach: draft.reach }
    try {
      one.mend.work(draft, one.keys ?? [])
      if (!isNamed && !draft.board.isSystem && [...draft.texts].some(([path, text]) => isShared(path) && text !== (before.texts.get(path) ?? draft.board.text(path)))) throw new Error('it changes the design system, and so every board that uses it: mend it by itself')
      if (one.once) seen.add(one.once)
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

// folded leaves out what a copy has from its component where that one's own page says it, too: it is mended there. part is the
// component whose page a finding is on, and copyOf the one that the thing it found is a copy of, or stands in one.
const plain = ({ title, state, text }) => `${title} ${state ?? ''} ${text.replace(/“[^”]*”/g, '')}`
export function folded(found) {
  const told = new Set(found.filter(({ part }) => part).map((one) => `${one.part} ${plain(one)}`))
  return found.filter((one) => one.part || !one.copyOf || !told.has(`${one.copyOf} ${plain(one)}`))
}

// together has what several frames of one page have in common once, with the frames in frames.
export function together(found) {
  const list = []
  const first = new Map()
  for (const one of found) {
    const mine = one.once && first.get(one.once)
    if (mine) {
      mine.frames.push(one.frame)
      mine.since ??= one.since
      continue
    }
    const next = one.once ? { ...one, frames: [one.frame] } : one
    if (one.once) first.set(one.once, next)
    list.push(next)
  }
  // What the frame that was changed has as well is no trouble that it made elsewhere.
  return list.map(({ since, ...one }) => (since && !one.frames?.includes(since.frame) ? { ...one, since } : one))
}

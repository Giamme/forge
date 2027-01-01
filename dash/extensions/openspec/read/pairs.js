// pairs.js: two rows of texts laid side by side, such as the blocks of a requirement or the tasks of a change, before
// somebody wrote there and after: which of them is which, though it has other words now.
import { alike, differences } from './words.js'

const NEAR = 0.35 // how much two have in common at least for one to be the other, with other words

export const spaced = (text) => text.replace(/\s+/g, ' ').trim()
export const isNear = (a, b, least = NEAR) => alike(differences(spaced(a), spaced(b))) >= least

// pairsOf lays two rows of {text} side by side, in the order in which somebody reads them: [[before, after]], null for one
// that only the other side has. may says of two whether they can be one with other words at all.
export function pairsOf(before, after, may = () => true) {
  const pairs = []
  let from = 0
  for (const one of after) {
    const same = before.findIndex((old, i) => i >= from && spaced(old.text) === spaced(one.text))
    const near = same >= 0 ? same : before.findIndex((old, i) => i >= from && may(old, one) && isNear(old.text, one.text))
    if (near < 0) {
      pairs.push([null, one])
      continue
    }
    for (; from < near; from++) pairs.push([before[from], null])
    pairs.push([before[near], one])
    from = near + 1
  }
  for (; from < before.length; from++) pairs.push([before[from], null])
  return pairs
}

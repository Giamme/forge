// past.js: a board as it was some steps ago, read back from what its steps keep (steps.js). Nothing is taken back by that: it is
// a draft, to look at what the board said then, or to have one page say it again.
import { patch } from '../~kit/patch.js'
import { isAside } from './board.js'

// doneOf are the steps that are done, the first one first.
export const doneOf = ({ steps }) => steps.list.slice(0, steps.at)

// backTo has a draft say what the board did when only n of its steps were done. It answers the files that it cannot say: where
// somebody else wrote at the same place since. A picture that is gone by now stays away.
export function backTo(draft, n) {
  const lost = new Set()
  const [texts, had] = [new Map(), (path) => (texts.has(path) ? texts.get(path) : draft.text(path))]
  for (const { files } of doneOf(draft.board).slice(n).reverse()) {
    for (const { path, asset, hunks, old = null } of files) {
      if (asset || isAside(path)) continue
      const now = had(path)
      const was = hunks ? (now === null ? null : patch(now, hunks, true)) : old
      if (hunks && was === null) lost.add(path)
      else texts.set(path, was)
    }
  }
  for (const [path, text] of texts) if (text !== draft.text(path)) draft.write(path, text)
  return [...lost]
}

// touchedBy are the files that some steps changed, each once.
export const touchedBy = (steps) => [...new Set(steps.flatMap(({ files }) => files.filter(({ asset, path }) => !asset && !isAside(path)).map(({ path }) => path)))]

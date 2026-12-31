// steps.js: where a project's models are, and the list of what was done to them (~kit/steps.js). The page and the AI's
// tools both add to it, and each takes back what is its own.
import { patch } from '../~kit/patch.js'
import { Steps as Kept } from '../~kit/steps.js'

export const FOLDER = 'models'

// at is where the app keeps a path of the project for this extension: in its own folder, or among the files of the
// kinds that it may open.
export const at = (path) => (path === FOLDER || path.startsWith(`${FOLDER}/`) ? { folder: FOLDER, path: path.slice(FOLDER.length + 1) } : { folder: '.', path })

export class Steps extends Kept {
  constructor(bridge) {
    super(bridge, { at })
  }
}

// before is what a file said some steps ago: { text, steps }, the steps being those that were taken back for it, the last
// one first. There may be fewer than asked for: a model begins somewhere, and what others wrote over it cannot be undone.
export function before(steps, path, text, count) {
  const gone = []
  let now = text
  for (const step of steps.list.toReversed()) {
    if (gone.length === count) break
    if (step.undone) continue
    if (step.files.some((file) => file.made !== undefined && (file.path === path || path.startsWith(`${file.path}/`)))) break
    const own = step.files.filter((file) => file.path === path && file.hunks)
    if (!own.length) continue
    const was = own.reduceRight((said, { hunks }) => said !== null && patch(said, hunks, true), now)
    if (typeof was !== 'string') break
    now = was
    gone.push(step)
  }
  return gone.length ? { text: now, steps: gone } : null
}

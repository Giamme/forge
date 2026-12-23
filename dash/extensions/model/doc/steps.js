// steps.js: where a project's models are, and the list of what was done to them (~kit/steps.js). The page and the AI's
// tools both add to it, and each takes back what is its own.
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

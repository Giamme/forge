// settings.js: what Forge says aloud. It is the person's own choice, the same for all projects, and nothing at first.
import { VOICES } from '../engine/voices.js'

const PLACE = { key: 'aloud', scope: 'global' }

export const SAYS = [
  { id: 'ended', title: 'A run has ended', example: 'The run, add a discount field, has ended. All four tasks are done.' },
  { id: 'needs', title: 'A run waits for you', example: 'The run, add a discount field, has a question for you.' },
  { id: 'ai', title: 'An AI has something to tell you', example: 'The tests are green, and the change is ready for you to look at.' },
]

export const NOTHING = { ended: false, needs: false, ai: false, voice: VOICES.find(({ name }) => name === 'Amy').id }

export async function readAloud(store) {
  const { found, value } = await store.get(PLACE)
  return { ...NOTHING, ...(found ? value : null) }
}

export const keepAloud = (store, value) => store.set({ ...PLACE, value })
export const isAloud = ({ key }) => key === PLACE.key

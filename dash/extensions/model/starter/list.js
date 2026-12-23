// list.js: the models that a new one can begin as. Each is a scene like any other, in a file beside this one.
import { readScene } from '../doc/scene.js'

export const STARTERS = [
  { id: 'lamp', title: 'Desk lamp' },
  { id: 'robot', title: 'Robot' },
  { id: 'rocket', title: 'Rocket' },
  { id: 'cup', title: 'Coffee cup' },
  { id: 'island', title: 'Island' },
]

// starterOf reads one of them.
export async function starterOf(id) {
  const answer = await fetch(new URL(`./${id}.json`, import.meta.url))
  return readScene(await answer.text()).scene
}

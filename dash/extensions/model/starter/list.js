// list.js: the models that a new one can begin as. Each is a scene like any other, in a file beside this one.
import { readScene } from '../doc/scene.js'

export const STARTERS = [
  { id: 'lamp', title: 'Desk lamp', icon: 'starter/lamp.svg' },
  { id: 'robot', title: 'Robot', icon: 'bot' },
  { id: 'rocket', title: 'Rocket', icon: 'rocket' },
  { id: 'cup', title: 'Coffee cup', icon: 'starter/cup.svg' },
  { id: 'island', title: 'Island', icon: 'starter/island.svg' },
  { id: 'crate', title: 'Field crate', icon: 'starter/crate.svg' },
]

// starterOf reads one of them.
export async function starterOf(id) {
  const answer = await fetch(new URL(`./${id}.json`, import.meta.url))
  return readScene(await answer.text()).scene
}

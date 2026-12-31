// wish.js: what a page of Architecture can be opened for. A run, a part, a change come from its own pieces and from an
// AI; the rest of the app and other extensions send what they know of a thing, such as a pull request. So it is taken as
// a stranger's words: what is not of its kind is left out, and whether there is such a thing is looked up by who shows it.
import { nameOfEnd } from '../map/told.js'
import { planOf } from '../read/plan.js'
import { LENSES } from './spot.js'

const words = (value, most = 400) => (typeof value === 'string' && value.length > 0 && value.length <= most ? value : undefined)
const some = (value, most) => (Array.isArray(value) ? value.map((one) => words(one, 1000)).filter(Boolean).slice(0, most) : undefined)
const count = (value) => (Number.isInteger(value) && value >= 0 ? value : undefined)

// wishOf answers
//   run, task       what a run changed, or one task of it
//   branch, base, commit, pull, title   what a branch brings to another, as a pull request does; commit is its newest
//   compare         any two versions: {from, to, direct, title, called}; with plan it is what somebody means to change of from
//   parts, road, file ('path' or 'path:12'), change, found, flow with step, tab, find   what to go to on the map; a part
//                   may be a function, 'path#name'
//   way             a place where something comes in, 'POST /orders', or a function: the way the code takes from there, all
//                   of it or at a step
//   reach           what a change of this part would reach; true for the comparison
//   past            the project as it was at a commit, in how it grew; true for its first code
//   solid           whether the map stands up
//   lens, layers    what the colours say, and whether the parts stand in their layers
//   talk, scene     a presentation, by its id (map/talks.js), and which of its scenes
//   system          that all this is of the system the project belongs to; the first step of a path is a repository then
//   key             the comparison that need not be opened again when it is there
export function wishOf(context) {
  const said = context && typeof context === 'object' ? context : {}
  const orAll = (value) => (value === true ? true : words(value, 1000))
  const { compare } = said
  const road = some(said.road, 2)
  const wish = {
    ...Object.fromEntries(['key', 'run', 'task', 'branch', 'base', 'commit', 'change', 'tab', 'find', 'found', 'flow'].map((name) => [name, words(said[name])])),
    title: words(said.title, 2000),
    file: words(said.file, 1000),
    way: words(said.way, 1000),
    reach: orAll(said.reach),
    past: orAll(said.past),
    solid: typeof said.solid === 'boolean' ? said.solid : undefined,
    layers: typeof said.layers === 'boolean' ? said.layers : undefined,
    lens: LENSES.some(({ value }) => value === said.lens) ? said.lens : undefined,
    talk: words(said.talk, 80),
    scene: count(said.scene),
    system: said.system === true || undefined,
    pull: count(said.pull) || undefined,
    step: count(said.step),
    parts: some(said.parts, 40) ?? (words(said.part, 1000) ? [said.part] : []),
    road: road?.length === 2 ? road : undefined,
  }
  if (compare && typeof compare === 'object' && words(compare.from) && words(compare.to)) {
    const { from, to } = compare
    const called = some(compare.called, 2)
    const plan = planOf(compare.plan)
    wish.compare = {
      id: words(compare.id) ?? `two ${from} ${to}`,
      title: words(compare.title, 2000) ?? `${nameOfEnd(to, to)} against ${nameOfEnd(from, from)}`,
      icon: words(compare.icon, 40) ?? 'git-compare',
      from,
      to,
      ...(compare.direct === true && { direct: true }),
      ...(plan && { plan }),
      ...Object.fromEntries(['note', 'of', 'run', 'task', 'branch', 'base'].map((name) => [name, words(compare[name], 2000)]).filter(([, value]) => value)),
      ...(called?.length === 2 && { called }),
    }
  }
  return wish
}

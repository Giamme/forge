// ask.js: what an AI means by the words it gives a tool: a part by its path or its name, something outside the project,
// a version of the project, or two of them to compare. What it can't mean is answered with what there is.
import { plain, runsHere } from '../desk.js'
import { changesOf, headline } from '../map/compare.js'
import { search } from '../map/find.js'
import { isCalled } from '../map/names.js'
import { nameOfEnd } from '../map/told.js'
import { planOf, wrongIn } from '../read/plan.js'
import { SHARED } from '../system.js'

export const NO_COMMIT = 'Nothing is committed in this project yet. The map reads it through git, so it begins with the first commit.'

// partOf is the part a path or a name stands for: 'services/api', 'Orders', 'PostgreSQL'. '' and '.' are the project.
export function partOf(atlas, name) {
  const asked = String(name)
    .trim()
    .replace(/^\.\//, '')
    .replace(/(:\d+)+$|\/+$/, '')
  if (asked === '' || asked === '.') return ''
  const at = atlas.at(asked)
  if (at !== null) return at
  const called = [...atlas.parts.keys()].filter((id) => id !== '' && isCalled(atlas, id, asked))
  if (called.length === 1) return called[0]
  if (called.length) throw new Error(`${called.length} parts are called ${asked}: ${called.slice(0, 8).join(', ')}. Say which by its path.`)
  if (asked.toLowerCase() === atlas.name.toLowerCase()) return ''
  const state = atlas.after ?? atlas.before
  if (state.files.get(asked)?.test) throw new Error(`${asked} is a test, and the map leaves tests out.`)
  if (atlas.hides(asked)) throw new Error(`${asked} was taken off the map: set_scan puts it back.`)
  const near = nearest(atlas, asked)
  throw new Error(`The map has no part ${asked}. ${near.length ? `Near it are ${near.join(', ')}.` : 'overview lists the parts.'}`)
}

// nearest are the parts that may have been meant: those whose name begins as the last word does, the longer the better,
// and first those of the folder it was looked for in. Where none of that folder is called so, it is all that is in it.
function nearest(atlas, asked) {
  const word = asked.split('/').pop()
  let over = asked
  do over = over.includes('/') ? over.slice(0, over.lastIndexOf('/')) : ''
  while (over && atlas.at(over) === null)
  let found = []
  for (let length = word.length; !found.length && length >= Math.min(3, word.length); length--) found = search(atlas, word.slice(0, length), { parts: 30, names: 0 }).parts.map(({ id }) => id)
  if (!over) return found.slice(0, 6)
  const called = found.filter((id) => atlas.holds(atlas.at(over), id))
  const here = called.length ? called : atlas.get(atlas.at(over)).parts
  return [...here, ...found.filter((id) => !here.includes(id))].slice(0, called.length ? 6 : 12)
}

// namedOf is what a rule, a flow or a written link says of something: the path of a part, as it was given where one was,
// or 'system:redis' and 'package:npm:zod' for what is outside the project.
export function namedOf(atlas, name) {
  const asked = String(name)
    .trim()
    .replace(/^\.\//, '')
    .replace(/\/+$/, '')
  if (atlas.at(asked)) return asked
  const low = asked.toLowerCase().replace(/^(system|package):/, '')
  const { wires, outside } = atlas.after ?? atlas.before
  for (const [id, { title }] of wires.systems) if (id === low || title.toLowerCase() === low) return `system:${id}`
  const called = [...outside].filter(([id, one]) => id.toLowerCase() === low || one.name.toLowerCase() === low)
  if (called.length) return `package:${called[0][0]}`
  return atlas.homeOf(partOf(atlas, name))
}
// isSame says whether two such names mean one part of the map today.
export const isSame = (atlas, one, two) => one === two || (atlas.at(one) !== null && atlas.at(one) === atlas.at(two))

// atlasAt is the map of one version: as the project stands on the disk, or at a branch, a tag or a commit. A system is
// shown as its repositories are shared, or with 'now' as they are on this computer.
export async function atlasAt(desk, project, ref = desk.usual) {
  const { commit, now } = await desk.resolve(ref)
  if (!commit) throw new Error(NO_COMMIT)
  const after = await desk.state(commit, { now })
  return desk.atlas({ after, name: project.name })
}

// restIn has files read that the map of a very large project has by name only: those of the parts somebody asks for. It
// answers the atlas with them.
const REST = 4000
export async function restIn(desk, project, atlas, ids) {
  if (!atlas.root.unread) return atlas
  const paths = ids.flatMap((id) => (id === '' ? [] : atlas.under(id))).filter((path) => atlas.get(path)?.unread).slice(0, REST)
  const news = paths.length > 0 && (await desk.more([atlas.before, atlas.after], paths))
  return news ? desk.atlas({ ...atlas, name: project.name }) : atlas
}

// nearIn does so too, and has a folder's files looked at for what they use of each other where the language needs no
// import for that. It answers the atlas with it.
export async function nearIn(desk, project, had, ids) {
  const atlas = await restIn(desk, project, had, ids)
  const folders = ids.flatMap((id) => {
    const part = atlas.get(id)
    return part.outside ? [] : atlas.foldersOf(part.kind === 'file' ? part.over : id)
  })
  const news = (await Promise.all([atlas.before, atlas.after].map((state) => (state ? desk.near(state, folders.filter((folder) => desk.wantsNear(state, folder))) : false)))).some(Boolean)
  return news ? desk.atlas({ ...atlas, name: project.name }) : atlas
}

// open is what the person has before them on the map, as the page keeps it: null while they never opened it.
export async function openOf(call) {
  const { found, value } = await call.store.get({ key: 'picked', scope: 'project' })
  return found ? value : null
}

// pairOf is which two versions are meant: a run or one of its tasks, a branch against the one the others start from, any
// two, or a plan against what there is; or when nothing is named the comparison the person has open, unless open is false,
// else what is not committed, else this branch.
export async function pairOf(desk, call, { run, task, branch, from, to, direct, plan }, { open = true } = {}) {
  if (plan) {
    const made = planOf(plan)
    if (!made) throw new Error('The plan is empty: say in it what to add, remove, move, link or unlink.')
    return { plan: made, from: from ?? desk.usual, to: 'the plan', title: 'The plan', called: ['now', 'the plan'] }
  }
  if (task && !run) throw new Error('Say which run the task is of.')
  if (desk.system && !run) return pairIn(desk, call, { branch, from, to, direct }, { open })
  if (run) {
    const { runs = [] } = await call.runs.list()
    const found = runs.find((one) => one.key === run || one.run_id === run)
    if (!found) {
      const { root } = await call.project.get()
      const own = runsHere(runs, root).slice(0, 8)
      throw new Error(`There is no run ${run}. ${own.length ? `This project has ${own.map((one) => `${one.run_id} (${one.goal})`.slice(0, 120)).join('; ')}.` : 'This project has none.'}`)
    }
    return { ...(await desk.pairFor({ run: found.key, task })), run: found.key, ...(task && { task }) }
  }
  const trunkFor = async (name) => {
    const trunk = await desk.trunk(name)
    if (!trunk) throw new Error('No branch here is called dev, main or master, so say from which version to compare.')
    return trunk
  }
  if (branch) {
    const trunk = await trunkFor(branch)
    const ref = (await desk.refs()).find(({ name }) => name === branch)
    return { from: trunk.name, to: branch, title: branch, ...(ref && ref.kind !== 'tag' && { branch: plain(ref), base: plain(trunk) }) }
  }
  if (from || to) {
    const pair = { from: from ?? (await trunkFor(to)).name, to: to ?? 'now', ...(direct && { direct }) }
    return { ...pair, title: `${pair.to === 'now' ? 'What is there now' : nameOfEnd(pair.to, pair.to)} against ${nameOfEnd(pair.from, pair.from)}` }
  }
  const seen = open && (await openOf(call))
  if (seen?.compare && !seen.system) return seen.compare
  const status = await desk.status()
  if (!status.commit) throw new Error(NO_COMMIT)
  if (status.files.length) return { from: status.commit, to: 'now', direct: true, title: 'Not committed yet' }
  const trunk = await desk.trunk(status.branch)
  if (trunk && status.branch && trunk.commit !== status.commit) return { from: trunk.name, to: status.branch, title: status.branch, branch: status.branch, base: trunk.name }
  throw new Error('There is nothing to compare by itself: all is committed, on the branch the others start from. Name a run, a branch, or from and to.')
}

// pairIn is the same for a system: what the project one works in changes for the others, or without a word of which
// versions the comparison that is open, else what is checked out here against what is shared.
async function pairIn(desk, call, { branch, from, to, direct }, { open }) {
  if (branch || from || to) {
    const { id } = desk.own
    const end = branch ?? to ?? 'now'
    return { of: id, from: from ?? SHARED, to: end, ...(direct && { direct }), title: `${end === 'now' ? 'What is there now' : nameOfEnd(end, end)} in ${id}`, ...(branch && { branch }) }
  }
  const seen = open && (await openOf(call))
  if (seen?.compare && seen.system) return seen.compare
  const own = desk.memberOf(desk.from)
  return own ? { of: own.id, from: SHARED, to: 'now', title: `What is there now in ${own.id}` } : { from: SHARED, to: 'now', title: 'What is on this computer' }
}

// comparisonOf reads two versions: {atlas, compare}, as the page has them.
export async function comparisonOf(desk, project, pair) {
  const both = await desk.between(pair)
  const wrong = pair.plan ? wrongIn(desk.atlas({ after: both.before, name: project.name }), pair.plan) : []
  if (wrong.length) throw new Error(`The plan speaks of what is not there: ${wrong.join(', ')}. What is to come is named in add.`)
  const atlas = desk.atlas({ ...both, name: project.name })
  const changes = changesOf(atlas)
  return { atlas, compare: { ...pair, ...both, changes, headline: headline(atlas, changes) } }
}

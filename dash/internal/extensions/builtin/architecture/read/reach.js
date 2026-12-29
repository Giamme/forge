// reach.js: the way back: what leads to a function. It goes from those that call it to those that call them, over an
// address or a message where one is asked or sent, up to the places where something comes in: a page, an address, a
// command. That is how far a change is felt. On the way it hears which tests call any of them.
import { isComponent, isView } from './languages.js'
import { linesFor } from './members.js'
import { layoutsOver, loadsBeside } from './pages.js'
import { answererOf, doorAt } from './walk.js'

const FAR = 7 // calls
const MOST = 400 // functions, beside those it begins with
const QUIET = new Set(['type', 'mark']) // to be of a type is not to be asked
const TYPES = new Set(['type', 'types', 'class']) // and to name one is not to make or ask it
const ANSWERS = new Set(['route', 'rpc', 'command', 'take'])

export const keyOf = ({ path, id }) => `${path}#${id}`

// reach answers { nodes, doors, tests, left, unread }
//   nodes  Map('path#id' -> { path, id, far, to, line, how }), the nearest first, those it began with among them: far is
//          how many calls lie between, to the next one on the way to where it began, line and how the call that leads
//          there, line being in the file of this one; callers are the names of all that call it
//   doors  Map(id -> { door, far, node, line }): the places where something comes in, node being the one that leads on
//          from there and line where in the file of the door
//   tests  Map(path -> { path, line, to }) of the test files that call one of the nodes, with the nearest of them
//   left   how many functions were not followed, as there were too many; unread is how many files that use one on the
//          way were not looked into
// starts are [{ path, id, only }], id '' for what no function of a file holds, and only the names that changed of a value
// that holds many (members.js): what asks for others does not feel it. doors are those of the project, each
// { id, kind, text, path, line, by }. touched(door, lines) says of one that only some lines of a start answer whether
// those are meant. also are files that lead to a start in a way of their own, as those that ask a table do, each by the
// first line of it that does, with fits(use) for the others: [{ path, line, how, fits, to: { path, id } }]. news(got)
// tells that one more step back was taken, with what there is so far; on() says whether to go on.
export async function reach(deep, starts, { doors = [], also = [], far = FAR, most = MOST, touched = () => true, news = () => {}, on = () => true } = {}) {
  const { state } = deep
  const around = new Map() // a layout to the pages it is shown around
  // A page is felt through its own file, through those that load for it, and through what is shown around it.
  const by = new Map()
  for (const door of doors) {
    const page = door.kind === 'page'
    for (const path of [answererOf(deep, door) ?? door.path, ...(page ? loadsBeside(state, door.path) : [])]) by.get(path)?.push(door) ?? by.set(path, [door])
    for (const path of page ? layoutsOver(state, door.path) : []) around.get(path)?.push(door) ?? around.set(path, [door])
  }
  const asked = new Map() // the line that answers an address or a message to those that ask it
  for (const [how, calls] of [['http', state.wires.calls], ['sent', state.wires.sent ?? []]]) {
    for (const { from, to, line, answered } of calls) {
      if (!line || !answered) continue
      const one = { path: from, line, how, fits: (use) => use.answered === answered && use.path === to }
      asked.get(`${to}:${answered}`)?.push(one) ?? asked.set(`${to}:${answered}`, [one])
    }
  }

  // spots are the places of a file where something comes in: [{ door, id, lines, page }], lines null for all of a
  // function, and page where all that is in the file is of it.
  const spots = new Map()
  const look = async (path) => {
    const all = await Promise.all((by.get(path) ?? []).map(async (door) => [door, await doorAt(deep, door)]))
    return [
      ...all.flatMap(([door, { loads = [], ...at }]) => [{ door, ...at }, ...loads.map((load) => ({ door, path: load.path, id: load.id, lines: null }))]).filter((one) => one.path === path),
      ...(around.get(path) ?? []).map((door) => ({ door, path, id: '', lines: null, page: true })),
    ]
  }
  const spotsIn = async (path) => {
    if (!spots.has(path)) spots.set(path, by.has(path) || around.has(path) ? look(path) : [])
    return spots.get(path)
  }

  const room = most + starts.length
  const got = { nodes: new Map(), doors: new Map(), tests: new Map(), left: 0, unread: 0 }
  let next = [] // those of the step after this one
  let over = [] // files that lead to a node, by functions that are not known before they are read
  const put = (one) => {
    one.to?.callers.add(keyOf(one))
    if (got.nodes.has(keyOf(one))) return
    if (got.nodes.size >= room) {
      got.left++
      return
    }
    got.nodes.set(keyOf(one), Object.assign(one, { callers: new Set() }))
    next.push(one)
  }
  const notice = (path, line, node) => {
    if (!got.tests.has(path)) got.tests.set(path, { path, line, to: node })
    node.callers.add(path)
  }
  const come = ({ door }, node, line, far = node.far) => {
    if (got.doors.has(door.id)) return
    got.doors.set(door.id, { door, far, node, line })
    // Who asks that address, or sends that message, is reached by it.
    for (const one of asked.get(`${door.path}:${door.line}`) ?? []) over.push({ ...one, to: node })
  }

  const began = new Set(starts.map(keyOf))
  for (const start of starts) put({ ...start, far: 0, to: null, line: 0, how: '' })
  for (const { to, ...one } of also) if (began.has(keyOf(to))) over.push({ ...one, to: got.nodes.get(keyOf(to)) })
  while (next.length && on()) {
    const now = next
    next = []
    const files = [...new Set(now.map(({ path }) => path))]
    const ones = new Map((await deep.read(files)).map((one, i) => [files[i], one]))
    // Where the line that gives an address to a function changed, and the function too, it is the function that counts.
    const given = []
    for (const node of now) {
      for (const spot of await spotsIn(node.path)) {
        if (spot.id !== node.id && !spot.page) continue
        if (!spot.lines) come(spot, node, spot.door.line)
        else if (began.has(keyOf(node)) && touched(spot.door, spot.lines)) given.push([spot, node])
      }
    }
    if (now[0].far < far) {
      const users = new Map()
      await Promise.all(files.map(async (path) => {
        // Of a file that very many use those count that say the name of one of these.
        const { by, left } = await deep.users(path, deep.calledAs(ones.get(path), now.filter((node) => node.path === path).map(({ id }) => id)))
        users.set(path, by)
        got.unread += left
      }))
      for (const node of now) {
        const one = ones.get(node.path)
        const thing = one?.things[one.places.get(node.id)]
        const named = node.id && TYPES.has(thing?.kind)
        for (const all of [...deep.within(node.path, node.id), ...namesOf(one, thing, node.id).flatMap((id) => users.get(node.path).get(id) ?? [])]) {
          if (QUIET.has(all.how) || (named && all.how === 'name') || passesOn(deep, all)) continue
          const use = node.only && thing ? narrowed(all, linesFor(deep.all.get(all.path), all.lines, thing, node.only)) : all
          if (!use.lines.length) continue
          if (deep.isTest(use.path)) {
            notice(use.path, use.line, node)
            continue
          }
          // What answers an address on one of its lines, router.post('/orders', create), is that address, and not all of
          // the function or the file it stands in.
          const on = use.lines.filter((_, i) => !named || use.hows[i] !== 'name')
          const own = (await spotsIn(use.path)).filter(({ id, lines }) => lines && id === use.id && on.some((line) => line >= lines[0] && line <= lines[1]))
          for (const spot of own) come(spot, node, use.line, node.far + (use.how === 'name' ? 0 : 1))
          // An address that names the function that answers it is that function.
          if (!own.length) put({ path: use.path, id: use.id, far: node.far + (use.how === 'name' && ANSWERS.has(kindOf(deep, use)) ? 0 : 1), to: node, line: use.line, how: use.how })
        }
      }
    }
    for (const [spot, node] of given) come(spot, node, spot.door.line)
    const some = over
    over = []
    await deep.worked(await deep.read(some.filter(({ path }) => !deep.isTest(path)).map(({ path }) => path)))
    for (const { path, line, how, fits, to } of some) {
      const one = deep.all.get(path)
      if (deep.isTest(path)) notice(path, line, to)
      if (deep.isTest(path) || !one || to.far >= far) continue
      const uses = one.uses.flatMap((all, i) => all.filter((use) => fits(use)).slice(0, 1).map((use) => [one.things[i].id, use.line]))
      for (const [id, at] of uses.length ? uses : [[one.things[deep.thingAt(one, line)]?.id ?? '', line]]) put({ path, id, far: to.far + 1, to, line: at, how })
    }
    news(got)
  }
  return got
}

// namesOf are the names by which others ask for one: its own, and that of the whole component for what that shows, what
// runs when it is made, and what it holds. A page that is drawn by a server is asked for as a whole.
function namesOf(one, thing, id) {
  if (thing && isView(one.path) && (thing.kind === 'text' || one.language !== 'razor')) return [id, '']
  if (!isComponent(one?.language) || !thing) return [id]
  const given = one.things.findIndex((other) => other.given && other.over < 0)
  const whole = thing.kind === 'markup' || thing.kind === 'start' || (given >= 0 && (thing.over === given || thing.given))
  return whole ? [...new Set([id, '', ...(given >= 0 ? [one.things[given].id] : [])])] : [id]
}

// narrowed is a use on only some of its lines.
const narrowed = (use, lines) => ({ ...use, lines, line: lines.includes(use.line) ? use.line : lines[0], hows: use.hows.filter((_, i) => lines.includes(use.lines[i])) })

// passesOn says of a use that it is a file handing on what another holds, export { save } from './orders': nothing in it
// calls anything.
const passesOn = (deep, { path, how }) => how === 'name' && /\.(?:[cm]?[jt]sx?|py|rs)$/.test(path) && deep.all.get(path)?.things[0]?.kind === 'text'

const kindOf = (deep, { path, id }) => {
  const { things, places } = deep.all.get(path) ?? {}
  return things?.[places.get(id)]?.kind
}

// wayTo is how one gets from a place that was reached to where the change is: [node], the line of each being the one
// that leads to the next.
export function wayTo({ node }) {
  const out = []
  for (let one = node; one; one = one.to) out.push(one)
  return out
}

// testsOf are the test files that come to a node, over whatever calls it: Set of their paths.
export function testsOf({ nodes, tests }, start) {
  const seen = new Set([keyOf(start)])
  const out = new Set()
  for (const name of seen) {
    for (const caller of nodes.get(name)?.callers ?? []) {
      if (tests.has(caller)) out.add(caller)
      else seen.add(caller)
    }
  }
  return out
}

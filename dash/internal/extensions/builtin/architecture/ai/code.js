// code.js: what an AI asks of the code itself: one function of it, what happens from a place on, how far a change is
// felt, and how the project came to be what it is. It reads file by file, as the map does when one goes into a file;
// map/tales.js puts what is found into words.
import { Felt, runs, startsIn, startsOf } from '../map/felt.js'
import { chosen, doorOfThing, doorsOf, titleOfDoor } from '../map/found.js'
import { many, nameOfThing } from '../map/names.js'
import { countsOf, storyOf } from '../map/past.js'
import { enter, fileOf, pairsOf } from '../map/things.js'
import { breath } from '../read/breath.js'
import { namedOf, nearIn, partOf } from './ask.js'

const READ = 160 // files of a comparison that are read to name what changed in them
const LARGE = 60 // files of a part of which it is still told what a change there would reach
const SEVERAL = 8 // of one name that are listed
const OPEN = 12 // files that show what is in them on one picture

// ---- what is meant

// thingOf is what in a file some words stand for: { path, id, thing, one, deep }. The words are 'src/store.ts#Store.save',
// a line of it, 'src/store.ts:41', or 'save' where only one thing in the project is called so; thing is null for the name
// of a class that a file is all about, and which it stands for. The answer is null when they are no name of such a thing,
// and it says what there is where they are and it is not there.
export async function thingOf(desk, atlas, words) {
  const asked = String(words).trim().replace(/^\.\//, '').replace(/\(\)$/, '')
  const [, lined, line] = /^([^#]+?):(\d+)(?:[:-]\d+)*$/.exec(asked) ?? []
  const file = lined ?? fileOf(asked)
  if (file === asked) return called(desk, atlas, asked)
  const id = partOf(atlas, file)
  if (atlas.get(id).kind !== 'file') {
    if (line) return null
    throw new Error(`${file} is no file on the map, so nothing in it has a name.`)
  }
  const there = await insideOf(desk, atlas, id)
  if (!there) return null
  const own = asked.slice(file.length + 1)
  const place = line ? there.deep.thingAt(there.one, Number(line)) : placeOf(there.one, own)
  if (place >= 0) return at(there, place)
  if (line) return null
  throw new Error(`${there.path} holds no ${own}. ${namesIn(there)}`)
}
const at = (there, place) => ({ ...there, id: there.one.things[place]?.id ?? '', thing: there.one.things[place] ?? null })
function namesIn({ one }) {
  const names = one.things.map((thing) => thing.id).filter(Boolean)
  return names.length ? `In it are ${names.slice(0, 30).join(', ')}${names.length > 30 ? ` and ${names.length - 30} more` : ''}.` : 'The map knows of nothing in it.'
}

// insideOf reads a file, and who uses what is in it: { path, one, deep }, of two states as it is in the newer; null for one
// that can't be read.
export async function insideOf(desk, atlas, id) {
  await desk.look(atlas, [id], { users: true })
  const { after, before } = desk.sides(atlas, id) ?? {}
  const side = after ?? before
  return side ? { ...side, path: side.one.path } : null
}

// placeOf is where in a file something of a name is: by all of it, also with the class that the file is about, or by the
// end of it. -1 for none.
function placeOf(one, name) {
  const known = one.places.get(name)
  if (known !== undefined) return known
  const low = name.toLowerCase()
  return one.things.findIndex((thing) => [thing.id, nameOfThing(thing)].some((own) => own.toLowerCase() === low || own.toLowerCase().endsWith(`.${low}`)) || thing.names?.includes(name))
}

// called finds one by its name alone, or with that of its class: 'Store.save'.
async function called(desk, atlas, name) {
  if (!/^[\w$][\w$.:-]*$/.test(name)) return null
  const files = (own) => [...atlas.files].filter(([, { after, before }]) => (after ?? before).said.names.some(([, known]) => known === own)).map(([path]) => path)
  const some = files(name)
  const found = []
  for (const path of (some.length ? some : files(name.split('.')[0])).slice(0, SEVERAL + 1)) {
    const there = await insideOf(desk, atlas, path)
    const place = there ? placeOf(there.one, name) : -1
    if (place >= 0 || (there && some.length)) found.push(at(there, place))
  }
  if (found.length > 1) throw new Error(`${found.length > SEVERAL ? `More than ${SEVERAL}` : found.length} things are called ${name}: ${found.slice(0, SEVERAL).map(({ path, id }) => (id ? `${path}#${id}` : path)).join(', ')}. Say which, as path#name.`)
  return found[0] ?? null
}

// meantBy is what some words stand for: { id } of a part of the map, or { id, file, name, path, thing, one, deep } of what
// is in a file, id being the one it has on the map while the file is open there. A name that a part has is the part's.
export async function meantBy(desk, atlas, words) {
  const inside = (found) => found && (found.thing ? { ...found, file: atlas.at(found.path), name: found.id, id: `${atlas.at(found.path)}#${found.id}` } : { id: atlas.at(found.path) })
  if (/[#:]/.test(words)) return inside(await thingOf(desk, atlas, words)) ?? { id: partOf(atlas, words) }
  try {
    return { id: partOf(atlas, words) }
  } catch (error) {
    const found = inside(await thingOf(desk, atlas, words))
    if (!found) throw error
    return found
  }
}
// endOf is what a flow calls the end of a step by: as namedOf does, or 'path#name' for what is in a file and is there.
export async function endOf(desk, atlas, words) {
  if (!words.includes('#')) {
    try {
      return namedOf(atlas, words)
    } catch (error) {
      if (!(await thingOf(desk, atlas, words))?.thing) throw error
    }
  }
  return (await meantBy(desk, atlas, words)).id
}
// allMeant finds what several names stand for: { ids, atlas }, the atlas with the files of the functions open, and with
// what the parts use of each other where that takes a closer look.
export async function allMeant(desk, project, had, names) {
  const found = []
  for (const name of [names].flat()) found.push(await meantBy(desk, had, name))
  const atlas = await nearIn(desk, project, had, found.filter(({ thing }) => !thing).map(({ id }) => id))
  await openIn(desk, atlas, found.flatMap(({ file }) => file ?? []))
  return { atlas, ids: found.map(({ id }) => id) }
}
// openIn has some files of a map show what is in them.
export async function openIn(desk, atlas, files) {
  const some = [...new Set(files)].filter((id) => atlas.get(id)?.kind === 'file').slice(0, OPEN)
  if (some.length) enter(atlas, await desk.insides(atlas, some))
}

// ---- what happens from a place on

// begins is where a way begins that somebody names: { door } as found.js has them, by the address, the page, the command
// or the message that comes in, or by a function; or { near }, those that have all of the words in them.
export async function begins(desk, atlas, words) {
  const doors = doorsOf(atlas)
  const low = words.trim().toLowerCase()
  const names = (door) => [door.id, door.text, titleOfDoor(atlas, door), door.text.replace(/^[A-Z]+ /, ''), `${door.path}:${door.line}`].map((one) => one.toLowerCase())
  const same = doors.filter((door) => names(door).includes(low))
  if (same.length) return same.length > 1 ? { near: telling(atlas, same) } : { door: same[0] }
  let [found, problem] = [null, null]
  try {
    found = await thingOf(desk, atlas, words)
    if (found && !found.thing) throw new Error(`${words} is all of ${found.path}: name one of its functions. ${namesIn(found)}`)
    // A constant leads nowhere, such as the router `orders`: rather the addresses with that name are meant.
    if (found && (runs(found.thing) || words.includes('#'))) return { door: doorOfThing(found) }
  } catch (error) {
    problem = error
  }
  const parts = low.split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  const near = doors.filter((door) => door.path.toLowerCase() === low || (parts.length > 0 && names(door).some((one) => parts.every((part) => one.includes(part)))))
  if (!near.length && found?.thing) return { door: doorOfThing(found) }
  if (!near.length) throw problem ?? new Error(`Nothing that comes in is called ${words}, and no function. follow with nothing named lists where something comes in; name a function as path#name.`)
  return near.length > 1 ? { near: telling(atlas, near) } : { door: near[0] }
}
// telling puts places where something comes in in the order in which they say most of the project.
export const telling = (atlas, doors) => chosen(doors, (path) => atlas.from.get(path)?.length ?? 0)

// wayFrom is the flow from a place on that somebody names (found.js). Where the words fit several it says which.
export async function wayFrom(desk, atlas, words) {
  const { door, near } = await begins(desk, atlas, words)
  if (!door) throw new Error(`${near.length} places have ${words} in their name: ${near.slice(0, SEVERAL).map((one) => `${titleOfDoor(atlas, one)} (${one.path}:${one.line})`).join(', ')}${near.length > SEVERAL ? ' and more' : ''}. Say which, by its name or its path:line.`)
  return desk.found(atlas.after).way(atlas, door)
}

// ---- how far a change is felt

// feltOf works it out for a comparison: { atlas, felt }. Reading what changed may find more links: then the atlas is
// another one.
export async function feltOf(desk, project, had) {
  const near = () => [had.before, had.after].map((state) => state?.near?.length ?? 0).join()
  const before = near()
  await desk.look(had, [...had.files.keys()].filter((path) => had.get(path)?.was).slice(0, READ))
  const atlas = near() === before ? had : desk.atlas({ ...had, name: project.name })
  const inside = (path) => {
    const sides = desk.sides(atlas, path)
    return sides && pairsOf(sides, !!atlas.before)
  }
  return { atlas, felt: await new Felt(atlas, desk.deep(atlas.after), startsOf(atlas, inside)).work(atlas) }
}

// feltFrom works out what a change of something in the project as it is would reach: of a folder, a file, or what is in
// one: { id, what, felt }.
export async function feltFrom(desk, atlas, words) {
  const { id, thing, one, path } = await meantBy(desk, atlas, words)
  const deep = desk.deep(atlas.after)
  if (thing) return { id, what: `${nameOfThing(thing)} (${path}:${thing.line})`, felt: await new Felt(atlas, deep, { of: id, starts: startsIn(one, thing) }).work(atlas) }
  if (id === '' || atlas.get(id).outside) throw new Error('Name a folder, a file or a function of the project.')
  const files = atlas.under(id)
  if (files.length > LARGE) throw new Error(`${words} holds ${many(files.length, 'file')}: name a smaller part of it, or a function as path#name.`)
  await desk.look(atlas, files, { users: files.length === 1 })
  const starts = files.flatMap((own) => startsIn(desk.sides(atlas, own)?.after?.one))
  return { id, what: atlas.get(id).path, felt: await new Felt(atlas, deep, { of: id, starts }).work(atlas) }
}

// ---- how it came to be

// lifeOf is the project's life: { past, ever, told }, null for one that has a single commit. told[i] is what happened at a
// stop of it, and is worked out only where that is wanted.
export async function lifeOf(desk, project, { tell = true } = {}) {
  const { commit } = await desk.resolve('now')
  if (!commit) throw new Error('Nothing is committed in this project yet.')
  const past = await desk.past(commit)
  if (past.line.length < 2) return null
  await past.read()
  const how = { book: desk.book.data, tests: false, packages: false, name: project.name }
  const life = { past, ever: past.ever(how), told: [] }
  for (const i of tell ? past.stops.keys() : []) {
    const atlas = await past.at(i, how)
    life.told.push({ say: storyOf(past, i, atlas), ...countsOf(atlas) })
    // Others want to do something meanwhile.
    await breath()
  }
  return life
}

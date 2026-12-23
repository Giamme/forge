// crowds.js: a folder with a hundred files, or as many folders, is a crowd: on a map nobody can read their names, nor
// tell the roads between them apart. There those that have most to do with each other stand together, by what they use of
// each other and a little by how they are called, and each such group is opened like a folder. What nearly all of them
// use stands apart: it would draw everything to itself. It is only how the map shows them: the folder is as it was.
import { baseOf } from '../read/resolve.js'
import { Atlas } from './atlas.js'
import { labelOf, nameOf } from './names.js'

const CROWD = 48 // more parts than this, with more roads than parts, are one
const LEAST = 3 // parts that make a group
const MOST = 36 // parts of a group, before it is parted once more
const HUB = 0.28 // what so many of the others use is used all over
const NAMED = 0.7 // how much a name shared by a few counts, against what a part uses and is used
const COMMON = 0.35 // a word that so many names of a folder begin with says nothing there

// ---- who belongs together

// groupsOf parts what is in a folder: [{ids, title}], title being 'all' for what is used all over, 'alone' for those that
// have nothing to do with the others, and '' for the rest; null when it is no crowd. Some may be left out: they stand by
// themselves. The same parts and roads always give the same groups.
export function groupsOf(atlas, id) {
  const part = atlas.get(id)
  if (part.kind !== 'folder' || part.parts.length <= CROWD) return null
  return atlas.once(`groups ${id}`, () => {
    const own = part.parts.filter((child) => !atlas.get(child).outside)
    const { roads } = atlas.inside(id)
    if (own.length <= CROWD || roads.length <= own.length) return null
    const { units, near, common } = meetings(own, roads, (child) => nameOf(atlas.get(child)))
    const count = (names) => names.reduce((sum, name) => sum + units.get(name).ids.length, 0)
    const all = [...units.keys()].filter((name) => units.get(name).users.size >= units.size * HUB)
    const rest = [...units.keys()].filter((name) => !all.includes(name))
    const linked = rest.filter((name) => near.get(name).size)
    const alone = rest.filter((name) => !near.get(name).size)
    const most = Math.min(MOST, Math.max(MOST / 2, Math.round(own.length / 5)))
    // One that is still a crowd is parted once more, and what is too small joins those it has most to do with.
    const some = gathered(together(linked, near).flatMap((group) => (count(group) > most ? together(group, near, 1.7) : [group])), near, count, most)
    if (some.length < 2) return null
    const flat = (names) => names.flatMap((name) => units.get(name).ids).sort((a, b) => own.indexOf(a) - own.indexOf(b))
    const out = some.map((names) => ({ ids: flat(names), title: '' })).sort((a, b) => b.ids.length - a.ids.length || own.indexOf(a.ids[0]) - own.indexOf(b.ids[0]))
    if (count(all) >= LEAST) out.push({ ids: flat(all), title: 'all' })
    if (count(alone) >= LEAST) out.push({ ids: flat(alone), title: 'alone' })
    return Object.assign(out, { common })
  })
}

// wordsIn are the words of a name: 'forge-run_plan.py' has forge, run and plan, and 'CartPanel' cart and panel.
export const wordsIn = (name) => stemOf(name).replace(/([a-z\d])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z\d]+/).filter(Boolean)
const stemOf = (name) => baseOf(name).replace(/(.)\.\w+$/, '$1')

// meetings says how much parts have to do with each other: {units, near, common}. Files of one name, such as rax.c and
// rax.h, are one unit: {ids, users}, users being the units that use it. near is Map(unit -> Map(unit -> weight)), the
// same both ways, without what is used all over. common are the words most names begin with.
function meetings(ids, roads, called) {
  const units = new Map()
  const home = new Map()
  for (const id of ids) {
    const name = stemOf(called(id)).toLowerCase()
    const unit = units.get(name) ?? units.set(name, { ids: [], users: new Set() }).get(name)
    unit.ids.push(id)
    home.set(id, name)
  }
  const joined = roads.map((road) => [home.get(road.from), home.get(road.to), road.links.length]).filter(([from, to]) => from !== undefined && to !== undefined && from !== to)
  for (const [from, to] of joined) units.get(to).users.add(from)
  const names = [...units.keys()].filter((name) => units.get(name).users.size < units.size * HUB)
  const near = new Map([...units.keys()].map((name) => [name, new Map()]))
  const add = (a, b, weight) => {
    near.get(a).set(b, (near.get(a).get(b) ?? 0) + weight)
    near.get(b).set(a, (near.get(b).get(a) ?? 0) + weight)
  }
  const kept = new Set(names)
  for (const [from, to, links] of joined) if (kept.has(from) && kept.has(to)) add(from, to, 1 + Math.log2(1 + links))
  // Those whose names begin alike have something to do with each other too.
  const usual = names.reduce((sum, name) => sum + strength(near.get(name)), 0) / names.length
  const words = new Map(names.map((name) => [name, wordsIn(called(units.get(name).ids[0]))]))
  const begins = new Map()
  for (const [word] of words.values()) begins.set(word, (begins.get(word) ?? 0) + 1)
  const common = new Set([...begins].filter(([, n]) => n > names.length * COMMON).map(([word]) => word))
  const alike = Map.groupBy(names, (name) => words.get(name).find((word) => !common.has(word)) ?? '')
  for (const [word, some] of alike) {
    if (!word || some.length < 2 || some.length > names.length * COMMON) continue
    for (const [i, a] of some.entries()) for (const b of some.slice(i + 1)) add(a, b, (NAMED * usual) / (some.length - 1))
  }
  return { units, near, common }
}
const strength = (ones) => [...ones.values()].reduce((sum, one) => sum + one, 0)

// together finds who belongs together: each goes where it has more to do than chance would have it, one after the
// other, until nobody wants to move; then the groups do the same with each other. The finer, the smaller they get.
function together(names, near, fine = 1) {
  const place = new Map(names.map((name, i) => [name, i]))
  let nodes = names.map((name) => [name])
  let links = names.map((name) => new Map([...near.get(name)].filter(([other]) => place.has(other)).map(([other, weight]) => [place.get(other), weight])))
  for (;;) {
    const home = moved(links, fine)
    const homes = [...new Set(home)]
    if (homes.length === nodes.length) return nodes
    const at = new Map(homes.map((one, i) => [one, i]))
    const next = homes.map(() => new Map())
    links.forEach((ones, i) => {
      const into = next[at.get(home[i])]
      for (const [j, weight] of ones) into.set(at.get(home[j]), (into.get(at.get(home[j])) ?? 0) + weight)
    })
    nodes = homes.map((one) => nodes.filter((_, i) => home[i] === one).flat())
    links = next
  }
}
function moved(links, fine) {
  const home = links.map((_, i) => i)
  const own = links.map(strength)
  const all = own.reduce((sum, one) => sum + one, 0)
  const held = [...own]
  for (let turn = 0, still = false; !still && turn < 20; turn++) {
    still = true
    for (let i = 0; i < links.length; i++) {
      const into = new Map([[home[i], 0]])
      for (const [j, weight] of links[i]) if (j !== i) into.set(home[j], (into.get(home[j]) ?? 0) + weight)
      held[home[i]] -= own[i]
      const worth = (at) => into.get(at) - (fine * own[i] * held[at]) / all
      let best = home[i]
      for (const at of into.keys()) if (worth(at) > worth(best) + 1e-9) best = at
      held[best] += own[i]
      if (best !== home[i]) [home[i], still] = [best, false]
    }
  }
  return home
}

// gathered has the smallest groups join those they have most to do with, as long as that is not too large.
function gathered(groups, near, count, most) {
  const out = groups.map((group) => [...group])
  for (;;) {
    out.sort((a, b) => count(a) - count(b))
    if (out.length < 3 || count(out[0]) >= LEAST) return out
    const group = out.shift()
    const to = (other) => group.reduce((sum, a) => sum + other.reduce((inner, b) => inner + (near.get(a).get(b) ?? 0), 0), 0) / Math.sqrt(other.length)
    const fits = out.filter((other) => count(other) + count(group) <= most)
    const best = (fits.length ? fits : out).reduce((one, other) => (to(other) > to(one) ? other : one))
    best.push(...group)
  }
}

// ---- the map that shows them

// crowded is an atlas in which each group is a folder of its own, between a crowded folder and its parts; the atlas
// itself where nothing is crowded. like is another that has the groups already: these are the same then, without the
// parts that are not here (past.js).
export function crowded(atlas, like = null) {
  if (!like) return atlas.once('crowded', () => parted(atlas, found(atlas)))
  const there = (ids) => ids.filter((id) => atlas.parts.has(id))
  const groups = [...like.groups.values()].filter(({ id }) => like.parts.has(id)).map((group) => ({ ...group, parts: there(group.parts), first: there(group.first) }))
  return parted(atlas, groups.filter(({ parts }) => parts.length))
}

function found(atlas) {
  const out = []
  for (const { id, kind, outside, parts } of atlas.parts.values()) {
    // By its layers the project stands in rows of its own.
    if (kind !== 'folder' || outside || parts.length <= CROWD || (id === '' && atlas.base)) continue
    const groups = groupsOf(atlas, id)
    if (!groups) continue
    // What all of them begin with says nothing here, nor what the folder is called.
    const idle = new Set([...groups.common, ...atlas.get(id).path.split('/').flatMap(wordsIn)])
    const some = groups.map(({ ids, title }) => ({ ids, title, first: byUse(atlas, id, ids) }))
    const words = some.map(({ first, title }) => (title ? '' : wordOf(atlas, first, idle)))
    for (const [i, { ids, title, first }] of some.entries()) {
      // A word that two of them share does not tell them apart.
      const word = words.indexOf(words[i]) === words.lastIndexOf(words[i]) ? words[i] : ''
      out.push({ id: `${id && `${id}/`}~${nameIn(first[0], id)}~${brief(ids)}`, over: id, parts: ids, title, first, ...callOf(atlas, first, title || word, groups.common) })
    }
  }
  return out
}

function parted(atlas, groups) {
  if (!groups.length) return atlas
  const out = Object.assign(Object.create(Atlas.prototype), atlas, { parts: new Map(atlas.parts), kept: new Map(), meets: new WeakMap() })
  for (const [over, some] of Map.groupBy(groups, (group) => group.over)) {
    const folder = out.parts.get(over)
    const held = new Set(some.flatMap(({ parts }) => parts))
    out.parts.set(over, { ...folder, parts: [...some.map(({ id }) => id), ...folder.parts.filter((one) => !held.has(one))] })
  }
  for (const { id, over, parts, title, first, rest, name, short } of groups) {
    const group = { id, kind: 'folder', group: true, over, path: atlas.get(over).path, name, short, title, first, rest, deep: atlas.get(over).deep + 1, parts, files: 0, unread: 0, lines: 0, languages: {}, was: '', changed: 0, more: 0, less: 0, count: { new: 0, gone: 0 } }
    for (const one of parts) {
      const part = out.parts.get(one)
      out.parts.set(one, { ...part, over: id })
      out.sum(group, part)
    }
    out.close(group)
    out.parts.set(id, group)
    // Whoever asks one of the atlases of this state knows it by its id from now on.
    out.groups.set(id, group)
  }
  out.standing = (id) => (!out.groups.has(id) ? atlas.standing(id) : out.parts.has(id) ? [id] : out.groups.get(id).parts.flatMap(out.standing))
  return out
}

// nowIn is what a map shows in the place of a part it showed before. Only of a group is that another: the one that holds
// the part now it goes by, or the folder where nothing stands together any more; null when that part is gone.
const GROUP = /(^|\/)~([^~]+)~[0-9a-z]+$/
export function nowIn(atlas, id) {
  if (atlas.parts.has(id) || !GROUP.test(id)) return id
  return atlas.parts.get(id.replace(GROUP, '$1$2'))?.over ?? null
}

const nameIn = (id, over) => (over ? id.slice(over.length + 1) : id)
// brief is a short name for a list, to tell two groups of one name apart.
const brief = (ids) => (ids.join('\n').split('').reduce((sum, one) => (Math.imul(sum, 31) + one.charCodeAt(0)) | 0, 7) >>> 0).toString(36)

// byUse lists the parts of a group, first those that the others in it use the most, and the ones outside the least; a
// large one says more of the group than a small one.
function byUse(atlas, over, ids) {
  const inside = new Set(ids)
  const [within, all] = [new Map(), new Map()]
  for (const { from, to } of atlas.inside(over).roads) {
    all.set(to, (all.get(to) ?? 0) + 1)
    if (inside.has(from)) within.set(to, (within.get(to) ?? 0) + 1)
  }
  const weight = (id) => (((within.get(id) ?? 0) + 0.5) ** 1.5 / ((all.get(id) ?? 0) + 1.5)) * Math.sqrt(atlas.get(id).lines + 20)
  const weights = new Map(ids.map((id) => [id, weight(id)]))
  return [...ids].sort((a, b) => weights.get(b) - weights.get(a) || (a < b ? -1 : 1))
}

// callOf is what a group goes by: {name, short, rest}: the word most of its parts share, or the names of the first of
// them, without what all in that folder begin with. short is one for a small card, and rest are those that the name does
// not say.
const TITLES = { all: 'Used all over', alone: 'On their own' }
function callOf(atlas, first, word, common) {
  if (word) return { name: TITLES[word] ?? word, short: TITLES[word] ?? word, rest: first }
  const names = first.map((id) => (atlas.said(id).title ? labelOf(atlas, id) : shortOf(nameOf(atlas.get(id)), common)))
  const said = [...new Set(names)].slice(0, 3)
  return { name: said.join(', '), short: `${said[0]} +${first.length - 1}`, rest: first.filter((_, i) => !said.includes(names[i])) }
}
// wordOf is the word that the names of most parts of a group share, or ''.
function wordOf(atlas, first, idle) {
  const words = new Map()
  for (const id of first) for (const word of new Set(wordsIn(nameOf(atlas.get(id))))) if (word.length > 1 && !idle.has(word)) words.set(word, (words.get(word) ?? 0) + 1)
  const [word, times] = [...words].sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)[0] ?? ['', 0]
  return times >= first.length * 0.6 ? asWritten(word, first) : ''
}
// asWritten is a word as the first name that has it writes it.
function asWritten(word, first) {
  for (const id of first) {
    const at = baseOf(id).toLowerCase().indexOf(word)
    if (at >= 0) return baseOf(id).slice(at, at + word.length)
  }
  return word
}
// shortOf is a name without its ending, and without a first word that all have.
function shortOf(name, common) {
  const stem = stemOf(name)
  const [first] = wordsIn(name)
  const rest = common.has(first) ? stem.slice(first.length).replace(/^[-_. ]+/, '') : stem
  return rest || stem
}

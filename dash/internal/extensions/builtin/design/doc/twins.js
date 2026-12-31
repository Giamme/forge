// twins.js: which element of a thing is which one in another version of it: in a component as it was and as it is now, and in
// a copy of it. Things move, into a box that is new or out of one that went, get other tags and classes, or come and go: what
// two of them share says that they are the same.
import { classes, elements, inside, isText, outer, texts, value } from './markup.js'
import { isAround } from './linking.js'
import { flat, plainOf, sortOf } from './says.js'
import { SLOT } from './slots.js'

// aligned pairs the things of two lists that come to the most together, none across another: score(a, b) says how alike two
// are, and from least on they may be a pair.
export function aligned(these, those, score, least) {
  const [n, m] = [these.length, those.length]
  const says = these.map((a) => those.map((b) => score(a, b)))
  const best = Array.from({ length: n + 1 }, () => new Float64Array(m + 1))
  const pair = (i, j) => (says[i][j] >= least ? says[i][j] + best[i + 1][j + 1] : 0)
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) best[i][j] = Math.max(best[i + 1][j], best[i][j + 1], pair(i, j))
  const pairs = []
  for (let i = 0, j = 0; i < n && j < m; ) {
    if (best[i][j] === pair(i, j) && best[i][j] > 0) pairs.push([these[i++], those[j++]])
    else if (best[i][j] === best[i + 1][j]) i++
    else j++
  }
  return pairs
}

// crossed pairs those that are left by how alike they are, wherever they went.
function crossed(these, those, score, least) {
  const all = these.flatMap((a, i) => those.map((b, j) => ({ a, b, i, j, n: score(a, b) }))).filter(({ n }) => n >= least)
  const taken = new Set()
  return all.sort((x, y) => y.n - x.n || x.i - y.i || x.j - y.j).flatMap(({ a, b }) => {
    if (taken.has(a) || taken.has(b)) return []
    taken.add(a).add(b)
    return [[a, b]]
  })
}

// ---- elements

const kindOf = ({ tag }) => (/^(a|button)$/.test(tag) ? 'press' : /^h[1-6]$/.test(tag) ? 'heading' : tag)
const share = (a, b) => a.some((one) => b.includes(one))

const known = new WeakMap() // a page -> what is known of its elements: nobody reads one twice
function factsOf(page, node) {
  if (!known.has(page)) known.set(page, new Map())
  const all = known.get(page)
  if (!all.has(node)) {
    all.set(node, {
      node,
      sort: sortOf(node) ?? 'box',
      kind: isAround(node) ? 'around' : kindOf(node),
      names: classes(node),
      flat: flat(outer(page.text, node)),
      said: texts(page.text, node),
      own: ['id', SLOT, 'data-icon', 'data-name'].map((name) => value(node, name)),
    })
  }
  return all.get(node)
}

// likeness says how much two elements have in common. as is true for two that are one and the same by their keys: that alone is
// not enough where all else differs, for a page that somebody wrote anew has given its keys to what stands there now.
function likeness(a, b, as) {
  if (a.sort !== b.sort) return 0
  let n = a.kind === b.kind ? 2 : 0
  if (a.names.length && b.names.length) n += share(a.names, b.names) ? 3 : a.sort === 'box' ? -4 : -2
  if (a.flat === b.flat) n += 6
  else if (a.said && a.said === b.said) n += 4
  a.own.forEach((said, i) => (n += said && said === b.own[i] ? 3 : 0))
  return n + (as ? 4 : 0)
}
const MAY = 2 // that two in the same place are to have in common
const MUST = 5 // and two that stand elsewhere
const mustOf = (a) => (a.sort === 'box' ? MUST : MAY)

// partsOf are an element and what is in it, but what isApart says is not looked into.
export function partsOf(root, isApart = () => false) {
  const list = []
  const look = (node) => {
    list.push(node)
    if (node.tag !== 'svg' && !isApart(node)) elements(node).forEach(look)
  }
  look(root)
  return list
}

function skeleton(nodes) {
  const numbers = new Map(nodes.map((node, i) => [node, i]))
  return nodes.map((node) => `${kindOf(node)} ${numbers.get(node.parent) ?? ''}`).join()
}

// twinsOf pairs the elements of two versions of a thing, {page, root, isApart}: a Map from the one to the other. A copy (isNested)
// is built as its component is but for what somebody changed in it, so what stands in an element is looked for in its twin first.
// asOne says which of them are one and the same by their keys.
export function twinsOf(mine, theirs, { isNested = false, asOne = () => false } = {}) {
  const [these, those] = [mine, theirs].map(({ root, isApart }) => partsOf(root, isApart))
  const twins = new Map([[mine.root, theirs.root]])
  if (isNested && these.length === those.length && skeleton(these) === skeleton(those)) return new Map(these.map((node, i) => [node, those[i]]))
  const taken = new Set([theirs.root])
  const score = (a, b) => likeness(factsOf(mine.page, a), factsOf(theirs.page, b), asOne(a, b))
  const put = (pairs) => {
    for (const [a, b] of pairs) {
      twins.set(a, b)
      taken.add(b)
    }
    return pairs
  }
  if (isNested) {
    const [ours, others] = [new Set(these), new Set(those)]
    const look = (a, b) => put(aligned(elements(a).filter((one) => ours.has(one)), elements(b).filter((one) => others.has(one)), score, MAY)).forEach(([one, other]) => look(one, other))
    look(mine.root, theirs.root)
  }
  const left = () => [these.filter((node) => !twins.has(node)), those.filter((node) => !taken.has(node))]
  put(aligned(...left(), score, MAY))
  const [a, b] = left()
  put(crossed(a, b, (one, other) => score(one, other) - mustOf(factsOf(mine.page, one)), 0))
  return twins
}

// ---- words

// wordsTwins pairs the words of two versions of a thing (says.js), by where they stand: twins are those of their elements.
export function wordsTwins(these, those, twins) {
  const words = (one) => (one.plain ??= plainOf(one.said))
  const isOther = (a, b) => classes(a).length > 0 && classes(b).length > 0 && !share(classes(a), classes(b))
  const near = (node, there) => {
    for (let up = node.parent; up; up = up.parent) if (twins.has(up)) return twins.get(up) === there
    return false
  }
  const score = (a, b) => {
    const twin = twins.get(a.node)
    const isSame = words(a) !== '' && words(a) === words(b)
    let n = isSame ? 6 : 0
    if (twin === b.node) n += !isSame && isOther(a.node, b.node) ? 1 : 5
    // They moved into a tag of their own, or out of one.
    else if (twin ? inside(b.node, twin) : near(a.node, b.node)) n += a.whole || b.whole ? 4 : 2
    const long = words(a).split(' ').filter((word) => word.length > 2)
    if (!isSame && long.some((word) => words(b).split(' ').includes(word))) n += 2
    return n + (a.role === b.role ? 1 : 0) + (kindOf(a.node) === kindOf(b.node) ? 1 : 0)
  }
  const pairs = new Map(aligned(these, those, score, 4))
  const taken = new Set(pairs.values())
  const left = [these.filter((one) => !pairs.has(one)), those.filter((one) => !taken.has(one))]
  for (const [a, b] of crossed(...left, score, 5)) pairs.set(a, b)
  const isPress = ({ role }) => role === 'press'
  if (!pairs.size && these.length === 1 && those.length === 1 && isPress(these[0]) === isPress(those[0])) pairs.set(these[0], those[0])
  return pairs
}

// ---- lists

const isWords = (page, node) => isText(page.text, node)
// builtAs says that two elements hold the same: rows of one list, whatever they say and whatever class one has more.
export function builtAs(from, a, other, b) {
  if (kindOf(a) !== kindOf(b)) return false
  if (classes(a).length && classes(b).length && !share(classes(a), classes(b))) return false
  if (a.tag === 'svg' || (isWords(from, a) && isWords(other, b))) return true
  const [these, those] = [elements(a), elements(b)].map((list) => list.map((node) => (isAround(node) ? elements(node)[0] : node)))
  return these.length === those.length && these.every((kid, i) => builtAs(from, kid, other, those[i]))
}

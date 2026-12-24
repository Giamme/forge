// alike.js: things on a page that are built as one of them is, as the rows of a list are: the same elements in the same
// order, whatever they say. What has a class more or less than the other, as a row that is picked, is still like it.
import { through } from './linking.js'
import { classes, elements, inside, walk } from './markup.js'

const share = (a, b) => a.some((name) => b.includes(name))
const related = (a, b) => (a.length && b.length ? share(a, b) : a.length === b.length)
const isPress = ({ tag }) => tag === 'a' || tag === 'button'

// A button that leads somewhere is a link, or stands in one: it is like the others all the same.
function fits(a, b) {
  if (a.tag !== b.tag && !(isPress(a) && isPress(b) && share(classes(a), classes(b)))) return false
  if (!related(classes(a), classes(b))) return false
  if (a.tag === 'svg') return true
  const [these, those] = [elements(a), elements(b)].map((list) => list.map(through))
  return these.length === those.length && these.every((kid, i) => fits(kid, those[i]))
}

// areAlike says that several elements are all built as the first of them is.
export const areAlike = ([first, ...others]) => others.every((node) => fits(first, node))

// plainest is the one of several alike that has the fewest classes: what the others have more is their own.
export function plainest(nodes) {
  const n = (node) => classes(node).length + elements(node).reduce((sum, kid) => sum + n(kid), 0)
  return nodes.reduce((a, b) => (n(b) < n(a) ? b : a))
}

// placed says that two elements stand alike: an element that wears no class, such as the <b> of a row, is what it is by
// what it stands in.
function placed(a, b) {
  for (; a !== b && !classes(a).length; [a, b] = [a.parent, b.parent]) if (a.tag !== b.tag || classes(b).length || !a.parent || !b.parent) return false
  return a === b || related(classes(a), classes(b))
}

// alike lists the elements of a page that are built as node is, in the page's order. One that holds nothing but words is
// like those alone that wear the very same classes.
export function alike(page, node) {
  const plain = !elements(node).length
  const worn = (one) => classes(one).toSorted().join(' ')
  const found = []
  for (const other of walk(page.body)) {
    if (other === node || other.type !== 'element' || !fits(node, other) || !placed(node, other) || (plain && worn(node) !== worn(other))) continue
    if (inside(other, node) || inside(node, other) || found.some((one) => inside(other, one))) continue
    found.push(other)
  }
  return found
}

// pairing.js: which thing of a page is which one in another version of that page, both read as they are in their files: a screen
// as it came from its app, as a person has it by now, and as the app has it by now. Most of it is the same, so it goes from the
// top down and only looks closer where something differs; twins.js does so for the copies of a component, which are small.
import { inOrder } from './blend.js'
import { classes, elements, outer, value } from './markup.js'

// plainly is some HTML to compare: how it stands in lines says nothing, and where its links lead is the board's to say.
export const plainly = (html) => html.replace(/\s+(data-)?href="[^"]*"/g, '').replace(/\s+/g, ' ').trim()
const SAME = 4

// partsOf are what an element holds: its elements and the words between them.
export const partsOf = (page, node) => (node.children ?? []).filter((kid) => kid.type === 'element' || (kid.type === 'text' && /\S/.test(page.text.slice(kid.start, kid.end))))

const known = new WeakMap()
function factsOf(page, node) {
  if (known.has(node)) return known.get(node)
  const html = plainly(outer(page.text, node))
  const isText = node.type === 'text'
  const facts = isText ? { html, isText } : { html, tag: node.tag, classes: classes(node), id: value(node, 'id'), name: value(node, 'data-name'), words: [...new Set(html.replace(/<[^>]*>/g, ' ').split(/\s+/).filter(Boolean).slice(0, 24))] }
  known.set(node, facts)
  return facts
}
const shared = (a, b) => (a.length || b.length ? a.filter((one) => b.includes(one)).length / new Set([...a, ...b]).size : 0)

// aligned pairs the things of two lists: those that are the very same hold their place, and between them go those that are alike.
// Else two that are a little alike would count for more than one that is itself.
function aligned(these, those, score) {
  const pairs = []
  let [mine, its] = [[], []]
  const between = () => {
    pairs.push(...inOrder(mine, its, score).filter(([a, b]) => a && b))
    ;[mine, its] = [[], []]
  }
  for (const [a, b] of inOrder(these, those, (x, y) => (score(x, y) === SAME ? SAME : 0))) {
    if (a && b) {
      between()
      pairs.push([a, b])
    } else if (a) mine.push(a)
    else its.push(b)
  }
  between()
  return pairs
}

// pairsOf leads from each thing of a page to the one that it is in another version of it: {pairs, moved}, moved those that went
// elsewhere.
export function pairsOf(one, two) {
  const [pairs, back, moved] = [new Map(), new Set(), new Set()]
  const holds = (page, node, html) => node.type === 'element' && partsOf(page, node).some((kid) => factsOf(page, kid).html === html)
  const score = (a, b) => {
    const [mine, its] = [factsOf(one, a), factsOf(two, b)]
    if (!mine.isText !== !its.isText) return 0
    if (mine.html === its.html) return SAME
    if (mine.isText) return 1
    // A box that was put around a thing is not that thing.
    if (holds(two, b, mine.html) || holds(one, a, its.html)) return 0
    let n = (mine.tag === its.tag ? 1 : 0.3) + shared(mine.classes, its.classes) * 1.2 + shared(mine.words, its.words)
    if (!mine.classes.length && !its.classes.length) n += 0.3
    if (mine.id && mine.id === its.id) n += 1
    if (mine.name && mine.name === its.name) n += 0.5
    return n >= 1 ? Math.min(n, SAME - 0.1) : 0
  }
  const put = (a, b) => {
    pairs.set(a, b)
    back.add(b)
    if (a.type === 'text') return
    for (const [x, y] of aligned(partsOf(one, a), partsOf(two, b), score)) put(x, y)
  }
  put(one.body, two.body)

  // What is left on both sides and says the very same went elsewhere.
  const loose = (page, isIn) => {
    const list = []
    const look = (node) => {
      for (const kid of elements(node)) {
        if (!isIn(kid)) list.push(kid)
        look(kid)
      }
    }
    look(page.body)
    return list
  }
  const theirs = Map.groupBy(loose(two, (node) => back.has(node)), (node) => factsOf(two, node).html)
  const mine = Map.groupBy(loose(one, (node) => pairs.has(node)), (node) => factsOf(one, node).html)
  for (const [html, some] of mine) {
    const others = (theirs.get(html) ?? []).filter((node) => !back.has(node))
    if (others.length !== some.length) continue
    some.forEach((node, i) => {
      if (pairs.has(node) || back.has(others[i])) return
      moved.add(node)
      put(node, others[i])
    })
  }
  return { pairs, moved }
}

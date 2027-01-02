// joining.js: the views of a captured screen as one page, whose frames show it at each width. What differs from one width to
// the next comes from the conditions that its rules have kept. Where a script of the app has made something for one width alone,
// the page says so (ONLY), and where that is much of it, the width is a page of its own.
import { attrOf, blendRules, blendTrees, declText } from './blend.js'
import { domOf, found, hider, mediaOf, still, viewsOf } from './capture.js'
import { limitOf } from './reach.js'
import { elements, walk } from './markup.js'

// ---- conditions

const STEPS = [480, 640, 768, 1024, 1280, 1536, 1920]
// turnOf is the width from which on a page is as the wider of two views has it: one that the page itself turns at, or a usual one.
function turnOf(low, high, rules) {
  const counts = new Map()
  for (const limit of rules.flatMap(({ wraps }) => wraps.map((wrap) => limitOf(mediaOf(wrap) ?? ''))).filter(Boolean)) {
    const at = limit.least !== undefined ? Math.ceil(limit.least) : Math.floor(limit.most) + 1
    if (at > low && at <= high) counts.set(at, (counts.get(at) ?? 0) + 1)
  }
  if (counts.size) return [...counts].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0]
  const middle = low ** 0.45 * high ** 0.55
  return STEPS.filter((at) => at > low && at <= high).sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle))[0] ?? high
}

// rangesOf are the conditions for some of the widths that a page has, the widest first: one for all that stand beside each other.
function rangesOf(widths, some, rules) {
  const list = []
  for (let i = 0; i < widths.length; i++) {
    if (!some.includes(widths[i])) continue
    const from = i
    while (i + 1 < widths.length && some.includes(widths[i + 1])) i++
    const says = [i + 1 < widths.length && `(min-width: ${turnOf(widths[i + 1], widths[i], rules)}px)`, from > 0 && `(max-width: ${turnOf(widths[from], widths[from - 1], rules) - 1}px)`].filter(Boolean)
    if (says.length) list.push(`@media ${says.join(' and ')}`)
  }
  return list
}

// ---- the light and the dark

export const rootIn = (tree) => elements(tree).find(({ tag }) => tag === 'html') ?? null
export const bodyIn = (tree) => elements(rootIn(tree) ?? tree).find(({ tag }) => tag === 'body') ?? null

// wornIn is what the root of a page wears for the dark, as {attribute, value, selector}; null where the browser's word is all.
function wornIn(light, dark) {
  const [a, b] = [light, dark].map((view) => rootIn(view.tree))
  if (!a || !b) return null
  const words = (node) => String(attrOf(node, 'class') ?? '').split(/\s+/).filter(Boolean)
  const more = words(b).filter((name) => !words(a).includes(name))
  const name = more.find((one) => /dark/i.test(one)) ?? more[0]
  if (name) return { attribute: 'class', value: name, selector: `.${name}` }
  const [attribute, value] = [...b.attrs].find(([one, to]) => one.startsWith('data-') && to !== true && attrOf(a, one) !== to) ?? []
  return attribute ? { attribute, value, selector: `[${attribute}="${value}"]` } : null
}

// asWorn has a document wear that for as long as work takes.
function asWorn({ doc }, worn, work) {
  if (!worn) return work()
  const root = doc.documentElement
  const was = root.getAttribute(worn.attribute)
  root.setAttribute(worn.attribute, worn.attribute === 'class' ? `${was ?? ''} ${worn.value}`.trim() : worn.value)
  try {
    return work()
  } finally {
    if (was === null) root.removeAttribute(worn.attribute)
    else root.setAttribute(worn.attribute, was)
  }
}

const without = (node, isLeft) => (node.children ? { ...node, children: node.children.filter((child) => !isLeft(child)).map((child) => without(child, isLeft)) } : node)
const isWords = (node) => node.type === 'text' && /\S/.test(node.text)
const isIn = (node, views) => views.some(({ key }) => node.in.has(key))

// atWidth has the views of one width as one, which is as it is in the light: of what the dark alone shows only that is on the
// page whose rules say when.
function atWidth({ width, views }) {
  const [first, second] = views
  const page = { widths: [width], heights: [first.height], views, tree: first.tree, rules: first.rules, worn: null }
  if (!second) return page
  const rules = blendRules(first.rules, second.rules)
  const tree = blendTrees(first.tree, second.tree)
  const [dom, hides] = [domOf(tree), hider(rules)]
  const env = { width, height: first.window, scheme: 'light' }
  const isLeft = (node) => !node.in.has(first.key) && (node.type === 'text' ? isWords(node) : !hides(dom.elOf(node), env))
  return { ...page, tree: without(tree, isLeft), rules, worn: wornIn(first, second) }
}

// ---- the widths

// ONLY says on an element at which widths it is there, where nothing but a script of the app knows that.
export const ONLY = 'data-only'
const APART = 0.2 // of the elements of a page: where more than that is another at another width, that is a page of its own

// join has the views of a narrower width on the same page, null where the app builds the screen another way there, unless it is
// to be one page all the same (isOne).
function join(page, next, isOne) {
  const views = [...page.views, ...next.views]
  const [widths, heights] = [[...page.widths, ...next.widths], [...page.heights, ...next.heights]]
  const worn = page.worn ?? next.worn
  let off = 0
  for (const node of walk(page.tree)) node.attrs?.delete(ONLY)
  const tree = blendTrees(page.tree, next.tree, (_a, _b, name) => (off += /^(class|style)$/.test(name) ? 1 : 0))
  const every = [...page.rules, ...next.rules]
  // Where two widths say otherwise of the same thing, the narrower one is right up to where the page turns.
  const rules = blendRules(page.rules, next.rules, (one, two) => {
    const own = two.decls.filter((decl) => !one.decls.some((other) => declText(other) === declText(decl)))
    // The wider one needs no condition then, where the narrower says all that it does.
    const isAll = one.decls.every(({ name }) => two.decls.some((other) => other.name === name))
    return [isAll ? { ...one, in: new Set([...one.in, ...two.in]) } : one, { ...two, decls: own, wraps: [...rangesOf(widths, next.widths, every), ...two.wraps] }]
  })
  const [dom, hides] = [domOf(tree), hider(rules)]
  const viewsAt = (width) => views.filter((view) => view.width === width)
  const isHidden = (node, view) => asWorn(dom, view.scheme === 'dark' ? worn : null, () => hides(dom.elOf(node), { width: view.width, height: view.window, scheme: view.scheme }))
  const scripted = []
  const astray = new Set() // words of a narrower width that nothing would keep off the wide one
  // seen are the views in which nothing around it is hidden: a capture has nothing of what is in a thing that is.
  const look = (node, seen) => {
    for (const child of node.children ?? []) {
      const missing = seen.filter((view) => node.in.has(view.key) && !child.in.has(view.key) && !isIn(child, viewsAt(view.width)))
      if (child.type === 'text') {
        if (!isWords(child) || !missing.length) continue
        off++
        if (!isIn(child, page.views)) astray.add(child)
        continue
      }
      const shown = missing.length || !child.children.every((one) => views.every(({ key }) => one.in.has(key))) ? seen.filter((view) => !isHidden(child, view)) : seen
      if (missing.some((view) => shown.includes(view))) scripted.push(child)
      else look(child, shown)
    }
  }
  look(tree, views)
  const count = (node) => [...walk(node)].filter(({ tag }) => tag).length
  off += scripted.reduce((sum, node) => sum + count(node), 0)
  if (!isOne && off / count(tree) > APART) return null
  for (const node of scripted) node.attrs = new Map([...node.attrs, [ONLY, widths.filter((width) => isIn(node, viewsAt(width))).join(' ')]])
  const dressed = [...conditioned(rules, dom, widths, viewsAt, every), ...hiding(widths, scripted, every)]
  return { widths, heights, views, tree: without(tree, (node) => astray.has(node)), rules: dressed, worn }
}

// conditioned gives rules that only some of the widths have a condition for those, where what they are for is there at the
// others as well: such as one that asks whether it is a finger that points.
function conditioned(rules, { doc, nodeOf }, widths, viewsAt, every) {
  return rules.flatMap((rule) => {
    const missing = widths.filter((width) => !isIn(rule, viewsAt(width)))
    if (!missing.length || rule.kind === 'at' || rule.selectors.every((one) => still(one).passes) || rule.wraps.some((wrap) => limitOf(mediaOf(wrap) ?? ''))) return [rule]
    const nodes = rule.selectors.flatMap((one) => found(doc, one)).map(nodeOf).filter(Boolean)
    const wrong = missing.filter((width) => nodes.some((node) => isIn(node, viewsAt(width))))
    if (!wrong.length) return [rule]
    return rangesOf(widths, widths.filter((width) => !wrong.includes(width)), every).map((wrap) => ({ ...rule, wraps: [wrap, ...rule.wraps] }))
  })
}

// hiding are the rules by which what says ONLY is there at those widths alone.
const isHiding = ({ selectors }) => selectors?.some((one) => one.startsWith(`[${ONLY}]`))
function hiding(widths, scripted, every) {
  if (!scripted.length) return []
  return widths.flatMap((width) =>
    rangesOf(widths, [width], every).map((wrap) => ({ kind: 'rule', wraps: [wrap], selectors: [`[${ONLY}]:not([${ONLY}~="${width}"])`], decls: [{ name: 'display', value: 'none', important: true }], in: new Set() })),
  )
}

// screenPages are the pages of a screen: one for all of its widths, or several where it is built another way at some of them.
// apart are the widths that are to be a page of their own in any case, all others are on one where isOne is said, and call(view) may give the elements of the widest view
// their names.
export function screenPages(screen, texts, { apart = [], isOne = false, call = () => {} } = {}) {
  const pages = []
  const all = viewsOf(screen, texts)
  call(all[0].views[0])
  for (const at of all) {
    const next = atWidth(at)
    const last = pages.at(-1)
    const both = last && !apart.includes(at.width) ? join({ ...last, rules: last.rules.filter((rule) => !isHiding(rule)) }, next, isOne) : null
    if (both) pages[pages.length - 1] = both
    else pages.push(next)
  }
  return pages
}

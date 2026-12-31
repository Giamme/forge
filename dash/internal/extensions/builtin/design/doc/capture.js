// capture.js: what `forge screens capture` wrote down of an app that runs, a folder of design/captures: each screen as it
// showed, at some widths, in the light and in the dark, as HTML without scripts and the CSS that dressed it. Here is what reads
// that, and what asks of it which elements a rule is for; bring.js makes pages of it.
import { htmlOf, rulesIn, treeOf } from './blend.js'
import * as css from './css.js'
import { compounds, masked, unmasked } from './selector.js'
import { walk } from './markup.js'

export const CAPTURES = 'design/captures'

// readAbout reads what a capture says of itself, capture.json. read(path) answers the text of a file of it, null for none.
export async function readAbout(read) {
  const text = await read('capture.json')
  if (text === null) throw new Error('There is no capture: nothing came of it')
  let data
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error('What was captured does not read: take the screens again')
  }
  if (data?.forge_capture !== 1) throw new Error('This was captured by another version of forge: bring forge and the app up to date')
  return { ...data, screens: (data.screens ?? []).filter((screen) => screen.views?.length) }
}

// readCapture reads it whole: {data, texts, left}, texts a Map of the pages and sheets of its views by their paths, and left the
// screens that are too large to read, [{title, why}]. only are the ids of the screens that are wanted.
export async function readCapture(read, only = null) {
  const about = await readAbout(read)
  const [texts, left] = [new Map(), []]
  const wanted = about.screens.filter(({ id }) => !only || only.includes(id))
  const whole = await Promise.all(
    wanted.map(async (screen) => {
      try {
        const paths = screen.views.flatMap(({ html, css: sheet }) => [html, sheet])
        for (const [path, text] of await Promise.all(paths.map(async (one) => [one, await read(one)]))) {
          if (text === null) throw new Error(`The capture is not whole: ${path} is not there. Take the screens again`)
          texts.set(path, text)
        }
        return true
      } catch (error) {
        if (error.kind !== 'too_large') throw error
        left.push({ title: screen.title || screen.route, why: 'its page has more than 2 MB of HTML or CSS. A list that shows fewer rows would do' })
        return false
      }
    }),
  )
  return { data: { ...about, screens: wanted.filter((_, i) => whole[i]) }, texts, left }
}

// ---- words of an app that mean something else on a board

// OURS are the attributes by which Design knows an element. An app has some of them for itself, as shadcn says data-slot of
// nearly every part: there they get another name, in the pages and in the rules that ask for them.
const OURS = 'slot|component|name|icon|locked|around|design|only'
const NAMED = new RegExp(`^data-(${OURS})$`)
const ASKED = new RegExp(`((?<!\\\\)\\[\\s*|\\battr\\(\\s*)data-(${OURS})(?=[\\s=~|^$*\\])])`, 'g')
export const WAS = 'data-was-'
const apartIn = (sheet) => sheet.replace(ASKED, `$1${WAS}$2`)
function apart(node) {
  if (node.attrs) node.attrs = new Map([...node.attrs].map(([name, to]) => [name.replace(NAMED, `${WAS}$1`), to]))
  node.children?.forEach(apart)
  return node
}

const SCHEMES = ['light', 'dark']
// viewsOf reads the views of a screen, by their widths, the widest first: [{width, views: [{key, width, height, window, scheme,
// tree, rules, picture, match}]}], the light before the dark.
export function viewsOf(screen, texts) {
  const views = screen.views.map((view) => {
    const scheme = view.scheme ?? 'light'
    const key = `${view.width}-${scheme}`
    return { ...view, scheme, key, window: view.window ?? view.height, tree: apart(treeOf(texts.get(view.html), key)), rules: rulesIn(apartIn(texts.get(view.css)), key).map((rule) => ({ ...rule, item: null })) }
  })
  return [...Map.groupBy(views, ({ width }) => width)]
    .sort(([a], [b]) => b - a)
    .map(([width, some]) => ({ width, views: some.sort((a, b) => SCHEMES.indexOf(a.scheme) - SCHEMES.indexOf(b.scheme)) }))
}

// ---- which elements a rule is for

const PASSES = /::[\w-]+(\([^()]*\))?|:(hover|active|focus|focus-visible|focus-within|target|visited|checked|indeterminate|disabled|enabled|default|required|optional|read-only|read-write|placeholder-shown|autofill|-webkit-autofill|valid|invalid|user-valid|user-invalid|in-range|out-of-range|open|popover-open|modal|fullscreen|before|after|first-line|first-letter)(?![\w(\u0080-\uffff-])/g
const NOTHING = /:(not|is|where|has)\(\s*(,\s*)*\)/g

// still is a selector without what passes, such as :hover, and without the parts that no tag stands for: {text, passes}.
const known = new Map()
export function still(selector) {
  if (known.has(selector)) return known.get(selector)
  let passes = false
  const bare = (one) => unmasked(masked(one).replace(PASSES, () => ((passes = true), ''))).replace(NOTHING, '') || '*'
  const text = compounds(selector).map((one, i) => (i % 2 ? one : bare(one))).join('')
  if (known.size > 4000) known.clear()
  known.set(selector, { text, passes })
  return known.get(selector)
}

export const found = (doc, selector) => {
  try {
    return [...doc.querySelectorAll(still(selector).text)]
  } catch {
    return [] // a selector that this browser does not know
  }
}
export const isFound = (el, selector) => {
  try {
    return el.matches(still(selector).text)
  } catch {
    return false
  }
}

// domOf is a tree as a document, to ask which of its elements a selector finds: {doc, nodeOf, elOf}.
const COUNTED = 'data-forge-n'
export function domOf(tree) {
  const nodes = [...walk(tree)].filter((node) => node.type === 'element' && node.tag)
  const counted = new Map(nodes.map((node, i) => [node, i]))
  const say = (node) => (node.type === 'text' ? node : { ...node, attrs: counted.has(node) ? new Map([...node.attrs, [COUNTED, String(counted.get(node))]]) : node.attrs, children: node.children.map(say) })
  const doc = new DOMParser().parseFromString(htmlOf(say(tree)), 'text/html')
  const [els, back] = [new Map(), new Map()]
  for (const el of doc.querySelectorAll(`[${COUNTED}]`)) {
    const node = nodes[Number(el.getAttribute(COUNTED))]
    els.set(node, el)
    back.set(el, node)
  }
  return { doc, nodeOf: (el) => back.get(el) ?? null, elOf: (node) => els.get(node) ?? null }
}

export const mediaOf = (wrap) => /^@media\s+([\s\S]+)$/.exec(wrap)?.[1] ?? null
// holds says whether the conditions of a rule are met in a window, null where that is as large as some box is.
function holds({ wraps }, env) {
  if (wraps.some((wrap) => mediaOf(wrap) !== null && !css.media(mediaOf(wrap), env))) return false
  return wraps.some((wrap) => wrap.startsWith('@container')) ? null : true
}

// hider answers a question about the elements of a document: hides(el, env), whether one is not there in a window, by what the
// rules say of display.
const NONE = /^none$/i
export function hider(rules) {
  const all = rules.flatMap((rule) => {
    const decl = rule.decls?.findLast(({ name }) => name === 'display')
    const selectors = decl ? rule.selectors.filter((one) => !still(one).passes) : []
    return selectors.length ? [{ rule, decl, selectors: selectors.map((text) => ({ text, weight: css.weight(text) })) }] : []
  })
  const met = new Map() // a window -> the rules that may hold there
  const rulesFor = (env) => {
    const key = `${env.width} ${env.height} ${env.scheme}`
    if (!met.has(key)) met.set(key, all.flatMap((one) => (holds(one.rule, env) === false ? [] : [{ ...one, sure: holds(one.rule, env) !== null }])))
    return met.get(key)
  }
  return (el, env) => {
    if (!el) return false // a browser leaves some out as it reads them, such as a form in a form
    let best = null
    for (const { decl, selectors, sure } of rulesFor(env)) {
      const weight = Math.max(...selectors.map((one) => (isFound(el, one.text) ? one.weight : -1)))
      if (weight < 0) continue
      // It may be so in a box that is small enough.
      if (!sure && NONE.test(decl.value)) return true
      if (sure && (!best || decl.important > best.decl.important || (decl.important === best.decl.important && weight >= best.weight))) best = { decl, weight }
    }
    const own = css.declOf(css.inline(el.getAttribute('style') ?? ''), 'display')
    if (own && (!best?.decl.important || own.important)) return NONE.test(own.value)
    return best ? NONE.test(best.decl.value) : el.hasAttribute('hidden')
  }
}

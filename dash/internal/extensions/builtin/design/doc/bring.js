// bring.js: the screens of an app that runs, as a capture has them (capture.js), as pages of a board. The widths of a screen
// become one page again (joining.js), the variables of its root the board's tokens, and what dresses several screens one sheet
// that they all link. The links between the screens lead from frame to frame. Nothing is drawn for it: it takes the texts of a
// capture and answers those of a board; bringing them there is landing.js.
import { blendRules, cssOf, declText, htmlOf, isSaying, ruleOf, rulesIn, signOf } from './blend.js'
import { callLayers, flowsOf, placeOf, titlesOf } from './calling.js'
import { domOf, found, still } from './capture.js'
import { slug, unique } from './board.js'
import { compare, readTokens } from './bringing.js'
import * as css from './css.js'
import { bodyIn, rootIn, screenPages } from './joining.js'
import { contextsOf } from './modes.js'
import { namesIn, readCss } from './tokens.js'
import { elements, walk } from './markup.js'

// ---- what of the rules is a token

// What a tool made for itself, and nobody chose.
const MACHINERY = /^--(tw|un|lightningcss)-|^--default-(transition|font|mono)-/
const isVariable = ({ name }) => name.startsWith('--')
const isTheme = (decl) => (isVariable(decl) ? !MACHINERY.test(decl.name) : decl.name === 'color-scheme')
// rootsOf are the selectors of a rule that mean the root of a page, always or in a mode that it wears (modes.js); a class that
// could be anything's is none.
function rootsOf({ wraps, selectors }) {
  const parent = wraps.reduce((up, wrap) => ({ kind: 'at', name: /^@([\w-]+)/.exec(wrap)[1], prelude: wrap.replace(/^@[\w-]+\s*/, ''), parent: up }), null)
  return selectors.filter((selector) => {
    const all = contextsOf({ kind: 'rule', selector, parent })
    return all.length > 0 && all.every(({ isRoot, when }) => isRoot || Object.keys(when).some((group) => group !== 'theme'))
  })
}

// apart takes the tokens and the typefaces out of the rules of a page: {tokens, faces, rules}.
function apart(all) {
  const [tokens, faces, rules] = [[], [], []]
  for (const rule of all) {
    if (rule.kind === 'at') (rule.name === 'font-face' ? faces : rules).push(rule)
    else {
      const theme = rule.decls.filter(isTheme)
      const roots = theme.length ? rootsOf(rule) : []
      if (!roots.length) {
        rules.push(rule)
        continue
      }
      const selectors = roots.filter((one) => one !== ':host')
      const own = { ...rule, selectors: selectors.length ? selectors : [':root'] }
      const [others, more] = [rule.selectors.filter((one) => !roots.includes(one)), rule.decls.filter((decl) => !theme.includes(decl))]
      tokens.push({ ...own, decls: theme })
      if (others.length) rules.push({ ...rule, selectors: others })
      if (more.length) rules.push({ ...own, decls: more })
    }
  }
  return { tokens, faces, rules }
}

// inUse keeps of the tokens those that some texts name, and what these are made of.
function inUse(tokens, texts) {
  const names = new Set(texts.flatMap(namesIn))
  const all = Map.groupBy(tokens.flatMap(({ decls }) => decls.filter(isVariable)), ({ name }) => name)
  for (const name of names) for (const { value } of all.get(name) ?? []) for (const one of namesIn(value)) names.add(one)
  return {
    tokens: tokens.map((rule) => ({ ...rule, decls: rule.decls.filter((decl) => !isVariable(decl) || names.has(decl.name)) })).filter(({ decls }) => decls.length),
    left: [...all.keys()].filter((name) => !names.has(name)),
  }
}

// together puts what is said of the tokens in one place into one rule, but for what another rule in between says too.
function together(tokens) {
  const list = []
  for (const rule of tokens) {
    const names = new Set(rule.decls.map(({ name }) => name))
    const at = list.findLastIndex((one) => signOf(one) === signOf(rule))
    const isFree = at >= 0 && list.slice(at).every((one) => !one.decls.some(({ name }) => names.has(name)))
    if (isFree) list[at] = { ...list[at], decls: [...list[at].decls, ...rule.decls] }
    else list.push(rule)
  }
  return list.map((rule) => ({ ...rule, decls: rule.decls.map((decl) => ({ ...decl, value: decl.value.replace(/\s+/g, ' ') })) }))
}

// meet has the tokens of a page among those of the pages before it: {tokens, over}, over what the page says otherwise.
function meet(tokens, page) {
  const over = []
  const met = blendRules(tokens, page.tokens, (one, two) => {
    const has = new Map(one.decls.map((decl) => [decl.name, declText(decl)]))
    over.push({ ...two, decls: two.decls.filter((decl) => has.has(decl.name) && has.get(decl.name) !== declText(decl)) })
    return [{ ...one, decls: [...one.decls, ...two.decls.filter((decl) => !has.has(decl.name))], in: new Set([...one.in, ...two.in]) }]
  })
  return { tokens: met, over }
}

// ---- what several pages have in common

// longsOf are the single things that a declaration says, by which two rules are found to speak of the same.
const LOGICAL = [[/-inline-start$/, '-left'], [/-inline-end$/, '-right'], [/-block-start$/, '-top'], [/-block-end$/, '-bottom'], [/^inline-size$/, 'width'], [/^block-size$/, 'height']]
const longsOf = (decl) => Object.keys(css.expand(decl.name, decl.value)).map((name) => LOGICAL.reduce((one, [from, to]) => one.replace(from, to), name))

// finder answers which elements of a page a selector finds, as a set.
function finder(page) {
  const { doc } = domOf(page.tree)
  const known = new Map()
  return (selector) => known.get(selector) ?? known.set(selector, new Set(found(doc, selector))).get(selector)
}

// shareOut says of the rules of some pages which stand in a sheet that all of them link, and which on their pages: {shared, own},
// own a Map(page -> rules). there are the rules of such a sheet that the board has, isTheirs those of them that came from the app.
// A page's own come after the shared ones.
function shareOut(pages, there, isTheirs = () => false) {
  const finders = new Map(pages.map((page) => [page, finder(page)]))
  let all = there.map((rule) => ({ ...rule, in: new Set() }))
  const isThere = new Set(all.map(({ item }) => item))
  for (const page of pages) all = blendRules(all, page.rules.map((rule) => ({ ...rule, item: null, in: new Set([page]) })))
  const isFixed = (rule) => !!rule.item && isThere.has(rule.item)
  if (pages.length < 2 && !there.length) return { shared: [], own: new Map(pages.map((page) => [page, all])) }
  const [own, lonely] = [new Map(pages.map((page) => [page, new Set()])), new Set()]
  // Of rules that say otherwise of the same on different pages one can be shared, which most of them have; and none that would
  // reach something on a page that does not know it.
  for (const some of Map.groupBy(all.filter(({ kind }) => kind === 'rule'), signOf).values()) {
    const differ = some.filter((rule) => some.some((one) => one !== rule && (isFixed(one) || ![...rule.in].some((page) => one.in.has(page)))))
    for (const rule of differ.sort((a, b) => isFixed(b) - isFixed(a) || b.in.size - a.in.size).slice(1)) lonely.add(rule)
  }
  const reaches = (rule) => pages.some((page) => !rule.in.has(page) && rule.selectors.some((one) => !still(one).passes && finders.get(page)(one).size))
  for (const rule of all) if (!isFixed(rule) && !lonely.has(rule) && rule.kind === 'rule' && rule.in.size > 1 && reaches(rule)) lonely.add(rule)
  for (const rule of all) if (!isFixed(rule) && (lonely.has(rule) || rule.in.size === 1)) for (const page of rule.in) own.get(page).add(rule)

  const says = new Map(all.map((rule) => [rule, new Set((rule.decls ?? []).flatMap(longsOf))]))
  const isMeeting = (find, mine, theirs) => css.weight(mine) === css.weight(theirs) && [...find(mine)].some((el) => find(theirs).has(el))
  // rivalsOf are the shared rules that are to win over one that its page says itself.
  const rivalsOf = (page, i) => {
    const [rule, mine, find] = [all[i], own.get(page), finders.get(page)]
    const isRival = (one) => one.kind === 'rule' && one.in.has(page) && !mine.has(one) && [...says.get(rule)].some((name) => says.get(one).has(name))
    return all.slice(i + 1).filter((one) => isRival(one) && rule.selectors.some((a) => one.selectors.some((b) => isMeeting(find, a, b))))
  }
  // One that has such stands with the shared ones; or else the page says those once more behind it.
  for (let again = true; again; ) {
    again = false
    for (const [page, mine] of own) {
      for (const [i, rule] of all.entries()) {
        if (!mine.has(rule) || rule.kind === 'at') continue
        const rivals = rivalsOf(page, i)
        if (!rivals.length) continue
        again = true
        if (lonely.has(rule) || rule.in.size > 1) for (const one of rivals) mine.add(one)
        else mine.delete(rule)
      }
    }
  }
  const isOwn = (rule) => !isFixed(rule) && [...rule.in].every((page) => own.get(page).has(rule)) && (lonely.has(rule) || rule.in.size === 1)
  // What the shared sheet says already may be for something on a page that had another rule of that name in the app, or none.
  const isStray = all.some((rule) => isFixed(rule) && rule.kind === 'rule' && isTheirs(rule) && reaches(rule))
  return { shared: all.filter((rule) => !isOwn(rule)), own: new Map(pages.map((page) => [page, all.filter((rule) => own.get(page).has(rule))])), isStray }
}

// ---- on a board that is there

const flat = (text) => text.replace(/\s+/g, ' ').trim()
const saidIn = (text) => (/--[\w-]+\s*:/.test(text) ? readTokens([{ name: 'tokens.css', text }]).tokens : [])

// against holds tokens that come against those that a board has (now, as tokens.js reads them): {rows, other}. rows are the new
// ones, for takeIn of bringing.js, and other the rules of those that the board says otherwise, unless it does so of one that
// came this way before (was) and is the person's by now.
function against(tokens, now, was) {
  const coming = saidIn(cssOf(tokens))
  const kept = new Set(compare(readCss(was), coming).filter(({ state }) => state === 'same').map(({ token }) => token.name))
  const all = compare(now, coming)
  const isGood = ({ token }) => [token.value, ...Object.values(token.modes)].every((value) => value === null || css.isValue(value))
  const rows = all.filter((row) => !row.was && !row.isRing && isGood(row))
  const fine = new Set([...rows, ...all.filter(({ state, token }) => state === 'same' || kept.has(token.name))].map(({ token }) => token.name))
  return { rows, other: tokens.map((rule) => ({ ...rule, decls: rule.decls.filter(({ name }) => !fine.has(name)) })).filter(({ decls }) => decls.length) }
}

// asKept has a page say what the board says by now, where a rule came this way before and somebody has changed it since.
function asKept(rules, there, was) {
  const [now, had] = [there, was].map((list) => Map.groupBy(list.filter(({ kind }) => kind === 'rule'), signOf))
  return rules.map((rule) => {
    const mine = rule.kind === 'rule' && had.get(signOf(rule))?.some((one) => isSaying(one, rule)) ? now.get(signOf(rule)) : null
    return mine?.length === 1 ? { ...rule, decls: mine[0].decls } : rule
  })
}

// against what the sheets of a board say of a page or of all in it, a page that comes says how it was in the app, first of all.
function resetFor(rules, base) {
  return base.flatMap((rule) => {
    if (rule.kind !== 'rule' || rule.selectors.some((one) => !/^(\*|html|body)(?![\w-])/.test(one))) return []
    const weight = Math.max(...rule.selectors.map(css.weight))
    const decls = rule.decls.filter((decl) => !isVariable(decl) && decl.name !== 'color-scheme').map((decl) => {
      const rival = rules.findLast((one) => one.kind === 'rule' && !one.wraps.length && one.selectors.some((it) => /^(\*|html|body)$/.test(it) && css.weight(it) < weight) && one.decls.some(({ name }) => name === decl.name))
      return { name: decl.name, value: rival?.decls.findLast(({ name }) => name === decl.name).value ?? 'revert', important: false }
    })
    return decls.length ? [ruleOf(rule.selectors, decls, rule.wraps)] : []
  })
}

// ---- all of it

const FILES = 20 // of the project's files are said of a frame
// filesOf are the files of the project that a screen is made by, the outermost first, as far as the capture knows.
function filesOf(screen) {
  const depth = ({ path }) => String(path ?? '').split('>').length
  const hints = (screen.hints ?? []).filter(({ file }) => file).toSorted((a, b) => depth(a) - depth(b))
  return [...new Set([screen.file, ...hints.map(({ file }) => file)].filter(Boolean))].slice(0, FILES)
}

// signFor is a short sign of a text, by which it is known again.
export function signFor(text) {
  let [a, b] = [0x811c9dc5, 0x1000193]
  for (let i = 0; i < text.length; i++) {
    a = Math.imul(a ^ text.charCodeAt(i), 0x01000193)
    b = Math.imul(b ^ text.charCodeAt(i), 0x85ebca6b) + (a >>> 13)
  }
  return [a, b].map((n) => (n >>> 0).toString(16).padStart(8, '0')).join('')
}

const ASSET = /(?:\.\.\/)+(assets\/[^"'\s,)?#&\\]+)/g
export const assetsIn = (text) => [...new Set([...text.matchAll(ASSET)].map(([, path]) => decodeURIComponent(path)))]

// convert makes pages of a capture. apart says which widths are to be pages of their own, a Map(screen id -> widths), and isOne that no others are. taken are
// titles that frames have, and titles those that other screens had in the app. known are the texts of the sheets that these pages
// link before their own, as those of the tokens, and now what these say, as tokens.js reads them, null on a new board;
// there is that of the shared sheet that goes on, null for none, and was what came this way before, of all pages. comes are the names of tokens that come though no page wears them. It answers
//   pages    {id, screen, title, flow, widths, heights, views, tree, own, over, all, worn, files, sign}: own are the rules that a
//            page says itself, over the tokens that it has otherwise, all everything that dressed it in the app, files those of
//            the project that made it, and sign knows it again
//   shared   the rules that several pages have in common, with those that are there; isStray says that some of these are for
//            something on a new page that they did not dress in the app
//   tokens   the rules that say the tokens, for a board that has none, or else rows, those that it does not know, to take in; and
//            faces the @font-face of the typefaces
//   other    the rules of those that it knows as something else: they stand before all else on the pages (isOver), unless the
//            board is to say them
//   assets   the pictures and typefaces that all this shows, as the capture's folder has them
//   notes    what there is to know of it, in words
export function convert({ data, texts }, { apart: alone = new Map(), isOne = false, taken = [], titles: others = [], known = [], now = null, there = null, was = [], isOver = true, comes = [] } = {}) {
  const { screens } = data
  const [titles, flows, notes, ids] = [titlesOf(screens, { taken, known: others }), flowsOf(screens), [], new Set()]
  let [tokens, faces] = [[], []]
  const pages = screens.flatMap((screen) =>
    screenPages(screen, texts, { apart: alone.get(screen.id), isOne, call: (view) => view.width === screen.views[0].width && callLayers(view, screen.hints) }).map((page, i) => {
      const { widths } = page
      if (i) notes.push(`${titles.get(screen)} is built another way at ${widths[0]} px: that is a page of its own`)
      const id = unique(slug([screen.id, i && widths[0]].filter(Boolean).join('-'), 56) || 'screen', (one) => ids.has(one))
      ids.add(id)
      const made = { ...page, id, screen, title: titles.get(screen), flow: flows.get(screen), files: filesOf(screen), ...apart(page.rules), sign: signFor(htmlOf(page.tree) + cssOf(page.rules)) }
      const met = meet(tokens, made)
      tokens = met.tokens
      faces = blendRules(faces, made.faces)
      return { ...made, over: met.over }
    }),
  )
  const [base, mine, had] = [known.flatMap((text) => rulesIn(text)), there === null ? [] : rulesIn(there), was.flatMap((text) => rulesIn(text))]
  const said = pages.flatMap((page) => [htmlOf(page.tree), cssOf(page.rules)])
  const used = inUse(tokens, [...said, ...pages.map(({ over }) => cssOf(over))])
  const { rows, other } = now ? against(used.tokens, now, was.join('\n')) : { rows: [], other: [] }
  const fresh = now ? [] : used.tokens
  for (const page of pages) {
    page.over = inUse(page.over, said).tokens
    page.all = [...page.faces, ...inUse(page.tokens, [htmlOf(page.tree), cssOf(page.rules)]).tokens, ...page.rules]
    page.rules = [...resetFor(page.rules, base), ...(isOver ? other : []), ...asKept(page.rules, mine, had)]
  }
  const theirs = new Set(had.map(signOf))
  const { shared, own, isStray = false } = shareOut(pages, mine, (rule) => theirs.has(signOf(rule)))
  for (const page of pages) page.own = own.get(page)
  // A board shows the dark by what its tokens say: where they say nothing of it, they say at least that there is one.
  const worn = pages.find((page) => page.worn)?.worn
  if (worn && ![...used.tokens, ...base].some(({ selectors }) => selectors?.some((one) => one.includes(worn.selector)))) (now ? other : fresh).push(ruleOf([`:root${worn.selector}`], [{ name: 'color-scheme', value: 'dark', important: false }]))
  const behind = used.left.filter((name) => !comes.includes(name)).length
  if (behind) notes.push(`${behind === 1 ? 'One variable that nothing uses' : `${behind} variables that nothing uses`} stayed behind`)
  const brought = blendRules([], faces).filter(({ text }) => !base.some((rule) => rule.kind === 'at' && flat(rule.text) === flat(text)))
  return { pages, shared, isStray, tokens: together(fresh), rows, other: together(other), faces: brought, assets: assetsIn([...said, ...[shared, faces, used.tokens].map((rules) => cssOf(rules))].join('\n')), notes }
}

// ---- a page as its file has it

const LEADS = { a: 'href', area: 'href', form: 'action', button: 'formaction', input: 'formaction' }
// lead has the links of a page go to the frames of the screens that they led to: to(place) answers the address of one, null for
// none. Where else one led, it says so (data-href), and leads nowhere.
function lead(tree, screen, to) {
  for (const node of walk(tree)) {
    const name = LEADS[node.tag]
    const address = name ? node.attrs.get(name) : undefined
    if (address === undefined || (/^(#(?!!?\/)|mailto:|tel:)/i.test(address) && name === 'href')) continue
    const place = address === true ? null : placeOf(address, screen)
    const file = place === null ? null : to(place)
    const hash = file && /#(?!!?\/).*$/.exec(address)?.[0]
    if (file) node.attrs.set(name, `${file}${hash ?? ''}`)
    else {
      // A link without an address is none: it would not look like one.
      if (name === 'href') node.attrs.set(name, '#')
      else node.attrs.delete(name)
      if (address !== true && !/^(#|javascript:)?$/i.test(address.split(':')[0] === 'javascript' ? 'javascript:' : address)) node.attrs.set(`data-${name}`, address)
    }
  }
}

const copyOf = (node) => (node.type === 'text' ? node : { ...node, attrs: new Map(node.attrs), children: node.children.map(copyOf) })
const indent = (text, by) => text.replace(/^(?=.)/gm, by)

// pageText is the file of a page: links are the addresses of the sheets that it links, and to(place) that of a screen's page,
// null for one that is not there.
export function pageText(page, { links, to }) {
  const tree = copyOf(page.tree)
  lead(tree, page.screen, to)
  const [root, body] = [rootIn(tree), bodyIn(tree)]
  const head = root ? elements(root).find(({ tag }) => tag === 'head') : null
  const kept = head ? elements(head).filter(({ tag, attrs }) => tag === 'title' || (tag === 'meta' && !attrs.has('http-equiv') && /^(charset|viewport|color-scheme)$/.test(attrs.has('charset') ? 'charset' : attrs.get('name')))) : []
  const lines = [...kept.map(htmlOf), ...links.map((address) => `<link rel="stylesheet" href="${address}" />`)]
  const attrs = htmlOf({ type: 'element', tag: 'html', attrs: root?.attrs ?? new Map([['lang', 'en']]), children: [] }).replace(/<\/html>$/, '')
  return `<!doctype html>\n${attrs}\n  <head>\n${indent(lines.join('\n'), '    ')}\n  </head>\n  ${body ? htmlOf(body) : `<body>${htmlOf(tree)}</body>`}\n</html>\n`
}

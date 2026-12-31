// writtencss.js: the CSS that goes beside a page, or a part of one, that is copied as code (written.js): the rules that dress it
// (dress.js), without those of what the project's code has already and without utility classes, which the markup goes on to wear.
import { inCss } from './addresses.js'
import { slug, unique } from './board.js'
import { dressing, find, wornBy, written } from './dress.js'
import { classFor } from './edit.js'
import { isSpot } from './home.js'
import { SHEET } from './links.js'
import { classes, value, walk } from './markup.js'
import { isLook } from './properties.js'
import { classesIn, classText, held, isPlainName, lasting } from './selector.js'
import { namesIn } from './tokens.js'
import { catalogue } from './utility.js'

const MANY = 8 // utility classes of a page that is dressed by them
const FEW = 6 // things that one of them says at most
const BARE = /^(border|transition|shadow|rounded|ring|blur|outline|resize|grow|shrink|filter|container|antialiased|isolate|visible|invisible|static|fixed|sticky)$/
// wordsOf says of a class whether the project's own CSS makes it, as Tailwind does, and the markup only has to wear it. Where most
// are such, one with a name that nobody gives a thing is one too, whatever it says: border-black/10, hover:bg-brand/90, transition.
function wordsOf(known) {
  const isDressed = [...known.values()].filter(({ isUtility }) => isUtility).length >= MANY
  const isSmall = ({ says }) => says.reduce((sum, { decls }) => sum + decls.length, 0) <= FEW
  return (name) => {
    const one = known.get(name)
    if (known.asides.has(name) || one?.isUtility) return true
    return isDressed && !!one && (!isPlainName(name) || BARE.test(name) || (name.includes('-') && isLook(name) && isSmall(one)))
  }
}

const ATTRIBUTE = /\[\s*(data-[\w-]+)/g

// cssFor gives the CSS of some elements of a drawn page: {text, names, root, given, asked, tokens}. names are the classes that it
// has rules for, root the one that all of it is held to where a rule names none, null where nothing needs it, and given has a class
// by an element's key that dresses what the page said of its place. asked are the data attributes that a rule asks for, and tokens
// the custom properties that it leaves to the project. isFrame has what the page says of itself in root; isTheirs(node) says that an
// element is of a component that the code has, extras which classes a copy of one wears besides the component's, and lead(address) what a
// file is called there.
export function cssFor(view, nodes, { called, isFrame = false, isTheirs = () => false, extras = new Map(), lead = (address) => address }) {
  const { page } = view
  const all = nodes.flatMap((node) => [...walk(node)]).filter((node) => node.type === 'element')
  const known = catalogue(view)
  const isWord = wordsOf(known)
  const isOnlyWords = (text) => classesIn(text).length > 0 && classesIn(text).every(isWord)
  const taken = new Set([...[...walk(page.root)].filter((node) => node.type === 'element').flatMap(classes), ...known.keys()])
  const root = unique(slug(called, 24) || 'page', (name) => taken.has(name))
  const mine = new Map(all.filter((node) => !isTheirs(node)).map((node) => [view.el(node.key), node]))
  const { rules, own, motion } = dressing(view, nodes)
  const worn = new Map([...extras].map(([node, names]) => [view.el(node.key), names]))
  const isFor = (text) => (el) => mine.has(el) || !!worn.get(el)?.some((name) => classesIn(text).includes(name))
  const list = []
  let isRooted = false
  const add = (selector, wraps, decls) => list.push({ selector, wraps, decls: decls.map((decl) => ({ name: decl.name, value: inCss(written(decl), lead) })) })
  if (isFrame) {
    for (const node of [page.body.parent, page.body].filter((one) => one?.type === 'element')) {
      for (const { state, wraps, left } of wornBy(view, node)) {
        const decls = left.filter(({ name }) => !name.startsWith('--'))
        if (!decls.length) continue
        isRooted = true
        add(`${classText(root)}${state}`, wraps, decls)
      }
    }
  }
  for (const { wraps, decls, parts } of rules) {
    const kept = parts.filter(({ text }) => !isOnlyWords(text) && find(view.root, lasting(text).text).some(isFor(text)))
    if (!kept.length) continue
    // A rule that names no class would find more in the project than it did here.
    const selectors = kept.map(({ text }) => {
      if (classesIn(text.replace(/:not\([^()]*\)/g, '')).length) return text
      isRooted = true
      return held(text, root, () => false)
    })
    add(selectors.join(', '), wraps, decls)
  }
  const given = new Map()
  for (const { at, says, alone } of own) {
    const node = all[at]
    const mineSays = says.filter(({ text }) => !isOnlyWords(text))
    if (isTheirs(node) || !mineSays.length) continue
    const name = unique(classFor(page, node), (one) => taken.has(one) || one === root)
    taken.add(name)
    given.set(node.key, name)
    // What is stronger than a class was weaker here: it is said twice to stay so.
    for (const { state, wraps, left } of mineSays) add(`${classText(name)}${alone ? '' : classText(name)}${state}`, wraps, left)
  }
  // Where a copy of what the code has stands is for the page to say.
  for (const [node, names] of extras) {
    const mineSays = wornBy(view, node)
      .filter(({ path, text }) => !path?.endsWith(SHEET) && !isOnlyWords(text) && !classesIn(text).some((name) => names.includes(name)))
      .map((one) => ({ ...one, left: one.left.filter((decl) => isSpot(decl.name, decl.value)) }))
      .filter(({ left }) => left.length)
    if (!mineSays.length) continue
    const name = unique(`${slug(value(node, 'data-component'))}-place`, (one) => taken.has(one) || one === root)
    taken.add(name)
    given.set(node.key, name)
    for (const { state, wraps, left } of mineSays) add(`${classText(name)}${state}`, wraps, left)
  }
  const text = [...motion.map((one) => inCss(one.text, lead)), ...grouped(list)].join('\n\n')
  const says = new Set(list.flatMap(({ decls }) => decls.map(({ name }) => name)))
  return {
    text: text && `${text}\n`,
    names: new Set(list.flatMap(({ selector }) => classesIn(selector))),
    root: isRooted ? root : null,
    given,
    asked: new Set([...text.matchAll(ATTRIBUTE)].map(([, name]) => name)),
    tokens: [...new Set(namesIn(text + all.map((node) => node.attrs.map(({ value }) => value).join(' ')).join(' ')))].filter((name) => !says.has(name) && !name.startsWith('--tw-')),
  }
}

const indent = (text) => text.replace(/^(?=.)/gm, '  ')
// grouped writes the rules, those in the same conditions together.
function grouped(list) {
  const blocks = []
  for (const { selector, wraps, decls } of list) {
    const text = `${selector} {\n${decls.map(({ name, value }) => `  ${name}: ${value};\n`).join('')}}`
    const last = blocks.at(-1)
    if (last && last.wraps.join() === wraps.join()) last.rules.push(text)
    else blocks.push({ wraps, rules: [text] })
  }
  return blocks.map(({ wraps, rules }) => wraps.reduceRight((inner, wrap) => `${wrap} {\n${indent(inner)}\n}`, rules.join('\n\n')))
}

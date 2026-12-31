// switching.js: the modes of a board's tokens (modes.js) made, copied, renamed and taken away, in the sheets, in the frames that
// show one, and wherever else a page or a rule names it.
import * as css from './css.js'
import { tokensFile } from './links.js'
import { attr, elements, setAttr } from './markup.js'
import { setMode } from './modes.js'
import { addPlace, tokensIn } from './tokens.js'

// GROUPS are those that most systems have, offered for a new mode.
export const GROUPS = [
  { id: 'theme', title: 'Theme' },
  { id: 'brand', title: 'Brand' },
  { id: 'density', title: 'Density' },
  { id: 'contrast', title: 'Contrast' },
]
// calledMode is a group or a name as a person reads it: high-contrast is High contrast.
export const calledMode = (word) => word.replace(/[-_]+/g, ' ').replace(/^./, (first) => first.toUpperCase())

// What board.json takes for a group and for a name of it (board.schema.json).
const isGroup = (word) => /^[a-z][a-z0-9-]{0,39}$/.test(word)
const isWord = (word) => /^[A-Za-z][\w-]{0,39}$/.test(word)

const namesOf = (tokens, group) => tokens.groups.find(({ id }) => id === group)?.names ?? []
const placesOf = (tokens, group, name) => {
  const all = tokens.places.filter(({ when }) => when[group] === name)
  return all.filter(({ item }, i) => all.findIndex((one) => one.item === item) === i)
}

const quoted = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// wordsFor finds what a root wears for a mode in the selectors of a text.
const wordsFor = (group, name, worn) => [
  new RegExp(`\\[\\s*data-${quoted(group)}\\s*=\\s*(["']?)${quoted(name)}\\1\\s*\\]`, 'g'),
  ...worn.filter((word) => word.startsWith('.')).map((word) => new RegExp(`${quoted(word)}(?![\\w-])`, 'g')),
]

// said is a selector with another mode in the place of one, for those of its parts that name that one.
function said(selector, { group, from, to, worn, next }) {
  const words = wordsFor(group, from, worn)
  const parts = css.split(selector).filter((part) => words.some((word) => part.search(word) >= 0))
  return parts.map((part) => words.reduce((text, word) => text.replace(word, (found) => (found.startsWith('[') ? `[data-${group}="${to}"]` : next(found))), part)).join(', ')
}
const nextClass = (from, to) => (word) => word.replace(from, to)

function mustBeNew(tokens, group, name) {
  if (!isGroup(group) || !isWord(name)) throw new Error(`${isGroup(group) ? name : group} is not a name for a mode: begin with a small letter, and use letters, numbers and dashes, 40 at most`)
  if (/^(scheme|state|name|component|slot|locked|icon|design)$/.test(group)) throw new Error(`${group} means something else on a board: call the group another way`)
  if (namesOf(tokens, group).some((one) => one.name === name)) throw new Error(`${calledMode(group)} has ${name} already`)
}

// newMode makes a mode of a group, which changes nothing yet, or, with from, what that mode of the group changes.
export function newMode(draft, group, name, { from = null } = {}) {
  const tokens = tokensIn(draft)
  mustBeNew(tokens, group, name)
  const there = placesOf(tokens, group, from)
  if (from !== null && !there.length) throw new Error(`${calledMode(group)} has no ${from}`)
  // Of a mode that the browser says there is none by another name: that one is the page's to wear.
  if (!there.length || there.some(({ worn }) => worn.includes('media') && group === 'contrast')) {
    const lines = tokens.list.flatMap((token) => (token.modes[`${group}=${from}`] === undefined ? [] : [[token.name, token.modes[`${group}=${from}`]]]))
    return addPlace(draft, tokens, there[0]?.sheet.path ?? placesOf(tokens, group, namesOf(tokens, group)[0]?.name)[0]?.sheet.path ?? tokensFile(draft), { [group]: name }, lines)
  }
  const { worn } = namesOf(tokens, group).find((one) => one.name === from)
  for (const [path, places] of Map.groupBy(there, ({ sheet }) => sheet.path)) {
    const { text } = places[0].sheet
    draft.edit(path, places.map(({ item }) => {
      const indent = css.indentAt(text, item.start)
      const block = css.moved(text, item, indent)
      const selector = said(item.selector, { group, from, to: name, worn, next: nextClass(from, name) })
      return { start: item.end, end: item.end, text: `\n\n${indent}${selector}${block.slice(item.selector.length)}` }
    }))
  }
  return undefined
}

// renameMode gives a mode of a group another name, wherever the board says it.
export function renameMode(draft, group, name, to) {
  const tokens = tokensIn(draft)
  if (name === to) return
  mustBeNew(tokens, group, to)
  const one = namesOf(tokens, group).find((it) => it.name === name)
  if (!one) throw new Error(`${calledMode(group)} has no ${name}`)
  if (one.worn.every((word) => word === 'media')) throw new Error(`${calledMode(name)} is the browser’s word for it: it has no other name`)
  callMode(draft, group, name, to, one.worn)
}

// callMode has the files that isMeant names say another name for a mode, and the frames that show it. worn is what a root wears
// for it.
export function callMode(draft, group, name, to, worn, isMeant = () => true) {
  const [attribute, ...classes] = wordsFor(group, name, worn)
  const next = nextClass(name, to)
  for (const file of draft.board.texts.keys()) {
    if (!/\.(css|html)$/.test(file) || draft.text(file) === null || !isMeant(file)) continue
    const found = [[attribute, () => `[data-${group}="${to}"]`], ...classes.map((word) => [word, next])]
    draft.edit(file, found.flatMap(([word, make]) => [...draft.text(file).matchAll(word)].map((m) => ({ start: m.index, end: m.index + m[0].length, text: make(m[0]) }))))
    if (file.endsWith('.html')) wearAnother(draft, file, group, name, to, worn)
  }
  const frames = draft.data.frames.filter(({ modes }) => modes?.[group] === name).map(({ id }) => id)
  setMode(draft, frames, group, to)
}

// wearAnother has the root of a page say the new name where it said the old one.
function wearAnother(draft, file, group, name, to, worn) {
  const page = draft.page(file)
  for (const node of elements(page.root).flatMap((one) => [one, ...elements(one)]).filter(({ tag }) => /^(html|body)$/.test(tag))) {
    if (attr(node, `data-${group}`)?.value === name) draft.edit(file, setAttr(draft.text(file), draft.page(file).node(node.key), `data-${group}`, to))
    const words = attr(node, 'class')?.value.split(/\s+/) ?? []
    const at = words.findIndex((word) => worn.includes(`.${word}`))
    if (at >= 0) draft.edit(file, setAttr(draft.text(file), draft.page(file).node(node.key), 'class', words.with(at, words[at].replace(name, to)).join(' ')))
  }
}

// dropMode takes a mode away: its rules, and what the frames say of it. They show what they are without it.
export function dropMode(draft, group, name) {
  const tokens = tokensIn(draft)
  const { worn } = namesOf(tokens, group).find((one) => one.name === name) ?? { worn: [] }
  const words = wordsFor(group, name, worn)
  for (const [path, places] of Map.groupBy(placesOf(tokens, group, name), ({ sheet }) => sheet.path)) {
    const { text } = places[0].sheet
    const gone = new Set(places.map(({ item }) => item))
    draft.edit(path, places.flatMap(({ item }) => {
      const left = item.selector ? css.split(item.selector).filter((part) => !words.some((word) => part.search(word) >= 0)) : []
      if (left.length && !worn.includes('media')) return [{ start: item.start, end: item.to, text: left.join(', ') }]
      // A condition that then holds nothing goes with it, once.
      let whole = item
      while (whole.parent?.items.every((one) => gone.has(one) || one === whole)) {
        if (whole.parent.items.find((one) => gone.has(one)) !== item && whole === item) return []
        whole = whole.parent
      }
      return css.dropBlock(text, whole)
    }))
  }
  setMode(draft, draft.data.frames.filter(({ modes }) => modes?.[group] === name).map(({ id }) => id), group, null)
}

// looksIn are the looks that a board's tokens have values for, each by itself: {key, title, look}, the light first, then the dark
// where they say one, and each of their modes.
export const looksIn = (tokens) => [
  { key: 'base', title: tokens.dark ? 'Light' : 'Value', look: { scheme: 'light', modes: {} } },
  ...(tokens.dark ? [{ key: 'dark', title: 'Dark', look: { scheme: 'dark', modes: {} } }] : []),
  ...tokens.groups.flatMap(({ id, names }) => names.map(({ name }) => ({ key: `${id}=${name}`, title: calledMode(name), look: { scheme: 'light', modes: { [id]: name } } }))),
]

// titled are some of those looks with what each is called beside the others: without a dark one the first is no light.
export const titled = (looks) => looks.map((one, i) => (i || looks.some(({ key }) => key === 'dark') ? one : { ...one, title: 'As it is' }))

// changedBy are the tokens that a mode has a word of its own for.
export const changedBy = (tokens, group, name) => tokens.list.filter(({ says }) => says.some(({ when }) => when[group] === name))

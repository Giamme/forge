// says.js: what an element says to a reader: its words, its pictures, its fields and its icons, in their order. A copy of a
// component keeps these as its own (keeping.js), and takes them along when it becomes one of another (swap.js).
import { decode, isText, runsIn, value } from './markup.js'

const HEADING = /^(h[1-6]|legend|summary|caption|dt|th)$/
const FIELD = /^(input|textarea|select)$/

export const flat = (text) => text.replace(/\s+/g, ' ').trim()
// plainOf is some HTML as its reader has it.
export const plainOf = (html) => flat(decode(html.replace(/<[^>]*>/g, '')))

// sortOf is what an element is by itself: icon, picture or field, null for one that holds what it says.
export const sortOf = (node) => (node.tag === 'svg' ? 'icon' : node.tag === 'img' ? 'picture' : FIELD.test(node.tag) ? 'field' : null)

// pressOf is the link or the button that an element is or stands in, within root.
export function pressOf(node, root) {
  for (let at = node; ; at = at.parent) {
    if (/^(a|button)$/.test(at.tag)) return at
    if (at === root) return null
  }
}

// saysOf lists what an element of a page says: {sort, node, press}, with sort words, picture, field or icon. Words have the
// text they are, from start to end, whole where they are all that their element holds, and a role: a heading, the words of
// a button, or a text. isApart picks what is not looked into, as a slot is.
export function saysOf({ text }, root, isApart = () => false) {
  const list = []
  const words = (node, start, end, whole) => {
    const said = text.slice(start, end)
    list.push({ sort: 'words', node, said: said.trim(), start: end - said.trimStart().length, end: start + said.trimEnd().length, whole })
  }
  const look = (node) => {
    const sort = sortOf(node)
    if (sort) return list.push({ sort, node })
    if (isApart(node)) return undefined
    if (isText(text, node)) return words(node, node.open, node.close, true)
    for (const run of runsIn(node)) {
      if (run.some((child) => child.type === 'text' && /\S/.test(text.slice(child.start, child.end)))) words(node, run[0].start, run.at(-1).end, false)
      else run.filter((child) => child.type === 'element').forEach(look)
    }
    return undefined
  }
  look(root)
  for (const one of list) one.press = pressOf(one.node, root)
  const isAlone = (one) => !!one.press && list.every((other) => other === one || other.sort !== 'words' || other.press !== one.press)
  for (const one of list) one.role = isAlone(one) ? 'press' : HEADING.test(one.node.tag) ? 'heading' : 'text'
  return list
}

// wordsIn are the texts of an element, each from its start to its end in the page.
export const wordsIn = (page, node) => saysOf(page, node).filter(({ sort }) => sort === 'words')

// calledLost is what a person is told of a thing that has no place any more: "Delete", the icon truck, a picture.
export function calledLost({ sort, said, node, address }) {
  if (sort === 'words') return `“${plainOf(said)}”`
  if (sort === 'link') return `the link to ${address}`
  if (sort === 'icon') return value(node, 'data-icon') ? `the icon ${value(node, 'data-icon')}` : 'an icon'
  if (sort === 'picture') return value(node, 'alt') ? `the picture “${value(node, 'alt')}”` : 'a picture'
  return value(node, 'value') ? `“${value(node, 'value')}” in a field` : 'a field'
}

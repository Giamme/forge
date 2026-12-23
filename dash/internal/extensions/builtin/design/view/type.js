// type.js: the keys of a text that is picked, as designers have them in their hands from Figma: bold, in italics,
// underlined, struck out, a size up or down, and where its lines stand. They are for what has words of its own.
import { said, unsaid } from '../doc/style.js'
import { stepsOf } from '../doc/tokens.js'
import { editable } from './studio.js'

export const hasWords = (studio) => studio.items.some(editable)

// A face: what it writes, and how to tell that a text has it. born are the elements that have it from the browser, which no
// rule says, and handed tells that a text can have it from the box around it.
const FACES = {
  bold: { title: 'Bold', name: 'font-weight', to: '700', first: '400', has: (shown) => Number(shown) >= 600, born: /^(h[1-6]|b|strong|th)$/, handed: true },
  italic: { title: 'Italic', name: 'font-style', to: 'italic', first: 'normal', has: (shown) => /italic|oblique/.test(shown), born: /^(i|em|cite|address|dfn|var)$/, handed: true },
  underline: { title: 'Underline', name: 'text-decoration', line: true, to: 'underline', first: 'none', has: (shown) => /underline/.test(shown), born: /^(a|u|ins)$/ },
  strike: { title: 'Strike through', name: 'text-decoration', line: true, to: 'line-through', first: 'none', has: (shown) => /line-through/.test(shown), born: /^(s|strike|del)$/ },
}
const looks = ({ name, line, has }, view, key) => has(view.shows(key, line ? 'text-decoration-line' : name))

// face gives the texts that are picked a face, or takes it from them once all of them have it.
export function face(studio, id) {
  const one = FACES[id]
  const { title, name, to, first, born, handed } = one
  const on = !studio.items.filter(editable).every(({ view, key }) => looks(one, view, key))
  // Without a word of its own a text may still have it, from its element, the box around it or a rule that others share.
  const plain = ({ view, node, held }) => (born.test(node.tag) || (handed && looks(one, view, node.parent.key)) ? first : unsaid({ rules: held.rules, view }, name, first))
  each(studio, on ? title : `${title}, no more`, (item) => ({ [name]: on ? to : plain(item) }))
}

// resized makes the type larger or smaller: by the sizes of the board where a text has one of them, else by a pixel, which
// may come to one of them.
export function resized(studio, by) {
  const sizes = stepsOf(studio, 'size').sort((a, b) => (a.n - b.n) * by)
  each(studio, by > 0 ? 'Larger type' : 'Smaller type', ({ view, key, held }) => {
    const now = parseFloat(view.shows(key, 'font-size'))
    const own = said(held.rules, 'font-size')?.value
    const isStep = own ? sizes.some(({ name }) => own === `var(${name})`) : sizes.some(({ n }) => n === now)
    const px = Math.max(1, Math.round(now) + by)
    const next = (isStep && sizes.find(({ n }) => (n - now) * by > 0)) || sizes.find(({ n }) => n === px)
    return { 'font-size': next ? `var(${next.name})` : `${px}px` }
  })
}

export const aligned = (studio, side) => each(studio, 'Align the text', () => ({ 'text-align': side }))

// each writes a style for every text that is picked, one by one: what it writes goes by what each of them has.
function each(studio, title, styleOf) {
  studio.adjust(title, (draft, items) => {
    for (const item of items.filter(editable)) studio.dress(draft, styleOf(item), [item])
  })
}

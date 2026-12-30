// telling.js: a component in plain text, for who is to use it and reads no picture, as an AI: what it is for and when not to use
// it, what of a copy can be set and to what, its slots, the code it stands for, and a copy as a page has it.
import { contractOf } from './contract.js'
import { listed } from './called.js'
import { markupOf } from './components.js'
import { sightOf } from './copy.js'
import { shortIcons } from './icons.js'
import { componentOf } from './home.js'
import { SLOT } from './slots.js'
import { clip } from './text.js'
import { propertiesOf, saidOf } from './properties.js'

const MOST = 1500 // characters of the copy
const WORDS = 60 // and of what a text says
const ended = (text) => (/[.!?:]$/.test(text) ? text : `${text}.`)

// ofItself is a component beside itself, for what it says where a copy says nothing: as besideOf has the two.
function ofItself(one) {
  const its = sightOf(one.page, one.node)
  const same = new Map([...its.page.keys.values()].map((node) => [node, node]))
  const words = new Map(its.says.map((say) => [say, say]))
  return { one, mine: its, its, twins: same, theirs: same, words, said: words }
}

function propertySay(property, beside) {
  const { label, kind, about, attribute, word, values, first, slot, isVariant, isGone, isShown } = property
  const now = isGone ? null : saidOf(beside, property)
  const how = () => {
    if (isGone) return 'named, and in the component no more'
    if (slot !== undefined) return `a slot: put what you like into the element with ${SLOT}="${slot}"${now.value ? ', in place of what it has' : ''}`
    if (kind === 'choice') return `one of ${listed(values)}, said by ${attribute}${first === null ? '; none is how it is by itself' : `; ${first} by itself`}`
    if (word) return `on with the class ${word}`
    if (isVariant) return `on or off, said by ${attribute}`
    if (isShown) return 'on or off: whether it shows; off is display: none on it'
    if (kind === 'switch') return `on or off, said by ${attribute}`
    if (kind === 'icon') return `an icon${now?.value ? `, ${now.value} by itself` : ''}, by data-icon`
    if (kind === 'picture') return 'a picture, by its src and alt'
    return `a text${now?.value ? `, "${clip(now.value.replace(/\s+/g, ' '), WORDS)}" by itself` : ''}${attribute ? `, said by ${attribute}` : ''}`
  }
  return `- ${label}: ${how()}${about ? `. ${ended(about)}` : ''}`
}

// tellComponent is that text, null where there is no such component. icons has the library, for the lines of those to be left out.
export function tellComponent(from, name, { icons = null } = {}) {
  const one = componentOf(from, name)
  if (!one) return null
  const { about, use, avoid, status, instead, source } = contractOf(from, name)
  const beside = ofItself(one)
  const properties = propertiesOf(from, name)
  const copy = markupOf(one)
  const html = icons ? shortIcons(copy, icons) : copy
  const code = [source.export, source.file && `in ${source.file}`].filter(Boolean).join(' ')
  return [
    `${name}${about ? `: ${ended(about)}` : ''}`,
    status === 'outdated' ? `It is outdated: ${instead ? `use ${instead} instead` : 'do not put new ones in'}.` : status === 'draft' ? 'It is a draft: it may still change.' : '',
    use ? `Use it: ${ended(use)}` : '',
    avoid ? `Do not use it: ${ended(avoid)}` : '',
    properties.length ? `What a copy can say:\n${properties.map((property) => propertySay(property, beside)).join('\n')}` : '',
    code || source.import ? `In the code: ${[code, source.import].filter(Boolean).join(', ')}` : '',
    `A copy of it:\n${html.length > MOST ? `${html.slice(0, MOST)}…` : html}`,
  ].filter(Boolean).join('\n')
}

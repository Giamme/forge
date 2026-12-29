// text.js: words on the canvas: put there with the text tool, and written over where they stand.
import { words } from '../doc/shape.js'
import { fontOf, insideOf, kindOf, measure } from '../doc/measure.js'
import { stylesOf } from '../doc/style.js'
import { attr, escaped, isElement, quoted } from '../doc/xml.js'
import { mul } from '../geo/matrix.js'
import { length, number } from '../geo/number.js'
import { brushOf } from './gestures.js'
import { placesOf, spotAt } from './snaps.js'

// linesOf reads a text as its lines, each a run of words with the element that holds it; null for one whose parts are
// dressed each in their own way, which is changed part by part.
export function linesOf(node) {
  const lines = ['']
  for (const kid of node.kids) {
    if (kid.kind === 'text' || kid.kind === 'cdata') lines[lines.length - 1] += kid.text
    else if (isElement(kid)) {
      const own = kid.attrs.map((a) => a.name)
      const breaks = own.includes('dy') || own.includes('y')
      if (kindOf(kid) !== 'tspan' || kid.kids.some(isElement) || own.some((name) => !/^(x|y|dx|dy|xml:space)$/.test(name))) return null
      const text = kid.kids.map((one) => one.text ?? '').join('')
      if (breaks && lines.some((line) => line.trim())) lines.push(text)
      else lines[lines.length - 1] += text
    }
  }
  return lines.map((line) => line.replace(/\s+/g, ' ').trim()).filter((line, i, all) => line || all.length === 1)
}

// partsOf are the words that a text is made of, in their order, each with the element that says them, for one that is no
// plain lines: [{kid, holder, words}].
export const partsOf = (node) =>
  node.kids.flatMap((kid) => {
    if (isElement(kid)) return /^(title|desc|metadata)$/.test(kindOf(kid)) ? [] : partsOf(kid)
    return (kid.kind === 'text' || kid.kind === 'cdata') && kid.text.trim() ? [{ kid, holder: node, words: kid.text.replace(/\s+/g, ' ').trim() }] : []
  })

// setPart puts other words in one of its parts. The room around them stays, which keeps them apart from the next one's.
export const setPart = (draft, key, at, words) =>
  draft.do((change, drawing) => {
    const kid = partsOf(drawing.get(key))[at]?.kid
    if (kid) change.swap(kid.from, kid.to, `${/^\s*/.exec(kid.text)[0]}${escaped(words.trim())}${/\s*$/.exec(kid.text)[0]}`)
  })

// setLines writes a text's lines: the first in the text itself, every other below it.
export function setLines(draft, key, lines) {
  draft.do((change, drawing) => {
    const node = drawing.get(key)
    const x = attr(node, 'x') ?? '0'
    const height = node.kids.filter(isElement).map((kid) => attr(kid, 'dy')).find(Boolean) ?? '1.2em'
    change.words(node, lines.map((line, i) => (i ? `<tspan x="${quoted(x)}" dy="${quoted(height)}">${escaped(line)}</tspan>` : escaped(line))).join(''))
  })
}

// placeWords puts a new text where the pointer is, and has it written over at once.
export function placeWords(canvas, event) {
  const { studio } = canvas
  event.preventDefault()
  const spot = spotAt(canvas, canvas.stage.world(event), placesOf(canvas), { free: event.ctrlKey || event.metaKey })
  const brush = brushOf(canvas, event)
  studio.tool = 'select'
  studio.attempt(() => {
    const draft = studio.doc.draft()
    editWords(canvas, words(draft, 'x', spot, brush), { draft })
  })
}

// editWords has a text written over where it stands: Enter and Esc end it, Shift Enter makes a new line.
// One that is new is in a draft, and is written once it has words. One whose parts are dressed each in their own way is
// written over part by part, in the pane: at is the element that is under the pointer.
export function editWords(canvas, key, { draft: fresh = null, at = null } = {}) {
  const { studio } = canvas
  const { drawing } = fresh ?? studio.doc
  const node = drawing.get(key)
  const lines = node && (fresh ? [''] : linesOf(node))
  if (!lines) return node && studio.onpart?.(Math.max(0, partsOf(node).findIndex((part) => part.holder.key === at)))
  const styles = stylesOf(drawing, studio.under.now)
  const font = fontOf(drawing, node)
  const field = document.createElement('div')
  field.className = 'words'
  field.contentEditable = 'plaintext-only'
  field.spellcheck = false
  field.setAttribute('role', 'textbox')
  field.setAttribute('aria-label', 'The words')
  field.setAttribute('aria-multiline', 'true')
  field.textContent = lines.join('\n')
  const fill = styles.get(node, 'fill')
  const { ascent, descent } = measure.text('x', font)
  const high = font.size * 1.2
  const anchor = styles.get(node, 'text-anchor')
  Object.assign(field.style, {
    font: `${font.style} ${font.weight} ${font.size}px/${high}px ${font.family || 'serif'}`,
    letterSpacing: `${font.spacing}px`,
    color: fill === 'none' || /^url/.test(fill) ? '' : fill,
    textAlign: { middle: 'center', end: 'right' }[anchor] ?? 'left',
  })
  const lay = () => {
    const { zoom, x, y } = canvas.stage.at
    const m = mul([zoom, 0, 0, zoom, x, y], insideOf(drawing, node))
    const [left, top] = [length(attr(node, 'x')) ?? 0, (length(attr(node, 'y')) ?? 0) - ascent - (high - ascent - descent) / 2]
    const back = { middle: '-50%', end: '-100%' }[anchor] ?? '0'
    field.style.transform = `matrix(${m.map((v) => number(v, 5)).join(',')}) translate(${left}px, ${top}px) translateX(${back})`
  }
  lay()
  const listening = new AbortController()
  const { signal } = listening
  let over = false
  const end = (keep) => {
    if (over) return
    over = true
    listening.abort()
    const said = field.innerText.replace(/\n$/, '').split('\n').map((line) => line.replace(/\s+/g, ' ').trim())
    field.remove()
    studio.editing = null
    studio.draw()
    if (fresh) studio.doc?.show(null)
    if (!keep || said.join('\n') === lines.join('\n')) return
    studio.attempt(() => {
      const draft = fresh ?? studio.doc.draft()
      if (!draft.get(key)) return
      // A text with no words shows nothing, and nobody could press it again.
      const none = said.every((line) => !line)
      if (none) draft.do((change, now) => change.remove(now.get(key)))
      else setLines(draft, key, said)
      studio.commit(draft, none ? 'Delete a text' : 'Write a text', { pick: none ? [] : [key] })
    })
  }
  field.addEventListener('keydown', (event) => {
    event.stopPropagation()
    if (event.key === 'Escape' || (event.key === 'Enter' && !event.shiftKey)) {
      event.preventDefault()
      end(true)
      canvas.el.focus({ preventScroll: true })
    }
  }, { signal })
  field.addEventListener('pointerdown', (event) => event.stopPropagation(), { signal })
  field.addEventListener('blur', () => end(true), { signal })
  if (fresh) studio.doc.show(drawing)
  studio.editing = { key, end, lay }
  canvas.el.append(field)
  studio.draw()
  field.focus({ preventScroll: true })
  getSelection().selectAllChildren(field)
  return undefined
}

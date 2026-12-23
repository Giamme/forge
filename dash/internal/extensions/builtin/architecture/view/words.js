// words.js: the small pieces the panes are written with: a sentence with its parts, the lines that prove it, numbers
// and times.
import { html, nothing } from '../~kit/html.js'
import { labelOf, many, titleOf } from '../map/names.js'
import { baseOf, dirOf } from '../read/resolve.js'
import { pictureOf } from './pictures.js'

export const number = (n) => n.toLocaleString('en')
export { many as plural } from '../map/names.js'

// sizes is how many lines came and went in something: +12 −3.
export const sizes = ({ more, less }) => html`${more ? html`<span data-was="new">+${number(more)}</span>` : nothing}${more && less ? ' ' : nothing}${less ? html`<span data-was="gone">−${number(less)}</span>` : nothing}`

// address is one a program calls, without the code that is in it.
export const address = (text) => text.replace(/^ANY /, '').replace(/\$\{[^{}]*\}/g, '…').replace(/(.)\?.*$/, '$1')

// faceOf is the face of a name: what one types, such as an address or a command, stands in that of code.
const TYPED = new Set(['route', 'rpc', 'command'])
export const faceOf = (kind) => (TYPED.has(kind) ? 'mono-code' : nothing)
export const coded = (kind, text) => html`<span class=${faceOf(kind)}>${broken(text)}</span>`

// broken is a path or an address that may go on in the next line, before a slash.
export const broken = (text) => text.split(/(?<=[^\s/])(?=\/)/).map((word, i) => (i ? html`<wbr />${word}` : word))

// within names who wrote something, as one says it within a sentence.
export const within = (by) => (!by || by === 'Architect' ? 'the Architect' : by.replace(/^An? /, (one) => one.toLowerCase()))

// day is the day of a time in seconds.
export const day = (time) => new Date(time * 1000).toLocaleDateString('en', { month: 'short', day: 'numeric', year: 'numeric' })

// lasting is how long a stretch of time is, in one word that fits: days, weeks, months or years.
export function lasting(seconds) {
  const days = Math.max(1, Math.round(seconds / 86400))
  if (days < 14) return many(days, 'day')
  if (days < 60) return many(Math.round(days / 7), 'week')
  if (days < 365 * 2) return many(Math.round(days / 30.44), 'month')
  return many(Math.round(days / 365.25), 'year')
}

// ago says when something was, from a time in seconds.
export function ago(time, now = Date.now()) {
  const minutes = Math.round((now / 1000 - time) / 60)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.round(hours / 24)
  if (days < 45) return days === 1 ? 'yesterday' : `${days} days ago`
  return day(time)
}

// sentence writes what the comparison and the findings say: words, with the parts and names in them set off. Pressing
// a part picks it, where the sentence itself is not a key.
export function sentence(studio, say, { keys = false } = {}) {
  const { atlas } = studio
  return say.map((one) => {
    if (typeof one === 'string') return one
    if (one.part !== undefined) {
      const name = titleOf(atlas, one.part)
      if (!atlas.get(one.part)) return html`<b>${name}</b>`
      return keys ? html`<button type="button" class="part" title=${one.part} @click=${() => studio.pick([one.part], { show: true })}>${name}</button>` : html`<b title=${one.part}>${name}</b>`
    }
    return html`<code>${one.name ?? one.file}</code>`
  })
}

// talkKey hands a question to the Architect, and mendKey a piece of work to a run: a read-only app has neither.
const handKey = (studio, title, icon, run, variant) =>
  studio.readOnly ? nothing : html`<button type="button" class="fd-key" data-size="small" data-variant=${variant || nothing} @click=${run}><fd-icon name=${icon} size="14"></fd-icon>${title}</button>`
export const talkKey = (studio, title, words, { variant = 'ghost' } = {}) => handKey(studio, title, 'sparkles', () => studio.talk(words), variant)
export const mendKey = (studio, title, words, what, { variant = 'ghost', icon = 'rocket' } = {}) => handKey(studio, title, icon, () => studio.mend(words, what), variant)

const KIND_WORDS = { type: 'type', late: 'when needed', call: 'address', sent: 'message', name: 'by name', const: 'text only', said: 'written on the map', near: '' }

// evidence lists lines of files, each a key that opens it: at as changes and findings have them. A line that has
// something to say of its own, such as the address it calls, stands alone; the others of a file stand together.
export function evidence(studio, at, { most = 12, side } = {}) {
  const rows = new Map()
  for (const one of at) {
    const name = one.text ? `${one.path}\n${one.text}` : one.path
    const list = rows.get(name) ?? rows.set(name, []).get(name)
    if (!list.some((other) => other.line === one.line)) list.push(one)
  }
  const all = [...rows.values()].map((lines) => [lines[0].path, lines])
  const open = studio.whole === at
  const shown = open ? all : all.slice(0, most)
  if (!all.length) return nothing
  return html`<ul class="proof">
    ${shown.map(([path, lines]) => {
      const names = [...new Set(lines.flatMap((one) => one.names ?? []))]
      const kinds = [...new Set(lines.map((one) => KIND_WORDS[one.kind]).filter(Boolean))]
      const text = lines.map((one) => one.text).find(Boolean)
      return html`<li>
        ${lines.slice(0, open ? 40 : 4).map((one, i) => html`<button type="button" class="line" title=${`${path}:${one.line}`} @click=${() => studio.peek({ path, line: one.line, side: one.side ?? side })}>${i ? nothing : html`<span>${baseOf(path)}</span>`}<i>${one.line > 0 ? `:${one.line}` : ''}</i></button>`)}
        ${lines.length > 4 && !open ? html`<small>and ${lines.length - 4} more</small>` : nothing}
        <small title=${names.join(', ') || path}>${[text ? (lines[0].kind === 'call' ? address(text) : text) : names.slice(0, 5).join(', ') + (names.length > 5 ? ' …' : ''), ...(text ? [] : kinds)].filter(Boolean).join(' · ') || dirOf(path)}</small>
      </li>`
    })}
    ${all.length > shown.length ? html`<li><button type="button" class="more" @click=${() => { studio.whole = at; studio.draw() }}>${number(all.length - shown.length)} more</button></li>` : nothing}
  </ul>`
}

// partKey is a part as a key with its icon: a press picks it, and the pointer over it marks it on the map.
//   weight, most: how much of the most it is, as a bar behind its name; way: which way that counts
//   deep: it stands under the part that holds it
export function partKey(studio, id, { note = '', weight = 0, most = 1, way = '', deep = false, on } = {}) {
  const { atlas } = studio
  const part = atlas.get(id)
  const was = studio.compare ? part.was : ''
  return html`<button
    type="button"
    class="use"
    ?data-deep=${deep}
    data-way=${way || nothing}
    data-was=${was || nothing}
    title=${part.outside || part.group ? part.name : id}
    @click=${() => (on ? on() : studio.pick([id], { show: true }))}
    @pointerenter=${() => studio.point(id)}
    @pointerleave=${() => studio.point(null)}
  >
    <fd-icon name=${pictureOf(atlas, id)} size="14"></fd-icon>
    <span>${deep ? labelOf(atlas, id) : titleOf(atlas, id)}</span>
    ${note ? html`<small>${note}</small>` : nothing}
    ${weight / most > 0.2 ? html`<i class="weight" style=${`--w: ${Math.min(1, weight / most)}`}></i>` : nothing}
  </button>`
}

// unreadOf says how much of a part was read, where a project is too large to read all of it at once, with a key for the
// rest. What is in a file is read as soon as one picks it.
export function unreadOf(studio, id) {
  const { files, unread, kind } = studio.atlas.get(id)
  if (!unread || kind === 'file') return nothing
  return html`<p class="fd-line"><span class="fd-caption fd-grow">${unread === files ? 'None of its files is read yet.' : `${number(files - unread)} of its files ${files - unread === 1 ? 'is' : 'are'} read.`}</span><button type="button" class="fd-key" data-size="small" ?disabled=${!!studio.work} @click=${() => studio.attempt(() => studio.readRest(id))}>Read the rest</button></p>`
}

// shares is a bar of parts with their colours: [{share, colour, title}]
export const shares = (all) => html`<div class="shares" role="img" aria-label=${all.map((one) => `${one.title} ${Math.round(one.share * 100)} per cent`).join(', ')}>${all.map((one) => html`<i style=${`flex-grow: ${one.share}; background: ${one.colour}`} title=${one.title}></i>`)}</div>`

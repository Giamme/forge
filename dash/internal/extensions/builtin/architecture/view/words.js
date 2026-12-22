// words.js: the small pieces the panes are written with: a sentence with its parts, the lines that prove it, numbers
// and times.
import { html, nothing } from '../~kit/html.js'
import { iconOf } from '../map/sorts.js'
import { titleOf } from '../map/names.js'
import { baseOf, dirOf } from '../read/resolve.js'

export const number = (n) => n.toLocaleString('en')
export const plural = (n, one, more = `${one}s`) => `${number(n)} ${n === 1 ? one : more}`

// ago says when something was, from a time in seconds.
export function ago(time, now = Date.now()) {
  const minutes = Math.round((now / 1000 - time) / 60)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.round(hours / 24)
  if (days < 45) return days === 1 ? 'yesterday' : `${days} days ago`
  return new Date(time * 1000).toLocaleDateString('en', { month: 'short', day: 'numeric', year: 'numeric' })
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

const KIND_WORDS = { type: 'type', late: 'when needed', call: 'address', name: 'by name', const: 'text only', said: 'written on the map', near: '' }

// evidence lists lines of files, each a key that opens it: at as changes and findings have them.
//   whole: also those past the first dozen
export function evidence(studio, at, { most = 12, side } = {}) {
  const files = new Map()
  for (const one of at) {
    const list = files.get(one.path) ?? files.set(one.path, []).get(one.path)
    if (!list.some((other) => other.line === one.line)) list.push(one)
  }
  const all = [...files]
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
        <small title=${names.join(', ')}>${[text ?? names.slice(0, 5).join(', ') + (names.length > 5 ? ' …' : ''), ...kinds].filter(Boolean).join(' · ') || dirOf(path)}</small>
      </li>`
    })}
    ${all.length > shown.length ? html`<li><button type="button" class="more" @click=${() => { studio.whole = at; studio.draw() }}>${plural(all.length - shown.length, 'more file')}</button></li>` : nothing}
  </ul>`
}

// partKey is a part as a key with its icon: a press picks it, and the pointer over it marks it on the map.
export function partKey(studio, id, { note = '', weight = 0, most = 1, way = '', on } = {}) {
  const { atlas } = studio
  const part = atlas.get(id)
  const was = studio.compare ? part.was : ''
  return html`<button
    type="button"
    class="use"
    data-way=${way || nothing}
    data-was=${was || nothing}
    title=${part.outside ? part.name : id}
    @click=${() => (on ? on() : studio.pick([id], { show: true }))}
    @pointerenter=${() => studio.point(id)}
    @pointerleave=${() => studio.point(null)}
  >
    <fd-icon name=${iconOf(atlas, id)} size="14"></fd-icon>
    <span>${titleOf(atlas, id)}</span>
    ${note ? html`<small>${note}</small>` : nothing}
    ${weight ? html`<i class="weight" style=${`--w: ${Math.max(0.06, Math.min(1, weight / most))}`}></i>` : nothing}
  </button>`
}

// share is a bar of parts with their colours: [{share, colour, title}]
export const shares = (all) => html`<div class="shares" role="img" aria-label=${all.map((one) => `${one.title} ${Math.round(one.share * 100)} per cent`).join(', ')}>${all.map((one) => html`<i style=${`flex-grow: ${one.share}; background: ${one.colour}`} title=${one.title}></i>`)}</div>`

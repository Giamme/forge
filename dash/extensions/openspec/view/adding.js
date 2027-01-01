// adding.js: the dialog for one more requirement in a change: a new one, or one of the specs that is to say something else, or
// to go. A press opens it in its fields, on the page.
import { html, live, nothing, render, repeat } from '../~kit/html.js'
import { deltasOf } from '../read/change.js'
import { plural } from '../desk/words.js'
import { isName } from '../write/paper.js'
import { icon } from './bits.js'
import { UNSAVED } from './form.js'

const FEW = 60 // requirements that show at once
const NEAR = 5 // specs that the change does not touch, which show before somebody types a word
const fileOf = (id) => `specs/${id}/spec.md`

// choicesFor are what fits some words: {fresh, there}. fresh are the specs in which a new one can stand, those of the change
// first, and there the requirements that the change says nothing of so far, in the same order, but for those first whose own
// name fits.
export function choicesFor(page, change, words) {
  const { specs } = page.desk
  const has = (text) => text.toLowerCase().includes(words)
  const own = [...new Set([...change.specs.map(({ spec }) => spec), ...page.newIn.map((path) => path.split('/').slice(1, -1).join('/'))])]
  const others = [...specs.keys()].filter((id) => !own.includes(id)).sort()
  const said = new Set(deltasOf(change).flatMap(({ spec, name, was }) => [name, was].map((one) => `${spec}\n${one}`)))
  const fresh = [...own.filter(has), ...(words ? others.filter(has) : others.slice(0, NEAR))]
  const there = [...own, ...others].flatMap((id) => (specs.get(id)?.requirements ?? [])
    .filter(({ name }) => !said.has(`${id}\n${name}`))
    .map(({ name, scenarios }) => ({ id, name, by: [has(name), has(id), scenarios.some((one) => has(one.name))].indexOf(true) }))
    .filter(({ by }) => by >= 0))
  return { fresh: fresh.map((id) => ({ id, isNew: !specs.has(id) })), there: there.sort((a, b) => a.by - b.by) }
}

// openAdding asks which it is. page opens its fields (by-hand.js).
export function openAdding(page, change) {
  const has = { words: '', name: '', wrong: '', isNew: false }
  const dialog = document.createElement('dialog')
  dialog.className = 'adding'
  dialog.setAttribute('aria-labelledby', 'adding-title')

  const take = (id, name = null) => {
    dialog.close()
    page.edit({ kind: 'requirement', path: fileOf(id), name })
  }
  // inNew is for a spec that is not there yet: it is made with the requirement, once that is saved.
  function inNew(event) {
    event.preventDefault()
    const id = has.name.trim()
    has.wrong = !isName(id) ? 'A name has small letters and figures, with single dashes between them.' : page.desk.specs.has(id) ? 'There is a spec with this name.' : ''
    if (!has.wrong) return take(id)
    draw()
    return dialog.querySelector('#new-spec').focus()
  }
  function askName() {
    Object.assign(has, { isNew: true, name: isName(has.words.trim()) ? has.words.trim() : '' })
    draw()
    dialog.querySelector('#new-spec').select()
  }

  // walk goes through the rows with the arrows, from the field above them too. Enter in that takes the first.
  function walk(event) {
    if (event.isComposing || event.target.id === 'new-spec') return
    const rows = [...dialog.querySelectorAll('.row')]
    const at = rows.indexOf(document.activeElement)
    if (event.key === 'Enter' && at < 0 && event.target.closest('fd-search')) {
      event.preventDefault()
      if (has.words.trim()) rows[0]?.click()
      return
    }
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: at < 0 ? null : 0, End: at < 0 ? null : rows.length - 1 }[event.key]
    if (to === undefined || to === null || (at < 0 && event.key !== 'ArrowDown')) return
    event.preventDefault()
    if (to < 0) dialog.querySelector('fd-search input').focus()
    else rows[Math.min(to, rows.length - 1)]?.focus()
  }

  const row = (mark, title, note, press) => html`<li><button type="button" class="row" @click=${press}>${icon(mark, 14)}<span>${title}</span>${note ? html`<small>${note}</small>` : nothing}</button></li>`
  const mono = (id) => html`<span class="mono">${id}</span>`

  function draw() {
    const words = has.words.trim().toLowerCase()
    const { fresh, there } = choicesFor(page, change, words)
    const isKept = (id) => page.hasDraft(fileOf(id))
    render(
      html`<header><h2 id="adding-title">Add a requirement</h2><button type="button" class="fd-tool" aria-label="Close" @click=${() => dialog.close()}><fd-icon name="x" size="16"></fd-icon></button></header>
        <div class="find"><fd-search label="Find a requirement or a spec" placeholder="Find a requirement or a spec" .value=${live(has.words)} @input=${({ detail }) => ((has.words = detail.value), draw())}></fd-search></div>
        <div class="fd-scroll">
          <section aria-labelledby="adding-new"><h3 id="adding-new">A new one</h3>
            <ul>${repeat(fresh, ({ id }) => id, ({ id, isNew }) => row('plus', html`in ${mono(id)}`, isKept(id) ? UNSAVED : isNew ? 'a new spec of this change' : '', () => take(id)))}
              ${has.isNew ? nothing : row('plus', 'in a spec that is new too', '', askName)}</ul>
            ${has.isNew ? html`<form class="by-hand" @submit=${inNew}>
              <fd-field label="The name of the new spec, which is its folder too" error=${has.wrong || nothing}><input id="new-spec" class="mono" spellcheck="false" autocomplete="off" maxlength="120" placeholder="gift-cards" .value=${live(has.name)} @input=${({ target }) => ((has.name = target.value), (has.wrong = ''), draw())} /></fd-field>
              <button type="submit" class="fd-key">Go on</button>
            </form>` : nothing}
          </section>
          ${there.length ? html`<section aria-labelledby="adding-there"><h3 id="adding-there">One that is there, to change it or to take it away</h3>
            <ul>${repeat(there.slice(0, FEW), ({ id, name }) => `${id} ${name}`, ({ id, name }) => row('pencil', name, mono(id), () => take(id, name)))}</ul>
            ${there.length > FEW ? html`<p>And ${plural(there.length - FEW, 'more')}. Type a word to find one.</p>` : nothing}</section>` : nothing}
        </div>`,
      dialog,
    )
  }

  draw()
  dialog.addEventListener('keydown', walk)
  dialog.addEventListener('close', () => dialog.remove())
  dialog.addEventListener('click', (event) => event.target === dialog && dialog.close())
  document.body.append(dialog)
  dialog.showModal()
  dialog.querySelector('fd-search input')?.focus()
}

// bookstart.js: the first page of a design system's: what it is and how much there is of it, what to do first while something is
// missing, and all of it at a glance, to go on from there.
import { html, nothing, repeat, typing } from '../~kit/html.js'
import { contractOf } from '../doc/contract.js'
import { firstsOf } from '../doc/firsts.js'
import { textStyles } from '../doc/lettering.js'
import { saysScore } from './bookhealth.js'
import { groundOf, strip, wordsFor } from './booktokens.js'
import { bringTokens } from './bring.js'
import { create } from './copies.js'
import { looks } from './tiles.js'
import { speaks } from './token.js'
import { begin, newToken } from './tokenwork.js'
import { KINDS } from './values.js'

const count = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`
const SOME = 12 // names given of what lacks something
const kindOf = (id) => KINDS.find((one) => one.id === id)

export function startPage(book) {
  const { studio } = book
  const { board, tokens, readOnly, users } = studio
  const { components } = book
  const firsts = readOnly ? [] : firstsOf(board)
  const styles = textStyles(tokens)
  const colours = strip(book)
  // What is drawn below a heading leads on too, for the pointer: the key beside its words is for everybody.
  const all = (id, n) => html`<button type="button" class="more" @click=${() => book.show(id)}>${n === 1 ? 'See it' : `See all ${n}`}</button>`
  const say = (event) => {
    const about = event.target.value.trim()
    if (about !== (board.data.about ?? '')) studio.attempt(() => studio.act('Say what it is about', (draft) => draft.set(null, { about: about || undefined })))
  }
  return html`<div class="head"><h2>At a glance</h2></div>
    <textarea class="note fd-words" rows="2" maxlength="2000" aria-label=${board.isSystem ? 'What the design system is about' : 'What the board is about'} placeholder="What it is for, and how it should feel. Your AI reads this first." ?readonly=${readOnly} .value=${typing(board.data.about, `${board.name} about`)} @change=${say}></textarea>
    <p class="told">${[count(tokens.list.length, 'token'), count(components.length, 'component'), ...(board.isSystem ? [users.names.length ? `used by ${count(users.names.length, 'board')}` : 'no board uses it yet'] : [])].join(', ')}. ${saysScore(book)}</p>
    ${firsts.length ? html`<section class="firsts"><h3>What to do first</h3><ul>${firsts.map((one, i) => html`<li>${first(book, one, i ? nothing : 'primary')}</li>`)}</ul></section>` : nothing}
    ${colours.length ? html`<section class="glance"><h3>Colours${all('color', colours.length)}</h3><div class="tones" aria-hidden="true" @click=${() => book.show('color')}>${colours.slice(0, 48).map(({ name, shows }) => html`<i class="swatch" style="--of: ${shows}" data-tip=${name.slice(2)}></i>`)}</div></section>` : nothing}
    ${styles.length ? html`<section class="glance"><h3>Text styles${all('type', styles.length)}</h3><div class="types" style=${groundOf(book)} aria-hidden="true" @click=${() => book.show('type')}>${styles.slice(0, 5).map((style) => html`<span style=${speaks(tokens, style, studio.look)}>${wordsFor(book)}</span>`)}</div></section>` : nothing}
    ${components.length ? html`<section class="glance"><h3>Components</h3><div class="gallery wall">${repeat(components, ({ name }) => name, (one) => part(book, one))}</div></section>` : nothing}`
}

function part(book, one) {
  const { studio } = book
  const { about, status } = contractOf(studio.board, one.name)
  const n = book.copies(one)
  return html`<button type="button" class="fd-card" ?data-outdated=${status === 'outdated'} data-tip=${about || nothing} @click=${() => book.show(`component ${one.name}`)}>
    ${looks(studio, one)}
    <span class="fd-caption"><b>${one.name}</b>${status === 'outdated' || status === 'draft' ? html`<small>${status}</small>` : n ? html`<small>${n}<span class="unseen"> ${n === 1 ? 'copy' : 'copies'}</span></small>` : nothing}</span>
  </button>`
}

// first is one thing to do, with what does it: a press on a name goes to where the word on it is missing. strong is how its key looks.
function first(book, { id, title, text, names = [] }, strong) {
  const { studio } = book
  const key = (words, work, variant = nothing) => html`<button type="button" class="fd-key" data-size="small" data-variant=${variant} @click=${() => studio.attempt(work)}>${words}</button>`
  const goTo = (name) => {
    if (id === 'colours') return book.goToToken(name)
    book.show(`component ${name}`)
    return book.el.querySelector('.leaf textarea')?.focus()
  }
  const style = async () => {
    const made = await newToken(studio, kindOf('type'))
    if (made) book.goToToken(made)
  }
  const keys = {
    tokens: () => html`${key('Start with a set', () => begin(studio), strong)}${key('Bring in tokens', () => bringTokens(studio))}`,
    components: () => key('New component', () => create(studio), strong),
    type: () => key('New text style', style),
    dark: () => key('Show the dark', () => ((studio.scheme = 'dark'), book.show('color'))),
  }[id]
  return html`<b>${title}</b><span>${text}</span>
    <div class="chips">${keys?.() ?? nothing}${names.slice(0, SOME).map((name) => html`<button type="button" class="chip" @click=${() => goTo(name)}>${name.replace(/^--/, '')}</button>`)}${names.length > SOME ? html`<small class="fd-caption">and ${names.length - SOME} more</small>` : nothing}</div>`
}

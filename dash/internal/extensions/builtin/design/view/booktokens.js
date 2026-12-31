// booktokens.js: the tokens on the page of a design system, a kind at a time, each drawn as what it is for: a colour as a swatch in
// every mode, a text style as a line set in it, a space and a corner at their true size. A press on one opens its sheet.
import { rgba } from '../~kit/controls.js'
import { html, nothing, repeat } from '../~kit/html.js'
import { against, LEAST } from '../doc/grounds.js'
import { textStyles } from '../doc/lettering.js'
import { elements, isText, texts } from '../doc/markup.js'
import { isSaidIn, resolve, valueIn } from '../doc/tokens.js'
import { roleOf } from '../doc/values.js'
import { speaks } from './token.js'
import { groupsOf } from './tokens.js'
import { newToken } from './tokenwork.js'
import { aboutOf, isPart, times, titled } from './values.js'

export const FIRSTS = /^(color|type|space|radius)$/ // the kinds that are listed, for a first one, where there is none yet
const ABOUT = {
  color: 'Each in every mode that has another value, with what it stands on, or what stands on it, and how well that can be read.',
  type: 'Each is a whole way to set text: size, weight, lines, typeface and spacing under one name.',
  space: 'At their true size.',
  radius: 'At their true size.',
  shadow: 'As they fall on the ground of a page.',
}
const FEW = 3 // colours told that one stands with
const TILES = /^(color|gradient|radius|shadow|border)$/
const LINES = /^(type|font|size|weight|line|tracking)$/

// valuesOf are the values of a token in the looks that have another one than the first: [{key, title, look, said, shows}].
export function valuesOf(tokens, looks, token) {
  const all = looks.map((one) => ({ ...one, said: valueIn(token, one.look), shows: resolve(tokens, token.use, one.look) }))
  return titled(all.filter((one, i) => !i || isSaidIn(token, one.key) || one.shows !== all[0].shows))
}

// tokenPage is the page of one kind.
export function tokenPage(book, kind) {
  const { studio } = book
  const { tokens, readOnly } = studio
  const list = tokens.list.filter((token) => token.kind === kind.id && !isPart(tokens, token))
  const add = async () => {
    const name = await newToken(studio, kind)
    if (name) book.goToToken(name)
  }
  return html`<header class="head">
      <h2>${kind.title}</h2>
      <span class="fd-spacer"></span>
      ${kind.value ? html`<button type="button" class="fd-key" data-size="small" ?disabled=${readOnly} @click=${() => studio.attempt(add)}><fd-icon name="plus" size="14"></fd-icon>${kind.id === 'type' ? 'New text style' : 'New token'}</button>` : nothing}
    </header>
    ${ABOUT[kind.id] ? html`<p class="told">${ABOUT[kind.id]}</p>` : nothing}
    ${list.length ? groupsOf(list).map(({ id, list: some }) => html`<section class="group">${id === null ? nothing : html`<h3>${id}</h3>`}${tokenList(book, kind.id, some)}</section>`) : html`<fd-empty heading="None yet"></fd-empty>`}`
}

// tokenList are some tokens of a kind, as they are drawn there.
export function tokenList(book, kind, list) {
  const draw = kind === 'color' ? tone : TILES.test(kind) ? tile : LINES.test(kind) ? line : row
  return html`<ul class=${TILES.test(kind) ? 'tiles' : 'lines'} data-kind=${kind}>${repeat(list, ({ name }) => name, (token) => html`<li>${draw(book, token)}</li>`)}</ul>`
}

// whole is the key that a token is on the page: a press opens its sheet. says is what of it is read out beside its name.
function whole(book, token, { look = '', says = '' }, body) {
  const about = aboutOf(token)
  const n = book.uses.get(token.name) ?? 0
  return html`<button type="button" class="token-card" data-look=${look} data-token=${token.name} ?data-outdated=${!!token.outdated} aria-haspopup="dialog" aria-label=${[token.name.slice(2), about, says, n ? `used ${times(n)}` : 'not used'].filter(Boolean).join(', ')} @click=${(event) => book.sheet.open(event.currentTarget, token.name)}>${body({ about, n })}</button>`
}
const name = (token, n) => html`<span class="called"><b>${token.name.slice(2)}</b><small data-tip="How often it is used">${n}</small></span>`
const said = (values) => html`<span class="said-in">${values.map(({ title, said: value }) => html`<span>${values.length > 1 ? html`<i>${title}</i>` : nothing}${value}</span>`)}</span>`
const inWords = (values) => values.map(({ title, said: value }) => (values.length > 1 ? `${title.toLowerCase()} ${value}` : value)).join(', ')

// ---- colours

function tone(book, token) {
  const { tokens } = book.studio
  const values = valuesOf(tokens, book.looks, token)
  const reads = readsOf(book, token)
  return whole(book, token, { look: 'tone', says: [inWords(values), ...reads.map(({ words }) => words)].join(', ') }, ({ about, n }) => html`
    <span class="halves">${values.map(({ shows }) => html`<i class="swatch" style="--of: ${shows}"></i>`)}</span>
    ${name(token, n)}${about ? html`<span class="for">${about}</span>` : nothing}${said(values)}
    ${reads.length ? html`<span class="reads">${reads.map((one) => html`<span ?data-low=${one.isLow}><i style="background: ${one.ground}; color: ${one.ink}">Aa</i>${one.words}</span>`)}</span>` : nothing}`)
}

// readsOf says with which colours one stands most on the boards, and how well the words can be read there: in the look that shows,
// and in the other one, the light or the dark, where that is too little.
function readsOf(book, token) {
  const { board, look, tokens } = book.studio
  const { pairs } = book
  if (!pairs.length) return []
  const isDark = look.scheme === 'dark'
  const now = against(board, pairs, token.name, look, rgba)
  const other = tokens.dark ? against(board, pairs, token.name, { ...look, scheme: isDark ? 'light' : 'dark' }, rgba) : []
  const round = (n) => (Math.floor(n * 10) / 10).toFixed(1)
  const colour = (one) => resolve(tokens, tokens.list.find(({ name: called }) => called === one).use, look)
  return now.slice(0, FEW).map(({ with: one, by, isInk }) => {
    const there = other.find((it) => it.with === one && it.isInk === isInk)?.by ?? by
    const more = there < LEAST && by >= LEAST ? `, ${round(there)} in the ${isDark ? 'light' : 'dark'}` : ''
    const [ink, ground] = isInk ? [token.name, one] : [one, token.name]
    return { ink: colour(ink), ground: colour(ground), isLow: by < LEAST || !!more, words: `${round(by)} ${isInk ? 'on' : 'under'} ${one.slice(2)}${more}` }
  })
}

// ---- what has a place of its own

function tile(book, token) {
  const { tokens, look } = book.studio
  const values = valuesOf(tokens, book.looks, token)
  const shows = resolve(tokens, token.use, look)
  return whole(book, token, { look: 'tile', says: inWords(values) }, ({ about, n }) => html`
    <span class="stage" style=${groundOf(book)}>${drawing(token.kind, shows)}</span>
    ${name(token, n)}${about ? html`<span class="for">${about}</span>` : nothing}${said(values)}`)
}

function drawing(kind, value) {
  if (kind === 'radius') return html`<i class="corner" style="border-radius: ${value}"></i>`
  if (kind === 'shadow') return html`<i class="falls" style="box-shadow: ${value}"></i>`
  if (kind === 'border') return html`<i class="edge" style="border-top: ${value}"></i>`
  return html`<i class="paint" style=${/url\(/i.test(value) ? '' : `background: ${value}`}></i>`
}

// groundOf is the ground of the pages, as the tokens have it, with the colour of the words on it.
export function groundOf({ studio }) {
  const { tokens, look } = studio
  const colours = tokens.list.filter(({ kind, outdated }) => kind === 'color' && !outdated)
  const [ground, ink] = ['ground', 'text'].map((role) => colours.find((one) => roleOf(one.name) === role))
  const isDark = look.scheme === 'dark'
  return `--ground: ${ground ? resolve(tokens, ground.use, look) : isDark ? '#121212' : '#ffffff'}; --words: ${ink ? resolve(tokens, ink.use, look) : isDark ? '#ffffff' : '#000000'}`
}

// ---- type

function line(book, token) {
  const { tokens, look } = book.studio
  const values = valuesOf(tokens, book.looks, token)
  const style = token.kind === 'type' ? textStyles(tokens).find((one) => one.name === token.name) : null
  const shows = resolve(tokens, token.use, look)
  const set = { font: 'font-family', size: 'font-size', weight: 'font-weight', line: 'line-height', tracking: 'letter-spacing' }[token.kind]
  const how = style ? speaks(tokens, style, look) : `${set}: ${shows}`
  const words = wordsFor(book)
  const parts = style ? [[resolve(tokens, style.size, look), style.line && resolve(tokens, style.line, look)].filter(Boolean).join(' / '), style.weight && resolve(tokens, style.weight, look), style.family && resolve(tokens, style.family, look).split(',')[0].replace(/["']/g, '')].filter(Boolean).join(', ') : null
  return whole(book, token, { look: 'line', says: parts ?? inWords(values) }, ({ about, n }) => html`
    <span class="stage" data-kind=${token.kind} style=${groundOf(book)}><span style=${how}>${token.kind === 'line' ? html`${words}<br />${words}` : words}</span></span>
    ${name(token, n)}${about ? html`<span class="for">${about}</span>` : nothing}${parts ? html`<span class="said-in"><span>${parts}</span></span>` : said(values)}`)
}

// wordsFor is a line of the project's own words to set type in: the first of some length on its boards.
const WORDS = 'How a line of it reads'
export const wordsFor = (book) =>
  book.survey.once('words', book.boards, (boards) => {
    const look = (page, node) => {
      const own = isText(page.text, node) ? texts(page.text, node).trim() : ''
      if (own.length > 14 && own.length < 48 && /\s/.test(own)) return own
      for (const kid of /^(svg|style|script)$/.test(node.tag) ? [] : elements(node)) {
        const found = look(page, kid)
        if (found) return found
      }
      return null
    }
    for (const board of boards) {
      for (const { file } of board.frames) {
        const page = board.page(file)
        const found = page && look(page, page.body)
        if (found) return found
      }
    }
    return WORDS
  })

// ---- the rest

const LONG = /^(space|length)$/
function row(book, token) {
  const { tokens, look } = book.studio
  const values = valuesOf(tokens, book.looks, token)
  const shows = resolve(tokens, token.use, look)
  return whole(book, token, { look: 'row', says: inWords(values) }, ({ about, n }) => html`
    ${name(token, n)}${about ? html`<span class="for">${about}</span>` : nothing}${said(values)}
    ${LONG.test(token.kind) ? html`<i class="span" style="width: ${shows}"></i>` : nothing}`)
}

// strip are the colours at a glance.
export function strip({ studio }) {
  const { tokens, look } = studio
  return tokens.list.filter(({ kind, outdated }) => kind === 'color' && !outdated).map((token) => ({ name: token.name, shows: resolve(tokens, token.use, look) }))
}

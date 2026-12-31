// bookhealth.js: how well a design system is kept, on its page: over all boards that use it, in the words of the check and with its
// mends (doc/health.js, findings.js). What is mended on another board is a step there. Below that is what the check says of the open
// board itself, of a design system each of its components.
import { rgba } from '../~kit/controls.js'
import { html, nothing } from '../~kit/html.js'
import { nameIn } from '../doc/components.js'
import { refOf } from '../doc/edit.js'
import { isStrict, looking } from '../doc/health.js'
import { askedOnly } from '../doc/only.js'
import { findings, lamp, mendsAll } from './findings.js'
import { namesOfCode } from './origin.js'

// heldOf is whether a board is held to its system, as somebody said in its pane: known a moment after it is asked for first.
const asked = new WeakMap() // board -> {value}
function heldOf({ studio }, board) {
  if (!asked.has(board)) {
    const at = { value: null }
    asked.set(board, at)
    askedOnly(studio.own, board).then((value) => {
      at.value = value
      if (value !== null) studio.draw()
    }, () => {})
  }
  return isStrict(board, asked.get(board).value)
}

// found is what was found over all boards, {findings, score}; null until it was looked for.
const found = (book) => {
  const held = new Map(book.boards.map((board) => [board, heldOf(book, board)]))
  const names = new Map(book.boards.map((board) => [board, namesOfCode(book.studio, board)]))
  return book.survey.soon('health', book.boards, (boards) => looking(boards, { strict: (board) => held.get(board) ?? false, work: rgba, ofCode: (board) => names.get(board) ?? new Set() }), [...held.values(), ...[...names.values()].flatMap((some) => [...some])].join())
}
// saysHealth are the findings for the lamp in the list, and saysScore is the score in a sentence.
export const saysHealth = (book) => found(book)?.findings ?? null
export const saysScore = (book) => {
  const score = found(book)?.score
  return score ? `${score.word}: ${lower(score.text)}` : ''
}
const lower = (words) => words[0].toLowerCase() + words.slice(1)

export function healthPage(book) {
  const { studio, boards, pane } = book
  const got = found(book)
  const { board, readOnly } = studio
  const { left, found: checked } = pane.check()
  const lists = got ? [...Map.groupBy(got.findings, (one) => one.board)].map(([name, list]) => ({ board: boards.find((one) => one.name === name), list })).filter((one) => one.board) : []
  const isMany = boards.length > 1
  return html`<div class="head"><h2>Health</h2><span class="fd-spacer"></span>${got ? lamp(got.findings) : nothing}</div>
    ${got ? html`<p class="told"><b>${got.score.word}.</b> ${got.score.text}${isMany ? ` Counted over ${board.isSystem ? 'the design system and ' : ''}${boards.length - board.isSystem} ${boards.length - board.isSystem === 1 ? 'board' : 'boards'}.` : ''}</p>` : html`<p class="fd-reading">Looking it over</p>`}
    ${lists.map(({ board: on, list }) => html`<section class="kept">
      ${isMany ? html`<h3>${on.title}<span class="fd-spacer"></span>${lamp(list)}</h3>` : nothing}
      ${rowsOf(book, on, list)}
    </section>`)}
    ${got && !lists.length ? html`<p class="told">Nothing is written out that a token says, nothing is used that is outdated, and nobody lacks a component.</p>` : nothing}
    <section class="kept">
      <h3>${board.isSystem ? 'Its components, as they are drawn' : 'Its frames, as they are drawn'}<span class="fd-spacer"></span>${left ? html`<small class="fd-caption">${left} to go</small>` : lamp(checked)}</h3>
      ${checked.length ? pane.list('check', checked) : left ? nothing : html`<p class="told">Nothing sticks out, is hard to read or leads nowhere.</p>`}
      ${checked.length && !readOnly ? html`<div class="ways">${mendsAll(studio, checked, pane.act)}</div>` : nothing}
    </section>`
}

// rowsOf are the findings of one board.
function rowsOf(book, board, list) {
  const { studio } = book
  const isHere = board === studio.board
  const act = (title, work) => (isHere ? studio.act(title, work, { isSized: true }) : studio.users.change(board, title, work))
  const key = `health ${board.name}`
  const isAll = book.open.has(key)
  return html`${findings(list, {
    isAll,
    turn: () => (isAll ? book.open.delete(key) : book.open.add(key), studio.draw()),
    says: (one) => ({
      where: '',
      show: () => studio.attempt(() => goTo(book, board, one)),
      mend: studio.readOnly || !one.mend ? null : () => studio.attempt(() => act(one.mend.title, (draft) => one.mend.work(draft, one.keys ?? []))),
    }),
  })}
  ${studio.readOnly ? nothing : html`<div class="ways">${mendsAll(studio, list, act)}</div>`}`
}

// goTo brings what was found before the person: a token or a component of the open board here, anything else on the canvas.
function goTo(book, board, one) {
  const { studio } = book
  const { about = [], at = [] } = one
  if (board === studio.board) {
    if (one.tab === 'tokens' && about[0]?.startsWith('--')) return book.goToToken(about[0])
    if (one.tab === 'assets' && about[0]) return book.show(`component ${about[0]}`)
    return book.pane.show({ ...one, keys: one.keys ?? [] })
  }
  const place = at.find(({ file }) => board.frames.some((frame) => frame.file === file)) ?? at[0]
  if (!place) return studio.ongo(board.name)
  const page = nameIn(place.file) || /\.html$/.test(place.file) ? board.page(place.file) : null
  const node = place.key && page?.node(place.key)
  return studio.ongo(board.name, { file: place.file, element: node ? refOf(page, node) : (place.selector ?? null) })
}

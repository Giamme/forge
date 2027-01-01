// beside.js: the comments on the change that is open, one under the other: each with the words that it is on, what was said,
// and the answers to it; and under them the key that sends those to the Writer that were not sent yet.
import { html, live, nothing, repeat } from '../~kit/html.js'
import { ago, exactly, plural } from '../desk/words.js'
import { bare, icon, key, link, tool, trouble, wait } from './bits.js'
import { inline, said } from './said.js'

const CHAT = 'writer'
const PATIENCE = 2500 // ms in which a page of the app answers, when there is one
const GONE = { gone: 'not there any more', lost: 'not there any more' }
const timeOf = (at) => html`<time datetime=${new Date(at).toISOString()} title=${exactly(at)}>${ago(at)}</time>`

export class Beside {
  // typed is what somebody was writing here: {change, n, does: edit or say, text}, or null.
  constructor({ forge, readOnly, typed = null, draw, keep }) {
    Object.assign(this, { forge, readOnly, typed, draw, keep })
    this.told = null // what the page says, undefined while nobody answers
    this.showsDone = false
    this.busy = null // what was pressed last, until it is done
    this.asks = new Map()
    this.n = 0
  }

  // ---- with the page

  // ask has the page say how it is.
  async ask() {
    const project = (await this.forge.project.get())?.id ?? null
    if (project !== this.project) this.told = null
    this.project = project
    this.draw()
    this.tell('tell')
    clearTimeout(this.late)
    this.late = setTimeout(() => {
      if (this.told !== null) return
      this.told = undefined
      this.draw()
    }, PATIENCE)
  }
  hears(data) {
    if (data.project !== this.project) return
    const was = this.told
    this.told = data
    if (this.typed && this.typed.change !== data.change?.name) this.typed = null
    this.draw(() => data.at && data.at !== was?.at && document.querySelector('.comment[data-at]')?.scrollIntoView({ block: 'nearest' }))
    const open = (data.comments ?? []).filter(({ state }) => state !== 'done').length
    this.forge.panel.set({ badge: open ? String(open) : null }).catch(() => {})
  }
  tell(does, more) {
    const ask = `${++this.n}`
    this.forge.bus.send({ topic: 'page', data: { project: this.project, change: this.told?.change?.name, does, ask, ...more }, here: true }).catch(() => {})
    return ask
  }
  // does has the page do something, and answers with what came of it.
  does(does, more) {
    return new Promise((done) => {
      const ask = this.tell(does, more)
      const timer = setTimeout(() => this.did({ ask, trouble: 'The OpenSpec page does not answer. Open it, and try again.' }), 20_000)
      this.asks.set(ask, (data) => (clearTimeout(timer), done(data)))
    })
  }
  did(data) {
    this.asks.get(data?.ask)?.(data)
    this.asks.delete(data?.ask)
  }
  fail = (says, title = 'That did not work') => this.forge.ui.toast({ title, description: says, lamp: 'red' }).catch(() => {})
  // press does something, with all keys off until it is done. It answers whether it was.
  async press(does, more, title) {
    if (this.busy) return null
    this.busy = does
    this.draw()
    const answer = await this.does(does, more)
    this.busy = null
    this.draw()
    if (answer.trouble) this.fail(answer.trouble, title)
    return answer.trouble ? null : answer
  }

  // ---- what somebody does here

  show = (n) => this.tell('show', { n })
  write(n, does, text = '') {
    this.typed = { change: this.told.change.name, n, does, text }
    this.keep()
    this.draw(() => {
      const box = document.getElementById('said-more')
      box?.focus()
      box?.setSelectionRange(box.value.length, box.value.length)
    })
  }
  types(text) {
    this.typed.text = text
    this.keep()
  }
  leave() {
    const { n } = this.typed ?? {}
    this.typed = null
    this.keep()
    this.draw(() => document.getElementById(`show-${n}`)?.focus())
  }
  async add() {
    const { n, does, text } = this.typed ?? {}
    if (text?.trim() && (await this.press(does, { n, text }, 'It was not kept'))) this.leave()
  }

  // send has the Writer go through them. The words go out from here, where the key was pressed, and the answers come here too:
  // so the chat stays behind.
  async send({ again = false } = {}) {
    const what = await this.press('write', { again }, 'They were not sent')
    if (!what?.numbers.length) return
    try {
      await this.forge.chat.send({ chat: CHAT, text: what.text, talk: what.talk, behind: true })
      await this.press('sent', { numbers: what.numbers, toWriter: true })
    } catch (error) {
      if (error.kind !== 'cancelled') this.fail(error.message, 'The Writer did not get them')
    }
  }
  async copy({ again = false } = {}) {
    const what = await this.press('copy', { again }, 'They were not copied')
    if (!what?.numbers.length) return
    try {
      await this.forge.ui.copy({ text: what.text })
      await this.press('sent', { numbers: what.numbers })
      this.forge.ui.toast({ title: `${plural(what.numbers.length, 'comment')} copied`, description: 'Paste them where your agent runs. Its answers show here.', lamp: 'green' }).catch(() => {})
    } catch (error) {
      if (error.kind !== 'cancelled') this.fail(error.message, 'They were not copied')
    }
  }
  chat = () => this.forge.chat.open({ chat: CHAT, talk: this.told.talk }).catch((error) => this.fail(error.message, 'The chat did not open'))
  menu = (event, one) =>
    this.forge.menu(event.currentTarget, [
      { title: 'Show where it is', icon: 'scan-search', run: () => this.show(one.n) },
      one.edits && { title: 'Change what it says', icon: 'pencil', run: () => this.write(one.n, 'edit', one.text) },
      { title: 'Copy it', icon: 'copy', run: () => this.forge.ui.copy({ text: one.text }).catch((error) => this.fail(error.message)) },
      one.removes && { title: 'Take it away', icon: 'trash', run: () => this.press('remove', { n: one.n }) },
    ])

  // ---- drawn

  shows() {
    const { told } = this
    if (told === null) return html`<div class="nothing">${wait([70, 90, 50])}</div>`
    if (!told) return nothingIn('The comments on a change show here, beside the OpenSpec page.', key('Open the page', () => this.forge.ui.open({ panel: 'openspec' }), { icon: 'scroll-text' }))
    if (!told.change) return nothingIn('Comments are on the words of an open change. Open one to see what was said about it.')
    const open = told.comments.filter(({ state }) => state !== 'done')
    const done = told.comments.filter(({ state }) => state === 'done')
    return html`<h1 class="aloud">Comments on ${told.change.title}</h1>
      <div id="said" class="list" tabindex="-1">
        ${told.wrong ? html`<div class="pad">${trouble(`${told.wrong}. They are in the change’s folder, in comments.json.`, { title: 'The comments cannot be read' })}</div>` : nothing}
        ${!told.comments.length && !told.wrong ? nothingSaid(this) : nothing}
        <ol>${repeat(open, ({ n }) => n, (one) => comment(this, one))}</ol>
        ${done.length ? html`<div class="pad">${link(`${this.showsDone ? 'Put away' : 'Show'} ${done.length === 1 ? 'the one that is' : `the ${done.length} that are`} done`, () => ((this.showsDone = !this.showsDone), this.draw()))}</div>` : nothing}
        ${done.length && this.showsDone ? html`<ol>${repeat(done, ({ n }) => n, (one) => comment(this, one))}</ol>` : nothing}
      </div>
      ${open.length ? foot(this, open) : nothing}`
  }
}

const nothingIn = (says, keys = nothing) => html`<div class="nothing"><p>${says}</p>${keys}</div>`
const nothingSaid = ({ readOnly }) => html`<div class="nothing">${icon('message-square-plus', 22)}<p>Nothing was said about this change yet.</p>${readOnly ? nothing : html`<p>Mark words in it, and say what should be different. With the keys, <kbd>M</kbd> begins.</p>`}</div>`

// comment is one of them, with what was said on it since.
function comment(pane, one) {
  const { told, typed, readOnly } = pane
  const { n, state, words, requirement, how, place, by, at, text, answers } = one
  const writes = typed?.n === n && typed.change === told.change.name ? typed : null
  const shows = (event) => !event.target.closest('button, textarea') && getSelection().isCollapsed && pane.show(n)
  const on = words ? html`On “${words}”` : requirement ? html`On all of “${requirement}”` : 'On all of it'
  return html`<li class="comment" data-state=${state} data-at=${told.at === n || nothing} @click=${shows}>
    <button type="button" class="pin" id=${`show-${n}`} data-state=${state} aria-label=${`Comment ${n}, show where it is`} data-tip=${`Show where it is: ${place}`} @click=${() => pane.show(n)}>${n}</button>
    <div>
      <p class="on" title=${words || requirement}>${on}</p>
      ${GONE[how] ? html`<p class="gone">Those words are ${GONE[how]}.</p>` : nothing}
      ${writes?.does === 'edit' ? field(pane, writes) : html`<p class="says">${inline(text)}</p>`}
      <div class="by"><span>${by}${at ? html`, ${timeOf(at)}` : nothing}</span>${readOnly || writes ? nothing : does(pane, one)}</div>
      ${answers.map(answer)}
      ${writes?.does === 'say' ? field(pane, writes) : nothing}
    </div>
  </li>`
}

const answer = (one) => html`<div class="answer" data-agent=${one.agent || nothing}><div class="by"><b>${one.by}</b> ${one.at ? timeOf(one.at) : nothing}</div><div class="says">${one.agent ? said(one.text) : inline(one.text)}</div></div>`

// does are the keys of one. They show for the one that somebody looks at, and for those that were answered.
function does(pane, one) {
  const { n, state } = one
  const off = !!pane.busy
  return html`<span class="does">
    ${state === 'done'
      ? tool('undo', 'Open it again', () => pane.press('reopen', { n }), { size: 14, disabled: off })
      : html`${tool('message-circle', 'Say more', () => pane.write(n, 'say'), { size: 14, disabled: off })}${tool('check', 'It is done', () => pane.press('close', { n }), { size: 14, disabled: off })}`}
    ${tool('ellipsis', 'More', (event) => pane.menu(event, one), { size: 14, menu: true })}
  </span>`
}

const sends = (event) => event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.isComposing
function keys(pane, event) {
  if (sends(event)) pane.add()
  else if (event.key === 'Escape' && !event.isComposing) pane.leave()
  else return
  event.preventDefault()
}
const field = (pane, { does: what, text }) => html`<form class="more" @submit=${(event) => { event.preventDefault(); pane.add() }} @keydown=${(event) => keys(pane, event)}>
  <textarea id="said-more" class="fd-input fd-words" rows="2" maxlength="8000" aria-label=${what === 'edit' ? 'What the comment says' : 'Say more'} placeholder=${what === 'edit' ? '' : 'What is still to be different?'} .value=${live(text)} @input=${({ target }) => pane.types(target.value)}></textarea>
  <div class="keys"><button type="button" class="fd-key" data-size="small" data-variant="quiet" @click=${() => pane.leave()}>Cancel</button><button type="submit" class="fd-key" data-size="small" data-variant="primary" data-keys="Ctrl Enter" ?disabled=${!!pane.busy}>${what === 'edit' ? 'Keep it' : 'Say it'}</button></div>
</form>`

// foot says what is next for all of them together, with the key that does it.
function foot(pane, open) {
  const { told, readOnly, busy } = pane
  const of = (state) => open.filter((one) => one.state === state).length
  const [news, sent, answered] = ['open', 'sent', 'answered'].map(of)
  const chat = (variant) => key('Open the chat', pane.chat, { icon: 'sparkles', variant })
  const copy = (again) => key(again ? 'Copy again' : told.writes ? 'Copy' : `Copy ${news === 1 ? 'it' : `all ${news}`}`, () => pane.copy({ again }), { icon: 'copy', variant: told.writes || again ? undefined : 'primary', disabled: !!busy, tip: 'For an agent in a terminal, with how it answers' })
  if (readOnly) return nothing
  if (told.asks) return html`<footer><p>The Writer asks you something before it goes on.</p><div class="keys">${chat('primary')}</div></footer>`
  if (told.works) return html`<footer><p class="works">${bare('amber')}<span>${news + sent ? `The Writer goes through ${news + sent === 1 ? 'the comment' : 'them'}, and answers here.` : 'The Writer is at work on this change.'}</span></p>${news ? html`<p>${news === 1 ? 'One is' : `${news} are`} not sent yet: you can send ${news === 1 ? 'it' : 'them'} once it is done.</p>` : nothing}</footer>`
  if (news) {
    const send = told.writes ? key(`Send ${news} to the Writer`, () => pane.send(), { icon: 'send', variant: 'primary', disabled: !!busy }) : nothing
    return html`<footer><div class="keys">${send}${copy(false)}</div>
      <p>${told.writes ? 'It changes the files and answers each one. ' : ''}Comments are kept in the change’s folder: once it is pushed, others see them too.</p></footer>`
  }
  if (sent) return html`<footer><p>${sent === 1 ? 'One has' : `${sent} have`} no answer yet. An agent in a terminal answers in the change’s folder, and that shows here.</p><div class="keys">${told.writes ? html`${key('Send again', () => pane.send({ again: true }), { icon: 'send', disabled: !!busy })}${chat()}` : nothing}${copy(true)}</div></footer>`
  return html`<footer><p>${answered === 1 ? 'It is answered. Say more under it' : `${answered === 2 ? 'Both' : 'All'} are answered. Say more under any of them`}, or say that the change is ready.</p></footer>`
}

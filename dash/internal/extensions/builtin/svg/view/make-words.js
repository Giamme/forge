// make-words.js: drawings from words. A person says what they want, their AI draws several ideas of it in the chat beside
// the page (agents/illustrator.md), and they wait here under the words they came from, until one is kept or drawn again.
import { html, live, nothing } from '../~kit/html.js'
import { messageOf } from '../doc/asks.js'
import { addressOfCopy, copyOf, forget, read } from './pixels.js'
import { SIZES, Wall } from './wall.js'
import { Where } from './where.js'

const CHAT = 'illustrator'
export const IDEAS = [1, 2, 4, 6].map((value) => ({ value, title: `${value}` }))
const EXAMPLES = ['An empty basket, for a shop with nothing in it', 'A paper plane that has just left', 'A mountain at dawn, in three flat colours', 'A friendly robot’s head, from the front']
const START = 20_000 // ms that the agent may take to begin
const ASIDE = '/' // the group of what was drawn without a request
const SMALL = 640 // pixels of the copy that is kept of a picture that is not in the project

export class FromWords {
  // on: {look(item), menu(at, item), open(take), take(take), takes(list), away(), pane(side, show), tellChat()}: how the
  // gallery shows results, what their details are, how those that are marked are thrown away, how a side pane is shown,
  // and how the chat gets what is `along`
  constructor(studio, on) {
    this.studio = studio
    this.on = on
    this.words = ''
    this.sent = null // the request that the agent was given: {id, of, when, many (to come), had (there before), begun, along}
    this.met = undefined // whether the agent was at work already as the page was opened, and still is
    this.where = Object.assign(new Where(studio), { likely: true })
    const { mark } = this
    // The page's own marks, so that the AI knows them too: only what is drawn can be marked.
    const marks = {
      get marked() { return studio.marked },
      get lead() { return studio.lead },
      get reveal() { return studio.reveal },
      set reveal(id) { studio.reveal = id },
      mark,
    }
    this.wall = new Wall(document.getElementById('make'), marks, {
      items: () => this.items,
      size: () => studio.size,
      look: (item) => this.look(item),
      open: (item) => item.take && on.open(item.take),
      menu: (at, item) => item?.take && on.menu(at, item),
      groupOf: ({ group }) => group,
      head: (group, n) => this.over(group, n),
      empty: () => nothing,
    })
  }

  mark = (ids, lead) => {
    const { studio } = this
    studio.mark([...ids].filter((id) => studio.takes.get(id)), lead)
  }

  // begin shows the page, with words that somebody said already, or with a result that is to be drawn again.
  async begin(with_) {
    const { studio } = this
    if (typeof with_ === 'string') this.words = with_
    studio.mark(with_?.id ? [with_.id] : [])
    studio.reveal = with_?.id ?? null
    this.say(with_?.id ? 'right' : 'left')
  }

  // say goes to where the words are said: those of a new drawing at the left, how a result should differ at the right.
  say(side = 'left') {
    this.on.pane(side, true)
    this.studio.now('all')
    document.querySelector(side === 'left' ? '#ways textarea' : '#right textarea')?.focus()
  }

  // ---- what was asked for, and what came of it

  // items are the results under their requests, the newest first, with a place for each that is still being drawn.
  get items() {
    const { studio } = this
    const { asks, takes } = studio
    const known = new Set(asks.list.map((ask) => ask.id))
    const under = Map.groupBy(takes.list.filter((take) => take.engine === 'ai'), (take) => (known.has(take.request) ? take.request : ASIDE))
    const itemsOf = (group) => (under.get(group) ?? []).map((take) => ({ id: take.id, name: take.title, kind: 'take', take, group }))
    return [
      ...asks.list.flatMap((ask) => {
        const drawn = itemsOf(ask.id)
        const waits = this.waits(ask)
        const left = waits ? Math.max(0, waits.had + waits.many - drawn.length) : drawn.length ? 0 : 1
        return [...Array.from({ length: left }, (_, i) => ({ id: `${ask.id}-${i}`, name: waits ? '' : 'Not drawn', kind: waits ? 'waits' : 'none', group: ask.id })), ...drawn]
      }),
      ...itemsOf(ASIDE),
    ]
  }

  // waits says how many are still to come of a request, on top of the had that were there; null when none are.
  waits(ask) {
    const { sent, met, studio } = this
    if (sent?.id === ask.id) return sent.begun || Date.now() - sent.when < START ? sent : null
    // What an agent was at before the page was opened is the newest request, if nothing came of that yet.
    return met && ask === studio.asks.list[0] && !studio.takes.list.some((take) => take.request === ask.id) ? { many: ask.many, had: 0 } : null
  }

  // tell is told whether the agent of the chat is at work: first as the page is opened, then as it starts and ends.
  tell(running) {
    this.met = running && this.met === undefined
    if (running && this.sent) this.sent.begun = true
    else if (this.sent?.begun) this.sent = null
  }

  // ---- asking

  // asked is a request as the page has it, once it is known what the drawings of the folder share.
  async asked() {
    await this.where.learn()
    const { where, words, studio } = this
    return { words: words.trim(), many: studio.many, folder: where.folder, like: where.join, size: where.join || typeof where.size !== 'number' ? null : where.size }
  }

  // along is what goes to the agent with a request, until it has begun with that.
  get along() {
    return this.sent && !this.sent.begun ? this.sent.along : null
  }

  // must refuses to ask while the agent cannot hear.
  must() {
    this.studio.must()
    if (this.studio.running) throw new Error('The Illustrator is still answering. The chat has a key that stops it.')
  }

  // send gives a request to the agent; more is how many ideas on top of those there.
  async send(ask, { more = 0 } = {}) {
    const { studio } = this
    this.must()
    const along = ask.after ? await this.after(ask.after) : null
    const had = studio.takes.list.filter((take) => take.request === ask.id).length
    this.sent = { id: ask.id, of: ask.of?.id, when: Date.now(), many: more || ask.many, had, begun: false, along }
    studio.draw()
    try {
      await this.on.tellChat() // what was marked a moment ago does not go along
      await studio.bridge.chat.send({ chat: CHAT, text: messageOf(ask, { more }) })
    } catch (error) {
      this.sent = null
      throw error
    }
    setTimeout(() => studio.draw(), START + 100)
  }

  // after is a picture as it goes to the agent with the words.
  async after({ path, name, address }) {
    const from = path ? this.studio.library.pictures.find((one) => one.path === path) : { name, address }
    if (!from) throw new Error(`${path} is no longer in the project`)
    if (!path && !address) throw new Error(`${name} is not kept for that long: ask anew with the picture`)
    const picture = await read(from)
    const image = await copyOf(picture)
    forget(picture)
    return { id: 'picture', title: picture.name, icon: 'image', text: `The picture to draw after${path ? `: ${path}` : ''}`, image }
  }

  // give makes a request and gives it to the agent. picture is one that it is to be drawn after, as pixels.js reads it.
  // What comes of it is in the middle.
  async give({ picture, ...fields }) {
    const { studio, wall, on } = this
    this.must()
    if (picture) fields.after = picture.path ? { path: picture.path } : { name: picture.name, address: await addressOfCopy(picture, SMALL) }
    const ask = await studio.asks.add(fields)
    for (const side of ['left', 'right']) on.pane(side, false)
    wall.top()
    await this.send(ask).catch(async (error) => {
      await studio.asks.remove(ask.id)
      throw error
    })
  }

  // leave forgets what belongs to a project, when the page is for another. The words may go along.
  leave() {
    this.sent = null
    this.where.leave()
  }

  // ask gives the agent the words in the field, which is empty at once: a key that is pressed twice asks once, and what is
  // typed next stays. They come back when they did not get there.
  ask = () =>
    this.studio.attempt(async () => {
      const { studio, words } = this
      if (!words.trim()) return
      this.must()
      this.words = ''
      studio.mark([])
      try {
        await this.give({ ...(await this.asked()), words: words.trim() })
      } catch (error) {
        this.words ||= words
        throw error
      }
      studio.draw()
    })

  // again has a result drawn anew, as somebody said: for the place it was drawn for, in the same way.
  async again(take, words) {
    const { studio } = this
    const folder = take.folder ?? studio.home
    await studio.library.learn(folder)
    const { like, size, after } = studio.asks.list.find((ask) => ask.id === take.request) ?? { like: !!studio.library.set(folder), size: null }
    await this.give({ words, many: 1, folder, like, size, ...(after && { after }), of: { id: take.id, title: take.title } })
  }

  // ---- the page

  left() {
    const { studio, where, words } = this
    const { running, locked } = studio
    const draw = () => studio.draw()
    return html`<section class="fd-section">
        <h3>What to draw</h3>
        <div class="rows-of">
          <textarea class="source" rows="4" maxlength="2000" aria-label="What to draw" placeholder=${EXAMPLES[1]} .value=${live(words)} @input=${({ target }) => ((this.words = target.value), draw())} @keydown=${(event) => this.key(event, this.ask)}></textarea>
          <label class="dial"><span>Ideas</span><fd-segmented label="How many ideas" .options=${IDEAS} .value=${live(studio.many)} @change=${({ detail }) => ((studio.many = detail.value), draw())}></fd-segmented></label>
          <button type="button" class="fd-key" data-variant="primary" data-keys="Enter" data-tip=${running ? 'It is still answering' : 'Have it drawn'} ?disabled=${locked || running || !words.trim()} @click=${this.ask}><fd-icon name="sparkles" size="14"></fd-icon>Draw</button>
        </div>
      </section>
      ${where.view(draw, { own: 'As it sees best', to: 'Drawn at', tight: false })}
      <section class="fd-section">
        <h3>Drawn by</h3>
        <p class="fd-caption">The Illustrator, in the chat beside this page. You pick its model there, and see it at work.</p>
        <p class="fd-caption"><button type="button" class="more" @click=${() => studio.attempt(() => studio.bridge.chat.open({ chat: CHAT }))}>Open the chat</button></p>
      </section>`
  }

  // key has Enter do what the field's key does; with Shift it begins a line.
  key(event, run) {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return
    event.preventDefault()
    run()
  }

  middle() {
    const { studio, items } = this
    const { ground, asks } = studio
    if (!items.length) {
      return html`<div class="first">
        <fd-icon name="sparkles" size="28"></fd-icon>
        <h1>Say what to draw</h1>
        <p>Your AI draws several ideas of it, and they wait here side by side. Keep the one you like, or say what should be different.</p>
        <div class="tries">${EXAMPLES.map((words) => html`<button type="button" ?disabled=${studio.locked} @click=${() => ((this.words = words), this.say())}>${words}</button>`)}</div>
      </div>`
    }
    const n = items.filter((item) => item.take).length
    return html`<header class="bar">
        <div class="what"><h1>Ideas</h1><small>${n}${asks.list.length > 1 ? ` · ${asks.list.length} requests` : ''}</small></div>
        <button type="button" class="fd-tool" aria-pressed=${ground === 'dark'} aria-label="On a dark ground" data-tip=${ground === 'dark' ? 'On light' : 'On dark'} data-keys="D" @click=${() => studio.turn()}><fd-icon name=${ground === 'dark' ? 'moon' : 'sun'} size="16"></fd-icon></button>
        <fd-slider class="size" label="How large they show" min=${SIZES.least} max=${SIZES.most} step="4" .value=${live(studio.size)} @input=${({ detail }) => detail && this.scale(detail.value)}></fd-slider>
      </header>
      ${this.wall.view({ label: 'Ideas', ground, checker: studio.checker })}`
  }

  drawn() {
    const { sent, studio } = this
    // What was drawn again takes the place of the one before it, unless the person went on to another.
    const came = sent?.of && studio.takes.list.find((take) => take.request === sent.id)
    if (came) {
      if (studio.marked.size === 1 && studio.marked.has(sent.of)) studio.mark([came.id])
      sent.of = null
    }
    this.wall.lay()
  }

  scale(size) {
    this.wall.hold(() => (this.studio.size = size))
    this.studio.draw()
  }

  look(item) {
    const { on } = this
    if (item.kind === 'take') return on.look(item)
    const waits = item.kind === 'waits'
    return { ground: html`<i class=${waits ? 'waits' : 'none'}>${waits ? nothing : html`<fd-icon name="x" size="16"></fd-icon>`}</i>`, name: item.name, label: waits ? 'Being drawn' : 'Not drawn' }
  }

  // over is the line over the results of a request.
  over(group, n) {
    const { studio } = this
    const { asks, running, locked } = studio
    if (group === ASIDE) return html`<div><b>From the chat</b><small>${n}</small></div>`
    const ask = asks.list.find((one) => one.id === group)
    const waits = this.waits(ask)
    const drawn = studio.takes.list.filter((take) => take.request === ask.id).length
    const from = ask.after && (ask.after.path?.split('/').at(-1) ?? ask.after.name)
    const go = (title, icon, run) => html`<button type="button" class="more" ?disabled=${locked || running || !!this.waits(asks.list[0])} @click=${() => studio.attempt(run)}><fd-icon name=${icon} size="12"></fd-icon>${title}</button>`
    return html`<div title=${ask.words}>
      <b>${ask.of ? `${ask.of.title}: ${ask.words}` : ask.words}</b>
      ${waits
        ? html`<small><fd-lamp state="amber" decorative></fd-lamp> being drawn</small>`
        : drawn
          ? html`<small>${from ? `after ${from}, ` : ''}${ask.folder || 'the project’s own folder'}</small>${ask.of ? nothing : go('More ideas', 'plus', () => this.send(ask, { more: Math.max(2, ask.many) }))}`
          : html`<small>nothing came of it, the chat says why</small>${go('Ask again', 'rotate-cw', () => this.send(ask))}`}
    </div>`
  }

  right() {
    const { studio, on } = this
    const mine = studio.takes.list.filter((take) => studio.marked.has(take.id))
    if (mine.length === 1) return on.take(mine[0])
    if (mine.length) return on.takes(mine)
    return this.items.length ? html`<div class="fd-pane-head"><h2>Ideas</h2></div><div class="fd-scroll"><p class="fd-caption about">Press one to see it as it will be used, and to put it into the project. Say what should be different, and it is drawn again.</p></div>` : null
  }

  // press is a key: whether it did something.
  press(keys) {
    const { studio } = this
    const { away } = this.on
    const run = {
      '/': () => this.say(),
      Escape: () => studio.mark([]),
      'Ctrl A': () => this.wall.all(),
      Delete: away,
      Backspace: away,
    }[keys]
    run?.()
    return !!run
  }
}

// talk.js: a presentation on the page (map/talks.js): its scenes stand in the pane on the right, one at a time, while the
// map shows what each is about, with notes pinned to its parts. A question is answered there. One may look around on the
// map meanwhile and come back; whoever presented reads the answers with a tool, or is told of them in the chat.
import { answerWords, openIn, paperOf, questionsOf, TALKS, talksIn, withTalk } from '../map/talks.js'
import { html, live, nothing } from '../~kit/html.js'
import { ago, plural } from './words.js'

export class Talks {
  // go has the page show what a scene is about (view/arrive.js); the page sets it once it can.
  constructor(studio, { go = async () => {} } = {}) {
    Object.assign(this, { studio, go })
    this.clear()
  }
  clear() {
    // typed: answers that are not given yet, by the scene; seen: what was picked when the scene came
    Object.assign(this, { list: [], talk: null, at: 0, typed: new Map(), seen: null, moving: null, pin: null, before: null })
  }
  get on() {
    return !!this.talk
  }
  get scene() {
    return this.talk?.scenes[this.at] ?? null
  }
  get pins() {
    return this.on && !this.strayed && !this.moving ? (this.scene.pins ?? []) : []
  }
  // strayed says that the person looks at something else on the map: then the pane tells of that.
  get strayed() {
    return this.on && !this.moving && this.seen !== null && this.seen !== pickedIn(this.studio) && pickedIn(this.studio) !== '[]'
  }
  get store() {
    return this.studio.forge.for(this.studio.project).store
  }

  // read takes in what is kept, also when an answer or another presentation came since.
  async read() {
    const { project } = this.studio
    if (!project || project.missing) return
    const { value } = await this.store.get(TALKS)
    if (project !== this.studio.project) return
    this.list = talksIn(value)
    if (this.talk) this.talk = this.list.find(({ id }) => id === this.talk.id) ?? this.talk
    this.studio.draw()
  }

  async open(id, at = null) {
    await this.read()
    const talk = this.list.find((one) => one.id === id)
    if (!talk) throw new Error('This presentation is no longer kept here')
    const { view } = this.studio
    this.before ??= { lens: view.lens, layers: view.layers, solid: view.solid }
    Object.assign(this, { talk, typed: new Map() })
    return this.to(at ?? 0)
  }
  // to shows a scene. One that names no comparison is of the map as it is.
  async to(i) {
    const { studio, talk } = this
    if (!talk) return
    this.at = Math.min(talk.scenes.length - 1, Math.max(0, i))
    this.pin = null
    const mine = (this.moving = {})
    studio.draw()
    try {
      const { where = {} } = this.scene
      if (studio.film.on && !where.past) studio.film.leave()
      if (studio.compare && !where.compare && !where.run && !where.branch) studio.leaveCompare()
      studio.letGo()
      const { lens = '', layers = false, solid = this.before.solid } = where
      if (studio.view.lens !== lens || studio.view.layers !== layers || studio.view.solid !== solid) studio.set({ lens, layers, solid })
      await this.go({ ...where, ...(talk.system && { system: true }) })
      if (!where.parts?.length && !where.road && !where.compare && !where.run && !where.flow && !where.way && !where.file && !where.found && !where.reach) this.scene?.pins?.length ? studio.map.fit(this.placed()) : studio.whole()
    } finally {
      if (this.moving === mine) {
        this.moving = null
        this.seen = pickedIn(studio)
        studio.draw()
      }
    }
  }
  // placed are the parts that notes are pinned to, as far as they are there.
  placed() {
    const { atlas } = this.studio
    const all = (this.scene.pins ?? []).map(({ at }) => atlas.at(at)).filter(Boolean)
    return all.length ? all : ['']
  }
  step(by) {
    return this.to(this.at + by)
  }
  leave() {
    const { studio, before } = this
    Object.assign(this, { talk: null, seen: null, before: null, moving: null, pin: null })
    if (studio.film.on) studio.film.leave()
    if (studio.compare) studio.leaveCompare()
    studio.letGo()
    if (before) studio.set(before)
    studio.draw()
  }

  // ---- answers

  // keep changes the presentation in the store as it is by then.
  async keep(change) {
    const { id } = this.talk
    const value = await this.store.update(TALKS, (all) => {
      const talk = talksIn(all).find((one) => one.id === id)
      return talk ? { list: talksIn(all).map((one) => (one.id === id ? change(one) : one)) } : withTalk(all, change(this.talk))
    })
    this.list = talksIn(value)
    if (this.talk?.id === id) this.talk = this.list.find((one) => one.id === id)
    this.studio.draw()
  }
  async answer() {
    const { at } = this
    const { chosen = [], text = '' } = this.typed.get(at) ?? this.talk.answers[at] ?? {}
    await this.keep((talk) => ({ ...talk, answers: { ...talk.answers, [at]: { chosen, text: text.trim(), when: Date.now() } } }))
    this.typed.delete(at)
    if (this.on && this.at === at && at < this.talk.scenes.length - 1) await this.to(at + 1)
  }
  // done says that one has seen it all, whatever was not answered.
  async done() {
    await this.keep((talk) => ({ ...talk, done: true }))
  }
  // tell gives the answers to the Architect, in the words of the person.
  tell() {
    const { title } = this.talk
    const lines = questionsOf(this.talk).filter(({ answer }) => answer).map(({ scene, answer }) => `- ${scene.ask.question} ${answerWords(answer)}`)
    return this.studio.talk(`About your presentation “${title}”:\n${lines.join('\n') || 'I have seen it, and have nothing to add.'}`)
  }

  // ---- what shows

  // rows are those that are kept, for the list of the flows.
  rows() {
    const { list, studio } = this
    if (!list.length) return nothing
    return html`<h3>Presented</h3><ul class="rows">${list.map((one) => {
      const open = openIn(one)
      return html`<li><button type="button" class="row" @click=${() => studio.attempt(() => this.open(one.id))}><span class="top"><fd-icon name="presentation" size="14"></fd-icon><b title=${one.title}>${one.title}</b><small>${plural(one.scenes.length, 'scene')}</small></span><span class="said" ?data-bad=${open > 0}>${one.by}${one.when ? `, ${ago(one.when / 1000)}` : ''}${open ? `, ${plural(open, 'question')} open` : ''}</span></button></li>`
    })}</ul>`
  }

  // bar leads back to the scene while one looks at something else.
  bar() {
    const { talk, at, studio } = this
    return html`<button type="button" class="back-to" @click=${() => studio.attempt(() => this.to(at))}><fd-icon name="presentation" size="14"></fd-icon><span>Back to ${talk.title}</span><small>${at + 1} of ${talk.scenes.length}</small></button>`
  }

  pane() {
    const { talk, at, scene, studio } = this
    const last = at === talk.scenes.length - 1
    return html`<section class="talk" aria-label="The presentation">
      <header><fd-icon name="presentation" size="16"></fd-icon><p><b>${talk.title}</b><small>${talk.by}${talk.when ? `, ${ago(talk.when / 1000)}` : ''}</small></p>
        <button type="button" class="fd-tool" aria-label="More about this presentation" aria-haspopup="menu" @click=${(event) => this.more(event.currentTarget)}><fd-icon name="ellipsis" size="15"></fd-icon></button>
        <button type="button" class="fd-tool" aria-label="Leave the presentation" data-tip="Leave it" @click=${() => this.leave()}><fd-icon name="x" size="15"></fd-icon></button></header>
      <div class="fd-scroll body" tabindex="0" aria-live="polite">
        ${at === 0 && talk.about ? html`<p class="lead-in">${talk.about}</p>` : nothing}
        ${scene.title ? html`<h2>${scene.title}</h2>` : nothing}
        ${scene.text ? html`<fd-markdown .text=${scene.text}></fd-markdown>` : nothing}
        ${scene.pins?.length ? html`<ol class="pinned">${scene.pins.map((pin, i) => this.note(pin, i))}</ol>` : nothing}
        ${scene.where?.compare?.plan && studio.compare ? html`<p class="fd-caption">${studio.compare.headline}. Green is to come, red is to go; the changes on the left say what it goes against.</p>` : nothing}
        ${scene.ask ? this.question(scene.ask) : nothing}
        ${last && (talk.done || !scene.ask) ? this.end() : nothing}
      </div>
      <footer>
        <button type="button" class="fd-key" data-size="small" ?disabled=${at === 0} @click=${() => studio.attempt(() => this.step(-1))}><fd-icon name="chevron-left" size="14"></fd-icon>Back</button>
        <ol aria-label="The scenes">${talk.scenes.map((one, i) => html`<li><button type="button" aria-label=${`Scene ${i + 1}${one.title ? `: ${one.title}` : ''}${one.ask ? (talk.answers[i] ? ', answered' : ', a question') : ''}`} aria-current=${i === at ? 'step' : nothing} ?data-ask=${!!one.ask && !talk.answers[i]} title=${one.title ?? nothing} @click=${() => studio.attempt(() => this.to(i))}></button></li>`)}</ol>
        ${last
          ? html`<button type="button" class="fd-key" data-size="small" ?disabled=${talk.done} @click=${() => studio.attempt(() => this.done())}><fd-icon name="check" size="14"></fd-icon>Done</button>`
          : html`<button type="button" class="fd-key" data-size="small" data-variant=${scene.ask && !talk.answers[at] ? nothing : 'primary'} @click=${() => studio.attempt(() => this.step(1))}>Next<fd-icon name="chevron-right" size="14"></fd-icon></button>`}
      </footer>
    </section>`
  }

  note({ at, text }, i) {
    const { studio } = this
    const id = studio.atlas.at(at)
    return html`<li ?data-on=${this.pin === i}><button type="button" ?disabled=${id === null} @click=${() => { this.pin = this.pin === i ? null : i; if (id !== null) studio.map.reveal([id]); studio.draw() }} @pointerenter=${() => studio.point(id)} @pointerleave=${() => studio.point(null)}><i>${i + 1}</i><span>${text}${id === null ? html`<small>${at} is not on this map</small>` : nothing}</span></button></li>`
  }

  question({ question, options = [], several }) {
    const { at, talk, studio, typed } = this
    const given = talk.answers[at]
    const now = typed.get(at) ?? given ?? { chosen: [], text: '' }
    const set = (more) => {
      typed.set(at, { chosen: now.chosen, text: now.text, ...more })
      studio.draw()
    }
    const choose = (title, on) => set({ chosen: several ? (on ? [...now.chosen, title] : now.chosen.filter((one) => one !== title)) : [title] })
    const off = studio.readOnly && studio.mute
    return html`<form class="ask" @submit=${(event) => { event.preventDefault(); studio.attempt(() => this.answer()) }}>
      <fieldset ?disabled=${off}><legend>${question}</legend>
        ${options.map(({ title, about }) => html`<label><input type=${several ? 'checkbox' : 'radio'} name="option" .checked=${live(now.chosen.includes(title))} @change=${(event) => choose(title, event.target.checked)} /><span><b>${title}</b>${about ? html`<small>${about}</small>` : nothing}</span></label>`)}
        <textarea class="fd-input" rows="2" aria-label="In your own words" placeholder=${options.length ? 'Anything to add' : 'Your answer'} .value=${live(now.text)} @input=${(event) => typed.set(at, { chosen: now.chosen, ...typed.get(at), text: event.target.value })} @change=${(event) => set({ text: event.target.value })}></textarea>
      </fieldset>
      <div class="keys"><button type="submit" class="fd-key" data-size="small" data-variant=${given && !typed.has(at) ? nothing : 'primary'} ?disabled=${off}>${given ? (typed.has(at) ? 'Change the answer' : 'Answered') : 'Answer'}</button></div>
    </form>`
  }

  // end says who hears of the answers, and how.
  end() {
    const { talk, studio } = this
    const asked = questionsOf(talk)
    const open = asked.filter(({ answer }) => !answer).length
    const words = !asked.length ? '' : open ? `${plural(open, 'question')} ${open === 1 ? 'has' : 'have'} no answer yet.` : 'Every question has its answer.'
    return html`<div class="end"><p class="fd-caption">${words} ${asked.length ? `${talk.by} reads your answers here.` : ''}</p>
      ${studio.mute ? nothing : html`<div class="keys"><button type="button" class="fd-key" data-size="small" @click=${() => this.tell()}><fd-icon name="sparkles" size="14"></fd-icon>Go on with the Architect</button></div>`}</div>`
  }

  more(at) {
    const { studio, talk } = this
    studio.forge.menu(at, [
      { title: 'Copy it as text, with the answers', icon: 'copy', run: () => studio.copy(paperOf(talk)) },
      { title: 'Save it as Markdown', icon: 'download', run: () => studio.attempt(() => studio.save('talk')) },
      { title: 'Keep it in the project', icon: 'folder-plus', disabled: studio.mute, run: () => studio.attempt(() => this.file()) },
      null,
      { title: 'Forget it', icon: 'trash', danger: true, run: () => studio.attempt(() => this.forget()) },
    ])
  }
  // file writes it beside the map file, as a paper for all who work here.
  async file() {
    const { talk, studio } = this
    const path = `${paperName(talk)}.md`
    await studio.forge.for(studio.project).files.write({ folder: 'docs/architecture', path, text: paperOf(talk) })
    studio.note(`Kept as docs/architecture/${path}`)
  }
  async forget() {
    const { id } = this.talk
    this.leave()
    await this.store.update(TALKS, (all) => ({ list: talksIn(all).filter((one) => one.id !== id) }))
    await this.read()
  }
}

export const paperName = ({ title, when }) => `${when ? `${new Date(when).toISOString().slice(0, 10)}-` : ''}${title.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60) || 'presentation'}`
const pickedIn = ({ picked, road, change, finding, step }) => (picked.length || road || change || finding || step ? JSON.stringify([picked, road, change, finding, step?.flow]) : '[]')

// ---- the notes on the map

// Pins draws them over the map: a number at each part, with its words while the pointer is on it or it was pressed.
export class Pins {
  constructor(studio, el) {
    Object.assign(this, { studio, el })
  }
  // draw puts them where their parts are now: it is asked for with every move of the map.
  draw(render) {
    const { studio } = this
    const { talks, atlas, map } = studio
    const pins = atlas && studio.scene ? talks.pins : []
    if (!pins.length && this.el.hidden) return
    this.el.hidden = !pins.length
    const { width, height } = map.size
    const placed = pins.flatMap(({ at, text }, i) => {
      const id = standsAt(studio, atlas.at(at))
      if (!id) return []
      const box = map.box(id)
      const [x, y] = map.camera.flat ? [box.x + box.width - 6, box.y + 6] : middleOf(map, id)
      return x < -20 || y < -20 || x > width + 20 || y > height + 20 ? [] : [{ x, y, text, i, id }]
    })
    // Two at one part stand beside each other.
    const taken = new Map()
    for (const one of placed) {
      const n = taken.get(one.id) ?? 0
      taken.set(one.id, n + 1)
      one.x -= n * 24
    }
    render(html`${placed.map(({ x, y, text, i }) => html`<button type="button" class="pin" ?data-on=${talks.pin === i} ?data-left=${x > width - 260} style=${`transform: translate(${Math.round(x)}px, ${Math.round(y)}px)`} aria-label=${`Note ${i + 1}: ${text}`} @click=${() => { talks.pin = talks.pin === i ? null : i; studio.draw() }}><i>${i + 1}</i><span>${text}</span></button>`)}`, this.el)
  }
}
// standsAt is where on the map something shows: itself, or the outermost folder around it that is not open.
function standsAt({ map, scene }, id) {
  if (!id || !scene.atlas.get(id)) return null
  const chain = scene.atlas.chain(id)
  return chain.slice(0, -1).find((one) => one !== '' && !map.isOpen(one)) ?? id
}
function middleOf(map, id) {
  const at = map.scene.at(id)
  return map.put(at.x + at.width / 2, at.y + at.height / 2, map.reach(id)[1])
}

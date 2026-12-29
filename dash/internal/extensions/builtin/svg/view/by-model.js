// by-model.js: a picture drawn again by the small model on this computer (model.js): it looks at the picture once and then
// writes the drawing, which shows as it grows. What it drew is kept among the results by itself.
import { html, live, nothing } from '../~kit/html.js'
import { OLD } from '../model/notes.js'
import { half } from '../model/text.js'
import { addressOfCopy } from './pixels.js'
import { YOU } from './studio.js'
import { bytes, lasting, many } from './words.js'

const PEN = '#2f7de1' // the line that it is at
const LONG = 3000 // tokens: a picture that takes more is a very full one
// Why it ended before it was done.
const ENDED = {
  stopped: 'You stopped it here: this is as far as it was.',
  gone: 'Its window went away while it drew: this is as far as it was.',
  failed: 'It broke off here: this is as far as it was.',
  late: 'The AI had no more time: this is as far as it was.',
  loops: 'It went round in circles and was stopped. Try it with more or less freedom.',
}

export class ByModel {
  constructor(page) {
    this.page = page
    this.freedom = 0 // 0 to 0.8
    this.swaps = new Map()
    this.clear()
  }

  clear() {
    this.result = null
    this.swaps.clear()
    this.id = null // of what this page had drawn last, while it is at that
    this.wrong = null
  }

  begin(take) {
    if (take?.engine === 'model') this.show(take)
  }

  show(take) {
    this.result = { ...take, take: take.id }
    this.freedom = take.settings?.freedom ?? 0
    this.swaps.clear()
    this.page.finish()
  }

  // can says whether it can draw the picture now.
  get can() {
    const { model, locked } = this.page.studio
    return model.ready && !locked && !this.id
  }

  // now is what the model is at for this page; other is what it is at for somebody else: an AI, or another window.
  get now() {
    const { now } = this.page.studio.model
    return this.id && now?.id === this.id ? now : null
  }
  get other() {
    return this.now ? null : this.page.studio.model.now
  }

  stop = () => this.page.studio.attempt(() => this.page.studio.model.stop(this.id))

  // rest is what the model can go on with: the drawing that shows, where it is not done, for a day.
  get rest() {
    const { result } = this
    return result?.rest && Date.now() - result.when < OLD ? result.rest : null
  }

  // live is the drawing as far as it is written.
  get live() {
    const { now, page } = this
    return now?.text ? half(now.text, page.picture, PEN) : null
  }

  draw = () =>
    this.work(Math.random().toString(36).slice(2), async (id) => {
      const { page, freedom } = this
      const { studio, picture, name, where } = page
      const take = { title: name || 'drawing', by: YOU, from: picture.path ?? picture.name, folder: where.folder, ...(picture.path ? {} : { picture: await addressOfCopy(picture) }) }
      return studio.model.draw({ id, picture: picture.blob, take, freedom })
    })

  goOn = () => this.work(this.rest, (id) => this.page.studio.model.goOn({ id, freedom: this.freedom }))

  // work shows what comes of a drawing: also what there was of it when it broke off.
  work = (id, draws) =>
    this.page.studio.attempt(async () => {
      const { page } = this
      const { studio, picture } = page
      studio.must()
      Object.assign(this, { id, wrong: null })
      studio.draw()
      const mine = () => this.id === id && picture === page.picture
      try {
        const made = await draws(id)
        if (made && mine()) this.show(made)
        else if (made) studio.say(`${made.title} is drawn`, 'It waits under Results.')
      } catch (error) {
        const there = (await studio.takes?.load())?.find((take) => take.rest === id)
        if (!mine()) throw error
        if (there) this.show(there)
        this.wrong = error.message
      } finally {
        if (this.id === id) this.id = null
        studio.draw()
      }
    })

  // ---- what one tells it

  left() {
    const { page, id, other, freedom } = this
    const { studio, picture } = page
    const { model } = studio
    const before = studio.takes.list.filter((take) => take.engine === 'model' && take.from === (picture.path ?? picture.name))
    return html`<section class="fd-section">
        <h3>The small model</h3>
        <p class="fd-caption">It looks at the picture and draws what it sees: whole shapes, in layers. The tracer follows edges.</p>
        ${model.ready
          ? html`<div class="rows-of">
              <div class="dial" data-tip="None keeps to the picture: for logos, charts and icons. Photos may need some, or it goes round in circles."><span aria-hidden="true">Freedom</span><fd-slider label="Freedom: how far it may go from the likeliest line" min="0" max="80" step="10" .value=${live(freedom * 100)} @input=${({ detail }) => ((this.freedom = detail.value / 100), studio.draw())}></fd-slider></div>
              ${id
                ? html`<button type="button" class="fd-key" @click=${this.stop}><fd-icon name="circle-stop" size="14"></fd-icon>Stop</button>`
                : html`<button type="button" class="fd-key" data-variant="primary" data-keys="Enter" ?disabled=${!this.can} @click=${this.draw}><fd-icon name="cpu" size="14"></fd-icon>${before.length ? 'Draw it again' : 'Draw it'}</button>`}
            </div>
            <p class="fd-caption">${other ? `It is at ${other.name} now. This one comes after that.` : `It runs on this computer’s ${model.card || 'graphics card'}. Nothing is sent anywhere.`}</p>`
          : model.getting()}
        ${model.about()}
      </section>
      ${before.length
        ? html`<section class="fd-section"><h3>What it drew of this</h3>
            <div class="tries-of">${before.slice(0, 12).map((take) => html`<button type="button" class="ground" data-ground=${studio.ground} aria-current=${this.result?.take === take.id} data-tip=${`Freedom ${Math.round((take.settings?.freedom ?? 0) * 100)}, ${bytes(take.text.length)}`} aria-label=${`Drawn with freedom ${Math.round((take.settings?.freedom ?? 0) * 100)}`} @click=${() => this.show(take)}><svg-look .what=${{ text: take.text, scheme: studio.ground }}></svg-look></button>`)}</div></section>`
        : nothing}`
  }

  strip() {
    const { now, wrong, result, id } = this
    const say = (words, share) => html`<div class="strip" role="status"><fd-progress value=${share ?? nothing} label="How far it is"></fd-progress><span>${words}</span><button type="button" class="fd-key" data-size="small" @click=${this.stop}>Stop</button></div>`
    if (now?.stage === 'reads') return say(now.share < 1 ? 'Reading the model' : 'Making the model ready', now.share < 1 ? now.share : undefined)
    if (now?.stage === 'looks') return say('Looking at the picture')
    if (now) {
      const at = `${many(now.tokens)} tokens${now.speed ? `, ${many(now.speed)} a second` : ''}`
      return say(now.tokens < LONG ? at : html`${at}<small>It draws all that is in the picture, which takes minutes. Stop keeps what is there. The tracer is quicker.</small>`)
    }
    if (id) return html`<div class="strip" role="status"><fd-progress label="It waits"></fd-progress><span>Waits its turn</span></div>`
    const on = this.rest ? html`<button type="button" class="fd-key" data-size="small" data-tip="The model goes on from here" ?disabled=${!this.can} @click=${this.goOn}>Go on</button>` : nothing
    if (wrong) {
      const [words, ...cause] = wrong.split('\n')
      return html`<div class="strip" role="alert"><fd-lamp state="red" decorative></fd-lamp><span>${words}${cause.length ? html`<small>${cause.join(' ')}</small>` : nothing}</span>${on}</div>`
    }
    return ENDED[result?.why] ? html`<div class="strip" role="status"><fd-lamp state="hollow-amber" decorative></fd-lamp><span>${ENDED[result.why]}</span>${on}</div>` : nothing
  }

  facts() {
    const { tokens, seconds, settings } = this.result
    return html`<dt>Drawn in</dt><dd>${lasting(seconds)}<small>${many(tokens)} tokens</small></dd><dt>Freedom</dt><dd>${Math.round((settings?.freedom ?? 0) * 100)}</dd>`
  }
}

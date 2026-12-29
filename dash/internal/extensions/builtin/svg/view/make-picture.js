// make-picture.js: a picture drawn again as an SVG: by the tracer, at once, by the small model on this computer, or by the
// person's AI. The picture and the drawing lie over each other, and what is made of it goes to one of the project's folders.
import { html, live, nothing, repeat, typing } from '../~kit/html.js'
import { colorsOf, recolor } from '../doc/colors.js'
import { Draft, Drawing } from '../doc/drawing.js'
import { betterOn } from '../doc/inks.js'
import { isShape, viewOf } from '../doc/measure.js'
import { ByAi } from './by-ai.js'
import { ByModel } from './by-model.js'
import { ByTracer } from './by-tracer.js'
import { colorList } from './colors.js'
import { Compared } from './compared.js'
import { isPicture } from './bring.js'
import { add } from './files.js'
import { both } from './looks.js'
import { addressOfCopy, forget, read } from './pixels.js'
import { Where } from './where.js'
import { YOU } from './studio.js'
import { bytes, sizeWords } from './words.js'

const DRAWERS = [
  { value: 'tracer', title: 'Tracer' },
  { value: 'model', title: 'Small model' },
  { value: 'ai', title: 'Your AI' },
]
const MODES = [
  { value: 'before', title: 'Picture' },
  { value: 'wipe', title: 'Both' },
  { value: 'after', title: 'Drawing' },
  { value: 'lines', title: 'Outlines' },
]
const stem = (name) => name.replace(/\.\w+$/, '')

export class FromPicture {
  // on: {give(request)}: has the page that makes drawings from words give the person's AI a request
  constructor(studio, on = {}) {
    this.studio = studio
    this.where = new Where(studio)
    this.compared = new Compared(studio, MODES, 'wipe')
    this.picture = null
    this.asked = 0 // how often there was to be another picture
    this.drawers = { tracer: new ByTracer(this), model: new ByModel(this), ai: new ByAi(this, on.give) }
    this.clear()
  }

  clear() {
    if (this.picture) forget(this.picture)
    this.picture = null
    this.name = ''
    this.seen = null // what was made of it, with the colours a person gave it, over the picture
    this.fitted = null // the same as it goes into the project: {seen, as, text}
    this.compared.under.take(null)
    for (const drawer of Object.values(this.drawers)) drawer.clear()
  }

  // leave forgets a project, when the page is for another.
  leave() {
    this.clear()
    this.where.leave()
  }

  // drawer is the one of the three that draws the picture.
  get drawer() {
    return this.drawers[this.studio.by]
  }
  get result() {
    return this.drawer.result
  }
  // text is the drawing as it goes into the project, or null.
  get text() {
    const { seen, where, fitted } = this
    if (!seen) return null
    const { as } = where
    if (fitted?.seen !== seen || fitted.as !== as) this.fitted = { seen, as, text: where.fit(seen) }
    return this.fitted.text
  }

  // begin takes a picture: a File, one of the project's, or that of a result, which is take, to go on from.
  async begin(from, take = null) {
    const { studio, drawers } = this
    if (!from) return
    const mine = ++this.asked
    const picture = await read(from.take ? { name: from.name, address: await studio.takes.picture(from.take) } : from)
    if (mine !== this.asked) return forget(picture) // a large one is read when a person has gone on to another
    this.clear()
    Object.assign(this, { picture, name: take?.title ?? stem(picture.name) })
    if (take && drawers[take.engine]) studio.by = take.engine
    drawers.model.begin(take)
    // It is done at once, and so it is there whoever draws the picture.
    await drawers.tracer.begin(take)
    studio.draw()
  }

  // finish gives the drawing the colours that the person said.
  finish() {
    const { drawer, result, where, studio } = this
    this.seen = null
    if (result) {
      const draft = new Draft(new Drawing(result.text))
      for (const [from, to] of drawer.swaps) {
        const color = colorsOf(draft.drawing).find((one) => one.key === from)
        if (color) draft.do((change) => recolor(change, color, to))
      }
      this.seen = draft.drawing.text
      this.compared.under.take(betterOn(draft.drawing), 'drawn')
      where.apart = result.kind === 'photo'
    }
    studio.draw()
  }

  // ---- what becomes of it

  put = (open) =>
    this.studio.attempt(async () => {
      await this.where.learn()
      const { studio, name, text, where, result } = this
      const [path] = await add(studio, [{ name: name || 'drawing', text }], { folder: where.folder, title: `Draw ${name || 'a picture'} as an SVG`, open })
      if (result.take) await studio.takes.set(result.take, { kept: path })
    })

  keep = () =>
    this.studio.attempt(async () => {
      await this.where.learn()
      const { studio, name, text, picture, result } = this
      studio.must()
      await studio.takes.add({ text, title: name || 'drawing', engine: result.engine, by: YOU, from: picture.path ?? picture.name, settings: result.settings, ...(picture.path ? {} : { picture: await addressOfCopy(picture) }) })
      studio.say('Kept', 'It waits under Results.')
      studio.draw()
    })

  // press is a key: whether it did something.
  press(keys) {
    const { studio, compared, drawer } = this
    if (!this.picture) return false
    const run = { 'Ctrl Enter': () => this.text && !studio.locked && this.put(false), ...(drawer.can && { Enter: drawer.draw }) }[keys]
    if (!run) return compared.press(keys)
    run()
    studio.draw()
    return true
  }

  // ---- the page

  left() {
    const { picture, studio, drawer } = this
    if (!picture) return html`<p class="fd-caption about" data-first>A logo, an icon, a sketch or pixel art becomes shapes that stay sharp at any size. The tracer does it at once, the small model draws it anew in layers, and your AI draws ideas after it.</p>`
    return html`<div class="from">
        <span class="ground" data-checker data-ground="light"><img src=${picture.address} alt="" /></span>
        <div><b title=${picture.path ?? picture.name}>${picture.name}</b><small>${sizeWords(picture)}, ${bytes(picture.size)}</small></div>
        <button type="button" class="fd-tool" aria-label="Take another picture" data-tip="Take another picture" @click=${() => (this.clear(), studio.draw())}><fd-icon name="replace" size="15"></fd-icon></button>
      </div>
      <div class="who"><fd-segmented label="Who draws it" .options=${DRAWERS} .value=${live(studio.by)} @change=${({ detail }) => ((studio.by = detail.value), this.finish())}></fd-segmented></div>
      ${drawer.left()}`
  }

  middle() {
    const { picture, seen, drawer } = this
    if (!picture) return this.pick()
    const { live: grows } = drawer
    const shown = grows ?? seen
    const what = { name: picture.address, before: picture.address, after: shown && { text: shown }, width: picture.width, height: picture.height }
    return this.compared.view(what, { only: shown ? null : 'before', grows: !!grows, over: drawer.strip() })
  }

  // pick asks which picture.
  pick() {
    const { studio } = this
    const { pictures } = studio.library
    const chosen = ({ target }) => {
      const [file] = [...target.files].filter(isPicture)
      target.value = ''
      if (file) studio.attempt(() => this.begin(file))
    }
    return html`<div class="picking"><div>
      <label class="zone">
        <fd-icon name="image-plus" size="26"></fd-icon>
        <h1>Which picture?</h1>
        <p>Let go of one here, or paste it: a PNG, JPEG, WebP, GIF or AVIF.</p>
        <input type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/avif,image/bmp" @change=${chosen} />
        <span class="fd-key" data-variant="primary">Choose a file</span>
      </label>
      ${pictures.length
        ? html`<h2>In the project</h2>
            <div class="thumbs">${repeat(pictures.slice(0, 60), (one) => one.path, (one) => html`<button type="button" data-tip=${one.path} aria-label=${one.path} @click=${() => studio.attempt(() => this.begin(one))}><span class="ground" data-checker data-ground="light"><img src=${`${one.href}?v=${one.modified}`} alt="" loading="lazy" /></span><small>${one.path.split('/').at(-1)}</small></button>`)}</div>
            ${pictures.length > 60 ? html`<button type="button" class="more" @click=${() => ((studio.shelf = { kind: 'pictures' }), studio.go('gallery'))}>All ${pictures.length}</button>` : nothing}`
        : nothing}
    </div></div>`
  }

  // ---- what came of it

  // right is null where nothing can come of it on this page.
  right() {
    const { studio, picture, text, result, name, where, seen, drawer } = this
    if (!picture || studio.by === 'ai') return null
    const head = html`<div class="fd-pane-head"><input class="title" aria-label="Its name" ?readonly=${studio.locked} .value=${typing(name, picture)} @change=${({ target }) => ((this.name = target.value.trim() || stem(picture.name)), studio.draw())} /></div>`
    if (!text) return html`${head}<div class="fd-scroll"><p class="fd-caption about">${drawer.wrong ? 'There is no drawing of it yet.' : 'What is made of it shows here.'}</p></div>`
    const drawing = new Drawing(text)
    const shapes = [...drawing.elements.values()].filter(isShape).length
    const colors = colorsOf(new Drawing(seen))
    const size = new Blob([text]).size
    const write = (color, to, moving) => {
      const [from] = [...drawer.swaps].find(([, now]) => now.toLowerCase() === color.key) ?? [color.key]
      if (!moving) drawer.swaps.set(from, to)
      this.finish()
    }
    return html`${head}
      <div class="fd-scroll">
        ${both((scheme) => ({ text, scheme }))}
        <div class="keys">
          <button type="button" class="fd-key" data-variant="primary" data-tip=${`Put it into ${where.folder || 'the project’s own folder'}`} data-keys="Ctrl Enter" ?disabled=${studio.locked} @click=${() => this.put(false)}><fd-icon name="folder-input" size="14"></fd-icon>Add to project</button>
          <button type="button" class="fd-key" data-tip="Put it into the project and open it" ?disabled=${studio.locked} @click=${() => this.put(true)}><fd-icon name="square-pen" size="14"></fd-icon>Edit it</button>
        </div>
        ${where.view(() => this.finish(), seen ? { own: `As the picture is, ${sizeWords(viewOf(new Drawing(seen)))}` } : {})}
        <section class="fd-section"><dl class="facts">
          <dt>File</dt><dd>${bytes(size)}<small>the picture: ${bytes(picture.size)}</small></dd>
          <dt>Shapes</dt><dd>${shapes}</dd>
          ${drawer.facts()}
        </dl></section>
        ${colors.length
          ? html`<section class="fd-section"><h3>${colors.length === 1 ? 'Colour' : 'Colours'}<span class="fd-spacer"></span>${drawer.swaps.size ? html`<button type="button" class="more" @click=${() => (drawer.swaps.clear(), this.finish())}>As drawn</button>` : nothing}</h3>
              ${colorList(colors.map((color) => ({ ...color, note: `${color.count}×` })), { readOnly: studio.locked, write, most: this.all ? 200 : 8, more: () => ((this.all = true), studio.draw()) })}</section>`
          : nothing}
        <div class="keys">
          ${result.take ? nothing : html`<button type="button" class="fd-key" data-size="small" ?disabled=${studio.locked} @click=${this.keep}><fd-icon name="bookmark" size="13"></fd-icon>Keep for later</button>`}
          <button type="button" class="fd-key" data-size="small" @click=${() => studio.attempt(async () => (await studio.bridge.ui.copy({ text: text.trim() }), studio.say('Copied')))}><fd-icon name="copy" size="13"></fd-icon>Copy the SVG</button>
        </div>
      </div>`
  }
}

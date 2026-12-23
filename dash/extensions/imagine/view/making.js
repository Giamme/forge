// making.js: files made of pictures for the project: as which kind, how wide, how light, and which part. What they come to
// is worked out while one chooses, so that the weight that shows is the weight that is written.
import { html, nothing } from '../~kit/html.js'
import { canvas, canvasOf, fileOf, KINDS } from '../pictures/canvas.js'
import { cropOf, fit, gains, sizeOf } from '../pictures/fit.js'
import { SHAPES, shapeById } from '../pictures/shapes.js'
import { rested } from './soon.js'
import { bytes, many } from './words.js'

const REST = 180 // ms after the last change before the files are made anew
const WHOLE = { value: '', title: 'As it is' }

// able answers the kinds that this browser writes: Safari writes no WebP.
let known = null
const able = () => (known ??= Promise.all(Object.keys(KINDS).map((kind) => fileOf(canvas(1, 1), kind).then(() => kind, () => null))).then((all) => all.filter(Boolean)))

export class Making {
  // items are pictures as the studio has them. changed is called whenever there is something new to show.
  constructor(studio, items, { how = {}, changed }) {
    Object.assign(this, { studio, items, changed })
    this.how = { kind: 'webp', width: null, quality: 0.82, shape: null, at: { x: 0.5, y: 0.5 }, ...how }
    this.kinds = Object.keys(KINDS)
    this.done = new Map() // a picture's key -> {file, width, height, url}, or {wrong}
    this.turn = 0
    this.over = false
    this.busy = true
    this.begin = rested(() => this.work(), REST)
    able().then((kinds) => {
      this.kinds = kinds
      if (!kinds.includes(this.how.kind)) this.how.kind = 'jpg'
      this.work()
    })
  }

  set(fields) {
    Object.assign(this.how, fields)
    this.turn++ // what is being made is of no use any more
    this.busy = true
    this.changed()
    this.begin()
  }

  // work makes the files, one after the other, and stops when something else is wanted.
  async work() {
    const turn = ++this.turn
    this.busy = true
    for (const item of this.items) {
      const one = await this.make(item).catch((error) => ({ wrong: error.message }))
      if (turn !== this.turn || this.over) return one.url && URL.revokeObjectURL(one.url)
      this.forget(item.key)
      this.done.set(item.key, one)
      this.changed()
    }
    this.busy = false
    this.changed()
    return undefined
  }

  async make(item) {
    const { kind, width, quality, shape, at } = this.how
    const whole = await this.whole(item)
    const made = await fit(whole, { shape: shapeById(shape), at, ...(width && { width }), kind, quality, tool: item.drawing?.model ?? null })
    return { ...made, url: URL.createObjectURL(made.file) }
  }

  // whole is a picture as numbers. The one that is at hand is kept: most often it is the same again.
  async whole(item) {
    if (this.kept?.key !== item.key) this.kept = { key: item.key, own: canvasOf({ blob: await (await fetch(item.src)).blob() }) }
    return this.kept.own
  }

  // ended answers what was made once everything is, as it was wanted last.
  async ended() {
    while (this.busy) await new Promise((done) => setTimeout(done, 40))
    for (const { wrong } of this.done.values()) if (wrong) throw new Error(wrong)
    return this.items.map((item) => ({ item, ...this.done.get(item.key) }))
  }

  forget(key) {
    const { url } = this.done.get(key) ?? {}
    if (url) URL.revokeObjectURL(url)
    this.done.delete(key)
  }

  close() {
    this.over = true
    this.kept = null
    for (const key of [...this.done.keys()]) this.forget(key)
  }

  // box is the part of a picture that its file will hold, in the picture's own pixels.
  box(item) {
    const shape = shapeById(this.how.shape)
    return shape ? cropOf(item, shape, this.how.at) : { x: 0, y: 0, width: item.width, height: item.height }
  }

  // fields are what one chooses. part is whether another shape can be cut out of it.
  fields({ part = false } = {}) {
    const { how, kinds, items } = this
    const [first] = items
    const box = this.box(first)
    const widest = Math.max(...items.map((item) => this.box(item).width || 0))
    const { width } = sizeOf(box, { width: how.width ?? undefined })
    return html`<div class="props">
      <span>Kind</span><fd-segmented label="Kind" .options=${kinds.map((value) => ({ value, title: KINDS[value].title }))} .value=${how.kind} @change=${({ detail }) => this.set({ kind: detail.value })}></fd-segmented>
      ${part ? html`<span>Shape</span><fd-select label="Shape" .options=${[WHOLE, ...SHAPES.map(({ id, title }) => ({ value: id, title }))]} .value=${how.shape ?? ''} @change=${({ detail }) => this.set({ shape: detail.value || null, at: { x: 0.5, y: 0.5 }, width: null })}></fd-select>` : nothing}
      <span>${items.length > 1 ? 'At most' : 'Width'}</span><fd-number label="W" min="16" max=${widest || 4096} step="16" unit="px" .value=${items.length > 1 ? (how.width ?? widest) : width} @change=${({ detail }) => this.set({ width: detail.value })}></fd-number>
      ${KINDS[how.kind].lossy ? html`<span>Quality</span><fd-slider label="Quality" min="30" max="100" .value=${Math.round(how.quality * 100)} @input=${({ detail }) => this.set({ quality: detail.value / 100 })}></fd-slider>` : nothing}
    </div>`
  }

  // sum says what it comes to: how heavy the files are, and how heavy the pictures were.
  get sum() {
    const { items, done, busy } = this
    const all = items.map(({ key }) => done.get(key))
    const after = all.reduce((sum, one) => sum + (one?.file?.size ?? 0), 0)
    return { before: items.reduce((sum, { size }) => sum + size, 0), after, there: !busy && all.every((one) => one?.file), wrong: all.find((one) => one?.wrong)?.wrong ?? null }
  }

  // says is that as a line. instead is whether it stands in the place of something.
  says({ instead = false } = {}) {
    const { items, done } = this
    const { before, after, there, wrong } = this.sum
    if (wrong) return html`<p class="wrong"><fd-lamp state="red" label="It failed"></fd-lamp>${wrong}</p>`
    const one = items.length === 1 ? done.get(items[0].key) : null
    const size = one?.file ? `${one.width} × ${one.height}, ` : items.length > 1 ? `${many(items.length, 'picture')}, ` : ''
    return html`<p class="sum" ?data-old=${!there}>${size}<b>${after ? bytes(after) : '…'}</b>${instead && after ? html` in place of ${bytes(before)}${gains(after, before) ? '' : `, so it gains ${after < before ? 'little' : 'nothing'}`}` : nothing}</p>`
  }
}

// bonsai.js: the model on the graphics card. It is read when a picture is first wanted, which takes some seconds, and
// draws one picture at a time. It has two halves: one reads the words, the other paints what the first made of them. Both
// stay where there is room for them. Else they take turns, and the one that paints can go even before the picture is made of
// its numbers (WAYS in about.js). What they need again from step to step, the library keeps by itself.
import { Card, regain } from '../~kit/card.js'
import { Sweep } from '../~kit/memory.js'
import { BLOCK, HALVES, MODEL, mostOf, needs, STEPS, wayOf, whyNot } from './about.js'
import { diffusers } from './diffusers.js'
import { Preview } from './preview.js'

const WORDS = 6 // of so many words it keeps what it read
const GAVE_UP = 'card' // where it notes, in the extension's store, when the card last gave up, and under how much: {at, gb}
const MONTH = 30 * 86_400_000

const PARTS = Object.values(HALVES).flatMap(Object.keys)
const sum = (numbers) => Object.values(numbers).reduce((a, b) => a + b, 0)

export class Bonsai {
  constructor(bridge, { library = diffusers, open = () => Card.open('Imagine', { spare: 0 }), again = regain } = {}) {
    this.id = 'bonsai'
    this.name = 'Bonsai'
    this.bridge = bridge
    this.library = library
    this.open = open
    this.again = again
    this.card = null // the graphics card, while something of the model is on it
    this.halves = {} // what is on it: {words, paints}, each a pipeline of the library
    this.said = new Map() // what it read, by the words: more pictures of the same words need no second reading
    this.gaveUp = null // when the card last gave up
  }

  // missing says why it cannot draw now, or null: the window's fault, or the model is not on this computer yet.
  async missing() {
    const { models } = this.bridge
    const device = await models.device()
    if (!device.gpu) await this.again() // it may have been taken away while the model rested
    const why = whyNot(device)
    if (why) return `Imagine’s own model cannot run here. ${why}`
    const { models: all } = await models.list()
    const { state } = all.find(({ id }) => id === MODEL) ?? {}
    if (state === 'ready') return null
    return state === 'getting' || state === 'waiting' ? 'Imagine’s own model is still on its way to this computer.' : 'Imagine’s own model is not on this computer: the user gets it in Imagine, under Drawn by.'
  }

  // way is how a picture is drawn now. What was too much for the card is not tried again for a month.
  async way(picture) {
    const { models, store } = this.bridge
    this.gaveUp ??= (await store.get({ key: GAVE_UP, scope: 'global' })).value
    const { at, gb } = this.gaveUp ?? {}
    return wayOf(picture, await models.device(), Date.now() - at < MONTH ? gb : undefined)
  }

  // draw makes a picture, {data, width, height, model, turns}, of what is wanted, {words, width, height, seed, steps}. tell
  // is told how far it is: {stage: reads (with a share) | words | draws (with step, 1.5 in the middle of the second, steps
  // and, after each, the picture as it is) | ends}.
  // Where the card gives up it draws once more in a way that needs less, as long as there is one.
  async draw(what, how = {}) {
    for (;;) {
      const way = await this.way(what)
      const skip = () => this.card?.skip()
      how.signal?.addEventListener('abort', skip)
      try {
        const picture = await this.drawn(what, how, way)
        if (way !== 'apart' && needs(way, what) > mostOf(await this.bridge.models.device())) await this.close() // nobody sees the window any more
        return picture
      } catch (error) {
        if (how.signal?.aborted || !(await this.card?.gaveUp())) throw error
        console.error('The graphics card gave up:', this.card.gone ?? 'it has no memory left', error)
        await this.close()
        const last = way === 'apart'
        if (!last) {
          this.gaveUp = { at: Date.now(), gb: needs(way, what) }
          await this.bridge.store.set({ key: GAVE_UP, scope: 'global', value: this.gaveUp }).catch(() => {}) // it knows until the app ends
        }
        if (!(await this.again()) || last) throw new Error('The graphics card gave up while it drew. Close other programs that use it, or draw a smaller picture.', { cause: error })
      } finally {
        how.signal?.removeEventListener('abort', skip)
      }
    }
  }

  async drawn({ words, width, height, seed, steps = STEPS }, { signal, tell = () => {} }, way) {
    if (this.card?.gone) await this.close() // while it rested, as when the computer slept
    this.card ??= await this.open()
    const { card } = this
    card.tell = () => {}
    const turns = way !== 'both'
    const unread = !this.said.has(words)
    if (turns) await this.drop(unread ? 'paints' : 'words')
    if (way === 'apart') await this.drop('paints') // it has something of the last picture still
    const wanted = [unread && 'words', 'paints'].filter((half) => half && !this.halves[half])
    const bytes = sum(wanted.map((half) => sum(HALVES[half])))
    let before = 0
    const read = async (half) => {
      if (!this.halves[half]) {
        await this.read(half, (some) => tell({ stage: 'reads', share: Math.min(1, (before + some) / bytes) }))
        before += sum(HALVES[half])
        signal?.throwIfAborted()
      }
      return this.halves[half]
    }

    if (bytes) tell({ stage: 'reads', share: 0 })
    if (unread) {
      const reader = await read('words')
      if (!wanted.includes('paints')) tell({ stage: 'words' })
      const { prompt_embeds: states } = await card.during(reader.encode_prompt(words))
      await card.during(card.idle()) // the library does not wait for it
      if (signal?.aborted) states.destroy() // the card left them in the middle
      else this.keep(words, states)
      if (turns) await this.drop('words')
      signal?.throwIfAborted()
    }
    const painter = await read('paints')
    let step = 0
    tell({ stage: 'draws', step, steps })
    card.tell = (share) => step < steps && tell({ stage: 'draws', step: step + share, steps })
    const { Generator } = await this.library()
    const start = new Generator().manual_seed(seed).randn((128 * width * height) / BLOCK ** 2)
    const preview = new Preview(start, { width, height, steps })
    const drawing = painter({
      prompt_embeds: this.said.get(words),
      width,
      height,
      num_inference_steps: steps,
      latents: start,
      release_transformer_before_decode: way === 'apart',
      signal,
      callback_on_step_end_tensor_inputs: ['latents'],
      callback_on_step_end: (_, before, __, { latents }) => {
        if (signal?.aborted) return
        step = before + 1
        tell(step === steps ? { stage: 'ends' } : { stage: 'draws', step, steps, picture: preview.after(before, latents) })
      },
    })
    try {
      const { images } = await card.during(drawing)
      signal?.throwIfAborted()
      if (card.full) throw new Error('The graphics card has no memory left.')
      const { data } = images[0].rgba()
      return { data, width: images[0].width, height: images[0].height, model: 'Bonsai Image 4B', turns }
    } finally {
      if (way === 'apart') await card.during(this.drop('paints')).catch(() => {}) // the library does not draw with it again
    }
  }

  // read puts one half on the card, and says how many bytes of it are there.
  async read(half, tell) {
    const [{ Flux2KleinPipeline }, files] = await Promise.all([this.library(), this.bridge.models.open(MODEL)])
    const sweep = new Sweep() // of the parts in which a file came: the library copies each, and leaves it lying
    const came = {}
    let there = 0
    const comes = Flux2KleinPipeline.from_pretrained(new URL(files.url, location.href).href.replace(/\/$/, ''), {
      device: this.card.device,
      ...Object.fromEntries(PARTS.filter((part) => !(part in HALVES[half])).map((part) => [part, null])),
      progress_callback: ({ phase, component, loaded }) => {
        if (phase !== 'download' || !(component in HALVES[half]) || !loaded) return
        came[component] = Math.max(came[component] ?? 0, loaded)
        sweep.lets(sum(came) - there)
        there = sum(came)
        tell(there)
      },
    })
    this.halves[half] = await this.card.during(comes)
    await sweep.over()
  }

  async drop(half) {
    const pipe = this.halves[half]
    delete this.halves[half]
    await pipe?.dispose()
  }

  // keep has what it read of some words at hand, and lets go of the oldest.
  keep(words, states) {
    this.said.set(words, states)
    for (const [old, one] of this.said) {
      if (this.said.size <= WORDS) return
      this.said.delete(old)
      one.destroy()
    }
  }

  // close gives the graphics card its memory back.
  async close() {
    const { card, halves } = this
    Object.assign(this, { card: null, halves: {}, said: new Map() })
    if (card && !card.gone) await Promise.all(Object.values(halves).map((pipe) => pipe.dispose().catch(() => {}))) // it may be gone by now
    await card?.close()
  }
}

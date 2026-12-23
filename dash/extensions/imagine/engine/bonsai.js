// bonsai.js: the model on the graphics card. It is read when a picture is first wanted, which takes some seconds, and
// draws one picture at a time.
import { BLOCK, MODEL, STEPS, whyNot } from './about.js'
import { diffusers } from './diffusers.js'
import { Preview } from './preview.js'

const PARTS = ['text_encoder', 'transformer', 'vae'] // what its weights are for, as the library calls it

export class Bonsai {
  constructor(bridge, { library = diffusers } = {}) {
    this.id = 'bonsai'
    this.name = 'Bonsai'
    this.bridge = bridge
    this.library = library
    this.model = null // the model on the card, {pipe, Generator}
    this.said = null // the words it read last, {words, states}: more pictures of the same words need no second reading
  }

  // missing says why it cannot draw now, or null: the window's fault, or the model is not on this computer yet.
  async missing() {
    const { models } = this.bridge
    const why = whyNot(await models.device())
    if (why) return `Imagine’s own model cannot run here. ${why}`
    const { models: all } = await models.list()
    const { state } = all.find(({ id }) => id === MODEL) ?? {}
    if (state === 'ready') return null
    return state === 'getting' || state === 'waiting' ? 'Imagine’s own model is still on its way to this computer.' : 'Imagine’s own model is not on this computer: the user gets it in Imagine, under Drawn by.'
  }

  // read has the model on the card. tell is told how much of it is there, from 0 to 1.
  async read(tell, signal) {
    if (this.model) return this.model
    const [{ Flux2KleinPipeline, Generator }, files] = await Promise.all([this.library(), this.bridge.models.open(MODEL)])
    const came = {}
    const pipe = await Flux2KleinPipeline.from_pretrained(new URL(files.url, location.href).href.replace(/\/$/, ''), {
      progress_callback: ({ phase, component, loaded }) => {
        if (phase !== 'download' || !PARTS.includes(component) || !loaded) return
        came[component] = Math.max(came[component] ?? 0, loaded)
        tell(Math.min(1, Object.values(came).reduce((a, b) => a + b, 0) / files.size))
      },
    })
    this.model = { pipe, Generator }
    signal?.throwIfAborted()
    return this.model
  }

  // draw makes a picture, {data, width, height}, of what is wanted, {words, width, height, seed, steps}. tell is told how
  // far it is: {stage: reads (with a share) | words | draws (with step, steps and, after each, the picture as it is) | ends}.
  async draw({ words, width, height, seed, steps = STEPS }, { signal, tell = () => {} } = {}) {
    if (!this.model) tell({ stage: 'reads', share: 0 })
    const { pipe, Generator } = await this.read((share) => tell({ stage: 'reads', share }), signal)
    if (this.said?.words !== words) {
      tell({ stage: 'words' })
      const { prompt_embeds: states } = await pipe.encode_prompt(words)
      this.said?.states.destroy()
      this.said = { words, states }
      signal?.throwIfAborted()
    }
    tell({ stage: 'draws', step: 0, steps })
    const start = new Generator().manual_seed(seed).randn((128 * width * height) / BLOCK ** 2)
    const preview = new Preview(start, { width, height, steps })
    const { images } = await pipe({
      prompt_embeds: this.said.states,
      width,
      height,
      num_inference_steps: steps,
      latents: start,
      signal,
      callback_on_step_end_tensor_inputs: ['latents'],
      callback_on_step_end: (_, step, __, { latents }) => {
        const last = step + 1 === steps
        tell(last ? { stage: 'ends' } : { stage: 'draws', step: step + 1, steps, picture: preview.after(step, latents) })
      },
    })
    const { data } = images[0].rgba()
    return { data, width: images[0].width, height: images[0].height, model: 'Bonsai Image 4B' }
  }

  // close gives the graphics card its memory back.
  async close() {
    const { model } = this
    this.model = null
    this.said = null
    await model?.pipe.dispose().catch(() => {}) // the card is gone already
  }
}

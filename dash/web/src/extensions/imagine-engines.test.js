// What draws for Imagine: ComfyUI and its graphs, against a stand-in that answers as ComfyUI does; its own model, against a
// library that notes what it is asked; and the picture as it is becoming.
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Bonsai } from '../../../extensions/imagine/engine/bonsai.js'
import { Comfy } from '../../../extensions/imagine/engine/comfy.js'
import { answers } from '../../../extensions/imagine/engine/diffusers.js'
import { filled, plain, sameWay, understand } from '../../../extensions/imagine/engine/graph.js'
import { noises, Preview } from '../../../extensions/imagine/engine/preview.js'
import { headOf } from '../../../extensions/imagine/pictures/head.js'
import { comfy } from '../../e2e/comfy.mjs'
import { drawing, imagineWorld, until } from './imagine-world.js'

const { fetch: netFetch } = globalThis
const WHAT = { words: 'A red kettle', width: 512, height: 256, seed: 7 }

// Someone's own graph: the words go through two nodes, the sampler is an advanced one, and it saves what it draws.
const OWN = {
  10: { class_type: 'UNETLoader', inputs: { unet_name: 'flux/flux1-dev-fp8.safetensors', weight_dtype: 'default' } },
  11: { class_type: 'CLIPTextEncodeFlux', inputs: { clip: ['12', 0], clip_l: 'an old barn', t5xxl: 'an old barn in the snow', guidance: 3.5 } },
  12: { class_type: 'DualCLIPLoader', inputs: { clip_name1: 'a', clip_name2: 'b' } },
  13: { class_type: 'BasicGuider', inputs: { model: ['10', 0], conditioning: ['11', 0] } },
  14: { class_type: 'RandomNoise', inputs: { noise_seed: 99 } },
  15: { class_type: 'EmptySD3LatentImage', inputs: { width: 1024, height: 1024, batch_size: 4 } },
  16: { class_type: 'SamplerCustomAdvanced', inputs: { noise: ['14', 0], guider: ['13', 0], latent_image: ['15', 0] } },
  17: { class_type: 'VAEDecode', inputs: { samples: ['16', 0], vae: ['18', 0] } },
  18: { class_type: 'VAELoader', inputs: { vae_name: 'ae.safetensors' } },
  19: { class_type: 'SaveImage', inputs: { filename_prefix: 'barns', images: ['17', 0] } },
}

describe('a graph of ComfyUI', () => {
  it('is understood wherever its words, its seed and its size are', () => {
    expect(understand(OWN)).toEqual({ words: [['11', 't5xxl'], ['11', 'clip_l']], seeds: [['14', 'noise_seed']], sizes: ['15'], shows: ['19'], says: 'an old barn in the snow', model: 'flux1-dev-fp8' })
    expect(understand(plain('dreams.safetensors'))).toMatchObject({ words: [['2', 'text']], seeds: [['5', 'seed']], sizes: ['4'], shows: ['7'], model: 'dreams' })
  })

  it('is none where nothing is drawn from words', () => {
    for (const graph of [null, 'x', {}, { 1: { class_type: 'LoadImage', inputs: { image: 'a.png' } } }, { 1: null }]) expect(understand(graph)).toBeNull()
    // Words that lead back to themselves are no words.
    expect(understand({ 1: { class_type: 'KSampler', inputs: { positive: ['2', 0] } }, 2: { class_type: 'Loop', inputs: { conditioning: ['2', 0] } }, 3: { class_type: 'SaveImage', inputs: { images: ['1', 0] } } })).toBeNull()
  })

  it('gets the words, the seed and the size of one picture, and keeps nothing in the person’s folder', () => {
    const next = filled(OWN, WHAT)
    expect(next[11].inputs).toMatchObject({ clip_l: 'A red kettle', t5xxl: 'A red kettle', guidance: 3.5 })
    expect(next[14].inputs.noise_seed).toBe(7)
    expect(next[15].inputs).toEqual({ width: 512, height: 256, batch_size: 1 })
    expect(next[19]).toEqual({ class_type: 'PreviewImage', inputs: { images: ['17', 0] } })
    expect(OWN[19].class_type).toBe('SaveImage')
  })

  it('is the same way of drawing as another that differs in those alone', () => {
    expect(sameWay(OWN, { ...OWN, 14: { class_type: 'RandomNoise', inputs: { noise_seed: 3 } } })).toBe(true)
    expect(sameWay(OWN, { ...OWN, 11: { ...OWN[11], inputs: { ...OWN[11].inputs, guidance: 2 } } })).toBe(false)
  })

  it('is asked of a model as its name says it wants to be', () => {
    const steps = (name) => plain(name)[5].inputs
    expect(steps('flux1-schnell-fp8.safetensors')).toMatchObject({ steps: 4, cfg: 1 })
    expect(steps('dreams-xl-lightning.safetensors')).toMatchObject({ steps: 6, scheduler: 'sgm_uniform' })
    expect(steps('old-one.ckpt')).toMatchObject({ steps: 28, cfg: 6 })
    expect(plain('sd3.5_large.safetensors')[4].class_type).toBe('EmptySD3LatentImage')
  })
})

describe('ComfyUI', () => {
  let stand, world, engine
  // The app makes the calls to it, and says whether it runs.
  const program = () => ({
    state: 'running',
    async status() {
      return { state: this.state }
    },
    fetch: (path, { method = 'GET', body, signal } = {}) => netFetch(`http://127.0.0.1:${stand.port}${path}`, { method, signal, ...(body && { body: JSON.stringify(body) }) }),
    async json(path, how) {
      return (await this.fetch(path, how)).json()
    },
  })

  beforeEach(async () => {
    drawing()
    stand = await comfy({ slow: 20 })
    world = imagineWorld({}, { program: program() })
    engine = new Comfy(world.bridge, { every: 5 })
  })
  afterEach(() => stand.close())

  it('says why it cannot draw', async () => {
    expect(await engine.missing()).toBeNull()
    stand.checkpoints.length = 0
    expect(await engine.missing()).toBe('ComfyUI has no model yet that draws from words.')
    engine.program.state = 'missing'
    expect(await engine.missing()).toBe('ComfyUI does not run on this computer.')
  })

  it('draws with a model that is there, and tells when it begins', async () => {
    const told = []
    stand.hold = true // it is at work until that was seen
    const tell = ({ stage }) => {
      told.push(stage)
      stand.hold = stage !== 'draws'
    }
    const { blob, model } = await engine.draw(WHAT, { tell })
    expect(model).toBe('dreams-xl-lightning')
    expect(headOf(new Uint8Array(await blob.arrayBuffer()))).toMatchObject({ kind: 'png', width: 512, height: 256 })
    expect(told).toEqual(['waits', 'draws'])
    expect(stand.asked[0]).toMatchObject({ client: 'forge-imagine', graph: { 2: { inputs: { text: 'A red kettle' } }, 5: { inputs: { seed: 7 } } } })
  })

  it('offers the graphs that the person ran there, the newest first, and never its own', async () => {
    const run = async (graph, client) => {
      await netFetch(`http://127.0.0.1:${stand.port}/prompt`, { method: 'POST', body: JSON.stringify({ prompt: graph, client_id: client }) })
      await until(async () => expect((await engine.program.json('/queue')).queue_running).toEqual([]))
    }
    await run(OWN, 'browser')
    await run({ ...OWN, 14: { class_type: 'RandomNoise', inputs: { noise_seed: 3 } } }, 'browser')
    await run(plain('sketch_v1-5.safetensors'), 'browser')
    await engine.draw(WHAT)
    const { ways, picked } = await engine.ways()
    expect(ways.map(({ id, title }) => [id, title])).toEqual([
      ['run-1', 'Your workflow with sketch_v1-5'],
      ['run-2', 'Your workflow with flux1-dev-fp8'],
      ['dreams-xl-lightning.safetensors', 'dreams-xl-lightning'],
      ['sketch_v1-5.safetensors', 'sketch_v1-5'],
    ])
    expect(picked).toBe('run-1')
    // What was picked is known again when ComfyUI has forgotten its runs.
    await engine.pick(ways[1])
    const { fetch } = engine.program
    engine.program.fetch = (path, how) => (path.startsWith('/history?') ? Promise.resolve(new Response('{}')) : fetch(path, how))
    const later = await engine.ways()
    expect(later.ways.find(({ id }) => id === later.picked)).toMatchObject({ title: 'Your workflow with flux1-dev-fp8' })
    expect(await engine.draw(WHAT)).toMatchObject({ model: 'flux1-dev-fp8' })
  })

  it('is told to stop what nobody waits for any more', async () => {
    stand.hold = true
    const stop = new AbortController()
    const drawn = engine.draw(WHAT, { signal: stop.signal, tell: ({ stage }) => stage === 'draws' && stop.abort(new Error('enough')) })
    await expect(drawn).rejects.toThrow('enough')
    await until(() => expect(stand.stopped).toEqual([stand.asked[0].id]))
  })

  it('says in its own words what went wrong', async () => {
    await world.bridge.store.set({ key: 'comfyui', scope: 'global', value: { graph: plain('gone.safetensors') } })
    await expect(engine.draw(WHAT)).rejects.toThrow('ComfyUI does not take it. CheckpointLoaderSimple: Value not in list, ckpt_name: \'gone.safetensors\'')
    const { json } = engine.program
    await world.bridge.store.remove({ key: 'comfyui', scope: 'global' })
    engine.program.json = async (path, how) => (/^\/history\/./.test(path) ? { [path.slice(9)]: { status: { status_str: 'error', messages: [['execution_error', { node_type: 'KSampler', exception_message: 'CUDA out of memory\n' }]] } } } : json.call(engine.program, path, how))
    await expect(engine.draw(WHAT)).rejects.toThrow('ComfyUI stopped at KSampler: CUDA out of memory')
  })
})

describe('its own model', () => {
  let world, engine, said, pipe
  beforeEach(() => {
    drawing()
    said = []
    pipe = Object.assign(
      vi.fn(async ({ width, height, num_inference_steps: steps, signal, callback_on_step_end: after, latents }) => {
        for (let step = 0; step < steps; step++) {
          signal?.throwIfAborted()
          after(null, step, null, { latents: new Float32Array(latents.length).fill(0.1) })
        }
        return { images: [{ width, height, rgba: () => ({ data: new Uint8ClampedArray(width * height * 4) }) }] }
      }),
      { encode_prompt: vi.fn(async () => ({ prompt_embeds: { destroy: vi.fn() } })), dispose: vi.fn(async () => {}) },
    )
    class Generator {
      manual_seed = (seed) => (said.push(seed), this)
      randn = (many) => new Float32Array(many)
    }
    const from_pretrained = vi.fn(async (_url, { progress_callback: tell }) => {
      for (const [component, loaded] of [['text_encoder', 100], ['transformer', 200], ['vae', 100], ['config', 900]]) tell({ phase: 'download', component, loaded })
      return pipe
    })
    world = imagineWorld()
    world.bridge.models.open = async () => ({ url: 'http://127.0.0.1:8766/models/x/', size: 400 })
    engine = new Bonsai(world.bridge, { library: async () => ({ Flux2KleinPipeline: { from_pretrained }, Generator }) })
    engine.from = from_pretrained
  })

  it('says why it cannot draw: the card, or the model', async () => {
    expect(await engine.missing()).toBeNull()
    world.state = 'getting'
    expect(await engine.missing()).toContain('still on its way')
    world.state = 'missing'
    expect(await engine.missing()).toContain('not on this computer')
    const dark = new Bonsai(imagineWorld({}, { gpu: false }).bridge)
    expect(await dark.missing()).toBe('Imagine’s own model cannot run here. The browser found no graphics card.')
  })

  it('is read once, and reads the same words once', async () => {
    const told = []
    const tell = ({ stage, share, step, picture }) => told.push([stage, share ?? step, picture && `${picture.width} × ${picture.height}`].filter((one) => one !== undefined).join(' '))
    const made = await engine.draw(WHAT, { tell })
    expect(made).toMatchObject({ width: 512, height: 256, model: 'Bonsai Image 4B' })
    expect(told).toEqual(['reads 0', 'reads 0.25', 'reads 0.75', 'reads 1', 'words', 'draws 0', 'draws 1 64 × 32', 'draws 2 64 × 32', 'draws 3 64 × 32', 'ends'])
    expect(engine.from).toHaveBeenCalledWith('http://127.0.0.1:8766/models/x', expect.anything())
    await engine.draw({ ...WHAT, seed: 8 })
    expect([engine.from.mock.calls.length, pipe.encode_prompt.mock.calls.length, said]).toEqual([1, 1, [7, 8]])
    await engine.draw({ ...WHAT, words: 'A blue kettle' })
    expect(pipe.encode_prompt).toHaveBeenCalledTimes(2)
    // It gives the card its memory back, and begins anew.
    await engine.close()
    expect(pipe.dispose).toHaveBeenCalledOnce()
    await engine.draw(WHAT)
    expect(engine.from).toHaveBeenCalledTimes(2)
  })

  it('finds what the library asks the net for in its own folder', async () => {
    const kept = JSON.parse(readFileSync('../extensions/imagine/vendor/kernels.json', 'utf8'))
    const [name] = Object.keys(kept.files)
    const [kernel, ...file] = name.split('/')
    const net = vi.fn(async () => new Response('from the net'))
    const ask = answers(kept, net)
    const at = (path) => `https://huggingface.co/kernels/webgpu-kernels/${kernel}/resolve/${'0a'.repeat(20)}/build/webgpu/${path}`
    expect(await (await ask(at(file.join('/')))).text()).toBe(kept.texts[kept.files[name]])
    expect((await ask(new Request(at('no-such.wgsl')))).status).toBe(404)
    expect(net).not.toHaveBeenCalled()
    expect(await (await ask('http://127.0.0.1:8766/models/x/model_index.json')).text()).toBe('from the net')
  })
})

describe('a picture as it is becoming', () => {
  it('knows how much of it is noise, as the model itself does', () => {
    // As the library had them for 1024 × 640, 1280 × 720 and 1024 × 1024.
    for (const [tokens, recorded] of [[2560, [1, 0.963, 0.8967, 0.7431, 0]], [3600, [1, 0.966, 0.9046, 0.7596, 0]], [4096, [1, 0.9674, 0.9081, 0.7672, 0]]]) {
      for (const [i, noise] of noises(tokens, 4).entries()) expect(Math.abs(noise - recorded[i]), `${tokens} ${i}`).toBeLessThan(0.0001)
    }
  })

  it('is as dark or as bright as its numbers are, once the noise is out', () => {
    const [width, height] = [64, 32]
    const many = (width / 16) * (height / 16) * 128
    const noise = Float32Array.from({ length: many }, (_, i) => Math.sin(i * 12.9898) * 1.2)
    const [first, second] = noises(many / 128, 4)
    // The picture has the same number in every place; before the step it is all noise, after it a little less.
    const seen = (value) => {
      const preview = new Preview(noise, { width, height, steps: 4 })
      // The library has the noise by channel, and hands over what comes of it block by block.
      const now = new Float32Array(many)
      const tokens = many / 128
      for (let c = 0; c < 128; c++) for (let i = 0; i < tokens; i++) now[i * 128 + c] = second * noise[c * tokens + i] + (first - second) * value
      return preview.after(0, now)
    }
    const { data, width: across, height: down } = seen(0)
    expect([across, down, data.length]).toEqual([8, 4, 8 * 4 * 4])
    // Without noise all dots are the same colour: the middle one, give or take what rounding does.
    for (let i = 0; i < data.length; i += 4) for (const c of [0, 1, 2]) expect(Math.abs(data[i + c] - data[c])).toBeLessThanOrEqual(1)
    expect(data[3]).toBe(255)
    expect([...seen(1).data.slice(0, 3)]).not.toEqual([...data.slice(0, 3)])
  })
})

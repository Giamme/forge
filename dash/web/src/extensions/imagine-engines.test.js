// What draws for Imagine: ComfyUI and its graphs, against a stand-in that answers as ComfyUI does; its own model, against a
// library that notes what it is asked; and the picture as it is becoming.
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HALVES, wayOf } from '../../../extensions/imagine/engine/about.js'
import { Bonsai } from '../../../extensions/imagine/engine/bonsai.js'
import { Card } from '../../../internal/extensions/kit/card.js'
import { Sweep } from '../../../internal/extensions/kit/memory.js'
import { Comfy } from '../../../extensions/imagine/engine/comfy.js'
import { answers } from '../../../extensions/imagine/engine/diffusers.js'
import { filled, plain, sameWay, understand } from '../../../extensions/imagine/engine/graph.js'
import { noises, Preview } from '../../../extensions/imagine/engine/preview.js'
import { headOf } from '../../../extensions/imagine/pictures/head.js'
import { comfy } from '../../e2e/comfy.mjs'
import { FakeGpu, list, settled } from './fake-gpu.js'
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
  let world, engine, notes, cards, again
  // The graphics card: `goes` is that the browser takes it away. halves is how many of the model's are on it, and atMost how
  // many ever were.
  const card = () => {
    const device = Object.assign(new FakeGpu(), { halves: 0, atMost: 0 })
    const { destroy } = device
    device.destroy = () => (notes.push('gives the card back'), destroy())
    device.wants = (what) => device.dispatchEvent(Object.assign(new Event('uncapturederror'), { error: Object.assign(new GPUOutOfMemoryError(), { message: `No memory for ${what}` }) }))
    cards.push(device)
    return new Card(device, 'Imagine', { patience: 20, clock: () => device.now })
  }
  // The library: it reads one half of the model at a time, and what it reads and draws is noted. reads is what else happens
  // while it reads the words, and paints at each step of a picture.
  let reads, paints
  const library = async () => ({
    Generator: class {
      manual_seed = (seed) => (notes.push(`seed ${seed}`), this)
      randn = (many) => new Float32Array(many)
    },
    Flux2KleinPipeline: {
      from_pretrained: async (_url, { device, progress_callback: tell, ...parts }) => {
        const half = Object.keys(HALVES).find((one) => Object.keys(HALVES[one]).every((part) => parts[part] !== null))
        notes.push(`reads ${half}`)
        for (const [component, size] of Object.entries(HALVES[half])) for (const loaded of [size / 2, size]) tell({ phase: 'download', component, loaded })
        tell({ phase: 'download', component: 'config', loaded: 900 })
        device.atMost = Math.max(device.atMost, ++device.halves)
        let freed = false
        const paint = async ({ prompt_embeds: read, width, height, num_inference_steps: steps, signal, callback_on_step_end: after, latents, release_transformer_before_decode: frees }) => {
          if (freed) throw new Error('The transformer was freed by release_transformer_before_decode')
          for (let step = 0; step < steps; step++) {
            signal?.throwIfAborted()
            await paints?.(device, frees)
            expect(read.gone).toBe(false)
            after(null, step, null, { latents: new Float32Array(latents.length).fill(0.1) })
          }
          freed = frees
          if (frees) notes.push('frees what paints')
          return { images: [{ width, height, rgba: () => ({ data: new Uint8ClampedArray(width * height * 4) }) }] }
        }
        return Object.assign(paint, {
          encode_prompt: async (words) => {
            notes.push(words)
            reads?.(device)
            const read = { gone: false, destroy: () => (read.gone = true) }
            return { prompt_embeds: read }
          },
          dispose: async () => (device.halves--, void notes.push(`drops ${half}`)),
        })
      },
    },
  })
  const begin = () => Object.assign(new Bonsai(world.bridge, { library, open: async () => card(), again: async () => again }), { id: 'bonsai' })
  const noted = () => notes.splice(0)
  beforeEach(() => {
    drawing()
    vi.stubGlobal('GPUOutOfMemoryError', class extends Error {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
    ;[notes, cards, again, reads, paints] = [[], [], true]
    world = imagineWorld()
    world.bridge.models.open = async () => ({ url: 'http://127.0.0.1:8766/models/x/' })
    engine = begin()
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('says why it cannot draw: the card, or the model', async () => {
    expect(await engine.missing()).toBeNull()
    world.state = 'getting'
    expect(await engine.missing()).toContain('still on its way')
    world.state = 'missing'
    expect(await engine.missing()).toContain('not on this computer')
    const again = vi.fn(async () => false) // where the page had a card before, it is loaded again now
    const dark = new Bonsai(imagineWorld({}, { gpu: false }).bridge, { again })
    expect(await dark.missing()).toBe('Imagine’s own model cannot run here. The browser found no graphics card.')
    expect(again).toHaveBeenCalledOnce()
  })

  it('has the weights that the manifest names', () => {
    const { files } = JSON.parse(readFileSync('../extensions/imagine/forge-extension.json', 'utf8')).models[0]
    const heavy = files.filter(({ size }) => size > 100_000_000).map(({ size }) => size)
    expect(Object.values(HALVES).flatMap(Object.values)).toEqual(heavy)
  })

  it('is read once, and reads the same words once', async () => {
    const told = []
    const tell = ({ stage, share, step, picture }) => told.push([stage, share?.toFixed(2) ?? step, picture && `${picture.width} × ${picture.height}`].filter((one) => one !== undefined).join(' '))
    expect(await engine.draw(WHAT, { tell })).toMatchObject({ width: 512, height: 256, model: 'Bonsai Image 4B', turns: false })
    expect(told.splice(0)).toEqual(['reads 0.00', 'reads 0.29', 'reads 0.59', 'reads 0.77', 'reads 0.96', 'reads 0.98', 'reads 1.00', 'draws 0', 'draws 1 64 × 32', 'draws 2 64 × 32', 'draws 3 64 × 32', 'ends'])
    expect(noted()).toEqual(['reads words', 'A red kettle', 'reads paints', 'seed 7'])
    await engine.draw({ ...WHAT, seed: 8 }, { tell })
    expect([noted(), told.splice(0)[0]]).toEqual([['seed 8'], 'draws 0'])
    await engine.draw({ ...WHAT, words: 'A blue kettle' }, { tell })
    expect([noted(), told.splice(0)[0]]).toEqual([['A blue kettle', 'seed 7'], 'words'])
    // It gives the card its memory back, and begins anew.
    await engine.close()
    expect(noted()).toEqual(['drops words', 'drops paints', 'gives the card back'])
    await engine.draw(WHAT)
    expect([noted(), cards.length]).toEqual([['reads words', 'A red kettle', 'reads paints', 'seed 7'], 2])
  })

  // The library copies each part of a file, and leaves it lying: gigabytes, which WebKit would keep for minutes.
  it('leaves nothing of its files on the page', async () => {
    let came = 0
    vi.spyOn(Sweep.prototype, 'lets').mockImplementation((size) => (came += size))
    vi.spyOn(Sweep.prototype, 'over').mockImplementation(async () => (await settled(), void notes.push('collected')))
    await engine.draw(WHAT)
    expect(noted()).toEqual(['reads words', 'collected', 'A red kettle', 'reads paints', 'collected', 'seed 7'])
    expect(came).toBe(Object.values(HALVES).flatMap(Object.values).reduce((all, size) => all + size))
  })

  it('keeps what it read of the last six words, and no more', async () => {
    for (let i = 1; i <= 7; i++) await engine.draw({ ...WHAT, words: `Kettle ${i}` })
    noted()
    await engine.draw({ ...WHAT, words: 'Kettle 2' })
    await engine.draw({ ...WHAT, words: 'Kettle 1' })
    expect(noted()).toEqual(['seed 7', 'Kettle 1', 'seed 7'])
  })

  it('has one half on the card at a time where the computer has little memory', async () => {
    world.memory = 8
    const shares = []
    const tell = ({ share }) => share !== undefined && shares.push(share)
    expect(await engine.draw(WHAT, { tell })).toMatchObject({ turns: true })
    expect(noted()).toEqual(['reads words', 'A red kettle', 'drops words', 'reads paints', 'seed 7'])
    expect(shares).toEqual(shares.toSorted((a, b) => a - b))
    expect(shares.at(-1)).toBe(1)
    await engine.draw({ ...WHAT, seed: 8 })
    expect(noted()).toEqual(['seed 8'])
    await engine.draw({ ...WHAT, words: 'A blue kettle' })
    expect(noted()).toEqual(['drops paints', 'reads words', 'A blue kettle', 'drops words', 'reads paints', 'seed 7'])
    await engine.draw(WHAT) // it knows these words
    expect(noted()).toEqual(['seed 7'])
    expect([cards.length, cards[0].atMost]).toEqual([1, 1])
  })

  it('draws the picture all the same when the card gives up under both halves, and has them take turns for a month', async () => {
    paints = async (device) => {
      if (device.atMost < 2) return
      device.goes()
      throw new Error("Failed to execute 'mapAsync' on 'GPUBuffer': [Device] is lost.")
    }
    expect(await engine.draw(WHAT)).toMatchObject({ width: 512, turns: true })
    expect([cards.length, cards[1].atMost]).toEqual([2, 1])
    // It knows that when the app is opened again.
    engine = begin()
    await engine.draw(WHAT)
    expect([cards.length, cards[2].atMost]).toEqual([3, 1])
    vi.useFakeTimers({ now: Date.now() + 31 * 86_400_000, toFake: ['Date'] })
    paints = null
    expect(await begin().draw(WHAT)).toMatchObject({ turns: false })
  })

  // WebKit, which draws forge's own window on a Mac, says nothing to who waits for a card that is gone.
  it('does the same where the library never hears that the card is gone', async () => {
    paints = async (device) => {
      if (device.atMost < 2) return
      device.goes()
      await new Promise(() => {})
    }
    expect(await engine.draw(WHAT)).toMatchObject({ width: 512, turns: true })
    expect([cards.length, cards[1].atMost]).toEqual([2, 1])
  })

  it('does not take a picture that found no memory for one', async () => {
    paints = async (device) => device.atMost > 1 && device.wants('the picture')
    expect(await engine.draw(WHAT)).toMatchObject({ turns: true })
    expect(cards.map(({ atMost }) => atMost)).toEqual([2, 1])
  })

  it('lets go of what paints before a picture is made, where that has no room beside it', async () => {
    world.memory = 8
    const large = { ...WHAT, width: 1536, height: 1024 }
    expect(await engine.draw(large)).toMatchObject({ width: 1536, turns: true })
    expect(noted()).toEqual(['reads words', 'A red kettle', 'drops words', 'reads paints', 'seed 7', 'frees what paints', 'drops paints'])
    await engine.draw({ ...large, seed: 8 }) // it reads that again for each
    expect(noted()).toEqual(['reads paints', 'seed 8', 'frees what paints', 'drops paints'])
    await engine.draw(WHAT)
    expect(noted()).toEqual(['reads paints', 'seed 7'])
    await engine.draw(large)
    expect(noted()).toEqual(['drops paints', 'reads paints', 'seed 7', 'frees what paints', 'drops paints'])
    // Nobody waits for it any more: what paints goes all the same, since it may be freed already.
    const stop = new AbortController()
    paints = async () => stop.abort(new Error('stopped'))
    await expect(engine.draw(large, { signal: stop.signal })).rejects.toThrow('stopped')
    expect(noted()).toEqual(['reads paints', 'seed 7', 'drops paints'])
    expect([cards.length, cards[0].atMost]).toEqual([1, 1])
  })

  it('has less in a window of WebKit that nobody sees, which ends a page of more than 4 GB there', async () => {
    vi.spyOn(navigator, 'vendor', 'get').mockReturnValue('Apple Computer, Inc.')
    const seen = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    const million = { ...WHAT, width: 1024, height: 1024 }
    await engine.draw(million)
    expect(noted()).toEqual(['reads words', 'A red kettle', 'reads paints', 'seed 7'])
    // The window goes behind another one, and the set is drawn on.
    seen.mockReturnValue('hidden')
    await engine.draw({ ...million, seed: 8 })
    expect(noted()).toEqual(['drops words', 'drops paints', 'reads paints', 'seed 8', 'frees what paints', 'drops paints'])
    // One that was begun before: what it leaves on the card is too much now.
    seen.mockReturnValue('visible')
    paints = async () => seen.mockReturnValue('hidden')
    await engine.draw({ ...million, words: 'A blue kettle' })
    expect(noted()).toEqual(['reads words', 'A blue kettle', 'reads paints', 'seed 7', 'drops words', 'drops paints', 'gives the card back'])
  })

  it('goes by what the browser gives a page', () => {
    const at = (memory, side) => wayOf({ width: side, height: side }, { memory })
    const vendor = vi.spyOn(navigator, 'vendor', 'get').mockReturnValue('Apple Computer, Inc.')
    const seen = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    const all = () => [8, 16, 32].map((memory) => [512, 1024, 1536, 1920].map((side) => at(memory, side)))
    expect(all()).toEqual([
      ['turns', 'turns', 'apart', 'apart'],
      ['both', 'both', 'turns', 'apart'],
      ['both', 'both', 'both', 'both'],
    ])
    seen.mockReturnValue('hidden')
    expect(all()).toEqual(Array(3).fill(['turns', 'apart', 'apart', 'apart']))
    // Chrome gives a page as much as the graphics card has.
    vendor.mockReturnValue('Google Inc.')
    expect(all()).toEqual([['turns', 'turns', 'apart', 'apart'], ...Array(2).fill(Array(4).fill('both'))])
  })

  it('needs less each time that the card gives up, and says so in plain words when it does all the same', async () => {
    paints = async (device, frees) => {
      if (frees && !again) return
      device.goes()
      throw new Error('mapAsync: it is lost')
    }
    await expect(engine.draw(WHAT)).rejects.toThrow(/^The graphics card gave up while it drew\. Close other programs/)
    expect(cards.map(({ atMost }) => atMost)).toEqual([2, 1, 1])
    expect(noted().filter((one) => one.startsWith('seed'))).toHaveLength(3)
    // It begins anew, as the card could do it last.
    paints = null
    expect(await engine.draw(WHAT)).toMatchObject({ turns: true })
    expect(cards).toHaveLength(4)
    expect(noted()).toEqual(['reads words', 'A red kettle', 'drops words', 'reads paints', 'seed 7', 'frees what paints', 'drops paints'])
  })

  it('says so where the browser has no other card for this page, and has the halves take turns from then on', async () => {
    paints = async (device) => {
      device.goes()
      throw new Error('mapAsync: it is lost')
    }
    again = false
    await expect(engine.draw(WHAT)).rejects.toThrow(/^The graphics card gave up while it drew\. Close other programs/)
    expect(cards).toHaveLength(1)
    ;[paints, again] = [null, true]
    expect(await begin().draw(WHAT)).toMatchObject({ turns: true }) // the page is loaded again
  })

  it('takes the card anew when it went away while the model rested', async () => {
    await engine.draw(WHAT)
    cards[0].goes('The computer slept.')
    await Promise.resolve()
    noted()
    expect(await engine.draw({ ...WHAT, seed: 8 })).toMatchObject({ turns: false })
    expect(noted()).toEqual(['gives the card back', 'reads words', 'A red kettle', 'reads paints', 'seed 8'])
  })

  // The library asks for a step as one list of hundreds of commands. On a small card that takes many seconds.
  const part = new FakeGpu().program('a part of a step', 25)
  const slowly = (each = () => {}) => async (device) => {
    list(device, Array(100).fill(part))
    each(device)
    await device.queue.onSubmittedWorkDone()
  }
  // works has the card do what it is handed until the picture is there, or is not.
  const works = async (drawn, each = () => {}) => {
    let over = false
    drawn.catch(() => {}).finally(() => (over = true))
    for (; !over; await settled()) {
      await cards.at(-1)?.work()
      each()
    }
    return drawn
  }

  it('hands a slow card its work in short portions, and says how far a step is', async () => {
    paints = slowly()
    const told = []
    await works(engine.draw(WHAT, { tell: ({ stage, step, picture }) => stage === 'draws' && told.push([step, !!picture]) }))
    const steps = told.map(([step]) => step)
    expect(steps).toEqual(steps.toSorted((a, b) => a - b))
    expect(steps.filter((step) => step > 1 && step < 2).length).toBeGreaterThan(30)
    expect(steps.at(-1)).toBe(4)
    expect(told.filter(([, picture]) => picture).map(([step]) => step)).toEqual([1, 2, 3])
    expect(Math.max(...cards[0].portions.map((names) => names.length))).toBe(2)
  })

  it('reads words again that the card had left in the middle', async () => {
    reads = (device) => list(device, Array(100).fill(part))
    const stop = new AbortController()
    const drawn = engine.draw(WHAT, { signal: stop.signal })
    await expect(works(drawn, () => cards[0]?.portions.length === 20 && stop.abort(new Error('enough')))).rejects.toThrow('enough')
    expect(cards[0].portions.length).toBeLessThan(24)
    noted()
    await works(engine.draw(WHAT))
    expect(noted()).toEqual(['A red kettle', 'reads paints', 'seed 7'])
  })

  it('leaves a step at once when nobody waits for the picture any more, and draws the next one', async () => {
    paints = slowly()
    const stop = new AbortController()
    const drawn = engine.draw(WHAT, { signal: stop.signal })
    await expect(works(drawn, () => cards[0]?.portions.length === 60 && stop.abort(new Error('enough')))).rejects.toThrow('enough')
    expect(cards[0].portions.length).toBeLessThan(64) // of the 200 of a whole picture
    expect(await works(engine.draw(WHAT))).toMatchObject({ width: 512, turns: false })
    expect(cards).toHaveLength(1)
  })

  it('says any other fault as it is, and stops when nobody waits for the picture any more', async () => {
    paints = async () => {
      throw new Error('The model’s file is damaged.')
    }
    await expect(engine.draw(WHAT)).rejects.toThrow('The model’s file is damaged.')
    expect(cards).toHaveLength(1)
    const stop = new AbortController()
    paints = async () => stop.abort(new Error('enough'))
    await expect(engine.draw(WHAT, { signal: stop.signal })).rejects.toThrow('enough')
    expect(cards).toHaveLength(1)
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

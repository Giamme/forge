// graph.js: what ComfyUI is told to do, a graph of nodes {id: {class_type, inputs}} in which an input is a value or
// [the id of the node it comes from, which of its outputs]. Imagine takes the graph that the person ran there last and
// changes its words, its seeds and its size, or makes the plainest one for a model that is there.
const WORDS = ['text', 't5xxl', 'clip_l', 'clip_g', 'text_g', 'text_l', 'prompt', 'string', 'value'] // inputs that hold them
const TOWARDS = ['positive', 'guider', 'conditioning', 'cond1', 'text', 't5xxl', 'prompt', 'string', 'value'] // links that lead to them
const SEEDS = ['seed', 'noise_seed']
const DEEP = 16

const linked = (graph, input) => (Array.isArray(input) && graph[input[0]] ? String(input[0]) : null)
const isNumber = (value) => typeof value === 'number'

// wordsAt answers the inputs that hold the words which a node is told to draw: [[the node's id, the input]…].
function wordsAt(graph, id, deep = 0) {
  if (deep > DEEP) return []
  const { inputs } = graph[id]
  const own = WORDS.filter((name) => typeof inputs[name] === 'string').map((name) => [id, name])
  if (own.length) return own
  for (const name of TOWARDS) {
    const from = linked(graph, inputs[name])
    const found = from ? wordsAt(graph, from, deep + 1) : []
    if (found.length) return found
  }
  return []
}

// understand answers what of a graph is what: {words, seeds, sizes, shows: places in it, says (the words that are there),
// model (the file it draws with), kind}. It answers null for a graph that draws no picture from words.
export function understand(graph) {
  if (typeof graph !== 'object' || !graph) return null
  const nodes = Object.entries(graph).filter(([, node]) => node && typeof node.inputs === 'object')
  const of = (test) => nodes.filter(([, node]) => test(node)).map(([id]) => id)
  const shows = of(({ class_type: kind, inputs }) => /^(Save|Preview)Image/.test(kind) && Array.isArray(inputs.images))
  const words = []
  for (const id of of(({ class_type: kind, inputs }) => /Sampler/i.test(kind) && (inputs.positive ?? inputs.guider))) words.push(...wordsAt(graph, id))
  if (!shows.length || !words.length) return null
  const seeds = nodes.flatMap(([id, { inputs }]) => SEEDS.filter((name) => isNumber(inputs[name])).map((name) => [id, name]))
  const sizes = of(({ class_type: kind, inputs }) => /^Empty|^ModelSampling|Scheduler$/.test(kind) && isNumber(inputs.width) && isNumber(inputs.height))
  const files = nodes.flatMap(([, { inputs }]) => ['ckpt_name', 'unet_name', 'model_name'].map((name) => inputs[name])).filter((name) => typeof name === 'string')
  const unlike = [...new Map(words.map((place) => [place.join('.'), place])).values()]
  return { words: unlike, seeds, sizes, shows, says: graph[unlike[0][0]].inputs[unlike[0][1]], model: nameOf(files[0] ?? '') }
}

// nameOf is a model's file as a person says it: flux/flux1-dev-fp8.safetensors is flux1-dev-fp8.
export const nameOf = (file) => file.split(/[\\/]/).at(-1).replace(/\.(safetensors|sft|ckpt|gguf|pt|pth|bin)$/i, '')

// filled is a graph for one picture of these words. It keeps nothing in ComfyUI's folder of results.
export function filled(graph, { words, width, height, seed }) {
  const next = structuredClone(graph)
  const what = understand(next)
  for (const [id, name] of what.words) next[id].inputs[name] = words
  for (const [id, name] of what.seeds) next[id].inputs[name] = seed
  for (const id of what.sizes) {
    Object.assign(next[id].inputs, { width, height })
    if (isNumber(next[id].inputs.batch_size)) next[id].inputs.batch_size = 1
  }
  for (const id of what.shows) next[id] = { class_type: 'PreviewImage', inputs: { images: next[id].inputs.images } }
  return next
}

// How a model is asked that says in its name what it is made from.
const WAYS = [
  [/schnell|flux.*(turbo|lightning)/i, { steps: 4, cfg: 1, sampler_name: 'euler', scheduler: 'simple' }],
  [/flux/i, { steps: 20, cfg: 1, sampler_name: 'euler', scheduler: 'simple' }],
  [/lightning|turbo|lcm|hyper/i, { steps: 6, cfg: 1.5, sampler_name: 'euler', scheduler: 'sgm_uniform' }],
  [/sd3/i, { steps: 28, cfg: 4.5, sampler_name: 'dpmpp_2m', scheduler: 'sgm_uniform' }],
]
const USUAL = { steps: 28, cfg: 6, sampler_name: 'dpmpp_2m', scheduler: 'karras' }

// plain is the graph of the first example of ComfyUI, for one of the models in its folder of checkpoints.
export function plain(checkpoint) {
  const [, way] = WAYS.find(([like]) => like.test(checkpoint)) ?? [null, USUAL]
  return {
    1: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: checkpoint } },
    2: { class_type: 'CLIPTextEncode', inputs: { text: '', clip: ['1', 1] } },
    3: { class_type: 'CLIPTextEncode', inputs: { text: way.cfg > 1 ? 'blurry, low quality, watermark, text' : '', clip: ['1', 1] } },
    4: { class_type: /flux|sd3/i.test(checkpoint) ? 'EmptySD3LatentImage' : 'EmptyLatentImage', inputs: { width: 1024, height: 1024, batch_size: 1 } },
    5: { class_type: 'KSampler', inputs: { ...way, seed: 0, denoise: 1, model: ['1', 0], positive: ['2', 0], negative: ['3', 0], latent_image: ['4', 0] } },
    6: { class_type: 'VAEDecode', inputs: { samples: ['5', 0], vae: ['1', 2] } },
    7: { class_type: 'PreviewImage', inputs: { images: ['6', 0] } },
  }
}

// sameWay says whether two graphs differ in nothing but their words, seeds and size.
export function sameWay(a, b) {
  const as = { words: '', width: 0, height: 0, seed: 0 }
  return JSON.stringify(filled(a, as)) === JSON.stringify(filled(b, as))
}

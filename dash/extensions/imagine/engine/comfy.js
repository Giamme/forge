// comfy.js: ComfyUI, when the person runs it: its models draw as Imagine's own does. The app makes the calls (the manifest's
// "local"). It tells nothing over them of how far it is, so a drawing there says how long it has been at it.
import { filled, nameOf, plain, sameWay, understand } from './graph.js'

const AGAIN = 700 // ms between two looks whether a picture is done
const LAST = 40 // runs of the person's that are looked at
const MINE = 'forge-imagine' // whom ComfyUI takes the runs from here to be by
const WAYS = { key: 'comfyui', scope: 'global' } // where the way that was picked is kept

const STANDS = { missing: 'ComfyUI does not run on this computer.', locked: 'ComfyUI wants a key.', off: 'ComfyUI is switched off for Imagine: see its page under Manage.' }

const wait = (ms, signal) =>
  new Promise((done, stop) => {
    const over = () => (clearTimeout(timer), stop(signal.reason))
    const timer = setTimeout(() => (signal?.removeEventListener('abort', over), done()), ms)
    if (signal?.aborted) over()
    else signal?.addEventListener('abort', over, { once: true })
  })

export class Comfy {
  constructor(bridge, { every = AGAIN } = {}) {
    this.id = 'comfyui'
    this.name = 'ComfyUI'
    this.bridge = bridge
    this.program = bridge.local('comfyui')
    this.every = every
  }

  async missing() {
    const { state } = await this.program.status()
    if (state !== 'running') return STANDS[state]
    const { ways } = await this.ways()
    return ways.length ? null : 'ComfyUI has no model yet that draws from words.'
  }

  // ways answers how it can draw: {ways: [{id, title, about, graph}], picked (an id)}. First come the person's own graphs, the
  // newest first, each once, then the plain way with every checkpoint that is there. What was picked stays, also when
  // ComfyUI has started anew since and knows no run any more.
  async ways() {
    const [runs, names, { value: kept }] = await Promise.all([
      this.program.json(`/history?max_items=${LAST}`).catch(() => ({})),
      this.program.json('/models/checkpoints').catch(() => []),
      this.bridge.store.get(WAYS),
    ])
    const ways = []
    const own = Object.values(runs)
      .toSorted((a, b) => (b.prompt?.[0] ?? 0) - (a.prompt?.[0] ?? 0))
      .filter(({ prompt }) => prompt?.[3]?.client_id !== MINE)
      .map(({ prompt }) => prompt?.[2])
    for (const graph of [...own, kept?.graph]) {
      const what = understand(graph)
      if (!what || ways.some((way) => sameWay(way.graph, graph))) continue
      const nodes = Object.keys(graph).length
      ways.push({ id: `run-${ways.length + 1}`, title: `Your workflow${what.model ? ` with ${what.model}` : ''}`, about: `${nodes} nodes, as you ran it there`, graph })
    }
    for (const name of Array.isArray(names) ? names : []) ways.push({ id: name, title: nameOf(name), about: 'The plain way', graph: plain(name) })
    const picked = kept && ways.find((way) => (kept.graph ? sameWay(way.graph, kept.graph) : way.id === kept.id))
    return { ways, picked: (picked ?? ways[0])?.id ?? null }
  }

  async pick({ id, graph }) {
    await this.bridge.store.set({ ...WAYS, value: id.startsWith('run-') ? { graph } : { id } })
  }

  async draw({ words, width, height, seed }, { signal, tell = () => {} } = {}) {
    tell({ stage: 'waits' })
    const { ways, picked } = await this.ways()
    const way = ways.find(({ id }) => id === picked)
    if (!way) throw new Error((await this.missing()) ?? 'ComfyUI has no model that draws.')
    const id = crypto.randomUUID()
    const { status, answer } = await this.post('/prompt', { prompt: filled(way.graph, { words, width, height, seed }), prompt_id: id, client_id: MINE })
    if (status !== 200) throw new Error(refusal(answer))
    try {
      const run = await this.done(answer.prompt_id ?? id, { signal, tell })
      const [picture] = Object.values(run.outputs).flatMap(({ images = [] }) => images)
      if (!picture) throw new Error('ComfyUI made no picture of it.')
      const at = new URLSearchParams({ filename: picture.filename, subfolder: picture.subfolder ?? '', type: picture.type ?? 'temp' })
      const got = await this.program.fetch(`/view?${at}`)
      if (!got.ok) throw new Error(`ComfyUI did not hand over the picture: ${got.status}`)
      return { blob: new Blob([await got.arrayBuffer()], { type: got.headers.get('content-type') || 'image/png' }), model: understand(way.graph).model || 'ComfyUI' }
    } catch (error) {
      if (signal?.aborted) await this.leave(answer.prompt_id ?? id)
      throw error
    }
  }

  // done waits for a run to end, and answers it.
  async done(id, { signal, tell }) {
    let began = 0
    for (;;) {
      await wait(this.every, signal)
      const { [id]: run } = await this.program.json(`/history/${id}`, { signal })
      const said = run?.status?.messages?.find(([kind]) => kind === 'execution_error')?.[1]
      if (said || run?.status?.status_str === 'error') throw new Error(`ComfyUI stopped${said?.node_type ? ` at ${said.node_type}` : ''}: ${said?.exception_message?.trim() || 'it does not say why'}`)
      if (run?.outputs && (run.status?.completed ?? true)) return run
      if (began) continue
      const { queue_running: now = [] } = await this.program.json('/queue', { signal })
      if (now.some((one) => one[1] === id)) {
        began = Date.now()
        tell({ stage: 'draws' })
      }
    }
  }

  // leave has it go no further with a run, whether that has begun or waits for its turn.
  async leave(id) {
    await Promise.allSettled([this.post('/queue', { delete: [id] }), this.post('/interrupt', { prompt_id: id })])
  }

  async post(path, body) {
    const answer = await this.program.fetch(path, { method: 'POST', body })
    return { status: answer.status, answer: await answer.json().catch(() => null) }
  }

  close() {}
}

// refusal says why ComfyUI did not take a graph, in its own words.
function refusal(answer) {
  const nodes = Object.values(answer?.node_errors ?? {})
  const [first] = nodes.flatMap(({ class_type: kind, errors = [] }) => errors.map(({ message, details }) => `${kind}: ${message}${details ? `, ${details}` : ''}`))
  return `ComfyUI does not take it. ${first ?? answer?.error?.message ?? 'It does not say why.'}`
}

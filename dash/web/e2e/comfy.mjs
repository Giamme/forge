// A stand-in for ComfyUI, for the browser pass and to try Imagine by hand: it answers over HTTP as ComfyUI does, and draws
// no picture that is worth a look, but one of the size it is asked for, in colours that come from the seed. It writes PNG
// files by itself. Started by itself (`node comfy.mjs 8188`) it stays; the pass has it on a port of its own.
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'
import { crc32, deflateSync } from 'node:zlib'

const CHECKPOINTS = ['dreams-xl-lightning.safetensors', 'sketch_v1-5.safetensors']

// png is a picture of some bands that lean to one side. With level 0 its file is as heavy as such a picture can be.
export function png(width, height, seed, { level = 1 } = {}) {
  const rows = Buffer.alloc((width * 3 + 1) * height)
  const color = (i) => [0, 1, 2].map((c) => 60 + ((seed * (c + 3) * 37 + i * (41 + c * 23)) % 170))
  for (let y = 0, at = 0; y < height; y++) {
    rows[at++] = 0
    for (let x = 0; x < width; x++) {
      const [r, g, b] = color(Math.floor(((x + y * 0.6) / (width + height * 0.6)) * 7))
      rows[at++] = r
      rows[at++] = g
      rows[at++] = b
    }
  }
  const part = (kind, data) => {
    const body = Buffer.concat([Buffer.from(kind, 'latin1'), data])
    const [long, sum] = [Buffer.alloc(4), Buffer.alloc(4)]
    long.writeUInt32BE(data.length)
    sum.writeUInt32BE(crc32(body))
    return Buffer.concat([long, body, sum])
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(width, 0)
  head.writeUInt32BE(height, 4)
  head.set([8, 2, 0, 0, 0], 8)
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part('IHDR', head), part('IDAT', deflateSync(rows, { level })), part('IEND', Buffer.alloc(0))])
}

// comfy starts it: {port, asked (the graphs it was sent), stopped (the ids), slow: ms that a picture takes, hold: whether it
// waits for go(), close()}. draw(what) may answer the bytes of another picture.
export async function comfy({ port = 0, slow = 300, draw = ({ width, height, seed }) => png(width, height, seed) } = {}) {
  const it = { asked: [], stopped: [], slow, hold: false, checkpoints: [...CHECKPOINTS] }
  const history = new Map() // id -> what ComfyUI says of a run that is over
  const pictures = new Map()
  let line = []
  let number = 0
  let busy = null
  const over = (run, status, outputs = {}) => history.set(run.id, { prompt: [run.number, run.id, run.graph, { client_id: run.client }, []], outputs, status })
  const next = async () => {
    if (busy || !line.length) return
    busy = line.shift()
    const run = busy
    const end = Date.now() + it.slow
    while ((it.hold || Date.now() < end) && !run.stopped) await new Promise((done) => setTimeout(done, 25))
    if (run.stopped) over(run, { status_str: 'error', completed: false, messages: [['execution_interrupted', { prompt_id: run.id }]] })
    else {
      const inputs = Object.values(run.graph).map((node) => node.inputs)
      const { width, height } = inputs.find((one) => one.width && one.height) ?? { width: 512, height: 512 }
      const seed = Number(inputs.find((one) => one.seed !== undefined)?.seed ?? 1)
      const words = inputs.map((one) => one.text).find((text) => typeof text === 'string' && text) ?? ''
      const name = `ComfyUI_temp_${String(run.number).padStart(5, '0')}_.png`
      pictures.set(name, await draw({ width, height, seed, words }))
      over(run, { status_str: 'success', completed: true, messages: [] }, { 7: { images: [{ filename: name, subfolder: '', type: 'temp' }] } })
    }
    busy = null
    next()
  }
  const server = createServer(async (request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1')
    const json = (value, status = 200) => response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(value))
    const body = JSON.parse(Buffer.concat(await request.toArray()).toString() || 'null')
    const path = `${request.method} ${url.pathname}`
    if (path === 'GET /system_stats') return json({ system: { os: 'linux', comfyui_version: '0.50.0' }, devices: [] })
    if (path === 'GET /models/checkpoints') return json(it.checkpoints)
    if (path === 'GET /queue') return json({ queue_running: busy ? [[busy.number, busy.id, busy.graph, {}, []]] : [], queue_pending: line.map((run) => [run.number, run.id, run.graph, {}, []]) })
    if (path === 'GET /history') return json(Object.fromEntries([...history].slice(-Number(url.searchParams.get('max_items') ?? 200))))
    if (path.startsWith('GET /history/')) {
      const id = decodeURIComponent(url.pathname.slice(9))
      return json(history.has(id) ? { [id]: history.get(id) } : {})
    }
    if (path === 'GET /view' && pictures.has(url.searchParams.get('filename'))) return response.writeHead(200, { 'Content-Type': 'image/png' }).end(pictures.get(url.searchParams.get('filename')))
    if (path === 'POST /prompt') {
      const loader = Object.values(body.prompt).find((node) => node.class_type === 'CheckpointLoaderSimple')
      if (loader && !it.checkpoints.includes(loader.inputs.ckpt_name)) return json({ error: { type: 'prompt_outputs_failed_validation', message: 'Prompt outputs failed validation', details: '' }, node_errors: { 1: { class_type: 'CheckpointLoaderSimple', errors: [{ message: 'Value not in list', details: `ckpt_name: '${loader.inputs.ckpt_name}'` }] } } }, 400)
      const run = { id: body.prompt_id ?? randomUUID(), number: ++number, graph: body.prompt, client: body.client_id }
      it.asked.push(run)
      line.push(run)
      next()
      return json({ prompt_id: run.id, number: run.number, node_errors: {} })
    }
    if (path === 'POST /queue') {
      line = line.filter(({ id }) => !body.delete?.includes(id))
      return json({})
    }
    if (path === 'POST /interrupt') {
      if (busy && (!body?.prompt_id || body.prompt_id === busy.id)) {
        busy.stopped = true
        it.stopped.push(busy.id)
      }
      return json({})
    }
    response.writeHead(404).end()
  })
  it.port = await new Promise((done, stop) => server.once('error', stop).listen(port, '127.0.0.1', () => done(server.address().port)))
  it.close = () => {
    server.closeAllConnections()
    return new Promise((done) => server.close(done))
  }
  return it
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) console.log(`listens on ${(await comfy({ port: Number(process.argv[2] ?? 8188), slow: 2500 })).port}`)

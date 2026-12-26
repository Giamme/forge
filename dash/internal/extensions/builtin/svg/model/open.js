// open.js: the model, from the disk onto the graphics card.
import { FILES, MODEL, WEIGHTS, whyNot } from './about.js'
import { Spelling } from './spell.js'
import { Writer } from './writer.js'

// bytesOf reads a file whole; read is told of each part that came. It reads by a reader: WebKit, which draws forge's own
// window on a Mac and on Linux, has no `for await` over what an answer brings.
async function bytesOf(address, read) {
  const answer = await fetch(address)
  if (!answer.ok) throw new Error(`The model’s file ${address.split('/').at(-1)} cannot be read`)
  const all = new Uint8Array(Number(answer.headers.get('content-length')))
  const parts = answer.body.getReader()
  let at = 0
  for (let part = await parts.read(); !part.done; part = await parts.read()) {
    all.set(part.value, at)
    at += part.value.length
    read(part.value.length)
  }
  return all
}

// open answers {writer, spelling, close}; on is told how much of it is read, from 0 to 1.
export async function open(bridge, on = () => {}) {
  const why = whyNot(await bridge.models.device())
  if (why) throw new Error(why)
  const { size, files, file } = await bridge.models.open(MODEL)
  let have = 0
  const bytes = (path) => bytesOf(file(path), (n) => on(Math.min(1, (have += n) / size)))
  const spelling = new Spelling(JSON.parse(new TextDecoder().decode(await bytes(FILES.spell))))
  const ort = await import('../vendor/ort.webgpu.bundle.min.mjs')
  if (!ort.env.wasm.wasmBinary) Object.assign(ort.env.wasm, { wasmBinary: await bytes(FILES.engine), numThreads: 1 })
  const parts = {}
  const close = () => Promise.all(Object.values(parts).map((part) => part.release()))
  try {
    for (const name of ['know', 'see', 'write']) {
      const graph = FILES[name]
      const weights = graph + WEIGHTS
      parts[name] = await ort.InferenceSession.create(await bytes(graph), {
        executionProviders: ['webgpu'],
        logSeverityLevel: 3, // errors: it warns of every small part that it leaves to the processor
        ...(files.includes(weights) && { externalData: [{ path: weights.split('/').at(-1), data: await bytes(weights) }] }),
        // What it sees is put together with what it is asked, here; all else stays on the card.
        ...(name !== 'see' && { preferredOutputLocation: 'gpu-buffer' }),
      })
    }
    return { writer: new Writer(ort, parts), spelling, close }
  } catch (error) {
    await close()
    throw error
  }
}

// worker.js: the thread in which the model speaks, so that the page stays quick. What it is told:
//   {open: {file: address}}                      where each file of the model is
//   {say: {id, text, voice, words}}              speak a text: a {id, piece: {samples, marks}} for each sentence, then {id, done}
//   {reads: {id, text, voice, words}}            only how it would be read: {id, done: {text, guessed}}
//   {stop: id}                                   no more of it: {id, done} comes after the sentence that it is at
// What fails is {id, wrong}; one that failed to open is {wrong}.
import * as ort from '../vendor/ort.wasm.bundle.min.mjs'
import { level } from '../sound/level.js'
import { FILES } from './about.js'
import { Voice } from './voice.js'
import { VOICES } from './voices.js'

const stopped = new Set()
let model = null
let line = Promise.resolve()

const turn = () => new Promise((done) => setTimeout(done)) // lets what came meanwhile in, such as a stop

async function open(files) {
  const read = async (path) => {
    const answer = await fetch(files[path])
    if (!answer.ok) throw new Error(`The voices’ file ${path} cannot be read`)
    return answer.arrayBuffer()
  }
  // It takes half of the processor's cores, four at most, where the browser gives this page threads that share memory (the
  // capability threads), and one elsewhere.
  ort.env.wasm.wasmBinary = await read(FILES.engine)
  return Voice.open(ort, read)
}

async function say({ id, text, voice, words }) {
  const speaks = await model
  const { gain } = VOICES.find((one) => one.id === voice)
  const pieces = speaks.say(text, voice, words)
  for (;;) {
    await turn()
    if (stopped.delete(id)) break
    const { done, value } = await pieces.next()
    if (done) break
    const samples = level(value.samples, gain)
    postMessage({ id, piece: { samples, marks: value.marks } }, [samples.buffer])
  }
  await pieces.return()
  postMessage({ id, done: true })
}

async function reads({ id, text, voice, words }) {
  postMessage({ id, done: await (await model).reads(text, voice, words) })
}

self.onmessage = ({ data }) => {
  if (data.stop) stopped.add(data.stop)
  if (data.open) {
    model = open(data.open)
    model.catch((error) => postMessage({ wrong: error.message }))
  }
  const work = data.say ?? data.reads
  if (!work) return
  line = line.then(() => (data.say ? say : reads)(work)).catch((error) => postMessage({ id: work.id, wrong: error.message }))
}

// worker.js: does what takes long when a file is read, in a thread of its own. It is told { id, kind, what }, where kind is
// one of WORK, and answers { id, made } or { id, wrong }.
import { WORK } from './work.js'

addEventListener('message', async ({ data: { id, kind, what } }) => {
  try {
    const { made, memory } = await WORK[kind](what)
    postMessage({ id, made }, memory)
  } catch (error) {
    postMessage({ id, wrong: String(error?.message ?? error) })
  }
})

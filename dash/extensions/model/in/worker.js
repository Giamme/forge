// worker.js: reads the text of a large .obj in a thread of its own. It is told { bytes } and answers { bodies } or { wrong }.
import { textOf } from './obj.js'

addEventListener('message', ({ data: { bytes } }) => {
  try {
    const { bodies, memory } = textOf(bytes)
    postMessage({ bodies }, memory)
  } catch (error) {
    postMessage({ wrong: String(error?.message ?? error) })
  }
})

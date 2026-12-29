// worker.js: the tracer in a thread of its own, so that the page stays quick. It is told {id, pixels: {width, height,
// data}, settings}, or without pixels to trace the last picture again, and answers {id, stage, share} on the way and
// {id, done} or {id, wrong} at the end. A newer order makes an older one that has not begun void: {id, late}.
import { trace } from './trace.js'

let [last, waiting] = [null, null]

function next() {
  const { id, settings } = waiting
  waiting = null
  try {
    postMessage({ id, done: trace(last, settings, (stage, share = 0) => postMessage({ id, stage, share })) })
  } catch (error) {
    postMessage({ id, wrong: String(error?.message ?? error) })
  }
}

addEventListener('message', ({ data: { id, pixels, settings } }) => {
  if (pixels) last = { width: pixels.width, height: pixels.height, data: new Uint8ClampedArray(pixels.data) }
  if (waiting) postMessage({ id: waiting.id, late: true })
  // After the messages that are here already, so that only the newest of them is worked on.
  else setTimeout(next)
  waiting = { id, settings }
})

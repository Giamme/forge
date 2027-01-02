// worker.js: makes textures in a thread of its own, so that the page stays quick. It is told { id, order } and answers
// { id, made } or { id, wrong } (brush.js); { leave } is the key of a body that no object has any more.
import { Brush, memoryOf } from './brush.js'

const brush = new Brush()

addEventListener('message', ({ data: { id, order, leave } }) => {
  if (leave) return brush.leave(leave)
  try {
    const made = brush.make(order)
    postMessage({ id, made }, memoryOf(made))
  } catch (error) {
    postMessage({ id, wrong: String(error?.message ?? error) })
  }
})

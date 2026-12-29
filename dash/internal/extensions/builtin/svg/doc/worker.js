// worker.js: work.js in a thread of its own. It is told {id, what, order}, and answers {id, done} or {id, wrong}.
import '../view/letters.js'
import * as work from './work.js'

addEventListener('message', ({ data: { id, what, order } }) => {
  try {
    postMessage({ id, done: work[what](order) })
  } catch (error) {
    postMessage({ id, wrong: String(error?.message ?? error) })
  }
})

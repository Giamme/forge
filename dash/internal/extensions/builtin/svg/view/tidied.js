// tidied.js: a tidy-up that is looked at before it is offered: the drawing after it looks as it did before.
import { digitsFor } from '../geo/number.js'
import { viewOf } from '../doc/measure.js'
import { tidy } from '../doc/tidy.js'
import { alike } from './picture.js'

// tidied answers what tidy does, {drawing, saved, did}, with as few decimals as look the same. One that never does
// leaves the drawing as it is.
export async function tidied(drawing, { skip = [], lines } = {}) {
  const { width, height } = viewOf(drawing)
  const digits = digitsFor(Math.max(width, height))
  const ways = skip.includes('numbers') ? [{}] : [{}, { digits: digits + 1 }, { digits: digits + 2 }, { skip: ['numbers'] }]
  for (const way of ways) {
    const done = tidy(drawing, { ...way, skip: [...skip, ...(way.skip ?? [])], lines })
    if (done.drawing.text === drawing.text || (await alike(drawing, done.drawing))) return done
  }
  return { drawing, saved: 0, did: [] }
}

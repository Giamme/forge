// tidied.js: a tidy-up that is looked at before it is offered: the drawing after it looks as it did before.
import { digitsFor } from '../geo/number.js'
import { viewOf } from '../doc/measure.js'
import { alike } from './picture.js'

// little is what no file is written again for: a character or two in a small one.
const little = (saved, size) => saved < 100 && saved < size / 100

// tidied answers what tidy does, {drawing, saved, did}, with as few decimals as look the same. One that never does, or
// that comes to next to nothing, leaves the drawing as it is.
export async function tidied(aside, drawing, { skip = [], lines } = {}) {
  const { width, height } = viewOf(drawing)
  const digits = digitsFor(Math.max(width, height))
  const ways = skip.includes('numbers') ? [{}] : [{}, { digits: digits + 1 }, { digits: digits + 2 }, { skip: ['numbers'] }]
  for (const way of ways) {
    const done = await aside.tidy(drawing, { ...way, skip: [...skip, ...(way.skip ?? [])], lines })
    if (lines === undefined && little(done.saved, drawing.text.length)) break
    if (done.drawing.text === drawing.text || (await alike(drawing, done.drawing))) return done
  }
  return { drawing, saved: 0, did: [] }
}

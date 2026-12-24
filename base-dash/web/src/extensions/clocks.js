// clocks.js: the clocks of an extension's page, for the tests that have such a page. It looks for news every few seconds
// as long as it is open, and hears some of what it asked for a moment later. Here it is shut with the last test of a file:
// after that its clocks would find no document any more.
import { afterAll } from 'vitest'

const stops = []
for (const [begin, end] of [['setInterval', 'clearInterval'], ['setTimeout', 'clearTimeout']]) {
  const does = globalThis[begin]
  globalThis[begin] = window[begin] = (...args) => {
    const id = does(...args)
    stops.push(() => globalThis[end](id))
    return id
  }
}
afterAll(() => stops.forEach((stop) => stop()))

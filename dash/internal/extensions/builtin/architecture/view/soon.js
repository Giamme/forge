// soon.js: work that can wait a moment, so that many asks make one of it.

// soon answers a function that has the work done so many ms after it is first asked for, once for all who ask
// until then.
export function soon(work, ms) {
  let timer = 0
  return () => {
    timer ||= setTimeout(() => {
      timer = 0
      work()
    }, ms)
  }
}

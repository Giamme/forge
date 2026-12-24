// soon.js: work that can wait a moment, so that many changes make one of it.

// soon answers a function that has the work done so many ms after it is first asked for, once for all who ask
// until then. It does not wait for quiet: while the pointer moves there is none.
export function soon(work, ms) {
  let timer = 0
  return () => {
    timer ||= setTimeout(() => {
      timer = 0
      work()
    }, ms)
  }
}

// idle has work done when the page has nothing else to do, and answers a function that calls it off. A page that is busy with
// every frame never has such a moment: after LONGEST ms it is done all the same. WebKit, which draws the app's own window on
// macOS and Linux, does not say when that is: there it is a moment later.
const LONGEST = 400
export function idle(work) {
  if (!globalThis.requestIdleCallback) {
    const timer = setTimeout(work, 16)
    return () => clearTimeout(timer)
  }
  const asked = requestIdleCallback(() => work(), { timeout: LONGEST })
  return () => cancelIdleCallback(asked)
}

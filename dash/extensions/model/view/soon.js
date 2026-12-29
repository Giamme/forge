// soon.js: work that can wait a moment, so that many changes make one of it.

// soon answers a function that has the work done so many ms after it is first asked for, once for all who ask until then.
// It does not wait for quiet: while the pointer moves there is none.
export function soon(work, ms) {
  let timer = 0
  return () => {
    timer ||= setTimeout(() => {
      timer = 0
      work()
    }, ms)
  }
}

// idle runs work when the page has nothing else to do, and not before what is new in it was drawn. A browser that does not
// say when that is, as WebKit, gets a moment for it.
export const idle = (work) => requestAnimationFrame(() => (globalThis.requestIdleCallback ? requestIdleCallback(work, { timeout: 400 }) : setTimeout(work, 16)))

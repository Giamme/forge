// soon.js: work that can wait a moment, so that many changes make one of it, and long work in bits, so that nobody waits for it.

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
// every frame never has such a moment: after so many ms it is done all the same. WebKit, which draws the app's own window on
// macOS and Linux, does not say when that is: there it is a moment later, once nobody points, scrolls or types any more. work gets
// how long the moment is, where that is known.
const LONGEST = 400
const QUIET = 120 // ms without a hand
let touched = -QUIET
if (!globalThis.requestIdleCallback) for (const name of ['pointermove', 'pointerdown', 'wheel', 'keydown']) globalThis.addEventListener?.(name, () => (touched = performance.now()), { capture: true, passive: true })

export function idle(work, longest = LONGEST) {
  if (!globalThis.requestIdleCallback) {
    const asked = performance.now()
    const look = () => {
      const now = performance.now()
      if (now - touched >= QUIET || now - asked >= longest) work()
      else timer = setTimeout(look, 16)
    }
    let timer = setTimeout(look, 16)
    return () => clearTimeout(timer)
  }
  const asked = requestIdleCallback((left) => work(left), { timeout: longest })
  return () => cancelIdleCallback(asked)
}

// ---- long work, in bits
export { each, sift, whole } from '../doc/bits.js'

// bitByBit has the steps of some work done (a generator, which yields wherever it may be interrupted), for a few ms at a time and
// each time when the page has nothing else to do: a press or a key in between does not wait for all of it. done gets what the
// work answers, or null once isWanted says, at the begin of a bit, that it is for nothing. It answers a function that calls it off.
const BIT = 8
const PAUSE = 100 // ms after which it goes on also in a page that is never quiet
export function bitByBit(steps, done, isWanted = () => true) {
  let callOff
  const go = (left) => {
    if (!isWanted()) {
      steps.return()
      done(null)
      return
    }
    const until = performance.now() + (left && !left.didTimeout ? Math.min(BIT, left.timeRemaining()) : BIT)
    let step
    do step = steps.next()
    while (!step.done && performance.now() < until)
    if (step.done) done(step.value)
    else callOff = idle(go, PAUSE)
  }
  callOff = idle(go)
  return () => {
    callOff()
    steps.return()
  }
}

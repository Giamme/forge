const STEPS = 6

// inSteps calls done after ms, counted by several timers one after the other, unless what it returns is called first.
//
// It is for who gives up on an answer. While the page is busy with its own work, or the computer sleeps, answers wait with
// the timers, and then a timer that is due may come before them: one timer would give up on somebody who had answered. In
// steps a standstill of any length is one of them, and what waited is heard before the next.
export function inSteps(ms: number, done: () => void): () => void {
  let left = STEPS
  let timer: ReturnType<typeof setTimeout>
  const step = () => {
    if (left === 0) return done()
    left -= 1
    timer = setTimeout(step, Math.floor(ms / STEPS))
  }
  step()
  return () => clearTimeout(timer)
}

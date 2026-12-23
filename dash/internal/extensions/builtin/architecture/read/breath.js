// breath.js: work that takes a while stops now and then, so that the page can draw and hear its keys in between.
const BREATH = 14 // ms of work after which the page may draw

// breath lets what waits have its turn.
export const breath = () => new Promise((go) => setTimeout(go))

// pace answers what to await between the pieces of some work: the page goes first whenever BREATH ms went by.
export function pace() {
  let last = performance.now()
  return async () => {
    if (performance.now() - last < BREATH) return
    await breath()
    last = performance.now()
  }
}

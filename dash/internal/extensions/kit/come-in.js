// How a page comes in: once, and whole. It opens by steps: its bare frame, what it says before it knows the project,
// then what the app answers. Each step is there for some hundredths of a second, and that flickers. So the stylesheet
// holds a page back at first (forge-kit.css, fd-come-in), and this ends that as soon as the page stands: it waits for
// nothing the app has at hand, and for a moment nothing changed. After HELD it shows as it is.
const HELD = 400 // ms, the delay of fd-come-in
const REST = 40 // ms without a change

// comeIn has the page come in; waits says whether it still asks for something it opens with.
export function comeIn(waits) {
  const root = document.documentElement
  const began = performance.now()
  let changed = began
  const watching = new MutationObserver(() => (changed = performance.now()))
  watching.observe(root, { subtree: true, childList: true, attributes: true, characterData: true })
  // Held back once only: a page that is hidden and shown again is there at once.
  const there = () => (root.dataset.fdThere = '')
  const look = () => {
    const now = performance.now()
    if (now - began < HELD && (waits() || now - changed < REST)) return void requestAnimationFrame(look)
    watching.disconnect()
    const coming = document.body?.getAnimations?.().find((one) => one.animationName === 'fd-come-in')
    if (!coming) return there()
    if (coming.currentTime < HELD) coming.currentTime = HELD
    coming.finished.then(there, there)
  }
  requestAnimationFrame(look)
}

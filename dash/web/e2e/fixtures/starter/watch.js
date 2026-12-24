// The starter's background page: hidden, with no panel, in the one page the app names their runner. It
// counts forge's runs and keeps the count in its store, where its panels could read it; when a run is
// added it tells the bell, once per count. It says what the starter's mark on a run's row shows (sayMark
// changes it, wait ms late).
import { forge } from './~kit/forge-kit.js'

const hello = await forge.hello
const { runs } = await forge.runs.list()
let count = runs.length
await forge.store.set({ key: 'watched', value: { runs: count } })
forge.on('runs.changed', async ({ runs: now }) => {
  if (!now) return
  const more = now.length > count
  count = now.length
  if (!more) return
  await forge.store.set({ key: 'watched', value: { runs: count } })
  await forge.ui.notify({ key: `runs-${count}`, title: `${count} runs now`, meta: 'Counted by the starter in the background' })
})
await forge.runs.follow()
let mark = { text: 'seen', wait: 0 }
forge.pieces.handle('seen', async (rows) => {
  const { text, wait } = mark
  if (wait) await new Promise((done) => setTimeout(done, wait))
  return rows.map((row) => ({ lamp: 'green', text, title: `Counted by the starter: ${row.goal.slice(0, 60)}` }))
})
window.sayMark = (text, wait = 0) => {
  mark = { text, wait }
  return forge.pieces.changed({ piece: 'seen' })
}
window.backgroundReady = { panel: hello.panel, runs: runs.length }

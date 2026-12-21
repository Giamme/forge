// The CI extension's background page: the workflow runs the user watches, in the picked project, read
// every 30 seconds while any is watched. Each that ended tells the bell once (ui.notify, once per run
// and attempt) and is no longer watched.
import { forge, lampOf, read, setWatched, stateWord, watched } from './ci.js'

const EVERY = 30_000

async function look() {
  const list = await watched()
  if (!list.length) return
  const still = []
  for (const w of list) {
    let run
    try {
      run = await read('run-state', { run: w.id })
    } catch {
      still.push(w) // gh could not say: look again next time
      continue
    }
    if (run.status !== 'completed') {
      still.push(w)
      continue
    }
    const lamp = lampOf(run)
    await forge.ui.notify({
      key: `run-${run.databaseId}-${run.attempt}`,
      title: `${run.workflowName} ${lamp === 'green' ? 'passed' : stateWord(run)}: ${run.displayTitle}`.slice(0, 160),
      meta: run.headBranch,
    })
  }
  if (still.length !== list.length) await setWatched(still)
}

async function loop() {
  try {
    await look()
  } catch {
    // no project picked, or gh is not there: the panels say why
  }
  setTimeout(loop, EVERY)
}
forge.on('store.changed', ({ key }) => {
  if (key === 'watched') void look().catch(() => {})
})
void loop()

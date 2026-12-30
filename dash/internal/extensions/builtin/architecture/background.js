// The page of Architecture that runs while nobody has it open. It says what the app's own pages show of a project's
// architecture, and answers the AI's tools ("tools" in the manifest), on the same model as the map.
import { forge } from './~kit/forge-kit.js'
import { Desks } from './ai/desks.js'
import { toolsOf } from './ai/tools.js'
import { Aside } from './aside.js'
import { FOLDER } from './map/book.js'
import { signsOf } from './signs.js'
import { soon } from './view/soon.js'

const desks = new Desks(new Aside(() => forge.worker('./worker.js', { name: 'reader' })), forge)
forge.pieces.handle(signsOf(desks))
forge.tools.handle(toolsOf(desks, { picture: forge.picture, shown }))

// shown sends an open page to what an AI wants the person to see, and answers whether one took it in, for which it has
// so many milliseconds.
const asked = new Map()
forge.on('bus.message', ({ topic, data }) => topic === 'seen' && asked.get(data.ask)?.(true))
function shown(call, data, ms) {
  const ask = crypto.randomUUID()
  return new Promise((resolve) => {
    asked.set(ask, resolve)
    setTimeout(resolve, ms, false)
    call.bus.send({ topic: 'done', data: { ...data, ask } }).catch(() => resolve(false))
  }).finally(() => asked.delete(ask))
}

// Other words on the map are other marks on the runs, and so is a run that was compared since.
const again = soon(() => forge.pieces.changed().catch(() => {}), 500)
forge.on('files.changed', again)
forge.on('store.changed', ({ key }) => key === 'headlines' && again())
const follow = () => forge.files.watch({ folder: FOLDER }).catch(() => {}) // no project is picked, or it has no map file yet
forge.on('project.changed', follow)
follow()

// What a run does to the architecture is told when it ends, if somebody ought to look: once for each run. The note leads
// to the run on the map. A map that is open, or is opened another way, finds in the store what to offer (main.js).
forge.on('run.ended', async ({ data: { run, project, goal } }) => {
  try {
    const [here, { settings }] = await Promise.all([forge.project.get(), forge.settings.get()])
    if (!settings.tell || !run || here?.root !== project) return
    const said = await desks.at(forge, async (desk) => {
      const pair = (await desk.mapped()) && (await desk.runPair(await desk.run(run)))
      return pair && pair.from !== pair.to ? desk.told(pair) : null
    })
    if (!said?.bad) return
    const title = `${(goal ?? 'The run').split('\n')[0].replace(/([^.])\.$/, '$1').slice(0, 120)} goes against the architecture`
    await forge.store.set({ key: 'ended', scope: 'project', value: { run, title } })
    await forge.ui.notify({ key: `run ${run}`, title, meta: `${said.words}${said.first ? `: ${said.first}` : ''}`.slice(0, 200), panel: 'map', context: { run } })
  } catch (error) {
    console.error(error) // the run's own page still says it
  }
})

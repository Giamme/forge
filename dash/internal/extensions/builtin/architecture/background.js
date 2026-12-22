// The page of Architecture that runs while nobody has it open. It says what the app's own pages show of a project's
// architecture, and answers the AI's tools ("tools" in the manifest), on the same model as the map.
import { forge } from './~kit/forge-kit.js'
import { Desks } from './ai/desks.js'
import { FOLDER } from './map/book.js'
import { signsOf } from './signs.js'
import { soon } from './view/soon.js'

const desks = new Desks()
forge.pieces.handle(signsOf(desks))

// Other words on the map are other marks on the runs, and so is a run that was compared since.
const again = soon(() => forge.pieces.changed().catch(() => {}), 500)
forge.on('files.changed', again)
forge.on('store.changed', ({ key }) => key === 'headlines' && again())
const follow = () => forge.files.watch({ folder: FOLDER }).catch(() => {}) // no project is picked, or it has no map file yet
forge.on('project.changed', follow)
follow()

// What a run does to the architecture is told when it ends, if somebody ought to look: once for each run.
forge.on('run.ended', async ({ data: { run, project } }) => {
  try {
    const [here, { settings }] = await Promise.all([forge.project.get(), forge.settings.get()])
    if (!settings.tell || !run || here?.root !== project) return
    const said = await desks.at(forge, async (desk) => {
      const pair = (await desk.mapped()) && (await desk.runPair(await desk.run(run)))
      return pair && pair.from !== pair.to ? desk.told(pair) : null
    })
    if (said?.bad) await forge.ui.notify({ key: `run ${run}`, title: `The run goes against the architecture: ${said.words}`.slice(0, 200), meta: (said.first ?? '').slice(0, 200) })
  } catch (error) {
    console.error(error) // the run's own page still says it
  }
})

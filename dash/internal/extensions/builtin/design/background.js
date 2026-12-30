// The page of Design that runs while nobody has it open. It answers the AI's tools ("tools" in the manifest),
// on the same document and with the same drawing as the canvas, and says where in the app's own panels its
// pieces show: on the runs whose goal names a board of the project, and on the projects that have one.
import { forge } from './~kit/forge-kit.js'
import { showing } from './~kit/show.js'
import { Desk } from './ai/desk.js'
import { toolsOf } from './ai/tools.js'
import { boardsOf, FOLDER } from './doc/board.js'
import { boardIn } from './doc/goal.js'

const desk = new Desk(document.body)

forge.tools.handle(toolsOf(desk, { bridge: forge, picture: forge.picture, shown: showing(forge) }))

const onRuns = (say) => async (runs, call) => {
  const boards = await boardsOf(call)
  return runs.map(({ goal }) => {
    const board = boards.find(({ name }) => name === boardIn(goal)?.board)
    return board ? say(board) : null
  })
}
const opens = onRuns(({ title }) => ({ title: `Open its board, ${title}, in Design` }))
forge.pieces.handle({
  run: opens,
  'run-entry': opens,
  frames: onRuns(({ title }) => ({ title: `Design: ${title}` })),
  boards: async (projects, call) => {
    const { length } = (await boardsOf(call)).filter((one) => !one.system)
    return projects.map(() => (length ? {} : null))
  },
})

forge.on('files.changed', ({ paths = [] }) => {
  if (paths.some((path) => /^[^/]+(\/board\.json)?$/.test(path))) forge.pieces.changed().catch(() => {})
})
const follow = () => forge.files.watch({ folder: FOLDER }).catch(() => {}) // no project is picked, or its folder is gone
forge.on('project.changed', follow)
follow()

// The page of SVG Studio that runs while nobody has it open. It answers the AI's tools ("tools" in the manifest), on the
// same drawings and with the same means as the studio, has the small model, for them and for the studio's page, and says
// where in the app's own panels its pieces show: on the runs that changed a drawing, and on the projects that have one.
import { forge } from './~kit/forge-kit.js'
import { showing } from './~kit/show.js'
import { Desk } from './ai/desk.js'
import { toolsOf } from './ai/tools.js'
import { Aside } from './doc/aside.js'
import { changesOf } from './doc/run.js'
import { Door } from './model/door.js'
import { Room } from './model/room.js'
import './view/letters.js'
import { Tracing } from './view/tracing.js'

const aside = new Aside(() => forge.worker('./doc/worker.js', { name: 'drawings' }))
const tracing = new Tracing(() => forge.worker('./trace/worker.js', { name: 'tracer' }))
const room = new Room(forge, { tell: (now) => door.tell({ now }) })
const door = new Door(forge, room)

forge.tools.handle(toolsOf(new Desk(aside), { ...forge, tracing, room, shown: showing(forge) }))

const said = (n) => (n ? { text: `${n}` } : null)
forge.pieces.handle({
  changed: (runs, call) => Promise.all(runs.map(async ({ run }) => said((await changesOf(call, { run })).list.length))),
  drawings: async (projects, call) => {
    const { entries } = await call.files.list({ folder: '.', kinds: ['svg'] })
    return projects.map(() => said(entries.length))
  },
})
forge.on('files.changed', ({ paths = [] }) => {
  if (paths.some((path) => /\.svg$/i.test(path))) forge.pieces.changed({ piece: 'drawings' }).catch(() => {}) // it shows nowhere
})
const follow = () => forge.files.watch({ folder: '.' }).catch(() => {}) // no project is picked, or its folder is gone
forge.on('project.changed', follow)
follow()

// The page of Model that runs while nobody has it open. It answers the AI's tools ("tools" in the manifest), on the same
// models and with the same means as the page, and says where in the app's own panels its pieces show: on the runs that
// changed a model, and on the projects that have one. What draws and joins is large: it is read at the first call.
import { forge } from './~kit/forge-kit.js'
import { FILE } from './doc/doc.js'
import { Library } from './doc/library.js'
import { changesOf } from './doc/run.js'
import { FOLDER } from './doc/steps.js'

// ---- the tools

let tools = null
const load = async () => {
  const [{ Desk }, { toolsOf }, { starterOf }] = await Promise.all([import('./ai/desk.js'), import('./ai/tools.js'), import('./starter/list.js')])
  return toolsOf(new Desk({ worker: forge.worker }), { picture: forge.picture, starter: starterOf, shown })
}
const TOOLS = 'models guide read selection look measure check create add change place group ungroup reparent copy remove rename material world motion animate bring export undo show'
forge.tools.handle(Object.fromEntries(TOOLS.split(' ').map((name) => [name, async (input, call) => (await (tools ??= load()))[name](input, call)])))

// shown asks a page that is open to bring something before the person, and answers whether one did, for which it has so
// many milliseconds.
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

// ---- the pieces

const said = (n) => (n ? { text: `${n}` } : null)
forge.pieces.handle({
  changed: (runs, call) => Promise.all(runs.map(async ({ run }) => said((await changesOf(call, { run })).list.length))),
  models: async (projects, call) => {
    const { length } = await new Library(call).findModels()
    return projects.map(() => said(length))
  },
})
forge.on('files.changed', ({ paths = [] }) => {
  if (paths.some((path) => path.endsWith(`/${FILE}`))) forge.pieces.changed({ piece: 'models' }).catch(() => {}) // it shows nowhere
})
const follow = () => forge.files.watch({ folder: FOLDER }).catch(() => {}) // no project is picked, or its folder is gone
forge.on('project.changed', follow)
follow()

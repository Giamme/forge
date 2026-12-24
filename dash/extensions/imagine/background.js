// The part of Imagine that runs unseen for as long as the app is open: it draws, for the person and for the AI alike, keeps
// what was made, and answers the AI's tools. It also says where in the app's own panels its pieces show: on the runs that
// changed a picture, and on the projects that have one. Only one page of the app has the model in the graphics card's memory.
import { Desk } from './~kit/desk.js'
import { forge } from './~kit/forge-kit.js'
import { Bench } from './ai/bench.js'
import { toolsOf } from './ai/tools.js'
import { Bonsai } from './engine/bonsai.js'
import { Comfy } from './engine/comfy.js'
import { Door } from './engine/door.js'
import { Room } from './engine/room.js'
import { Library } from './library/library.js'
import { SHOWN } from './pictures/project.js'
import { picturesOf } from './pictures/run.js'

const library = new Library(forge)
// ComfyUI is asked first: whoever runs it wants its models.
const room = new Room(forge, { engines: [new Comfy(forge), new Bonsai(forge)], library, tell: () => door.now(), show: (picture) => door.picture(picture) })
const door = new Door(forge, { room, library })
const desk = new Desk((call, project, before) => (before ?? new Bench(project, library)).open(call))

forge.tools.handle(toolsOf(desk, { forge, room, library }))

const said = (n) => (n ? { text: `${n}` } : null)
forge.pieces.handle({
  changed: (runs, call) => Promise.all(runs.map(async ({ run }) => said((await picturesOf(call, { run })).list.length))),
  pictures: async (projects, call) => {
    const { entries } = await call.files.list({ folder: '.', kinds: SHOWN })
    return projects.map(() => said(entries.length))
  },
})

await library.load()

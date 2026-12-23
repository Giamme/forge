// The part of Imagine that runs unseen for as long as the app is open: it draws, for the person and for the AI alike, keeps
// what was made, and answers the AI's tools. Only one page of the app has the model in the graphics card's memory.
import { Desk } from './~kit/desk.js'
import { forge } from './~kit/forge-kit.js'
import { Bench } from './ai/bench.js'
import { toolsOf } from './ai/tools.js'
import { Bonsai } from './engine/bonsai.js'
import { Comfy } from './engine/comfy.js'
import { Door } from './engine/door.js'
import { Room } from './engine/room.js'
import { Library } from './library/library.js'

const library = new Library(forge)
// ComfyUI is asked first: whoever runs it wants its models.
const room = new Room(forge, { engines: [new Comfy(forge), new Bonsai(forge)], library, tell: () => door.now(), show: (picture) => door.picture(picture) })
const door = new Door(forge, { room, library })
const desk = new Desk((call, project, before) => (before ?? new Bench(project, library)).open(call))

forge.tools.handle(toolsOf(desk, { forge, room, library }))
await library.load()

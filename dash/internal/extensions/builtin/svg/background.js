// The page of SVG Studio that runs while nobody has it open. It answers the AI's tools ("tools" in the manifest), on the
// same drawings and with the same means as the studio, and has the small model, for them and for the studio's page.
import { forge } from './~kit/forge-kit.js'
import { Desk } from './ai/desk.js'
import { toolsOf } from './ai/tools.js'
import { Aside } from './doc/aside.js'
import { Door } from './model/door.js'
import { Room } from './model/room.js'
import './view/letters.js'
import { Tracing } from './view/tracing.js'

const aside = new Aside(() => forge.worker('./doc/worker.js', { name: 'drawings' }))
const tracing = new Tracing(() => forge.worker('./trace/worker.js', { name: 'tracer' }))
const room = new Room(forge, { tell: (now) => door.say('model.now', now) })
const door = new Door(forge, room)

forge.tools.handle(toolsOf(new Desk(aside), { ...forge, tracing, room }))

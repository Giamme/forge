// The page of SVG Studio that runs while nobody has it open. It answers the AI's tools ("tools" in the manifest), on the
// same drawings and with the same means as the studio.
import { forge } from './~kit/forge-kit.js'
import { Desk } from './ai/desk.js'
import { toolsOf } from './ai/tools.js'
import { Aside } from './doc/aside.js'
import './view/letters.js'
import { Tracing } from './view/tracing.js'

const { settings } = await forge.hello
const aside = new Aside(() => forge.worker('./doc/worker.js', { name: 'drawings' }))
const tracing = new Tracing(() => forge.worker('./trace/worker.js', { name: 'tracer' }))

forge.tools.handle(toolsOf(new Desk(aside, settings.folder), { ...forge, tracing }))

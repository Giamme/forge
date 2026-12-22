// The page of Design that runs while nobody has it open. It answers the AI's tools ("tools" in the manifest),
// on the same document and with the same drawing as the canvas.
import { forge } from './~kit/forge-kit.js'
import { Desk } from './ai/desk.js'
import { toolsOf } from './ai/tools.js'

const desk = new Desk(document.body)

forge.tools.handle(toolsOf(desk, forge))

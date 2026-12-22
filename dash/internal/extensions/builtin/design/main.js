// Design's page: the board on a canvas between its layers and what a person can say of the thing they
// picked. The board itself is doc/, what draws it view/; the AI's tools are in background.js.
import { forge } from './~kit/forge-kit.js'
import { html, nothing, render } from './~kit/html.js'
import { FOLDER } from './doc/board.js'
import { Canvas } from './view/canvas.js'
import { press, TOOLS } from './view/commands.js'
import { Studio } from './view/studio.js'

const $ = (id) => document.getElementById(id)

const hello = await forge.hello
const studio = new Studio(forge, { readOnly: hello.read_only, draw })
const canvas = (studio.canvas = new Canvas(studio, $('canvas')))

function draw() {
  canvas.draw()
  render(tools(), $('float'))
}

const tools = () => html`<div class="fd-float" role="toolbar" aria-label="Tools">
  ${TOOLS.map((tool) => html`<button type="button" class="fd-tool" aria-label=${tool.title} data-tip=${tool.title} data-keys=${tool.keys} aria-pressed=${studio.tool === tool.id} @click=${() => { studio.tool = tool.id; studio.draw() }}><fd-icon name=${tool.icon} size="17"></fd-icon></button>`)}
  <button type="button" class="fd-tool zoom">${Math.round(canvas.stage.at.zoom * 100)}%</button>
</div>`

$('canvas').addEventListener('keydown', (event) => {
  if (press(studio, event)) event.preventDefault()
})

async function begin(project) {
  if (!project || project.missing) return
  await studio.list()
  await forge.files.watch({ folder: FOLDER })
  if (studio.boards[0]) await openBoard(studio.boards[0].name)
}
async function openBoard(name) {
  await studio.open(name)
  studio.now()
  canvas.fit(undefined, { smooth: false })
}
Object.assign(window, { studio, openBoard })
forge.on('project.changed', begin)
forge.on('files.changed', () => studio.attempt(() => studio.follow()))
await begin(await forge.project.get())

// OpenSpec in the app's own pages: on a run, the change that it builds; on a project, its open changes; and over the text box
// of a message, the changes and requirements that can go with it.
import './~kit/controls.js'
import { forge } from './~kit/forge-kit.js'
import { html, render } from './~kit/html.js'
import { Desk } from './desk/desk.js'
import { App } from './view/app.js'
import { News } from './view/news.js'
import { Pick } from './view/pick.js'
import { Press } from './view/press.js'
import { aboutRun, ofProject } from './view/sections.js'
import { trouble } from './view/bits.js'

const el = document.getElementById('app')
const hello = await forge.hello
const slot = hello.piece?.slot
const isOfRun = slot === 'run.sections'
const inSection = isOfRun || slot === 'project.sections'
let run = (isOfRun && hello.context?.run) || null

const desk = new Desk(forge, { draw: () => draw() })
const app = new App(forge)
new News(forge, desk)
const pick = new Pick({ forge, desk, app, picks: hello.piece?.kind === 'provider', draw: () => draw() })

const pressed = new Press()
let drawing = false
const pane = () => (isOfRun ? aboutRun({ app, desk, key: run }) : inSection ? ofProject({ app, desk }) : pick.pane())
function draw() {
  if (drawing) return
  drawing = true
  pressed.over(() => {
    drawing = false
    try {
      render(pane(), el)
    } catch (error) {
      reportError(error)
      render(html`${trouble(error.message, { title: 'This could not be shown' })}`, el)
    }
  })
}

async function begin() {
  const project = await forge.project.get()
  if (project?.id !== desk.project?.id || !!project?.missing !== !!desk.project?.missing) await desk.begin(project, { run })
  else if (run) await desk.about(run)
  draw()
}

document.body.classList.toggle('fd-app', !inSection)
// A section is kept when the person goes to another run.
forge.on('context.changed', ({ context }) => {
  run = (isOfRun && context?.run) || null
  draw()
  return begin()
})
forge.on('project.changed', begin)
draw()
await begin()

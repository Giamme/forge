// The tab of the OpenSpec extension on a run's page: the change that the run builds, which of its scenarios have a test, and
// which of its tasks are ticked. The run's own branch says it, which nobody has to check out, and no model is asked.
import { forge } from './~kit/forge-kit.js'
import { html, render } from './~kit/html.js'
import { Desk } from './desk/desk.js'
import { App } from './view/app.js'
import { News } from './view/news.js'
import { Press } from './view/press.js'
import { runPane } from './view/run.js'
import { empty } from './view/state.js'

const hello = await forge.hello
const desk = new Desk(forge, { draw: () => draw() })
const app = new App(forge)
new News(forge, desk)
let key = null // of the run that the page is about

const pressed = new Press()
let drawing = false
// draw has the tab drawn once, however many ask in one go, and not while the mouse is down on something.
function draw() {
  if (drawing) return
  drawing = true
  pressed.over(() => {
    drawing = false
    const { project } = desk
    // That there is none, or that its folder is gone, the app says in the page's place.
    const isNone = !key || !project || project.missing
    try {
      render(isNone ? null : runPane({ app, desk, key, readOnly: hello.read_only }), document.body)
    } catch (error) {
      reportError(error)
      render(html`${empty('alert', 'This could not be shown', html`<p>Something in the change is not as this page expects.</p><code>${error.message}</code>`)}`, document.body)
    }
  })
}

// follow goes where the app's page is: to another run, of another project perhaps. Until the app has read whose run it is,
// there is no project.
let turn = 0
async function follow() {
  const mine = ++turn
  const [project, { run }] = await Promise.all([forge.project.get(), forge.scope.get()])
  if (mine !== turn) return
  const isOther = project?.id !== desk.project?.id || !!project?.missing !== !!desk.project?.missing
  const wasRun = key
  key = run ?? null
  if (isOther) await desk.begin(project, { run: key })
  else if (key && key !== wasRun) await desk.about(key)
  draw()
}
forge.on('project.changed', follow)
forge.on('scope.changed', follow)
await follow()
Object.assign(window, { desk }) // for the pass that drives the app in a browser

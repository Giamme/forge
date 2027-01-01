// app.js: what the app does for a page of this extension when somebody presses something: New run with a goal written in, a
// run, another page, a terminal with a line typed. Where it does not come about, the person hears why.
import { goalOfTests } from '../desk/goal.js'
import { standOf } from '../desk/runs.js'
import { switchLine } from '../desk/line.js'
import { clip } from '../desk/words.js'
import { picked } from './keys.js'

const INSTALL = 'npm install -g @fission-ai/openspec@latest'

// theirs are the entries of a menu, where what somebody picks counts as their press.
const theirs = (entries) => entries.map((one) => one && { ...one, ...(one.run && { run: () => (picked(), one.run()) }), ...(one.items && { items: theirs(one.items) }) })

export class App {
  constructor(forge) {
    this.forge = forge
  }

  fail = (error, title = 'That did not work') => error.kind !== 'cancelled' && this.forge.ui.toast({ title, description: error.message, lamp: 'red' }).catch(() => {})
  copy = (text, title = 'Copied') => this.forge.ui.copy({ text }).then(() => this.forge.ui.toast({ title, lamp: 'green' })).catch((error) => this.fail(error, 'It was not copied'))
  visit = (url) => this.forge.ui.openUrl({ url }).catch((error) => this.fail(error, 'It did not open'))
  // menu opens the app's own menu at an event or an element.
  menu = (at, entries) => this.forge.menu(at, theirs(entries))

  // ---- other pages

  // openPage opens the extension's own page at something: {change}, {spec}, {old} or {show: a list} (goTo in main.js).
  openPage = (context) => this.forge.ui.open({ panel: 'openspec', context }).catch((error) => this.fail(error, 'The page did not open'))
  openRun = ({ key }, panel = 'selected-run') => this.forge.selection.pick({ run: key }).then(() => this.forge.ui.open({ panel })).catch((error) => this.fail(error, 'The run did not open'))
  // openTab opens the tab of a run's page that says what the run does for its change.
  openTab = ({ key }) => this.forge.ui.open({ panel: 'of-run', context: { run: key } }).catch((error) => this.fail(error, 'The run did not open'))
  openMap = (context) => this.forge.ui.open({ extension: 'architecture', panel: 'map', context }).catch((error) => this.fail(error, 'The map did not open'))
  openTerminals = () => this.forge.ui.open({ panel: 'terminals' }).catch((error) => this.fail(error))
  pickProject = () => this.forge.ui.open({ panel: 'projects' }).catch((error) => this.fail(error))

  // ---- a line in a terminal, for the person to send

  typeIn = (line, title) => this.forge.terminal.open({ line, title: clip(title, 80) }).catch((error) => this.fail(error, 'The terminal did not open'))
  setUp = () => this.typeIn('openspec init', 'Set up OpenSpec')
  install = () => this.typeIn(INSTALL, 'Install OpenSpec')
  switchTo = (branch) => this.typeIn(switchLine(branch), `Switch to ${branch}`)
  pull = () => this.typeIn('git pull', 'Bring it up to date')

  // ---- a run

  startRun = (asked) => this.forge.ui.startRun(asked).catch((error) => this.fail(error, 'New run did not open'))
  // askForTests opens New run with the goal to write the tests that some scenarios lack. Where the work of a run is on a
  // branch of its own still, the new one goes on from it.
  askForTests = (change, rows, run = null) => this.startRun({ goal: goalOfTests(change, rows), ...(run && !run.landed && { after: run.key }) })
}

// takesMore says whether a run can be asked for the tests that are lacking: what is at work may still write them, and none
// goes on from one that is not done.
export const takesMore = (run) => !run || !!run.landed || standOf(run) === 'finished'

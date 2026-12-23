// help.js: every key of the canvas, in a dialog.
import { caps } from '../~kit/controls.js'
import { html, render } from '../~kit/html.js'
import { COMMANDS, TOOLS } from './commands.js'

const POINTER = [
  ['Click', 'Pick the shape under the pointer, or the group it is in'],
  ['Ctrl click', 'Pick the shape itself, however deep it is'],
  ['Shift click', 'Pick one more, or one less'],
  ['Double click', 'Go into a group, to the points of a shape, to the words of a text'],
  ['Ctrl drag', 'Move, size or draw without snapping'],
  ['Alt drag', 'Leave a copy; at a side, size from the middle'],
  ['Shift drag', 'Straight, in steps of 15°, or in its own shape. Beside what is picked: pick what the box goes over, as well'],
  ['Alt', 'Measure to what the pointer is on, or to the edges'],
  ['Space drag', 'Look around; the wheel does, too'],
  ['Ctrl wheel', 'Zoom'],
  ['Arrows', 'Move by a little, with Shift by ten times that'],
]

// isView says that a command changes nothing but what the canvas shows.
const isView = ({ id }) => /^(zoom-|grid|keylines|snaps|checker|ground|code|gallery|help)/.test(id)
const SHORT = { Delete: 'Del', Escape: 'Esc' }

export function openHelp() {
  const dialog = document.createElement('dialog')
  dialog.className = 'help'
  dialog.setAttribute('aria-label', 'The keys')
  const row = (keys, title) => html`<div><dt>${caps(keys).map((key) => html`<kbd>${SHORT[key] ?? key}</kbd>`)}</dt><dd>${title}</dd></div>`
  render(
    html`<header><h2>The keys</h2><button type="button" class="fd-tool" aria-label="Close" @click=${() => dialog.close()}><fd-icon name="x" size="16"></fd-icon></button></header>
      <div class="fd-scroll"><div class="columns">
        <section><h3>Tools</h3><dl>${TOOLS.map((tool) => row(tool.keys, tool.title))}</dl></section>
        <section><h3>The pointer</h3><dl>${POINTER.map(([keys, title]) => row(keys, title))}</dl></section>
        <section><h3>What is picked</h3><dl>${COMMANDS.filter((one) => one.keys && !isView(one)).map((one) => row(one.keys, one.title))}${row('1 to 9', 'Show 10 % to 90 % of it, and 45 % with 4 and 5')}${row('0', 'Show all of it')}</dl></section>
        <section><h3>What shows</h3><dl>${COMMANDS.filter((one) => one.keys && isView(one)).map((one) => row(one.keys, one.title))}</dl></section>
      </div></div>`,
    dialog,
  )
  dialog.addEventListener('close', () => dialog.remove())
  dialog.addEventListener('click', (event) => event.target === dialog && dialog.close())
  document.body.append(dialog)
  dialog.showModal()
}

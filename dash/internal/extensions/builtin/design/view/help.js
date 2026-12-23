// help.js: every key of the canvas, in a dialog.
import { caps } from '../~kit/controls.js'
import { html, render } from '../~kit/html.js'
import { COMMANDS, TOOLS } from './commands.js'

const MOUSE = [
  ['Click', 'Pick what is under the pointer'],
  ['Shift click', 'Pick one more, or one less'],
  ['Drag', 'Move it: a line shows where in the flow it goes'],
  ['Ctrl drag', 'Take it out of the flow, or do without snapping'],
  ['Alt drag', 'Leave a copy'],
  ['Alt', 'Measure to what the pointer is on'],
  ['Double click', 'Edit its words, fit a side to what is in it, or go to a frame that is far away'],
  ['Space drag', 'Move the board; the wheel does, too'],
  ['Ctrl wheel', 'Zoom'],
  ['Arrows', 'Move by a pixel, with Shift by ten'],
  ['Drag', 'From a ruler: a guide for the frame. Back onto the ruler: gone'],
]

export function openHelp() {
  const dialog = document.createElement('dialog')
  dialog.className = 'help'
  dialog.setAttribute('aria-label', 'The keys')
  const row = (keys, title) => html`<div><dt>${caps(keys).map((key) => html`<kbd>${key}</kbd>`)}</dt><dd>${title}</dd></div>`
  render(
    html`<header><h2>The keys</h2><button type="button" class="fd-tool" aria-label="Close" @click=${() => dialog.close()}><fd-icon name="x" size="16"></fd-icon></button></header>
      <div class="fd-scroll">
        <section><h3>Tools</h3><dl>${TOOLS.map((tool) => row(tool.keys, tool.title))}</dl></section>
        <section><h3>The pointer</h3><dl>${MOUSE.map(([keys, title]) => row(keys, title))}</dl></section>
        <section><h3>What is picked</h3><dl>${COMMANDS.filter((c) => c.keys).map((c) => row(c.keys, c.title))}${row('1 to 9', 'Show 10 % to 90 % of it, and 45 % with 4 and 5')}${row('0', 'Show all of it')}</dl></section>
      </div>`,
    dialog,
  )
  dialog.addEventListener('close', () => dialog.remove())
  dialog.addEventListener('click', (event) => event.target === dialog && dialog.close())
  document.body.append(dialog)
  dialog.showModal()
}

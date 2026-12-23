// help.js: every key, in a dialog.
import { caps } from '../~kit/controls.js'
import { html, render } from '../~kit/html.js'
import { COMMANDS } from './commands.js'
import { TOOLS } from './studio.js'

const POINTER = [
  ['Click', 'Pick the thing under the pointer, or the group it is in'],
  ['Double click', 'Go into a group, or into what is joined'],
  ['Ctrl click', 'Pick the thing itself, however deep it is'],
  ['Shift click', 'Pick one more, or one less'],
  ['Drag', 'Turn the view; on what is picked, move it along the ground'],
  ['Alt drag', 'Leave a copy behind'],
  ['Ctrl drag', 'Pick with a box'],
  ['Right drag', 'Slide the view, as with Shift or the middle button'],
  ['Wheel', 'Nearer or further away, to where the pointer is'],
]
const MOVING = [
  ['X Y Z', 'Hold it to one direction, press again to free it'],
  ['0 to 9', 'Say how far, how much, how large'],
  ['Ctrl', 'Leave out the snapping while it is held'],
  ['Enter', 'Leave it there, as a click does'],
  ['Escape', 'Take it back'],
  ['Arrows', 'Move by a little along the ground; Page up and down in height'],
]
const SHORT = { Delete: 'Del', Escape: 'Esc' }

export function openHelp() {
  const dialog = document.createElement('dialog')
  dialog.className = 'help'
  dialog.setAttribute('aria-label', 'The keys')
  const row = (keys, title) => html`<div><dt>${caps(keys).map((key) => (key === 'to' ? key : html`<kbd>${SHORT[key] ?? key}</kbd>`))}</dt><dd>${title}</dd></div>`
  const list = (test) => COMMANDS.filter((one) => one.keys && test(one)).map((one) => row(one.shown ?? one.keys, one.title))
  render(
    html`<header><h2>The keys</h2><button type="button" class="fd-tool" aria-label="Close" @click=${() => dialog.close()}><fd-icon name="x" size="16"></fd-icon></button></header>
      <div class="fd-scroll" role="group" tabindex="0" aria-label="Every key and what it does"><div class="columns">
        <section><h3>The pointer</h3><dl>${POINTER.map(([keys, title]) => row(keys, title))}</dl></section>
        <section><h3>Tools</h3><dl>${Object.values(TOOLS).map((tool) => row(tool.keys, tool.title))}${row('Shift A', 'Add')}</dl><h3>While something moves</h3><dl>${MOVING.map(([keys, title]) => row(keys, title))}</dl></section>
        <section><h3>What is picked</h3><dl>${list((one) => !one.view && !one.time)}${row('F2', 'Rename')}${row('Shift F10', 'All that can be done with it')}</dl></section>
        <section><h3>The view</h3><dl>${list((one) => one.view)}</dl><h3>Movement</h3><dl>${list((one) => one.time)}</dl></section>
      </div></div>`,
    dialog,
  )
  dialog.addEventListener('close', () => dialog.remove())
  dialog.addEventListener('click', (event) => event.target === dialog && dialog.close())
  document.body.append(dialog)
  dialog.showModal()
}

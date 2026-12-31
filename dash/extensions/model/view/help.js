// help.js: every key, in a dialog.
import { caps } from '../~kit/controls.js'
import { html, render } from '../~kit/html.js'
import { COMMANDS } from './commands.js'
import { TOOLS } from './studio.js'
import { WAY_COMMANDS } from './way-commands.js'
import { WAYS } from './ways.js'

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
// What the pointer does in the ways to work that are for one body.
const IN_WAYS = {
  mesh: [
    ['Click', 'Pick a point, an edge or a face; with Shift one more'],
    ['Drag', 'On what is picked, move it; elsewhere on the body, pick with a box'],
    ['Alt click', 'Pick the loop or the band that it is in'],
    ['Double click', 'Pick all that hangs together with it'],
    ['G R S', 'Move, turn or size what is picked'],
  ],
  sculpt: [
    ['Drag', 'Brush over the body; beside it, turn the view'],
    ['Shift', 'Smooth for as long as it is held'],
    ['Ctrl', 'The other way round, as with Alt'],
    ['Alt right drag', 'Turn the view where the body fills it'],
  ],
  paint: [
    ['Drag', 'Paint on the body or on its flat texture; beside it, turn the view'],
    ['Shift click', 'A straight line from where the last stroke ended'],
    ['Ctrl', 'Rub out for as long as it is held; with the eraser, put on again'],
    ['Alt drag', 'Turn the view'],
  ],
}
// And over a sculpt, where the light mesh is drawn or laid.
const OVER = [
  ['Drag', 'Draw the line, the rings or the faces that are in the hand; beside the sculpt, turn the view'],
  ['Click', 'A ring round a limb, the corner of a face, or pick a line that is there'],
  ['Alt drag', 'Turn the view where the sculpt fills it'],
  ['Delete', 'Take the line away that is picked'],
  ['Escape', 'Let go of what is begun or picked; once more leaves'],
]
const SHORT = { Delete: 'Del', Escape: 'Esc' }

export function openHelp() {
  const dialog = document.createElement('dialog')
  dialog.className = 'help'
  dialog.setAttribute('aria-label', 'The keys')
  const row = (keys, title) => html`<div><dt>${caps(keys).map((key) => (key === 'to' ? key : html`<kbd>${SHORT[key] ?? key}</kbd>`))}</dt><dd>${title}</dd></div>`
  // A command that is in several ways to work is told in each.
  const only = (way) => WAY_COMMANDS.filter((one) => one.keys && one.ways?.includes(way) && !one.over)
  const told = (all) => all.map((one) => row(one.keys, one.title))
  const list = (test) => COMMANDS.filter((one) => one.keys && test(one)).map((one) => row(one.shown ?? one.keys, one.title))
  render(
    html`<header><h2>The keys</h2><button type="button" class="fd-tool" aria-label="Close" @click=${() => dialog.close()}><fd-icon name="x" size="16"></fd-icon></button></header>
      <div class="fd-scroll" role="group" tabindex="0" aria-label="Every key and what it does"><div class="columns">
        <section><h3>The pointer</h3><dl>${POINTER.map(([keys, title]) => row(keys, title))}</dl></section>
        <section><h3>Tools</h3><dl>${Object.values(TOOLS).map((tool) => row(tool.keys, tool.title))}${row('Shift A', 'Add')}</dl><h3>While something moves</h3><dl>${MOVING.map(([keys, title]) => row(keys, title))}</dl></section>
        <section><h3>What is picked</h3><dl>${list((one) => !one.view && !one.time && !one.goes)}${row('F2', 'Rename')}${row('Shift F10', 'All that can be done with it')}</dl></section>
        ${Object.entries(IN_WAYS).map(([way, pointer]) => html`<section><h3>${WAYS[way].title}</h3><dl>${row(WAYS[way].keys, WAYS[way].about)}${pointer.map(([keys, title]) => row(keys, title))}${told(only(way))}</dl></section>`)}
        <section><h3>A light mesh over its sculpt</h3><dl>${OVER.map(([keys, title]) => row(keys, title))}${told(WAY_COMMANDS.filter((one) => one.keys && one.over))}</dl></section>
        <section><h3>The view</h3><dl>${list((one) => one.view)}</dl><h3>Movement</h3><dl>${list((one) => one.time)}</dl></section>
      </div></div>`,
    dialog,
  )
  dialog.addEventListener('close', () => dialog.remove())
  dialog.addEventListener('click', (event) => event.target === dialog && dialog.close())
  document.body.append(dialog)
  dialog.showModal()
}

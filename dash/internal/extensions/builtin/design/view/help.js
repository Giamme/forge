// help.js: every key of the canvas, in a dialog.
import { caps, onMac } from '../~kit/controls.js'
import { html, render } from '../~kit/html.js'
import { COMMANDS, TOOLS } from './commands.js'

const MOUSE = [
  ['Click', 'Pick what is under the pointer'],
  ['Shift click', 'Pick one more, or one less'],
  ['Drag', 'Move it: a line shows where in the flow it goes'],
  ['Drag', 'Onto a box: what stands free goes into it'],
  ['Shift drag', 'What is picked: along one side only. Beside it: pick what the box goes over, as well'],
  ['Ctrl', 'While you drag: take it out of the flow, leave it on the page over a box, or do without snapping'],
  ['Ctrl drag', 'Pick what the box goes over, from wherever it begins; with Shift, as well as what is picked'],
  ['Alt drag', 'Leave a copy, on another frame, too'],
  ['Alt', 'Measure to what the pointer is on'],
  ['Drag', 'The line in its padding or in a gap, or the dot in a corner: that space, that corner'],
  ['Alt drag', 'There: the side across goes along, with Shift all four; one corner by itself'],
  ['Drag', 'Just outside a corner: turn it, with Shift by 15 degrees, with Ctrl by tenths of one'],
  ['Double click', 'Edit its words, fit a side to what is in it, or go to a frame that is far away'],
  ['Space drag', 'Move the board; the wheel does, too'],
  ['Ctrl wheel', 'Zoom'],
  ['Arrows', 'Move by a pixel, with Shift by ten'],
  ['Ctrl Arrows', 'Size by a pixel, with Shift by ten'],
  ['Drag', 'From a ruler: a guide for the frame. Back onto the ruler: gone'],
]

const WORDS = [
  ['Ctrl B', 'What is chosen of them in bold; Ctrl I has it in italics, Ctrl U underlined, Ctrl Shift X struck out'],
  ['Ctrl K', 'Where the chosen words lead: a frame, or an address'],
  ['Tab', 'To the bar over the chosen words, and back'],
  ['Enter', 'A new line'],
  ['Escape', 'Done'],
]

const FIELDS = [
  ['Enter', 'Take what it says; the next key is one of the canvas again'],
  ['Tab', 'Take it, and go to the next one'],
  ['Up Down', 'One more, one less; ten with Shift'],
  ['Escape', 'Leave it as it was'],
]

// written has the keys that a sentence names as this computer's keyboard has them: "with ⌘ by tenths of one" on a Mac.
export const written = (title, mac = onMac) => title.replace(/\b(Ctrl|Alt|Shift)\b( (Shift|[A-Z])\b)*/g, (keys) => caps(keys, mac).join(mac ? '' : ' '))

export function openHelp() {
  const dialog = document.createElement('dialog')
  dialog.className = 'help'
  dialog.setAttribute('aria-label', 'The keys')
  const row = (keys, title) => html`<div><dt>${caps(keys).map((key) => html`<kbd>${key}</kbd>`)}</dt><dd>${written(title)}</dd></div>`
  render(
    html`<header><h2>The keys</h2><button type="button" class="fd-tool" aria-label="Close" @click=${() => dialog.close()}><fd-icon name="x" size="16"></fd-icon></button></header>
      <div class="fd-scroll">
        <section><h3>Tools</h3><dl>${TOOLS.map((tool) => row(tool.keys, tool.title))}</dl></section>
        <section><h3>The pointer</h3><dl>${MOUSE.map(([keys, title]) => row(keys, title))}</dl></section>
        <section><h3>In words</h3><dl>${WORDS.map(([keys, title]) => row(keys, title))}</dl></section>
        <section><h3>In a field</h3><dl>${FIELDS.map(([keys, title]) => row(keys, title))}</dl></section>
        <section><h3>What is picked</h3><dl>${COMMANDS.filter((c) => c.keys).map((c) => row(c.keys, c.title))}${row('1 to 9', 'Show 10 % to 90 % of it, and 45 % with 4 and 5')}${row('0', 'Show all of it')}</dl></section>
      </div>`,
    dialog,
  )
  dialog.addEventListener('close', () => dialog.remove())
  dialog.addEventListener('click', (event) => event.target === dialog && dialog.close())
  document.body.append(dialog)
  dialog.showModal()
}

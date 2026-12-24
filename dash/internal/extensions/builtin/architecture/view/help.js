// help.js: every key, and what the lines and colours of the map mean, in a dialog.
import { caps } from '../~kit/controls.js'
import { html, render } from '../~kit/html.js'
import { COMMANDS } from './commands.js'

const POINTER = [
  ['Wheel', 'Zoom, to where the pointer is. Two fingers on a trackpad move the map, a pinch zooms'],
  ['Drag', 'Move the map'],
  ['Click', 'Pick a part or a road: what it uses and what uses it lights up'],
  ['Shift click', 'Pick one more, to see what joins them'],
  ['Double click', 'Go inside a folder or a file. Close to a file, the wheel opens it too'],
  ['Arrows', 'Go to the part beside'],
  ['Enter', 'Go to it, once more to go inside or to read its code'],
  ['Escape', 'Let go, step by step'],
]
const SOLID = [
  ['Drag', 'Turn it'],
  ['Right button', 'With it, or with Shift, a drag moves it'],
  ['Shift Arrows', 'Turn it by a little, or look more from the side'],
  ['0', 'See the whole project, from where one looked at first'],
]
// What a line of the map means, drawn as it is there.
const LINES = [
  { line: 'M2 7h40', title: 'Uses it: an import, or a name of it. The wider, the more. It runs from who uses to what is used' },
  { line: 'M2 7h40', dash: '6 4', title: 'Calls one of its addresses' },
  { line: 'M2 7h40', dash: '7 3 1.5 3', title: 'Sends it a message, or puts a job in its queue' },
  { line: 'M2 7h40', dash: '2 4', title: 'Somebody wrote it on the map: no code shows it' },
  { line: 'M2 7h40', thin: true, title: 'Uses only its types, or knows it by a name in a text' },
  { line: 'M2 7h40', tone: 'back', title: 'Leads back up, against the order: often part of a circle' },
  { line: 'M2 7h40', tone: 'new', title: 'New, in a comparison' },
  { line: 'M2 7h40', tone: 'gone', dash: '5 4', title: 'Gone, in a comparison' },
]

export function openHelp() {
  const dialog = document.createElement('dialog')
  dialog.className = 'help'
  dialog.setAttribute('aria-label', 'Keys and signs')
  const row = (keys, title) => html`<div><dt>${caps(keys).map((key) => html`<kbd>${key}</kbd>`)}</dt><dd>${title}</dd></div>`
  const groups = [...Map.groupBy(COMMANDS.filter((one) => one.keys), (one) => one.group)]
  render(
    html`<header><h2>Keys and signs</h2><button type="button" class="fd-tool" aria-label="Close" @click=${() => dialog.close()}><fd-icon name="x" size="16"></fd-icon></button></header>
      <div class="fd-scroll">
        <section><h3>What the lines mean</h3><dl class="signs">${LINES.map(({ line, title, dash, thin, tone }) => html`<div><dt><svg viewBox="0 0 48 14" width="48" height="14" data-tone=${tone ?? ''} aria-hidden="true"><path d=${line} stroke-width=${thin ? 1 : 2} stroke-dasharray=${dash ?? 'none'}></path><path class="tip" d="M48 7l-8 4.2 1.6-4.2-1.6-4.2z"></path></svg></dt><dd>${title}</dd></div>`)}</dl></section>
        <section><h3>The pointer</h3><dl>${POINTER.map(([keys, title]) => row(keys, title))}</dl></section>
        <section><h3>In 3D</h3><dl>${SOLID.map(([keys, title]) => row(keys, title))}</dl></section>
        ${groups.map(([title, list]) => html`<section><h3>${title}</h3><dl>${list.map((one) => row(one.keys, one.title))}</dl></section>`)}
      </div>`,
    dialog,
  )
  dialog.addEventListener('close', () => dialog.remove())
  dialog.addEventListener('click', (event) => event.target === dialog && dialog.close())
  document.body.append(dialog)
  dialog.showModal()
}

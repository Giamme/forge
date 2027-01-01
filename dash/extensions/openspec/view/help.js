// help.js: the keys of the page, in a dialog.
import { caps } from '../~kit/controls.js'
import { html, render } from '../~kit/html.js'

const PARTS = [
  ['The list', [['1 2 3', 'Changes, specs, the archive'], ['/', 'Find something by its name, or by a requirement or a scenario in it'], ['Down', 'From there into what was found'], ['Esc', 'Empty that field, and once more to leave it'], ['J K', 'The next one, the one before'], ['Left Right', 'Fold a group, or open it'], ['W', 'A new change'], ['R', 'Read it again'], ['Ctrl \\', 'Put the list away, or bring it back']]],
  ['What is open', [['Enter', 'From the list into what is read'], ['Esc', 'And back to the list'], ['[ ]', 'The tab before, the next tab'], ['N P', 'The next requirement, the one before'], ['C', 'What changes, or as it will read'], ['B', 'What is next for the change: go on with it, build it, take it in, archive it'], ['Ctrl Z', 'Take back what was written in it last'], ['Ctrl Shift Z', 'Do that again'], ['O', 'Open its run'], ['Alt Left', 'Back to what was open before']]],
]

export function openHelp() {
  const dialog = document.createElement('dialog')
  dialog.className = 'help'
  dialog.setAttribute('aria-label', 'The keys')
  render(
    html`<header><h2>The keys</h2><button type="button" class="fd-tool" aria-label="Close" @click=${() => dialog.close()}><fd-icon name="x" size="16"></fd-icon></button></header>
      <div class="fd-scroll" tabindex="0" role="group" aria-label="All of them">
        ${PARTS.map(([title, keys]) => html`<section><h3>${title}</h3><dl>${keys.map(([key, words]) => html`<div><dt>${caps(key).map((one) => html`<kbd>${one}</kbd>`)}</dt><dd>${words}</dd></div>`)}</dl></section>`)}
      </div>`,
    dialog,
  )
  dialog.addEventListener('close', () => dialog.remove())
  dialog.addEventListener('click', (event) => event.target === dialog && dialog.close())
  document.body.append(dialog)
  dialog.showModal()
}

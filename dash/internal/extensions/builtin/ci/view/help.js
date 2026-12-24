// help.js: the keys of the page, in a dialog.
import { caps } from '../~kit/controls.js'
import { html, render } from '../~kit/html.js'

const PARTS = [
  ['The list', [['1 2 3', 'Branches, runs, workflows'], ['/', 'Find something, or paste the link of a run; in a log, find in the log'], ['Down', 'From there into what was found'], ['Esc', 'Empty that field, and once more to leave it'], ['J K', 'The next one, the one before'], ['Left Right', 'Fold a group, or open it'], ['Alt Left', 'Back to what was open before'], ['H', 'The overview'], ['R', 'Refresh'], ['Ctrl \\', 'Put the list away, or bring it back']]],
  ['A run', [['[ ]', 'The tab before, the next tab'], ['L', 'Its log'], ['N P', 'The next reason it failed, the one before'], ['A', 'Ask the Mechanic why it failed'], ['M', 'Mend it in a run'], ['O', 'Open what shows on GitHub']]],
  ['A log', [['Ctrl F', 'Find in it'], ['Enter', 'The next line with the words you look for'], ['Shift Enter', 'The one before'], ['N P', 'The next place where it went wrong, the one before'], ['F', 'Fold all steps, or open them'], ['Shift Down', 'Once a line is picked by its number, take the next one too'], ['Esc', 'Let go of the lines']]],
]
const FIND = [
  ['error', 'Lines with this word, in capitals or not'],
  ['Error', 'With a capital in it, just so'],
  ['/exit code \\d+/', 'What fits a pattern'],
]

export function openHelp() {
  const dialog = document.createElement('dialog')
  dialog.className = 'help'
  dialog.setAttribute('aria-label', 'The keys')
  render(
    html`<header><h2>The keys</h2><button type="button" class="fd-tool" aria-label="Close" @click=${() => dialog.close()}><fd-icon name="x" size="16"></fd-icon></button></header>
      <div class="fd-scroll" tabindex="0" role="group" aria-label="All of them">
        ${PARTS.map(([title, keys]) => html`<section><h3>${title}</h3><dl>${keys.map(([key, words]) => html`<div><dt>${caps(key).map((one) => html`<kbd>${one}</kbd>`)}</dt><dd>${words}</dd></div>`)}</dl></section>`)}
        <section><h3>What the search in a log takes</h3><dl>${FIND.map(([key, words]) => html`<div><dt><code>${key}</code></dt><dd>${words}</dd></div>`)}</dl></section>
      </div>`,
    dialog,
  )
  dialog.addEventListener('close', () => dialog.remove())
  dialog.addEventListener('click', (event) => event.target === dialog && dialog.close())
  document.body.append(dialog)
  dialog.showModal()
}

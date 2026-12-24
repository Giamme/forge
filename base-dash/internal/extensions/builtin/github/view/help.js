// help.js: the keys of the page, in a dialog.
import { caps } from '../~kit/controls.js'
import { html, render } from '../~kit/html.js'

const PARTS = [
  ['The list', [['1 2 3', 'Pull requests, issues, milestones'], ['/', 'Find something'], ['Down', 'From there into what was found'], ['Esc', 'Empty that field, and once more to leave it'], ['J K', 'The next one, the one before'], ['Enter', 'From the list into what is open'], ['Left Right', 'Fold a group, or open it'], ['Alt Left', 'Back to what was open before'], ['H', 'The overview'], ['R', 'Refresh'], ['Ctrl \\', 'Put the list away, or bring it back']]],
  ['A pull request', [['[ ]', 'The tab before, the next tab'], ['N P', 'The next file, the file before'], ['T', 'Go to a file by its name'], ['V', 'You have seen this file: on to the next one'], ['Down Up', 'From line to line, once the number of one is picked'], ['Shift Down', 'Take the next line too; Shift and a press does the same'], ['Enter', 'Write a comment on it']]],
  ['What is open', [['L', 'Its labels'], ['A', 'Who it is assigned to'], ['M', 'Its milestone'], ['Q', 'Who is asked for a review'], ['O', 'Open it on GitHub']]],
  ['Writing', [['C', 'A new issue'], ['Ctrl Enter', 'Send it: the app shows the command and asks first'], ['Ctrl B', 'Bold'], ['Ctrl I', 'Slanted'], ['Ctrl E', 'Code'], ['@', 'Name a person'], ['#', 'Name an issue or a pull request']]],
]
const FIND = [
  ['author:june', 'What June opened; @me is you'],
  ['label:bug', 'With this label'],
  ['assignee:@me', 'What is yours to do'],
  ['review-requested:@me', 'What waits for your review'],
  ['milestone:"1.4"', 'What is in this milestone'],
  ['no:assignee', 'What nobody has'],
  ['-label:docs', 'Without this label'],
  ['#31', 'The one of this number; its address works too'],
]

export function openHelp() {
  const dialog = document.createElement('dialog')
  dialog.className = 'help'
  dialog.setAttribute('aria-label', 'The keys')
  render(
    html`<header><h2>The keys</h2><button type="button" class="fd-tool" aria-label="Close" @click=${() => dialog.close()}><fd-icon name="x" size="16"></fd-icon></button></header>
      <div class="fd-scroll" tabindex="0" role="group" aria-label="All of them">
        ${PARTS.map(([title, keys]) => html`<section><h3>${title}</h3><dl>${keys.map(([key, words]) => html`<div><dt>${caps(key).map((one) => html`<kbd>${one}</kbd>`)}</dt><dd>${words}</dd></div>`)}</dl></section>`)}
        <section><h3>What the search field takes</h3><dl>${FIND.map(([key, words]) => html`<div><dt><code>${key}</code></dt><dd>${words}</dd></div>`)}</dl></section>
      </div>`,
    dialog,
  )
  dialog.addEventListener('close', () => dialog.remove())
  dialog.addEventListener('click', (event) => event.target === dialog && dialog.close())
  document.body.append(dialog)
  dialog.showModal()
}

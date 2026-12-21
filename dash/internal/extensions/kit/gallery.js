// gallery.js: every part of the kit in each of its states, on one page, to see them beside the app's
// own parts in each theme (and for the tests: contrast and an accessibility check run on it).
//
//   import { showGallery } from './~kit/gallery.js'
//   showGallery(document.querySelector('main'))
import './forge-kit.js'

const STATES = ['green', 'amber', 'red', 'off', 'hollow-red', 'hollow-amber', 'hollow-green', 'route']

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag)
  for (const [key, value] of Object.entries(props)) {
    if (key === 'text') node.textContent = value
    else if (key === 'className') node.className = value
    else node.setAttribute(key, value === true ? '' : String(value))
  }
  node.append(...children.filter((c) => c !== null && c !== undefined))
  return node
}

function section(title, ...parts) {
  return el('section', { className: 'fd-gallery-section', 'aria-label': title }, el('h2', { text: title }), el('div', { className: 'fd-gallery-row' }, ...parts))
}

export function showGallery(root = document.body) {
  const style = el('style', {
    text: `.fd-gallery-section { margin-bottom: var(--fd-space-5); }
.fd-gallery-row { display: flex; flex-wrap: wrap; align-items: center; gap: var(--fd-space-3); }
.fd-gallery-row > fd-table, .fd-gallery-row > fd-list, .fd-gallery-row > fd-log, .fd-gallery-row > fd-diff,
.fd-gallery-row > fd-markdown, .fd-gallery-row > fd-tabs, .fd-gallery-row > fd-empty { flex: 1 1 320px; }`,
  })

  const table = el('fd-table', { label: 'Tasks' })
  table.columns = [
    { key: 'id', title: 'Task', mono: true },
    { key: 'title', title: 'Title' },
    { key: 'state', title: 'State' },
  ]
  table.rows = [
    { id: 't1', title: 'Add the login form', state: 'merged' },
    { id: 't2', title: 'Check the session cookie', state: 'running' },
    { id: 't3', title: 'Write the docs', state: 'pending' },
  ]

  const list = el('fd-list', { label: 'Runs' })
  list.items = [
    { id: 'r1', title: 'Paginate the product search', meta: '3/5', lamp: 'amber' },
    { id: 'r2', title: 'Remove the legacy XML exporter', meta: 'done', lamp: 'green' },
    { id: 'r3', title: 'Which date column decides the payout day?', meta: 'needs you', lamp: 'hollow-red' },
  ]
  list.current = 'r1'

  const log = el('fd-log', { 'aria-label': 'Log' })
  const diff = el('fd-diff', { 'aria-label': 'A diff' })
  const markdown = el('fd-markdown')

  const tabs = el(
    'fd-tabs',
    { label: 'Pull requests' },
    el('section', { 'data-tab': 'Open' }, el('p', { text: 'Two pull requests are open.' })),
    el('section', { 'data-tab': 'Closed' }, el('p', { text: 'Nothing closed this week.' })),
  )

  root.append(
    style,
    el('h1', { text: 'The kit' }),
    section('Lamps', ...STATES.map((state) => el('span', { className: 'fd-gallery-row' }, el('fd-lamp', { state }), el('span', { className: 'mono-meta', text: state })))),
    section('Strip', el('fd-strip', { states: 'green green amber off hollow-red red' })),
    section('Plate, badges, readout', el('fd-plate', { text: 'Runs' }), el('fd-badge', { text: 'p1' }), el('fd-badge', { variant: 'warn', text: 'stale' }), el('fd-readout', { label: 'cost', value: '1.20', unit: 'USD' })),
    section(
      'Keys',
      el('fd-button', { variant: 'primary', text: 'Approve and run' }),
      el('fd-button', { text: 'Refresh' }),
      el('fd-button', { variant: 'ghost', text: 'Hide' }),
      el('fd-button', { variant: 'danger', text: 'Delete the branch' }),
      el('fd-button', { size: 'small', text: 'Small' }),
      el('fd-button', { disabled: true, text: 'Not now' }),
    ),
    section(
      'Fields',
      el('fd-field', { label: 'Branch', help: 'The branch to compare with.' }, el('input', { value: 'main' })),
      el('fd-field', { label: 'Pull request', error: 'A number, such as 12.' }, el('input', { value: 'twelve' })),
      el('fd-field', { label: 'Show' }, el('select', {}, el('option', { text: 'Open' }), el('option', { text: 'Closed' }))),
    ),
    section('Toolbar', el('fd-toolbar', { 'aria-label': 'Pull requests' }, el('fd-button', { text: 'Refresh' }), el('span', { className: 'fd-spacer' }), el('fd-badge', { text: '2 open' }))),
    section('Tabs', tabs),
    section('Table', table),
    section('List', list),
    section('Empty', el('fd-empty', { heading: 'No pull requests', description: 'Nothing is open in this repository.' })),
    section('Log', log),
    section('Diff', diff),
    section('Markdown', markdown),
  )
  log.append('$ gh pr list\n#12  Add the login form\n#14  Check the session cookie')
  diff.text = '--- a/src/login.ts\n+++ b/src/login.ts\n@@ -1,3 +1,3 @@\n import { form } from "./form"\n-const tries = 3\n+const tries = 5\n export { tries }'
  markdown.text = '## A pull request\n\nAdds the **login form**, with `tries` set to 5.\n\n- one\n- two\n\n[The issue](https://example.com/issues/1)'
}

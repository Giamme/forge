// gallery.js: every part of the kit in each of its states, on one page, to see them beside the app's
// own parts in each theme (and for the tests: contrast and an accessibility check run on it).
//
//   import { showGallery } from './~kit/gallery.js'
//   showGallery(document.querySelector('main'))
import './forge-kit.js'
import { icon } from './controls.js'
import { ICONS } from './icons.js'
import './ramp.js'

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

// The controls of an extension that is an app (controls.js), each with what it is given from script.
function controls() {
  const weight = el('fd-select', { label: 'Weight', value: '600' })
  weight.options = [
    { value: '400', title: 'Regular' },
    { value: '600', title: 'Semibold' },
    { value: '700', title: 'Bold' },
  ]
  const align = el('fd-segmented', { label: 'Align', value: 'left' })
  align.options = ['left', 'center', 'right'].map((side) => ({ value: side, title: `Align ${side}`, icon: `text-align-${side === 'left' ? 'start' : side === 'right' ? 'end' : side}` }))
  const mode = el('fd-segmented', { label: 'Mode', value: 'design' })
  mode.options = [
    { value: 'design', title: 'Design' },
    { value: 'play', title: 'Play' },
  ]
  // A document's colours: here two of the theme's, so that the gallery has none of its own.
  const own = (name) => ({ value: `var(--${name})`, title: name, shows: getComputedStyle(document.documentElement).getPropertyValue(`--fd-${name}`).trim() })
  const [red, ink] = [own('lamp-red'), own('ink')]
  const fill = el('fd-color', { label: 'Fill', value: red.shows })
  fill.swatches = [red, ink]
  const ramp = el('fd-ramp', { label: 'Colours of the fill' })
  ramp.stops = [{ at: 0, color: red.shows }, { at: 1, color: ink.shows }]
  return [
    el('fd-number', { label: 'W', value: '390', unit: 'px', min: '0', digits: '0' }),
    el('fd-number', { label: 'Opacity', value: '80', unit: '%', min: '0', max: '100', disabled: true }),
    el('fd-slider', { label: 'Zoom', min: '10', max: '400', value: '100' }),
    weight,
    align,
    mode,
    fill,
    ramp,
    el('fd-search', { placeholder: 'Find a layer' }),
    el('fd-switch', { label: 'Snap to the grid', checked: true }),
    el('fd-progress', { value: '0.4', label: 'Fetching the model' }),
  ]
}

const tool = (name, title, props = {}) => {
  const key = el('button', { type: 'button', className: 'fd-tool', 'aria-label': title, 'data-tip': title, ...props })
  key.append(icon(name, 16))
  return key
}

// A small app: a tree beside a page, a bar of tools over it, its properties at the right.
function appLayout() {
  const tree = el('fd-tree', { label: 'Layers' })
  tree.rows = [
    { id: 'page', depth: 0, title: 'Home', icon: 'layout-template', open: true },
    { id: 'head', depth: 1, title: 'Header', icon: 'group' },
    { id: 'title', depth: 1, title: 'Title', icon: 'type', note: '32 px' },
    { id: 'photo', depth: 1, title: 'Photo', icon: 'image', dim: true, actions: [{ id: 'show', icon: 'eye-off', title: 'Show it' }] },
  ]
  tree.selected = ['title']
  const card = (title, picked) => el('button', { type: 'button', className: 'fd-card', 'aria-pressed': String(picked) }, el('span', { className: 'fd-checker', 'aria-hidden': 'true' }), el('span', { className: 'fd-caption', text: title }))
  return el(
    'div',
    { className: 'fd-gallery-app' },
    el(
      'div',
      { className: 'fd-bar', role: 'toolbar', 'aria-label': 'Tools' },
      el('fd-pane-key', { for: 'left', label: 'the layers' }),
      el('hr'),
      el('div', { className: 'fd-tools' }, tool('mouse-pointer', 'Select', { 'aria-pressed': 'true', 'data-keys': 'V' }), tool('frame', 'Frame', { 'aria-pressed': 'false', 'data-keys': 'F' })),
      el('hr'),
      tool('undo', 'Undo', { disabled: true }),
      el('span', { className: 'fd-spacer' }),
      el('button', { type: 'button', className: 'fd-key', 'data-variant': 'primary', 'data-size': 'small', text: 'Export' }),
    ),
    el(
      'div',
      { className: 'fd-columns' },
      el('div', { className: 'fd-pane' }, el('div', { className: 'fd-pane-head' }, el('span', { text: 'Layers' }), el('span', { className: 'fd-caption', text: '4' })), tree),
      el('fd-handle', { for: 'left', size: '200', min: '140', max: '320', label: 'Resize the layers' }),
      el('div', { className: 'fd-gallery-ground' }, card('Home', true), card('Basket', false)),
    ),
    el('div', { className: 'fd-status' }, el('span', { text: '2 frames' }), el('span', { text: 'saved' })),
  )
}

export function showGallery(root = document.body) {
  const style = el('style', {
    text: `.fd-gallery-section { margin-bottom: var(--fd-space-5); }
.fd-gallery-row { display: flex; flex-wrap: wrap; align-items: center; gap: var(--fd-space-3); }
.fd-gallery-row > fd-table, .fd-gallery-row > fd-list, .fd-gallery-row > fd-log, .fd-gallery-row > fd-diff,
.fd-gallery-row > fd-markdown, .fd-gallery-row > fd-tabs, .fd-gallery-row > fd-empty { flex: 1 1 320px; }
.fd-gallery-row > fd-number, .fd-gallery-row > fd-color, .fd-gallery-row > fd-select { width: 132px; }
.fd-gallery-row > fd-slider, .fd-gallery-row > fd-ramp, .fd-gallery-row > fd-search, .fd-gallery-row > fd-progress { width: 180px; }
.fd-gallery-app { display: flex; flex: 1 1 100%; flex-direction: column; height: 260px; overflow: hidden; border: 1px solid var(--fd-rule); border-radius: var(--fd-radius-panel); }
.fd-gallery-app > .fd-columns { flex: 1; min-height: 0; }
.fd-gallery-ground { display: flex; flex: 1; flex-wrap: wrap; align-content: start; gap: var(--fd-space-3); padding: var(--fd-space-4); }
.fd-gallery-ground .fd-checker { width: 120px; height: 72px; }`,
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
    section('Controls', ...controls()),
    section('An app: a bar, panes, a tree, cards', appLayout()),
    section('Icons', ...Object.keys(ICONS).filter((_name, i) => i % 12 === 0).map((name) => el('fd-icon', { name, size: '18' }))),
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
  markdown.setAttribute('comment', '')
  markdown.text = `## Sign in with a **passkey**

Adds the login form, with \`tries\` set to 5. See [the issue](https://example.com/issues/1).

- [x] The form
- [ ] The session
  1. Keep it for a day
  2. Ask again before a payment

| Browser | Works | Since |
| :-- | :-: | --: |
| Firefox | yes | 122 |
| Safari | yes | 16 |

> [!WARNING]
> The old cookie is not read any more.

\`\`\`diff
-const tries = 3
+const tries = 5
\`\`\`

<details><summary>How to try it</summary>

Press <kbd>Ctrl</kbd> <kbd>K</kbd> and type *passkey*.

</details>`
}

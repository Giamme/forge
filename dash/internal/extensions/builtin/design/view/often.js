// often.js: "These come back often": what stands many times on the frames and would make good components (doc/suggest.js), as a
// list to look at, to name and to choose from. All that are ticked become components in one step.
import { html, live, render } from '../~kit/html.js'
import { ABOUT } from '../doc/landing.js'
import { setContract } from '../doc/contract.js'
import { nameIn } from '../doc/components.js'
import { makeOfAll } from '../doc/making.js'
import { inside, value } from '../doc/markup.js'
import { suggestions } from '../doc/suggest.js'
import './preview.js'
import { spareView } from './spare.js'

const MOST = 12 // offered at once
const FIRST = 6 // ticked to begin with
const many = (n, one, more = `${one}s`) => `${n === 1 ? 'one' : n} ${n === 1 ? one : more}`

export const hasOften = (board) => !!board && !board.isSystem && board.frames.some(({ file }) => !nameIn(file)) && suggestions(board, { most: 1 }).length > 0

const DIFFERS = { text: 'words', icon: 'icons', picture: 'pictures', field: 'fields', link: 'links' }
const differsIn = (one) => {
  const said = one.differs.map(({ kind }) => DIFFERS[kind] ?? 'looks')
  return said.length ? `Their ${[...new Set(said)].join(', ')} stay their own` : 'All the same'
}

export function openOften(studio, { quiet = false } = {}) {
  const { board } = studio
  if (!board || studio.readOnly || document.querySelector('dialog.ask')) return
  const list = suggestions(board, { most: MOST }).map((one, i) => ({ ...one, title: one.name, on: i < FIRST }))
  if (!list.length) {
    if (!quiet) studio.bridge.ui.toast({ title: 'Nothing comes back often on these frames', description: 'What stands three times or more, built alike, shows here.' }).catch(() => {})
    return
  }
  const dialog = Object.assign(document.createElement('dialog'), { className: 'ask often' })
  dialog.setAttribute('aria-label', 'These come back often')
  let busy = false
  const pictureOf = (one) => {
    const [{ file, key }] = one.items
    const frame = board.frames.find((it) => it.file === file)
    return { board, file, key, width: frame.width, height: frame.height, scheme: studio.scheme }
  }
  const make = async () => {
    const chosen = list.filter((one) => one.on && one.title.trim())
    if (!chosen.length || busy) return
    busy = true
    show()
    await new Promise((done) => setTimeout(done, 30)) // for that to show
    await studio.attempt(async () => {
      try {
        const failed = await makeAll(studio, chosen)
        dialog.close()
        const n = chosen.length - failed.length
        studio.bridge.ui.toast({ title: n ? `${many(n, 'component')} made` : 'No component was made', description: failed.length ? `Not ${failed.map(({ title, why }) => `${title}: ${why}`).join('; ')}`.slice(0, 400) : 'They are under Assets. Change one, and all of its copies follow.', lamp: failed.length ? 'amber' : 'green' }).catch(() => {})
      } finally {
        busy = false
        show()
      }
    })
  }
  const show = () =>
    render(
      html`<form method="dialog" @submit=${(event) => (event.preventDefault(), make())}>
        <header><h2>These come back often</h2><button type="button" class="fd-tool" aria-label="Close" @click=${() => dialog.close()}><fd-icon name="x" size="16"></fd-icon></button></header>
        <p class="fd-caption">As a component, a thing is changed once and all of its copies follow.</p>
        <ul class="list">
          ${list.map((one, i) => html`<li>
            <input type="checkbox" aria-label=${`Make ${one.title} a component`} .checked=${live(one.on)} @change=${(event) => ((one.on = event.target.checked), show())} />
            <design-view .what=${pictureOf(one)} aria-hidden="true"></design-view>
            <span><input class="name" aria-label="What it is called" maxlength="40" ?autofocus=${i === 0} .value=${live(one.title)} @input=${(event) => ((one.title = event.target.value), show())} />
              <small>${many(one.count, 'time')}, on ${many(one.frames.length, 'frame')}</small><small>${differsIn(one)}</small></span>
          </li>`)}
        </ul>
        <footer><button type="submit" class="fd-key" data-variant="primary" ?disabled=${busy || !list.some((one) => one.on && one.title.trim())}>${busy ? 'Making them…' : 'Make them components'}</button><button type="button" class="fd-key" @click=${() => dialog.close()}>Not now</button></footer>
      </form>`,
      dialog,
    )
  show()
  dialog.addEventListener('close', (event) => event.target === dialog && dialog.remove())
  document.body.append(dialog)
  dialog.showModal()
}

// makeAll makes components of some suggestions, in one step, and answers those that could not be: [{title, why}].
export async function makeAll(studio, chosen) {
  const { board } = studio
  const about = await board.readAside(ABOUT).catch(() => null)
  const files = about ? (JSON.parse(about).components ?? {}) : {}
  const failed = []
  // What stands in another one of them comes first: that one is made of copies of it then.
  const nodeOf = ({ file, key }) => board.page(file)?.node(key)
  const holds = (one, other) => one !== other && one.items.some((a) => other.items.some((b) => a.file === b.file && inside(nodeOf(b), nodeOf(a))))
  const inTurn = []
  const visit = (one) => {
    if (inTurn.includes(one)) return
    for (const other of chosen) if (holds(one, other)) visit(other)
    inTurn.push(one)
  }
  chosen.forEach(visit)
  const views = new Map()
  try {
    for (;;) {
      const draft = board.draft()
      const at = inTurn.find((one) => !failed.some(({ of }) => of === one) && !tried(studio, draft, one, files, views, failed))
      if (at) continue // the draft has half of it: from the start, without that one
      board.show(null)
      const names = inTurn.length - failed.length
      if (names) await studio.commit(draft, names === 1 ? `Make ${inTurn.find((one) => !failed.some(({ of }) => of === one)).title} a component` : `Make ${names} components`)?.saved
      return failed
    }
  } finally {
    board.show(null)
    for (const view of views.values()) {
      view.stop()
      view.root.host.closest('.spare')?.remove()
    }
  }
}

function tried(studio, draft, one, files, views, failed) {
  const { board, scheme } = studio
  // Each is made on the pages as the ones before it left them.
  board.show(draft)
  const drawn = new Set()
  const viewOf = (file) => {
    if (!views.has(file)) views.set(file, spareView())
    const view = views.get(file)
    const frame = board.frames.find((it) => it.file === file)
    if (!drawn.has(file)) view.draw(board, file, { width: frame.width, height: frame.height, scheme })
    drawn.add(file)
    return view
  }
  const hint = one.items.map(({ file, key }) => board.page(file)?.node(key)).map((node) => node && value(node, 'data-name')).find((name) => name && files[name])
  try {
    const name = makeOfAll(draft, one.items, one.title.trim(), viewOf)
    if (hint) setContract(draft, name, { source: { file: files[hint], export: hint } })
    return true
  } catch (error) {
    failed.push({ of: one, title: one.title, why: error.message })
    return false
  }
}

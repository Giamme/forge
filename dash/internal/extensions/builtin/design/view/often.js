// often.js: "These come back often": what stands many times on the frames and would make good components (doc/suggest.js), as a
// list to look at, to name and to choose from. All that are ticked become components in one step.
import { html, live, render } from '../~kit/html.js'
import { nameIn } from '../doc/components.js'
import { suggestions } from '../doc/suggest.js'
import './preview.js'
import { makeAll } from './makeall.js'
import { away, spareView } from './spare.js'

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
  const seen = seenOf(studio, list)
  const pictureOf = (one) => ({ board, scheme: studio.scheme, ...seen.get(one) })
  const make = async () => {
    const chosen = list.filter((one) => one.on && one.title.trim())
    if (!chosen.length || busy) return
    busy = true
    show()
    await new Promise((done) => setTimeout(done, 30)) // for that to show
    await studio.attempt(async () => {
      try {
        const failed = await makeAll(studio.board, chosen, { scheme: studio.scheme, commit: (draft, title) => studio.commit(draft, title)?.saved })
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
          ${list.map((one) => html`<li>
            <input type="checkbox" aria-label=${`Make ${one.title} a component`} .checked=${live(one.on)} @change=${(event) => ((one.on = event.target.checked), show())} />
            <design-view .what=${pictureOf(one)} aria-hidden="true"></design-view>
            <span><input class="called plain" aria-label="What it is called" maxlength="40" .value=${live(one.title)} @input=${(event) => ((one.title = event.target.value), show())} />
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
  dialog.querySelector('.called').focus()
}

// seenOf finds a copy of each that shows, as {file, key, width, height}: the first one may be hidden at the width of its frame, as a
// phone's menu is on a desktop.
function seenOf({ board, scheme }, list) {
  const seen = new Map()
  const view = spareView()
  for (const { id, file, width, height } of board.frames) {
    const left = list.filter((one) => !seen.has(one) && one.frames.includes(id))
    if (!left.length) continue
    view.draw(board, file, { width, height, scheme })
    for (const one of left) {
      const shown = one.items.find((item) => item.file === file && view.box(item.key)?.width > 0)
      if (shown) seen.set(one, { file, key: shown.key, width, height })
    }
  }
  away(view)
  return seen
}

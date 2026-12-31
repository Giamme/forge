// versions.js: named versions of the open board: to keep one, to see them among what was done, to look at one on the canvas as it
// was, to hold it against the board as it is now, and to bring back all of it or a frame (doc/versions.js).
import { html, nothing } from '../~kit/html.js'
import { calledFrame } from '../doc/components.js'
import { changesOf } from '../doc/changes.js'
import { bringBack, lostIn, readVersion, saveVersion, versionsIn } from '../doc/versions.js'
import { compare } from './compare.js'

const DAY = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })
const YEAR = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
export const said = (at) => {
  const when = new Date(at)
  if (Number.isNaN(when.getTime())) return ''
  return (Date.now() - when > 300 * 86400_000 ? YEAR : DAY).format(when)
}

const heads = new Map() // project, board, file and when it changed -> {title, at, by}, or null while it is read

// versionsOf are the versions of the open board as their files say, the newest last: {path, title, at, by, when}. One that is still
// to be read is left out, and the page draws again once it is.
export function versionsOf(studio) {
  const { project } = studio
  const board = studio.past?.now ?? studio.board
  const list = []
  for (const one of versionsIn(board)) {
    const key = `${project?.id} ${board.name} ${one.path} ${one.modified}`
    if (!heads.has(key)) {
      heads.set(key, null)
      readVersion(board, one.path).then(({ title, at, by }) => ({ title, at, by }), () => ({ title: one.path.split('/').at(-1), at: '', by: '', broken: true })).then((head) => {
        heads.set(key, head)
        studio.draw()
      })
    }
    const head = heads.get(key)
    if (head) list.push({ ...head, path: one.path, when: new Date(head.at).getTime() || one.modified })
  }
  return list.sort((a, b) => a.when - b.when)
}

// save asks for a name and keeps the board as it is under it.
export async function save(studio) {
  const { board } = studio
  const { value } = await studio.bridge.ui.prompt({ title: 'Save a version', text: 'The board as it is now, to look at later, to compare with, or to bring back. It is a file beside the board, and git can keep it.', label: 'What to call it', value: '', confirm: 'Save it' })
  const title = value?.trim()
  if (!title || board !== studio.board) return
  await saveVersion(board, { title, by: await nameIn(studio) })
  studio.draw()
  studio.bridge.ui.toast({ title: `${title.slice(0, 80)} is saved`, description: 'It stands among what was done, in the board’s pane.', lamp: 'green' }).catch(() => {})
}
// nameIn is what git calls the person; nothing where it does not say.
const nameIn = (studio) => studio.own.act('author').then(({ code, stdout }) => (code ? undefined : stdout.trim() || undefined), () => undefined)

export async function look(studio, { path }) {
  const now = studio.past?.now ?? studio.board
  const version = await readVersion(now, path)
  if ((studio.past?.now ?? studio.board) === now) studio.lookAt(version)
}

// against holds a version against the board as it is now, and offers to bring back a frame.
export async function against(studio, { path }) {
  const now = studio.past?.now ?? studio.board
  const version = await readVersion(now, path)
  const past = studio.boardOf(now, version)
  const { frames, board: all } = changesOf(past, now)
  const pairs = frames.map(({ id, title, kind, was, now: is, says }) => ({ id, title, kind, says, a: was && { board: past, frame: was }, b: is && { board: now, frame: is } }))
  const isOff = studio.reads
  const keys = (pair, dialog) =>
    pair.a && pair.kind !== 'looks' && !isOff
      ? html`<button type="button" class="fd-key" data-size="small" @click=${() => (dialog.close(), studio.attempt(() => back(studio, version, pair.id)))}><fd-icon name="undo" size="13"></fd-icon>Bring back this frame</button>`
      : nothing
  compare(studio, { title: `${version.title} and now`, names: [version.title, 'Now'], pairs, all, keys })
}

// back brings back a version, or one frame of it, as one step.
export async function back(studio, version, frame = null) {
  const now = studio.past?.now ?? studio.board
  const files = version.files ? version : await readVersion(now, version.path)
  if (studio.past) studio.lookAt(null)
  const lost = lostIn(now, files)
  const title = frame ? `Bring back ${calledFrame(JSON.parse(files.files['board.json']).frames.find((one) => one.id === frame))} of ${files.title}` : `Bring back ${files.title}`
  const done = studio.act(title.slice(0, 120), (draft) => void bringBack(draft, files, frame), frame ? { pick: () => [{ frame }] } : {})
  const { ui } = studio.bridge
  if (!done) return void ui.toast({ title: 'The board is as it was then already' }).catch(() => {})
  if (lost.length) ui.toast({ title: `${lost.length === 1 ? 'A picture' : `${lost.length} pictures`} of it ${lost.length === 1 ? 'is' : 'are'} not on the board any more`, description: lost.slice(0, 4).join(', '), lamp: 'amber' }).catch(() => {})
}

async function drop(studio, { path, title }) {
  const now = studio.past?.now ?? studio.board
  if (studio.past?.version.path === path) studio.lookAt(null)
  const restore = await now.putAside(path, null)
  studio.draw()
  gone = restore && { title, restore, board: now }
}
let gone = null // the version deleted last

export function menu(studio, at, one) {
  const off = studio.reads
  const run = (work) => () => studio.attempt(work)
  studio.bridge.menu(at, [
    { title: 'Look at it', icon: 'eye', disabled: one.broken, run: run(() => look(studio, one)) },
    { title: 'Compare it with now', icon: 'columns-2', disabled: one.broken, run: run(() => against(studio, one)) },
    { title: 'Bring all of it back', icon: 'undo', disabled: off || one.broken, run: run(() => back(studio, one)) },
    null,
    { title: 'Delete', icon: 'trash', danger: true, disabled: off, run: run(() => drop(studio, one)) },
  ])
}

// row is a version among what was done.
export const row = (studio, one) => html`<li>
  <div class="step version" ?data-on=${studio.past?.version.path === one.path}>
    <button type="button" data-tip="Look at it" ?disabled=${one.broken} @click=${() => studio.attempt(() => look(studio, one))}><fd-icon name="bookmark" size="13"></fd-icon><span>${one.title}</span><small>${said(one.at)}</small></button>
    <button type="button" class="fd-tool" aria-label=${`More about ${one.title}`} @click=${(event) => menu(studio, event.currentTarget, one)}><fd-icon name="ellipsis" size="14"></fd-icon></button>
  </div>
</li>`

// deleted offers the version back that was deleted last.
export const deleted = (studio) =>
  gone?.board === studio.board
    ? html`<p class="fd-caption">${gone.title} is deleted. <button type="button" class="fd-key" data-size="small" @click=${() => studio.attempt(async () => {
        const { restore } = gone
        gone = null
        await restore()
        studio.draw()
      })}>Put it back</button></p>`
    : nothing

// inBar says in the bar of a page over the canvas that what shows there is an earlier version; nothing where it is how the board is now.
export function inBar(studio) {
  if (!studio.past) return nothing
  const { version } = studio.past
  return html`<span class="was" role="status"><fd-icon name="bookmark" size="14"></fd-icon><span>As it was: <b>${version.title}</b> ${said(version.at)}</span></span>
    <button type="button" class="fd-key" data-size="small" @click=${() => studio.attempt(() => studio.lookAt(null))}>Back to now</button>`
}

// line says over the canvas that this is an earlier version, and what to do with it.
export function line(studio) {
  const { version } = studio.past
  const key = (title, run, more = nothing) => html`<button type="button" class="fd-key" data-size="small" data-variant=${more} @click=${() => studio.attempt(run)}>${title}</button>`
  return html`<div class="strip past" role="status">
    <fd-icon name="bookmark" size="14"></fd-icon><span><b>${version.title}</b> ${said(version.at)}${version.by ? `, ${version.by}` : ''}</span>
    ${key('Compare with now', () => against(studio, version))}
    ${studio.reads ? nothing : key('Bring it back', () => back(studio, version))}
    ${key('Back to now', () => studio.lookAt(null), 'primary')}
  </div>`
}

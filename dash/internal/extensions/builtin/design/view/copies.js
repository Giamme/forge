// copies.js: what a person does with the board's components: make one of what is picked, edit it, and follow or
// leave it with a copy. The assets, the inspector, the menu and the keys do it through here.
import { html, nothing } from '../~kit/html.js'
import { alike, areAlike, plainest } from '../doc/alike.js'
import { SIDE, slug, unique } from '../doc/board.js'
import { componentsOf, copiesOf, detach, fileOf, nameIn, renameComponent, reset, titleOf } from '../doc/components.js'
import { spotFor } from '../doc/edit.js'
import { makeComponent } from '../doc/making.js'
import { value } from '../doc/markup.js'

// canMake says that what is picked can become a component: one thing, or several of a page that are built alike.
export function canMake({ items, picked }) {
  if (!items.length || items.length < picked.length) return false
  const [{ page, frame }] = items
  return items.every((item) => item.frame === frame && item.node.parent && item.node !== page.body && value(item.node, 'data-component') === null) && areAlike(items.map((item) => item.node))
}

// make asks for a name and makes what is picked a component: of several, the plainest, with the others as copies.
export async function make(studio) {
  const { items, board, bridge } = studio
  const first = plainest(items.map((item) => item.node))
  const one = items.find((item) => item.node === first)
  const kin = items.filter((item) => item !== one).map((item) => item.key)
  const more = kin.length ? 0 : alike(one.page, one.node).length
  const { value: title } = await bridge.ui.prompt({
    title: kin.length ? `Make these ${items.length} one component` : 'Make it a component',
    text: `What dresses it goes to components.css, and ${kin.length ? 'all of them become its copies, each with its own words' : 'this one becomes its first copy'}.${more ? ` ${more} more on this page ${more > 1 ? 'are' : 'is'} built like it: pick ${more > 1 ? 'them' : 'it'} too, with Ctrl Alt A, for ${more > 1 ? 'them' : 'it'} to follow as well.` : ''}`,
    label: 'Its name',
    value: studio.nameFor(one),
    confirm: 'Make it',
  })
  if (title === null || board !== studio.board) return undefined
  studio.tab = 'assets'
  return studio.act(`Make ${slug(title) || 'a component'} a component`, (draft) => makeComponent(draft, one.view, one.key, title, kin))
}

// pickAlike picks what is built like the things picked, on their pages, beside them.
const likeThese = ({ items }) => items.flatMap(({ frame, page, node }) => [node, ...alike(page, node)].map(({ key }) => ({ frame: frame.id, key })))
export const hasAlike = (studio) => studio.items.some(({ page, node }) => node.parent && node !== page.body && alike(page, node).some((other) => !studio.items.some((item) => item.page === page && item.node === other)))
export const pickAlike = (studio) => studio.pick(likeThese(studio))

// edit shows a component on the board, as a frame of its own page, and picks it.
export function edit(studio, name) {
  const { board, canvas } = studio
  const file = fileOf(name)
  const there = board.frames.find((frame) => frame.file === file)
  if (there) return studio.pick([{ frame: there.id }], { show: true })
  // Its own frame is as large as it is on the board.
  const size = sizesOf(studio, name)[0] ?? { width: 480, height: 320 }
  studio.act(
    `Show the component ${name}`,
    (draft) => {
      const id = unique(`component-${name}`.slice(0, 60), (taken) => draft.data.frames.some((frame) => frame.id === taken))
      draft.addFrame({ id, title: titleOf(name), file, ...spotFor(draft, size), ...size })
      return id
    },
    { pick: (id) => [{ frame: id }] },
  )
  return canvas.show(studio.picked[0])
}

// sizesOf are the sizes a component has where it stands on the board, in the order of the frames.
export function sizesOf({ board, canvas }, name) {
  const copies = copiesOf(board, name)
  return board.frames.flatMap((frame) =>
    copies
      .filter((copy) => copy.file === frame.file)
      .map(({ key }) => canvas.viewOf(frame.id)?.box(key))
      .filter((box) => box?.width && box.height)
      .map(({ width, height }) => ({ width: Math.max(SIDE.least, Math.ceil(width)), height: Math.max(SIDE.least, Math.ceil(height)) })),
  )
}

export async function rename(studio, name) {
  const { board, bridge } = studio
  const { value: title } = await bridge.ui.prompt({ title: `Rename ${name}`, text: 'Its copies take the name over.', label: 'Its name', value: name, confirm: 'Rename' })
  if (title === null || board !== studio.board || !slug(title) || slug(title) === name) return
  studio.act(`Rename ${name} to ${slug(title, 40)}`, (draft) => renameComponent(draft, name, title))
}

export function pickCopies(studio, name) {
  const copies = copiesOf(studio.board, name)
  const items = studio.board.frames.flatMap((frame) => copies.filter((copy) => copy.file === frame.file).map(({ key }) => ({ frame: frame.id, key })))
  studio.pick(items, { show: true })
}

export const follow = (studio, { file, key }, name) => studio.act(`Reset ${name}`, (draft) => reset(draft, file, key))
export const leave = (studio, { file, key }, name) => studio.act(`Detach ${name}`, (draft) => detach(draft, file, key))

// ofComponent is what the inspector says of a copy of a component, or of the component itself.
export const ofComponent = (studio) => (one) => {
  const name = value(one.node, 'data-component')
  const own = nameIn(one.file)
  if (!name && !own) return nothing
  if (!name) {
    const n = copiesOf(studio.board, own).length
    return html`<div class="made"><fd-icon name="component" size="14"></fd-icon><span>${n === 1 ? 'One copy follows' : `${n} copies follow`} what you change here.</span></div>`
  }
  const there = componentsOf(studio.board).some((c) => c.name === name)
  const key = (title, tip, run) => html`<button type="button" class="fd-key" data-size="small" data-variant="ghost" data-tip=${tip} ?disabled=${studio.readOnly} @click=${() => studio.attempt(run)}>${title}</button>`
  return html`<div class="made">
    <fd-icon name="component" size="14"></fd-icon><span>A copy of <b>${name}</b>${there ? '' : ', which is gone'}</span>
    <div class="fd-tools">
      ${there ? html`${key('Edit', 'Edit the component: every copy follows', () => edit(studio, name))}${key('Reset', 'Say what the component does, and nothing of its own', () => follow(studio, one, name))}` : nothing}
      ${key('Detach', 'Follow the component no more', () => leave(studio, one, name))}
    </div>
  </div>`
}

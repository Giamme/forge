// copies.js: what a person does with the board's components: make one of what is picked, edit it, and follow or
// leave it with a copy. The assets, the inspector, the menu and the keys do it through here.
import { html, nothing } from '../~kit/html.js'
import { slug, unique } from '../doc/board.js'
import { componentsOf, copiesOf, detach, fileOf, nameIn, reset } from '../doc/components.js'
import { spotFor } from '../doc/edit.js'
import { makeComponent } from '../doc/making.js'
import { value } from '../doc/markup.js'

export async function make(studio) {
  const { one, board, bridge } = studio
  const { value: title } = await bridge.ui.prompt({ title: 'Make it a component', text: 'What dresses it goes to components.css, and this one becomes its first copy.', label: 'Its name', value: studio.nameFor(one), confirm: 'Make it' })
  if (title === null || board !== studio.board) return undefined
  studio.tab = 'assets'
  return studio.act(`Make ${slug(title) || 'a component'} a component`, (draft) => makeComponent(draft, one.view, one.key, title))
}

// edit shows a component on the board, as a frame of its own page, and picks it.
export function edit(studio, name) {
  const { board, canvas } = studio
  const file = fileOf(name)
  const there = board.frames.find((frame) => frame.file === file)
  if (there) return studio.pick([{ frame: there.id }], { show: true })
  const size = { width: 480, height: 320 }
  studio.act(
    `Show the component ${name}`,
    (draft) => {
      const id = unique(`component-${name}`.slice(0, 60), (taken) => draft.data.frames.some((frame) => frame.id === taken))
      draft.addFrame({ id, title: `Component: ${name}`.slice(0, 80), file, ...spotFor(draft, size), ...size })
      return id
    },
    { pick: (id) => [{ frame: id }] },
  )
  return canvas.show(studio.picked[0])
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

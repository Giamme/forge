// copies.js: what a person does with the board's components: make one of what is picked, edit it, and follow or
// leave it with a copy. The assets, the inspector, the menu and the keys do it through here.
import { caps } from '../~kit/controls.js'
import { alike, areAlike, plainest } from '../doc/alike.js'
import { SHARED, SIDE, slug, unique } from '../doc/board.js'
import { duplicateComponent } from '../doc/apart.js'
import { calledFrame, componentsOf, copiesOf, detach, goesBy, renameComponent, reset, titleOf } from '../doc/components.js'
import { isRoot, kindOf, rename as renameLayer, spotFor } from '../doc/edit.js'
import { aloneIn, WIDER } from '../doc/framing.js'
import { guiseIn, isWorn, sameGuise } from '../doc/guise.js'
import { componentOf, fileOf, nameIn } from '../doc/home.js'
import { makeComponent } from '../doc/making.js'
import { value } from '../doc/markup.js'
import { newComponent } from '../doc/ready.js'
import { onOthers } from '../doc/spread.js'
import { mergeComponents, swapAll } from '../doc/swap.js'
import { guisesOf, variantsOf } from '../doc/variants.js'
import { showOwn } from './framing.js'
import { sayAway, sayLost } from './lost.js'
import { give, keep } from './system.js'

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
    text: `What dresses it goes to components.css, and ${kin.length ? 'all of them become its copies, each with its own words' : 'this one becomes its first copy'}.${more ? ` ${more} more on this page ${more > 1 ? 'are' : 'is'} built like it: pick ${more > 1 ? 'them' : 'it'} too, with ${caps('Ctrl Alt A').join(' ')}, for ${more > 1 ? 'them' : 'it'} to follow as well.` : ''}`,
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

// edit shows a component on the board, in a frame of its own page, and picks it: as the variant that a copy is, to which there is a
// way back.
export function edit(studio, name, copy = null) {
  const { board, canvas } = studio
  const { file, node } = componentOf(board, name)
  if (studio.covered) studio.onuncover()
  const there = board.frames.find((frame) => frame.file === file)
  studio.came = copy && { board, name, item: { frame: copy.frame.id, key: copy.key }, place: canvas.stage.place }
  if (there) studio.pick([{ frame: there.id, key: node.key }])
  else {
    // Its own frame is as large as it is by itself, and one that takes any width as wide as it is on the board.
    const [seen] = sizesOf(studio, name)
    const size = seen ?? { width: aloneIn(board, node), height: 320 }
    studio.act(
      `Show the component ${name}`,
      (draft) => {
        const id = unique(`component-${name}`.slice(0, 60), (taken) => draft.data.frames.some((frame) => frame.id === taken))
        draft.addFrame({ id, title: titleOf(name), file, ...spotFor(draft, size), ...size })
        showOwn(studio, draft, id, seen ? [] : WIDER)
        return id
      },
      { pick: (id) => [{ frame: id, key: node.key }] },
    )
  }
  canvas.look({ frame: studio.picked[0].frame, key: null }) // what is in it may not be drawn yet
  const guise = copy && guiseIn(copy.node, variantsOf(board, name))
  if (guise && guisesOf(board, name).some((one) => sameGuise(one, guise))) studio.setGuise({ name, ...guise })
}

// wayBack is where somebody was who went from a copy to a component, as long as the copy is one: {item, place}, or null.
export function wayBack({ board, came }, name) {
  const frame = came?.name === name && came.board === board && board.frame(came.item.frame)
  const node = frame && board.page(frame.file)?.node(came.item.key)
  return node && value(node, 'data-component') === name ? came : null
}
export function goBack(studio, { item, place }) {
  studio.came = null
  studio.pick([item])
  studio.canvas.back(place)
}

// systemEntry is what a menu offers for a component to become one of the design system, or the board's own; null on the design
// system itself, which has nothing to choose.
export function systemEntry(studio, { name, system }) {
  if (studio.board.isSystem) return null
  const run = (work) => () => studio.attempt(() => work(studio, name))
  if (system) return { title: 'Make it this board’s own', icon: 'component', disabled: studio.readOnly, run: run(keep) }
  return { title: 'Move to the design system', icon: 'blocks', disabled: studio.readOnly, run: run(give) }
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

// call gives an element the name that a person types. A component on its own page is renamed, and its copies with it.
export function call(studio, { frame, file, key, page, node }, name) {
  const title = name.trim()
  if (!isRoot(page, node)) return studio.act(`Rename to ${title || kindOf(node)}`, (draft) => renameLayer(draft, file, key, title))
  const [was, to] = [nameIn(file), slug(title, 40)]
  if (!to || to === was) return studio.draw()
  const work = (draft) => componentOf(draft, renameComponent(draft, was, title)).node.key
  return studio.act(`Rename ${was} to ${to}`, work, { pick: (now) => [{ frame: frame.id, key: now }] })
}

// callFrame gives a frame the name that a person types. The frame of a component that goes by this has the component renamed.
export function callFrame(studio, frame, name) {
  const title = name.trim()
  const own = goesBy(frame)
  if (!title || title === calledFrame(frame)) return undefined
  if (!own) return studio.act(`Rename ${calledFrame(frame)}`, (draft) => draft.set(frame.id, { title }))
  const to = slug(title, 40)
  return to && to !== own ? studio.act(`Rename ${own} to ${to}`, (draft) => renameComponent(draft, own, title)) : undefined
}

export async function rename(studio, name) {
  const { board, bridge } = studio
  const { value: title } = await bridge.ui.prompt({ title: `Rename ${name}`, text: 'Its copies take the name over.', label: 'Its name', value: name, confirm: 'Rename' })
  if (title === null || board !== studio.board || !slug(title) || slug(title) === name) return
  studio.act(`Rename ${name} to ${slug(title, 40)}`, (draft) => renameComponent(draft, name, title))
}

// create begins a component from nothing, and opens it: an empty box, to draw into.
export async function create(studio) {
  const { board, bridge } = studio
  const { value: title } = await bridge.ui.prompt({ title: 'A new component', text: 'It begins as an empty box, which opens on the board.', label: 'Its name', value: '', confirm: 'Make it' })
  if (title === null || board !== studio.board) return
  let name = null
  studio.act(`Make the component ${slug(title, 40) || 'component'}`, (draft) => (name = newComponent(draft, title)))
  edit(studio, name)
}

// duplicate makes another component that is as one is, and opens it.
export async function duplicate(studio, name) {
  const { board, bridge } = studio
  const { value: title } = await bridge.ui.prompt({ title: `Duplicate ${name}`, text: 'The new one is as this is now, with its variants, and goes its own way from there.', label: 'Its name', value: `${name}-2`, confirm: 'Duplicate' })
  if (title === null || board !== studio.board) return
  let made = null
  studio.act(`Duplicate ${name}`, (draft) => (made = duplicateComponent(draft, name, title)))
  edit(studio, made)
}

// merging is the entry of a menu that has another component stand wherever one does.
export const merging = (studio, name) => {
  const { board } = studio
  // One of the design system stands on other boards, too, which have only what else is of that.
  const isShared = board.isSystem || componentOf(board, name)?.system
  const others = componentsOf(board).filter((one) => one.name !== name && (!isShared || board.isSystem || one.system))
  return { title: 'Use another in its place everywhere', icon: 'replace', disabled: studio.readOnly || !others.length, items: others.map((one) => ({ title: one.name, icon: 'component', run: () => studio.attempt(() => merge(studio, name, one.name)) })) }
}

async function merge(studio, name, into) {
  const { board, bridge } = studio
  const n = copiesOf(board, name).length
  const isShared = board.isSystem || componentOf(board, name).system
  const { confirmed } = await bridge.ui.confirm({ title: `Use ${into} in place of ${name}?`, text: `${n ? `${n === 1 ? 'Its one copy becomes' : `Its ${n} copies become`} ${into}, with ${n === 1 ? 'its' : 'their'} own words, icons and pictures. ` : ''}The component ${name} goes${isShared ? ', and it is so on every board that uses the design system' : ''}.`, confirm: 'Use it' })
  if (!confirmed) return
  if (board !== studio.board) return
  // Those on other boards first: once the component is gone, they are copies of nothing.
  const theirs = (draft) => (fileOf(name, draft) === `${SHARED}${fileOf(name)}` && componentOf(draft, into) ? swapAll(draft, name, into) : [])
  mergeComponents(board.draft(), name, into) // it says so before anything is written where that cannot be
  if (isShared) sayAway(studio, await onOthers(board.bridge, board.name, theirs))
  if (board !== studio.board) return
  let left = []
  studio.act(`Use ${into} in place of ${name}`, (draft) => (left = mergeComponents(draft, name, into)))
  sayLost(studio, left, into)
}

// pickCopies picks the copies of a component on the frames, or those that are one of its variants.
export function pickCopies(studio, name, guise = null) {
  const { board } = studio
  const copies = copiesOf(board, name).filter(({ file, key }) => !guise || isWorn(board.page(file).node(key), guise))
  studio.pick(board.frames.flatMap((frame) => copies.filter((copy) => copy.file === frame.file).map(({ key }) => ({ frame: frame.id, key }))), { show: true })
}

export const follow = (studio, items, name) => studio.act(`Reset ${name}`, (draft) => items.forEach(({ file, key }) => reset(draft, file, key)))
export const leave = (studio, items, name) => studio.act(`Detach ${name}`, (draft) => items.forEach(({ file, key }) => detach(draft, file, key)))

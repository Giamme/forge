// menu.js: the menus of the canvas and the layers: what the right button and More offer for what is picked.
// The app draws them. What has a key there is a command (commands.js).
import { componentOf } from '../doc/components.js'
import { addressOf, isLocked, linkOf, nameOf, outerOf, within } from '../doc/edit.js'
import { gridOf } from '../doc/grid.js'
import { nameIn } from '../doc/home.js'
import { value } from '../doc/markup.js'
import { isWritable, writtenAs } from '../doc/written.js'
import { groups, SCREENS } from '../doc/sizes.js'
import { hasThings, isForeign, paste } from './clipboard.js'
import { allLocked, atSize, command, isHidden, linkTargets, setLink } from './commands.js'
import { follow, leave, pickCopies, systemEntry } from './copies.js'
import { fileOf } from './elsewhere.js'
import { newFrame } from './gestures.js'
import { frameIcon, iconOf } from './layers.js'
import { swaps } from './swap.js'

// menuOf lists the entries for what is picked; event is the pointer's, when it asked.
export function menuOf(studio, event = null) {
  const at = event instanceof Event ? event : null
  if (studio.items.length) return forElements(studio, at)
  if (studio.frames.length) return forFrames(studio)
  return forGround(studio, at)
}

export const entryOf = (studio, id, more) => {
  const { title, icon, keys, danger, when, run } = command(id)
  return { title, icon, keys, danger, disabled: !when(studio), run: () => studio.attempt(() => run(studio)), ...more }
}

// pastes are the ways to paste: at the pointer, when the menu was asked there, and what comes from another board also in
// the colours and the type of this one.
function pastes(studio, event) {
  const how = (id, more) => ({ ...entryOf(studio, id), run: () => studio.attempt(() => paste(studio, null, event, more)) })
  return [{ ...how('paste'), title: event ? 'Paste here' : 'Paste' }, isForeign(studio) && how('paste-match', { match: true })]
}

const ORDER = ['forward', 'back', null, 'front', 'bottom']
const ALIGN = ['left', 'center', 'right', null, 'top', 'middle', 'low', null, 'tidy']
const group = (studio, ids) => ids.map((id) => id && entryOf(studio, id))

function forElements(studio, event) {
  const { one, items, readOnly, bridge, board } = studio
  const entry = (id, more) => entryOf(studio, id, more)
  const run = (work) => () => studio.attempt(work)
  const under = event ? around(studio, event) : []
  const name = one && value(one.node, 'data-component')
  const there = name ? componentOf(board, name, one.file) : null
  const to = there && systemEntry(studio, there)
  const picture = fileOf(board, one)
  const swap = swaps(studio)
  return [
    one && swap !== 'icon' && entry('into', { title: one.node.tag === 'img' ? 'Take another picture' : one.node.children.length ? 'Go into it, or edit its words' : 'Edit it', icon: one.node.tag === 'img' ? 'images' : 'text-cursor' }),
    swap && entry('swap', { title: `Another ${swap} in ${one ? 'its' : 'their'} place` }),
    ...(picture ? studio.elsewhere.entries(picture) : []),
    under.length > 1 && { title: 'Pick', icon: 'square-mouse-pointer', items: under },
    entry('alike', items.length > 1 ? { title: 'Pick all like them' } : {}),
    null,
    entry('cut'),
    entry('copy'),
    ...pastes(studio, event),
    hasThings() && entry('paste-over', items.length > 1 ? { title: 'Paste in their place' } : {}),
    entry('duplicate'),
    null,
    entry('group'),
    entry('ungroup'),
    entry('layout'),
    entry('free'),
    { title: 'Order', icon: 'layers', disabled: readOnly, items: group(studio, ORDER) },
    { title: 'Align', icon: 'align-start-vertical', disabled: readOnly, items: group(studio, ALIGN) },
    { title: 'Flip', icon: 'flip-horizontal', disabled: readOnly, items: group(studio, ['flip-x', 'flip-y']) },
    null,
    name
      ? {
          title: `Component ${name}`,
          icon: 'component',
          items: [
            entry('original', { disabled: readOnly || !there }),
            { title: 'Pick its copies', icon: 'square-mouse-pointer', run: run(() => pickCopies(studio, name)) },
            null,
            { title: 'Say what the component does', icon: 'rotate-ccw', disabled: readOnly || !there, run: run(() => follow(studio, [one], name)) },
            { title: 'Follow it no more', icon: 'unlink', disabled: readOnly, run: run(() => leave(studio, [one], name)) },
            ...(to ? [null, to] : []),
          ],
        }
      : entry('component', items.length > 1 ? { title: 'Make them one component' } : {}),
    one && { title: 'Leads to', icon: 'link', disabled: readOnly, items: leads(studio, one) },
    { title: 'Style', icon: 'paintbrush', items: [entry('wear'), entry('dress')] },
    entry('hide', items.every(isHidden) ? { title: 'Show', icon: 'eye' } : { title: 'Hide' }),
    entry('lock', allLocked(items) ? { title: 'Unlock', icon: 'lock-open' } : { title: 'Lock' }),
    one && entry('rename'),
    null,
    { title: 'Ask the Designer', icon: 'sparkles', run: run(() => bridge.chat.open({ chat: 'designer' })) },
    entry('reference'),
    one && { title: 'Copy its HTML', icon: 'code', run: run(() => studio.canvas.oncopy(outerOf(one.page, one.node))) },
    ...asCode(studio, items),
    entry('picture'),
    null,
    entry('delete'),
  ]
}

// asCode are the ways to copy what is picked on one frame, or all of a frame, as a component of a project.
function asCode(studio, items) {
  const [{ view }] = items
  const keys = items.every(({ key }) => key) ? items.map(({ key }) => key) : null
  if (!view || items.some((item) => item.view !== view || (item.node && !isWritable(item.page, item.node)))) return []
  return Object.entries({ react: 'React', vue: 'Vue' }).map(([as, title]) => ({ title: `Copy as ${title}`, icon: 'file-code', run: () => studio.attempt(() => studio.canvas.oncopy(writtenAs(view, keys, as).text)) }))
}

// around lists what lies under the pointer, the one in front first, each to pick.
function around(studio, event) {
  const hit = studio.canvas.at(event)
  if (!hit.frame) return []
  const { page } = hit.view
  const nodes = hit.keys.map((key) => page.node(key)).filter((node) => node && !/^(html|body)$/.test(node.tag) && (!node.svg || node.tag === 'svg'))
  return [
    ...nodes.slice(0, 12).map((node) => ({ title: nameOf(page, node), icon: isLocked(node) ? 'lock' : iconOf(hit.view, page, node), checked: studio.isPicked({ frame: hit.frame.id, key: node.key }), run: () => studio.pick([{ frame: hit.frame.id, key: node.key }]) })),
    { title: hit.frame.title || hit.frame.id, icon: frameIcon(hit.frame), checked: studio.isPicked({ frame: hit.frame.id, key: null }), run: () => studio.pick([{ frame: hit.frame.id }]) },
  ]
}

function leads(studio, one) {
  const link = linkOf(one.node)
  const path = link && within(one.file, value(link, 'href') ?? '')
  const set = (address) => () => studio.attempt(() => setLink(studio, one, address))
  return [{ title: 'Nowhere', checked: !path, run: set(null) }, null, ...linkTargets(studio, one).slice(0, 50).map((frame) => ({ title: frame.title || frame.id, icon: frameIcon(frame), checked: frame.file === path, run: set(addressOf(one.file, frame.file)) }))]
}

function forFrames(studio) {
  const { frames, readOnly, bridge, board, canvas } = studio
  const entry = (id, more) => entryOf(studio, id, more)
  const run = (work) => () => studio.attempt(work)
  const one = frames.length === 1 ? frames[0] : null
  const size = (p) => ({ title: `${p.title}, ${p.width} × ${p.height}`, icon: p.icon, run: run(() => atSize(studio, one, p)) })
  const part = one && nameIn(one.file) ? componentOf(board, nameIn(one.file), one.file) : null
  return [
    one && { title: 'Play from here', icon: 'play', run: () => studio.canvas.onplay(one) },
    one && entry('rename'),
    null,
    entry('cut'),
    entry('copy'),
    entry('paste', { title: 'Paste into it' }),
    isForeign(studio) && entry('paste-match'),
    entry('duplicate'),
    one && { title: 'The same page at another size', icon: 'monitor-smartphone', disabled: readOnly, items: SCREENS.map(size) },
    ...(part && systemEntry(studio, part) ? [null, systemEntry(studio, part)] : []),
    null,
    entry('fit-height'),
    one && entry('start', { checked: board.start?.id === one.id }),
    frames.length > 1 && { title: 'Align', icon: 'align-start-vertical', disabled: readOnly, items: group(studio, ALIGN) },
    null,
    { title: 'Start a run from it', icon: 'rocket', disabled: readOnly, run: () => studio.canvas.onrun(frames) },
    { title: 'Ask the Designer', icon: 'sparkles', run: run(() => bridge.chat.open({ chat: 'designer' })) },
    entry('reference'),
    one && { title: 'Copy its HTML', icon: 'code', run: run(() => studio.canvas.oncopy(board.text(one.file))) },
    ...(one ? asCode(studio, [{ view: canvas.viewOf(one.id) }]) : []),
    entry('picture'),
    null,
    entry('delete'),
  ]
}

function forGround(studio, event) {
  const { board, readOnly, canvas } = studio
  const entry = (id, more) => entryOf(studio, id, more)
  const at = event && canvas.stage.world(event)
  const size = (p) => ({ title: `${p.title}, ${p.width} × ${p.height}`, icon: p.icon, run: () => studio.attempt(() => newFrame(studio, { ...(at && { x: Math.round(at.x), y: Math.round(at.y) }), width: p.width, height: p.height })) })
  return [
    { title: 'New frame', icon: 'frame', disabled: readOnly, items: groups().flatMap(([, sizes], i) => [...(i ? [null] : []), ...sizes.map(size)]) },
    ...pastes(studio, event),
    entry('all', { title: 'Pick every frame' }),
    null,
    entry('zoom-fit'),
    entry('zoom-real'),
    null,
    entry('links', { checked: studio.links }),
    entry('rulers', { checked: studio.rulers }),
    entry('columns', { checked: studio.grids && board.frames.some(gridOf) }),
    entry('follow', { checked: studio.follows }),
    entry('dark', { checked: studio.scheme === 'dark' }),
    entry('help'),
  ]
}

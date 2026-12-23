// turning.js: things turned by hand, at a corner of what is picked, or by the number in the right pane.
import { turning } from '../~kit/cursor.js'
import { middle } from '../~kit/snap.js'
import { guestsOf, hold, hosts, roomOf, shift } from '../doc/box.js'
import { isLocked, isRoot } from '../doc/edit.js'
import { isTurnable, turned, turnOf, turnTo } from '../doc/lean.js'
import { stay } from './stand.js'
import { tops } from './studio.js'

// guestsIn is what stands free in a thing, as it was before the first change of it that a pull shows: isNew says that its place is
// counted from something around the thing until then, and isAlone that nothing but being turned or mirrored changes that.
const seen = new WeakMap()
function guestsIn(item) {
  if (!seen.has(item)) {
    const { view, key } = item
    const style = view.style(key)
    const list = guestsOf(view, key).map((kid) => ({ ...hold(view, kid), corner: roomOf(view, kid) }))
    seen.set(item, { list, isNew: list.length > 0 && !hosts(style), isAlone: list.length > 0 && style.position === 'static' })
  }
  return seen.get(item)
}

// dressed has a thing say what turns it, or mirrors it. What stands free in it goes along.
export function dressed(studio, draft, item, values) {
  const { list, isNew, isAlone } = guestsIn(item)
  if (isNew) {
    studio.dress(draft, { rotate: '0deg' }, [item])
    stay(studio, draft, item.frame, list)
  }
  const isPlain = Object.values(values).every((value) => value === null || value === 'none')
  studio.dress(draft, isAlone && isPlain ? { ...values, rotate: '0deg' } : values, [item])
}

// turnBy turns things by so many degrees more, about a point of the board. What stands in the flow of its page stays there, and
// turns about its own middle.
function turnBy(studio, draft, items, by, about) {
  for (const item of items) {
    const { held, frame } = item
    dressed(studio, draft, item, turnTo(held, turnOf(held.style) + by))
    if (!held.free || items.length < 2) continue
    const { x, y } = middle({ ...held.box, x: held.box.x + frame.x - about.x, y: held.box.y + frame.y - about.y })
    const to = turned({ x, y }, by)
    shift(draft, held, { x: to.x - x, y: to.y - y }, studio.entry(held.rules))
  }
}

// canTurn says that what is picked can be turned by hand.
export function canTurn(studio) {
  const { items } = studio
  return items.length > 0 && items.length === studio.picked.length && !studio.readOnly && items.every(({ view, key, node, page }) => node !== page.body && !isRoot(page, node) && !isLocked(node) && isTurnable(node, view.style(key) ?? { display: 'none' }))
}

// turn follows a pull at a corner: by whole degrees, with Shift to every fifteenth, with Ctrl by tenths.
const round = (n) => Math.round(n * 10) / 10
export function turn(canvas, event, corner) {
  const { studio } = canvas
  const items = tops(studio.items).map((item) => ({ ...item, held: studio.hold(item) }))
  const [first, ...more] = items
  const about = middle(canvas.around())
  const angle = ({ x, y }) => (Math.atan2(y - about.y, x - about.x) * 180) / Math.PI
  const from = angle(canvas.stage.world(event))
  const had = more.length ? 0 : turnOf(first.held.style)
  const leans = canvas.ownOf({ frame: first.frame.id, key: first.key }).turn ?? 0
  let last = null
  canvas.drag(event, {
    cursor: turning(corner, more.length ? 0 : leans),
    pans: false,
    move: ({ to, shift: straight, free }) => {
      const step = straight ? 15 : free ? 0.1 : 1
      const whole = Math.round((had + angle(to) - from) / step) * step
      const now = round(((((whole + 180) % 360) + 360) % 360) - 180)
      last = studio.board.draft()
      turnBy(studio, last, items, now - had, about)
      studio.show(last)
      studio.gesture = { turns: more.length && now > 0 ? `+${now}` : now }
      canvas.el.style.cursor = turning(corner, now - had + (more.length ? 0 : leans))
    },
    drop: () => studio.commit(last, `Turn ${more.length ? `${items.length} things` : studio.called(first)}`),
    click: (at) => canvas.through(at),
  })
}

// stand.js: puts elements where they should stand once a change has moved them: only a drawn page knows where that
// is, so the board shows the change first, and it is written after.
import { hold, roomOf, setSizing, settle, shift, sizing } from '../doc/box.js'
import { ownOf } from '../doc/lean.js'

const drawn = (studio, draft, frame) => (studio.show(draft), studio.canvas.viewOf(frame.id))

// stay puts free elements back where they were held, after what their place is counted from has changed. For one that
// is hidden only the corner it is counted from is known.
export function stay(studio, draft, frame, held) {
  if (!held.length) return
  const view = drawn(studio, draft, frame)
  for (const { key, box, corner: from } of held) {
    if (box) settle(draft, view, key, box)
    else {
      const to = roomOf(view, key)
      shift(draft, hold(view, key), { x: from.x - to.x, y: from.y - to.y })
    }
  }
}

// keepSizes has elements be as large where they stand now as they were held: in the way they had their size, and in
// pixels where that comes to something else. A word is as high as its line. Along the axis of fills an element takes the room
// there is: where one edge was a pixel or two off, that is as good.
const OFF = 4.5
export function keepSizes(studio, draft, frame, held) {
  for (const [axis, size] of [['x', 'width'], ['y', 'height']]) {
    for (const same of [true, false]) {
      const view = drawn(studio, draft, frame)
      for (const one of held) {
        const now = ownOf(view, one.key)
        if (!now || Math.abs(now[size] - one.box[size]) < (one.fills === axis ? OFF : 0.6) || (axis === 'y' && one.style.display === 'inline')) continue
        const next = hold(view, one.key)
        const mode = same && !next.free ? sizing(one, axis).mode : 'fixed'
        setSizing(draft, next, axis, mode, mode === 'fixed' ? one.box[size] : null)
      }
    }
  }
}

// stand has elements stand free at places of a frame, on whole pixels, and writes the draft as one step. held are
// those that are to keep the size they had.
export function stand(studio, draft, frame, keys, places, title, held = []) {
  const view = drawn(studio, draft, frame)
  // A word among words is lower than its line. As a box it is as high, with the word in the middle, which is to stay where it was.
  const words = new Map(held.filter((one) => one.style.display === 'inline').map((one) => [one.key, one.box.height]))
  keys.forEach((key, i) => {
    const [to, now] = [places[i], words.has(key) ? ownOf(view, key) : null]
    settle(draft, view, key, to && now ? { ...to, y: to.y - (now.height - words.get(key)) / 2 } : to, { whole: true })
  })
  if (held.length) keepSizes(studio, draft, frame, held)
  return studio.commit(draft, title, { picks: keys.map((key) => ({ frame: frame.id, key })) })
}

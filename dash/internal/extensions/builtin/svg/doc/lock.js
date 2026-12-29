// lock.js: what a person locked in a drawing: the pointer goes past it on the canvas, and an AI leaves it alone. The file
// says it by an attribute that nothing else reads; what is copied out of the drawing goes without.
import { attr, walk } from './xml.js'

const LOCKED = 'data-locked'
export const isLock = (name) => name === LOCKED
export const hasLock = (node) => attr(node, LOCKED) !== undefined

// locksOf are the locked elements that a node is or stands in, the innermost first.
export function locksOf(node) {
  const found = []
  for (let up = node; up?.attrs; up = up.parent) if (hasLock(up)) found.push(up)
  return found
}
export const isLocked = (node) => locksOf(node).length > 0
export const free = (nodes) => nodes.filter((node) => !isLocked(node))

// lockIn is the first locked element that a node is or holds; null for none.
export function lockIn(node) {
  let found = null
  walk(node, (one) => {
    if (!found && hasLock(one)) found = one
    return !found
  })
  return found
}

// loose is a file, or a part of one, without its locks.
export const loose = (text) => text.replace(/\s+data-locked=("[^"]*"|'[^']*')/g, '')

export const setLocked = (draft, keys, on) => draft.do((change, drawing) => keys.forEach((key) => change.set(drawing.get(key), LOCKED, on ? '' : null)))

// unlock takes away the locks of elements and of what is in them.
export function unlock(draft, keys) {
  const all = []
  for (const node of draft.nodes(keys)) walk(node, (one) => void (hasLock(one) && all.push(one.key)))
  if (all.length) setLocked(draft, all, false)
}

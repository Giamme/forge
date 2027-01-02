// calling.js: what the screens of an app are called on a board, and what their parts are.
import { domOf, found } from './capture.js'

export const routeOf = ({ route }) => route || '/'
// An app may have its addresses behind the #: /#/orders is /orders.
function pathOf(route) {
  const [before, after = ''] = route.split('#')
  const behind = after.replace(/^!/, '')
  return (behind.startsWith('/') ? behind : before).split('?')[0]
}
const partsIn = (screen) => pathOf(routeOf(screen)).replace(/\.[a-z]+$/i, '').split('/').filter((part) => part && part !== 'index')
const plain = (part) => {
  try {
    return decodeURIComponent(part)
  } catch {
    return part
  }
}
const spoken = (part) => {
  const words = plain(part).replace(/[-_+]+/g, ' ').trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

// ---- screens

const BREAK = /\s+[·|–—•»›-]\s+|\s*[|·]\s*|:\s+/
const LONG = 48 // letters of a title
const cut = (words) => (words.length > LONG ? `${words.slice(0, LONG - 1).trimEnd()}…` : words)

// titlesOf gives each screen a short title that no other has: its own without what the titles of most have, which is the app's
// name; or its heading, or the words of its address. A Map(screen -> title); taken are titles that others have, and known those
// that other screens of the app had there.
export function titlesOf(screens, { taken = [], known = [] } = {}) {
  const cutUp = (title) => String(title ?? '').split(BREAK).map((one) => one.trim()).filter(Boolean)
  const split = screens.map(({ title }) => cutUp(title))
  const all = [...split, ...known.map(cutUp)]
  const isApps = (word) => all.length > 1 && all.filter((parts) => parts.at(-1) === word || parts[0] === word).length > all.length / 2
  const used = new Set(taken.map((one) => one.toLowerCase()))
  const isFree = (one) => !used.has(one.toLowerCase())
  const has = new Map()
  for (const [i, screen] of screens.entries()) {
    const parts = partsIn(screen)
    const address = parts.length ? spoken(parts.at(-1)) : 'Home'
    const own = split[i].filter((word) => !isApps(word) && !word.startsWith('/')).join(' · ')
    const names = [screen.state, own, screen.heading, address, [address, ...parts.slice(0, -1).toReversed().map(spoken)].join(', '), split[i].join(' · ')].filter(Boolean).map((one) => cut(String(one)))
    const title = names.find((one) => one.length < LONG && isFree(one)) ?? names.find(isFree) ?? names[0]
    let next = title
    for (let n = 2; !isFree(next); n++) next = `${title} ${n}`
    used.add(next.toLowerCase())
    has.set(screen, next)
  }
  return has
}

// flowsOf says which part of the app each screen belongs to: the first word of its address, where others have it too, and ''
// for one that stands by itself.
export function flowsOf(screens) {
  const first = (screen) => (screen.component ? String(screen.component) : (partsIn(screen)[0] ?? ''))
  const all = Map.groupBy(screens, first)
  return new Map(screens.map((screen) => [screen, first(screen) && all.get(first(screen)).length > 1 ? spoken(first(screen)) : '']))
}

// ---- where they lead

// placeOf is an address of the app as one that two ways of writing it have in common, null for one that leads out of it.
export function placeOf(address, screen) {
  let to
  let here
  try {
    here = new URL(screen.url)
    to = new URL(address, here)
  } catch {
    return null
  }
  const port = ({ host }) => host.replace(/^(127\.0\.0\.1|\[::1\])(?=:|$)/, 'localhost')
  if (!/^https?:$/.test(to.protocol) || port(to) !== port(here)) return null
  const path = (one) => plain(one).replace(/\/index\.html?$/i, '/').replace(/(?<=.)\/$/, '')
  return to.hash.replace(/^#!?/, '').startsWith('/') ? `#${path(to.hash.replace(/^#!?/, ''))}` : `${path(to.pathname)}${to.search}`
}

// ---- layers

// What says by its words what it is, or is too small to go by a name.
const TELLS = /^(a|button|label|option|summary|legend|caption|h[1-6]|p|span|input|select|textarea|img|svg|li|b|i|em|strong|code)$/

// callLayers calls what a component of the project has made by that one's name. The capture tells it of a development build.
export function callLayers({ tree }, hints = []) {
  const own = hints.filter(({ component, file }) => component && file)
  if (!own.length) return
  const { doc, nodeOf } = domOf(tree)
  for (const { path, component } of own) {
    const [node] = found(doc, path).map(nodeOf)
    if (node && node.tag !== 'body' && !TELLS.test(node.tag) && !node.attrs.has('data-name')) node.attrs.set('data-name', String(component).slice(0, 60))
  }
}

// leaflet.js: "Save as a page": a design system as one file of HTML for somebody without forge (doc/leaflet.js). Its components are
// drawn here as the canvas draws them, out of sight and each in all of its variants, and what stands then is written down.
import { slug } from '../doc/board.js'
import { componentsOf } from '../doc/components.js'
import { calledGuise } from '../doc/guise.js'
import { pointed, pointing } from '../doc/ids.js'
import { asWritten, leafletOf, only } from '../doc/leaflet.js'
import { escapeAttr } from '../doc/markup.js'
import { drawnIn } from '../doc/selector.js'
import { tokensOf } from '../doc/tokens.js'
import { guisesOf } from '../doc/variants.js'
import { FrameView } from './frame.js'
import { sized } from './tiles.js'

const TYPES = { avif: 'image/avif', gif: 'image/gif', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', svg: 'image/svg+xml', webp: 'image/webp', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf' }
const LATE = 2000 // ms that what a drawing takes from others is waited for

// saveLeaflet has the person keep it. words is a line of theirs to show type with.
export async function saveLeaflet(studio, words) {
  const { board, bridge } = studio
  const text = await leaflet(studio, board, words)
  const saved = await bridge.ui.save({ name: `${slug(board.title) || 'design-system'}.html`, text })
  if (saved !== false) bridge.ui.toast({ title: 'Saved as a page', lamp: 'green' })
}

export async function leaflet(studio, board, words) {
  const host = document.body.appendChild(document.createElement('div'))
  host.inert = true
  host.style.cssText = 'position: fixed; left: -20000px; top: 0; visibility: hidden'
  const found = new Map() // address -> the path of what is there
  const from = Object.create(board, {
    address: {
      value: (path) => {
        const address = board.address(path)
        found.set(address, path)
        return address
      },
    },
  })
  try {
    const parts = []
    const fonts = new Set()
    for (const one of componentsOf(board)) {
      parts.push(await part(studio, from, one, host, fonts))
      await new Promise((resolve) => setTimeout(resolve)) // the page goes on in between
    }
    return await inlined(leafletOf(board, { parts, fonts: [...fonts].join('\n'), words }), found, board)
  } finally {
    host.remove()
  }
}

// part draws a component with its variants, in the light and in the dark where it looks otherwise there.
async function part(studio, board, one, host, fonts) {
  const { width } = sized(studio, one)
  const guises = [null, ...guisesOf(board, one.name)]
  const views = []
  let least = 200
  for (const scheme of tokensOf(board).dark ? ['light', 'dark'] : ['light']) {
    const drawn = []
    const pictures = []
    for (const guise of guises) {
      const at = host.appendChild(document.createElement('div'))
      const view = new FrameView(at)
      const draw = () => view.draw(board, one.file, { width, height: 600, scheme, modes: studio.modes, guise: guise && { name: one.name, ...guise } })
      draw()
      if (/<use\b[^>]*\.svg#/i.test(one.page.text)) await arrived(view)
      for (const text of view.loaded ?? []) fonts.add(text)
      least = Math.max(least, Math.min(480, Math.ceil(view.box(one.node.key)?.width ?? 0) + 8))
      drawn.push(view)
      pictures.push({ title: guise ? calledGuise(guise) : 'Default', html: written(view, pictures.length), vars: varsOf(view) })
    }
    const ground = getComputedStyle(drawn[0].paint).backgroundColor
    const meets = (selector) => drawn.some((view) => has(view.root, selector))
    const css = drawn[0].texts.map((text) => only(text, meets)).join('')
    views.push({ scheme, ground: ground && !/, 0\)$|^transparent$/.test(ground) ? ground : scheme === 'dark' ? '#121212' : '#ffffff', css, pictures })
    host.replaceChildren()
  }
  const [light, dark] = views
  const isSame = dark && JSON.stringify({ ...light, scheme: null }) === JSON.stringify({ ...dark, scheme: null })
  return { name: one.name, least, views: !dark || isSame ? [{ ...light, scheme: null }] : views }
}

// arrived waits until a part of another drawing is there, for a moment at most.
const arrived = (view) =>
  new Promise((resolve) => {
    const timer = setTimeout(resolve, LATE)
    if (view.sprites?.taken.size) return void (clearTimeout(timer), resolve())
    view.moves = () => (clearTimeout(timer), resolve())
    return undefined
  })

// has says that a selector finds something there: what the browser cannot say, such as of a part that no tag stands for, is
// asked of the element it is of. A selector that it does not know finds nothing here either.
function has(root, selector) {
  return selector.split(/,(?![^([]*[)\]])/).some((one) => {
    try {
      return !!root.querySelector(drawnIn(one.trim()).base)
    } catch {
      return false
    }
  })
}

// varsOf are the sizes that the lengths of a window are counted from.
const varsOf = (view) => ['vw', 'vh', 'vmin', 'vmax', 'rem'].map((name) => `--design-${name}: ${view.view.style.getPropertyValue(`--design-${name}`)}`).join('; ')

// written is what is drawn, as HTML: without what leads anywhere, and as the elements stand by now. Drawings that stand together
// have the ids of one page: from the second (nth 1) on, what something in one points at, such as the paint of a drawing or the
// field of a label, is called otherwise.
function written(view, nth) {
  const copy = view.html.cloneNode(true)
  for (const el of copy.querySelectorAll('script, style, link, meta, title, head, base, noscript, template')) el.remove()
  for (const el of copy.querySelectorAll('a, area')) el.removeAttribute('href')
  for (const el of copy.querySelectorAll('form')) el.removeAttribute('action')
  const attrs = [copy, ...copy.querySelectorAll('*')].flatMap((el) => [...el.attributes])
  const meant = new Set(nth ? attrs.flatMap(pointed) : [])
  const names = new Map(attrs.filter(({ name, value }) => name === 'id' && meant.has(value)).map(({ value }) => [value, `${value}-${nth + 1}`]))
  for (const attr of names.size ? attrs : []) {
    const to = attr.name === 'id' ? (names.get(attr.value) ?? attr.value) : pointing(attr, names)
    if (to !== attr.value) attr.value = to
  }
  return asWritten(`${view.sprites?.el.outerHTML ?? ''}${copy.outerHTML}`)
}

// inlined has each file that the page names stand in it. What cannot be read shows nothing.
async function inlined(text, found, board) {
  let out = text
  for (const [address, path] of [...found].sort(([a], [b]) => b.length - a.length)) {
    if (!out.includes(address) && !out.includes(escapeAttr(address))) continue
    const type = TYPES[/\.(\w+)$/.exec(path)?.[1].toLowerCase()]
    const data = type ? await read(board.address(path), type) : 'data:,'
    for (const one of new Set([address, escapeAttr(address)])) out = out.replaceAll(one, () => data)
  }
  return out
}
async function read(address, type) {
  try {
    const answer = await fetch(address)
    if (!answer.ok) return 'data:,'
    const bytes = new Uint8Array(await answer.arrayBuffer())
    let raw = ''
    for (let i = 0; i < bytes.length; i += 0x8000) raw += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    return `data:${type};base64,${btoa(raw)}`
  } catch {
    return 'data:,'
  }
}

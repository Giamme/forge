// check.js: what is wrong with a drawing, or will be where it is used: {id, lamp, say, nodes (keys), fix: {title, run}}.
// lamp is fail for what does not work, warn for what shows otherwise elsewhere, info for what could be better. run puts
// it right on a Draft. What a file holds for nothing is tidy.js's to say.
import { evenScale } from '../geo/matrix.js'
import { number, plain } from '../geo/number.js'
import { each, join, runs, write } from '../geo/path.js'
import { clean, pointsIn, simplify } from '../geo/simple.js'
import { contrast, read as readColor } from './color.js'
import { colorsOf, recolor } from './colors.js'
import { decimalsOf } from './decimals.js'
import { move, remove, setView } from './edit.js'
import { boxOf, drawnKids, fontOf, grown, insideOf, isDrawn, isGroup, isShape, kindOf, pathOf, strokeOf, viewOf } from './measure.js'
import { dress, stylesOf } from './style.js'
import { referred, unseen } from './tidy.js'
import { attr, decode, escaped, isElement, lineOf, localName, walk } from './xml.js'

const SVG = 'http://www.w3.org/2000/svg'
const XLINK = 'http://www.w3.org/1999/xlink'
const LIGHT = [1, 1, 1, 1]
const DARK = [0.07, 0.07, 0.08, 1]
const FAMILIES = /^(serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-[\w-]+|inherit|-apple-system|arial|helvetica( neue)?|times( new roman)?|courier( new)?|verdana|georgia|segoe ui)$/i

const many = (n, one, more = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : more}`
const listed = (words) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`)
const keys = (nodes) => nodes.map((node) => node.key)
const all = (drawing) => [...drawing.elements.values()]
const named = (node) => attr(node, 'href') ?? attr(node, 'xlink:href')

// cutAway says that something above an element decides what of it is seen: a clip path, a mask.
function cutAway(drawing, node) {
  for (let up = node; up?.kind === 'element'; up = up.parent) if (['clip-path', 'mask', 'filter'].some((name) => (stylesOf(drawing).said(up, name)?.value ?? 'none') !== 'none')) return true
  return false
}

// What says of a drawing's file that it is an SVG at all.
function names({ root }) {
  const declared = new Set(['xml', 'xmlns'])
  const used = new Set()
  walk(root, (node) => {
    for (const { name } of node.attrs) if (name.startsWith('xmlns:')) declared.add(name.slice(6))
    for (const name of [node.name, ...node.attrs.map((a) => a.name)]) if (name.includes(':')) used.add(name.slice(0, name.indexOf(':')))
  })
  const missing = [...used].filter((name) => !declared.has(name))
  const found = []
  if (attr(root, 'xmlns') !== SVG && !root.name.includes(':')) {
    found.push({ id: 'names', lamp: 'fail', say: 'It draws inside a page, but not as a picture: the file does not say that it is an SVG.', nodes: [root.key], fix: { title: 'Say so', run: (draft) => draft.do((change, drawing) => change.set(drawing.root, 'xmlns', SVG)) } })
  }
  if (missing.length) {
    found.push({
      id: 'prefix',
      lamp: 'fail',
      say: `Programs refuse the file: it uses ${listed(missing.map((name) => `“${name}:”`))} and does not say what ${missing.length > 1 ? 'they are' : 'that is'}.`,
      nodes: [root.key],
      fix: {
        title: 'Put it right',
        run: (draft) =>
          draft.do((change, drawing) => {
            const gone = (name) => name.includes(':') && missing.includes(name.slice(0, name.indexOf(':')))
            if (missing.includes('xlink')) change.set(drawing.root, 'xmlns:xlink', XLINK)
            walk(drawing.root, (node) => {
              if (gone(node.name) && !node.name.startsWith('xlink:')) {
                change.remove(node)
                return false
              }
              for (const { name } of node.attrs) if (gone(name) && !name.startsWith('xlink:')) change.set(node, name, null)
              return true
            })
          }),
      },
    })
  }
  return found
}

function page(drawing) {
  const view = viewOf(drawing)
  const box = boxOf(drawing, drawing.root, { ink: true })
  if (!box) return { id: 'empty', lamp: 'fail', say: 'Nothing in it is drawn.', nodes: [] }
  const found = []
  const size = Math.max(view.width, view.height)
  const fit = (title, by = 0) => ({ title, run: (draft) => setView(draft, grown(boxOf(draft.drawing, draft.drawing.root, { ink: true }), by)) })
  if (!view.said) {
    found.push({ id: 'view', lamp: 'warn', say: 'It has no viewBox: it stays as large as it is, whatever its place.', nodes: [drawing.root.key], fix: view.sized ? { title: `Set ${plain(view.width)} × ${plain(view.height)}`, run: (draft) => setView(draft, viewOf(draft.drawing)) } : fit('Fit it to the drawing') })
    if (!view.sized) return found
  }
  const [left, top] = [view.x - box.x, view.y - box.y]
  const [right, bottom] = [box.width - left - view.width, box.height - top - view.height]
  // How far it would have to go to be in the middle: an icon by half a pixel at least, so that its edges stay on them.
  const [dx, dy] = [(left - right) / 2, (top - bottom) / 2]
  const step = size <= 64 ? (by) => Math.round(by * 2) / 2 : (by) => by
  const shift = (x, y) => (draft) => move(draft, keys(drawnKids(draft.drawing.root)), step(x), step(y))
  const off = Object.entries({ left, top, right, bottom }).filter(([, by]) => by > size * 0.012)
  if (off.length) {
    const over = drawnKids(drawing.root).filter((node) => {
      const b = boxOf(drawing, node, { ink: true })
      return b && !cutAway(drawing, node) && (b.x < view.x - size * 0.012 || b.y < view.y - size * 0.012 || b.x + b.width > view.x + view.width + size * 0.012 || b.y + b.height > view.y + view.height + size * 0.012)
    })
    // What has room on the page goes back onto it: a page of another size would set an icon apart from the others.
    const at = (...sides) => off.some(([side]) => sides.includes(side))
    const onto = { title: 'Move it onto the page', run: shift(at('left', 'right') ? dx : 0, at('top', 'bottom') ? dy : 0) }
    if (over.length) found.push({ id: 'cut', lamp: 'warn', say: `It is cut off at the ${listed(off.map(([side]) => side))}: ${plain(Math.max(...off.map(([, by]) => by)))} of it stands outside the page.`, nodes: keys(over), fix: box.width > view.width || box.height > view.height ? fit('Fit the page to it') : onto })
    return found
  }
  const filled = Math.max(box.width / view.width, box.height / view.height)
  if (filled < 0.62) found.push({ id: 'room', lamp: 'info', say: `It fills only ${Math.round(filled * 100)} % of its page: it looks small where it is used.`, nodes: [], fix: fit('Crop the page to it', Math.max(box.width, box.height) * 0.06) })
  const square = Math.abs(view.width - view.height) < 1e-6 && size <= 64
  if (square && drawnKids(drawing.root).length && Math.max(Math.abs(dx), Math.abs(dy)) > size * 0.05) {
    const words = [Math.abs(dx) > size * 0.05 && `${plain(Math.abs(dx))} too far to the ${dx < 0 ? 'right' : 'left'}`, Math.abs(dy) > size * 0.05 && `${plain(Math.abs(dy))} too ${dy < 0 ? 'low' : 'high'}`].filter(Boolean)
    found.push({ id: 'middle', lamp: 'info', say: `It is not in the middle: ${listed(words)}.`, nodes: [], fix: { title: 'Centre it', run: shift(dx, dy) } })
  }
  return found
}

// What runs code: an element that is there for it, or an attribute: a handler, or an address, which browsers read past the
// blanks in it. The app lets no extension bring any of it into a project, and goes by the same.
const isActive = (node) => /^(script|handler|listener|iframe|object|embed)$/i.test(kindOf(node)) || node.attrs.some(({ name, value }) => name === 'attributeName' && /^\s*on/i.test(value))
const isInActive = ({ parent }) => !!parent && (isActive(parent) || isInActive(parent))
function isCode({ name, value }) {
  const address = value.replace(/[\s\p{Cc}]/gu, '')
  return /^(.*:)?on\w/i.test(name) || /(java|vb)script:|^data:text\/html/i.test(address)
}

// What only a page or a certain computer can show.
function elsewhere(drawing) {
  const styles = stylesOf(drawing)
  const found = []
  const nodes = all(drawing)
  const scripts = nodes.filter((node) => isActive(node) || node.attrs.some(isCode))
  if (scripts.length) {
    found.push({
      id: 'script',
      lamp: 'warn',
      say: 'It runs scripts: most places refuse such a file, and as a picture they do not run.',
      nodes: keys(scripts),
      fix: {
        title: 'Take them out',
        run: (draft) =>
          draft.do((change) => {
            for (const node of draft.nodes(keys(scripts))) {
              if (isInActive(node)) continue // it goes with that
              if (isActive(node)) change.remove(node)
              else for (const one of node.attrs) if (isCode(one)) change.set(node, one.name, null)
            }
          }),
      },
    })
  }
  const away = (text) => /^(https?:)?\/\//i.exec(text ?? '') && text.replace(/^(https?:)?\/\//i, '').split(/[/?#]/)[0]
  const hosts = new Set()
  const loads = nodes.filter((node) => {
    const host = kindOf(node) !== 'a' && away(named(node))
    if (host) hosts.add(host)
    return host
  })
  for (const { node, text } of styles.sheets) {
    for (const [, address] of text.matchAll(/(?:@import\s+(?:url\()?|url\()\s*["']?([^"')\s;]+)/g)) {
      if (!away(address)) continue
      hosts.add(away(address))
      if (!loads.includes(node)) loads.push(node)
    }
  }
  if (loads.length) found.push({ id: 'loads', lamp: 'warn', say: `It takes something from ${listed([...hosts].sort())}: shown as a picture, it loads nothing.`, nodes: keys(loads) })
  const images = nodes.filter((node) => kindOf(node) === 'image' && !loads.includes(node))
  if (images.length) found.push({ id: 'pixels', lamp: 'warn', say: `${images.length === 1 ? 'It holds a picture' : `It holds ${images.length} pictures`} made of pixels: that does not stay sharp when it grows.`, nodes: keys(images) })
  const pages = nodes.filter((node) => kindOf(node) === 'foreignObject')
  if (pages.length) found.push({ id: 'html', lamp: 'warn', say: 'It holds a piece of a web page (foreignObject), which only browsers draw.', nodes: keys(pages) })
  const words = nodes.filter((node) => kindOf(node) === 'text' && isElement(node))
  const families = new Set()
  const lettered = words.filter((node) => {
    const family = fontOf(drawing, node).family.split(',')[0].trim().replace(/^["']|["']$/g, '')
    if (FAMILIES.test(family) || styles.sheets.some(({ text }) => /@font-face/.test(text) && text.includes(family) && /url\(\s*["']?data:/.test(text))) return false
    families.add(family)
    return true
  })
  if (lettered.length) found.push({ id: 'font', lamp: 'warn', say: `Its words need ${listed([...families].map((one) => `“${one}”`))}: where that is not installed, they look different.`, nodes: keys(lettered) })
  const given = new Set()
  const vars = nodes.filter((node) => node.attrs.some(({ value }) => [...value.matchAll(/var\(\s*(--[\w-]+)\s*\)/g)].map(([, name]) => given.add(name)).length))
  const own = styles.sheets.map(({ text }) => text).join()
  const lost = [...given].filter((name) => !own.includes(`${name}:`) && !nodes.some((node) => attr(node, 'style')?.includes(`${name}:`)))
  if (lost.length) found.push({ id: 'vars', lamp: 'warn', say: `Its colours come from the page around it (${listed(lost.slice(0, 3))}): elsewhere they are missing.`, nodes: keys(vars) })
  return found
}

function twice(drawing) {
  const [seen, again] = [new Set(), []]
  for (const node of all(drawing)) {
    const id = attr(node, 'id')
    if (id && seen.has(id)) again.push(node)
    seen.add(id)
  }
  if (!again.length) return null
  const ids = [...new Set(again.map((node) => attr(node, 'id')))]
  return {
    id: 'twice',
    lamp: 'warn',
    say: `More than one part is called ${listed(ids.slice(0, 3).map((id) => `“${id}”`))}: what names ${ids.length > 1 ? 'one' : 'it'} takes the first.`,
    nodes: keys(again),
    fix: {
      title: 'Give each its own name',
      run: (draft) =>
        draft.do((change) => {
          const taken = new Set(seen)
          for (const node of draft.nodes(keys(again))) {
            const id = attr(node, 'id')
            let n = 2
            while (taken.has(`${id}-${n}`)) n++
            taken.add(`${id}-${n}`)
            change.set(node, 'id', `${id}-${n}`)
          }
        }),
    },
  }
}

// broken finds the paths that are drawn only so far, since what follows is no path.
function broken(drawing) {
  const found = all(drawing).filter((node) => kindOf(node) === 'path' && attr(node, 'd') && !pathOf(drawing, node).whole)
  if (!found.length) return null
  const [first] = found
  const d = attr(first, 'd')
  const { to } = pathOf(drawing, first)
  return {
    id: 'path',
    lamp: 'fail',
    say: `${many(found.length, 'path is', 'paths are')} drawn only so far: ${found.length > 1 ? 'the first' : 'it'} does not read from “${d.slice(to).trim().slice(0, 24)}” on.`,
    nodes: keys(found),
    fix: { title: 'Take out what does not read', run: (draft) => draft.do((change, now) => draft.nodes(keys(found)).forEach((node) => change.set(node, 'd', attr(node, 'd').slice(0, pathOf(now, node).to).trim()))) },
  }
}

function nothing(drawing) {
  const used = referred(drawing)
  const found = []
  const go = (node) => {
    for (const kid of node.kids.filter((one) => isElement(one) && isDrawn(one))) {
      if (used.has(attr(kid, 'id')) || kid.kids.some((one) => isElement(one) && /^(animate|set)/.test(kindOf(one)))) continue
      if (unseen(drawing, kid)) found.push(kid)
      else if (isGroup(kid)) go(kid)
    }
  }
  go(drawing.root)
  if (!found.length) return null
  return { id: 'unseen', lamp: 'info', say: `${many(found.length, 'part draws', 'parts draw')} nothing.`, nodes: keys(found), fix: { title: found.length > 1 ? 'Take them out' : 'Take it out', run: (draft) => remove(draft, keys(found)) } }
}

const scaleOf = (drawing, node) => evenScale(insideOf(drawing, node)) || 1

// fewer is a path with the points it needs, for a drawing of that size.
const fewer = (commands, size, scale) => simplify(commands, size / 1000 / scale)

function points(drawing) {
  const { width, height } = viewOf(drawing)
  const size = Math.max(width, height)
  const found = []
  let [before, after] = [0, 0]
  for (const node of all(drawing)) {
    if (kindOf(node) !== 'path' || !isShape(node)) continue
    const path = pathOf(drawing, node)
    const n = path?.length > 60 ? pointsIn(path) : 0
    if (n < 60) continue
    const now = pointsIn(fewer(path, size, scaleOf(drawing, node)))
    if (now > n * 0.6) continue
    found.push(node)
    ;[before, after] = [before + n, after + now]
  }
  if (!found.length || before < 120) return null
  return {
    id: 'points',
    lamp: 'info',
    say: `${found.length === 1 ? 'A shape has' : `${found.length} shapes have`} ${many(before, 'point')}: about ${after.toLocaleString('en')} draw the same.`,
    nodes: keys(found),
    fix: {
      title: 'Take out the rest',
      run: (draft) =>
        draft.do((change, now) => {
          for (const node of draft.nodes(keys(found))) change.set(node, 'd', write(fewer(pathOf(now, node), size, scaleOf(now, node)), decimalsOf(now).inside(node)))
        }),
    },
  }
}

// Lines of an icon that are not all as wide.
function widths(drawing) {
  const { width, height } = viewOf(drawing)
  const size = Math.max(width, height)
  if (size > 64) return null
  const styles = stylesOf(drawing)
  const found = new Map()
  for (const node of all(drawing)) {
    if (!isShape(node) || styles.get(node, 'stroke') === 'none') continue
    if (!drawnHere(drawing, node)) continue
    const wide = plain(2 * strokeOf(drawing, node) * scaleOf(drawing, node))
    found.set(wide, [...(found.get(wide) ?? []), node])
  }
  if (found.size < 2 || found.size > 4) return null
  const sorted = [...found].sort((a, b) => b[1].length - a[1].length)
  const [most] = sorted[0]
  const rest = sorted.slice(1).flatMap(([, nodes]) => nodes)
  if (sorted[0][1].length < rest.length * 2) return null
  return {
    id: 'widths',
    lamp: 'info',
    say: `Its lines are not all as wide: most are ${most}, and ${many(rest.length, 'is', 'are')} ${listed(sorted.slice(1).map(([wide]) => wide))}.`,
    nodes: keys(rest),
    fix: {
      title: `Make them all ${most}`,
      run: (draft) =>
        draft.do((change, now) => {
          for (const node of draft.nodes(keys(rest))) {
            const wide = number(Number(most) / scaleOf(now, node), 3)
            // One that would take it from its group says nothing of its own.
            dress(change, node, 'stroke-width', stylesOf(now).from(node.parent, 'stroke-width')?.said.value === wide ? null : wide)
          }
        }),
    },
  }
}

const drawnHere = (drawing, node) => {
  for (let up = node.parent; up?.kind === 'element' && up !== drawing.root; up = up.parent) if (!isGroup(up)) return false
  return true
}

// soft finds the straight edges that fall between two pixels when an icon is shown at its own size, for each shape whose
// numbers say where it is: {node, to(value, axis)}, which takes a place onto the nearest pixel.
function soft(drawing) {
  const view = viewOf(drawing)
  const whole = [view.x, view.y, view.width, view.height].every(Number.isInteger)
  if (!whole || Math.max(view.width, view.height) > 64) return []
  const long = Math.max(view.width, view.height) / 8
  const found = []
  let lined = 0
  for (const node of all(drawing)) {
    if (!isShape(node) || !drawnHere(drawing, node) || /^(circle|ellipse)$/.test(kindOf(node))) continue
    const m = insideOf(drawing, node)
    if (Math.abs(m[0] - 1) + Math.abs(m[3] - 1) + Math.abs(m[1]) + Math.abs(m[2]) > 1e-6) continue
    const half = strokeOf(drawing, node)
    if (Math.abs(2 * half - Math.round(2 * half)) > 0.05) continue
    // Where a line of a whole width has its edges on the pixels: its middle on one, or between two.
    const shift = half ? half % 1 : 0
    const onto = (v) => Math.round(v - shift) + shift
    const off = [new Set(), new Set()]
    const on = [new Set(), new Set()]
    each(pathOf(drawing, node), (c, from, start) => {
      const to = c[0] === 'Z' ? start : c[0] === 'L' ? c.slice(1) : null
      if (!to) return
      for (const axis of [0, 1]) {
        if (Math.abs(to[axis] - from[axis]) > 1e-6 || Math.abs(to[1 - axis] - from[1 - axis]) < long) continue
        const by = Math.abs(onto(to[axis] + m[4 + axis]) - to[axis] - m[4 + axis])
        ;(by > 0.06 ? off : on)[axis].add(to[axis])
      }
    })
    lined += on[0].size + on[1].size
    if (off[0].size + off[1].size) found.push({ node, n: off[0].size + off[1].size, to: (v, axis) => ([...off[axis]].some((one) => Math.abs(one - v) < 1e-6) ? onto(v + m[4 + axis]) - m[4 + axis] : v) })
  }
  // A logo that was never drawn for the pixels has all of them off.
  return found.reduce((sum, one) => sum + one.n, 0) <= lined ? found : []
}

function edges(drawing) {
  const found = soft(drawing)
  if (!found.length) return null
  const { width } = viewOf(drawing)
  const n = found.reduce((sum, one) => sum + one.n, 0)
  return {
    id: 'edges',
    lamp: 'info',
    say: `At ${plain(width)} pixels ${many(n, 'straight edge falls', 'straight edges fall')} between two pixels, and ${n === 1 ? 'looks' : 'look'} soft.`,
    nodes: keys(found.map((one) => one.node)),
    fix: {
      title: n === 1 ? 'Put it on the pixel' : 'Put them on the pixels',
      run: (draft) =>
        draft.do((change, now) => {
          for (const { node, to } of soft(now)) {
            const digits = decimalsOf(now).inside(node)
            const get = (name) => Number(attr(node, name) ?? 0)
            const kind = kindOf(node)
            if (kind === 'rect') {
              for (const [at, long, axis] of [['x', 'width', 0], ['y', 'height', 1]]) {
                const [a, b] = [to(get(at), axis), to(get(at) + get(long), axis)]
                if (a !== get(at)) change.set(node, at, number(a, digits))
                if (b - a !== get(long)) change.set(node, long, number(b - a, digits))
              }
            } else if (kind === 'line') for (const name of ['x1', 'y1', 'x2', 'y2']) change.set(node, name, number(to(get(name), name[0] === 'y' ? 1 : 0), digits))
            else {
              const moved = runs(pathOf(now, node)).map((run) => ({
                ...run,
                points: run.points.map((p) => {
                  const [x, y] = [to(p.x, 0), to(p.y, 1)]
                  const along = (handle) => handle && [handle[0] + x - p.x, handle[1] + y - p.y]
                  return { ...p, x, y, in: along(p.in), out: along(p.out) }
                }),
              }))
              if (kind === 'path') change.set(node, 'd', write(clean(join(moved)), digits))
              else change.set(node, 'points', moved[0].points.map((p) => `${number(p.x, digits)},${number(p.y, digits)}`).join(' '))
            }
          }
        }),
    },
  }
}

// lostOn is the ground that a drawing can hardly be seen on, light or dark; null where it shows on both.
export function lostOn(drawing) {
  const colors = colorsOf(drawing)
  if (!colors.length || colors.some((color) => color.key === 'currentcolor')) return null
  if (all(drawing).some((node) => /^(image|foreignObject)$/.test(kindOf(node)))) return null
  if (stylesOf(drawing).sheets.some(({ text }) => /prefers-color-scheme/.test(text))) return null
  const seen = (ground) => Math.max(...colors.map((color) => contrast(readColor(color.key) ?? LIGHT, ground)))
  return seen(LIGHT) < 1.5 ? 'light' : seen(DARK) < 1.5 ? 'dark' : null
}

function grounds(drawing) {
  const lost = lostOn(drawing)
  if (!lost) return null
  const colors = colorsOf(drawing)
  return {
    id: 'ground',
    lamp: 'info',
    say: `On a ${lost} ground it can hardly be seen: all of it is ${lost === 'dark' ? 'nearly black' : 'nearly white'}.`,
    nodes: [],
    ...(colors.length === 1 && { fix: { title: 'Take the colour of the text around it', run: (draft) => draft.do((change, now) => colorsOf(now).forEach((color) => recolor(change, color, 'currentColor'))) } }),
  }
}

// title says what the drawing shows, for who cannot see it.
export const titleOf = (drawing) => {
  const own = drawing.root?.kids.find((kid) => isElement(kid) && localName(kid.name) === 'title')
  return own ? decode(drawing.text.slice(own.head, own.tail)).trim() : (attr(drawing.root, 'aria-label') ?? '')
}

export function setTitle(draft, words) {
  draft.do((change, drawing) => {
    const { root } = drawing
    const own = root.kids.find((kid) => isElement(kid) && localName(kid.name) === 'title')
    if (own && words) change.words(own, escaped(words))
    else if (own) change.remove(own)
    else if (words) change.insert(root, 0, [`<title>${escaped(words)}</title>`])
    if (words && attr(root, 'aria-hidden') === 'true') change.set(root, 'aria-hidden', null)
    if (words && attr(root, 'role') === undefined) change.set(root, 'role', 'img')
  })
}

function silent(drawing, name) {
  const { root } = drawing
  if (attr(root, 'role') !== 'img' || titleOf(drawing) || attr(root, 'aria-labelledby')) return null
  const words = name.replace(/\.svg$/i, '').replace(/[-_]+/g, ' ').trim()
  return { id: 'title', lamp: 'info', say: 'It says that it is a picture, and not of what: who hears a page instead of seeing it learns nothing.', nodes: [], ...(words && { fix: { title: `Call it “${words}”`, run: (draft) => setTitle(draft, words) } }) }
}

const CHECKS = [names, page, broken, elsewhere, twice, points, nothing, widths, edges, grounds]
const ORDER = { fail: 0, warn: 1, info: 2 }

// Of several problems the page is mended first, then the size of what stands on it, and the pixels its edges are on last:
// a fix undoes none before it.
const [EARLY, LATE] = [['names', 'view', 'cut', 'room', 'set-size', 'middle'], ['edges']]
const when = ({ id }) => (EARLY.includes(id) ? EARLY.indexOf(id) - EARLY.length : LATE.includes(id) ? 1 : 0)
export const inTurn = (problems) => problems.toSorted((a, b) => when(a) - when(b))

// check lists what is wrong, the worst first. name is the file's, for a title.
export function check(drawing, { name = '' } = {}) {
  if (drawing.problem) return [{ id: 'reads', lamp: 'fail', say: `The file does not read. Line ${lineOf(drawing.text, drawing.problem.at).line}: ${drawing.problem.say}.`, nodes: [], at: drawing.problem.at }]
  const found = CHECKS.flatMap((one) => one(drawing) ?? [])
  if (!found.some((one) => one.id === 'empty')) found.push(...[silent(drawing, name)].filter(Boolean))
  return found.sort((a, b) => ORDER[a.lamp] - ORDER[b.lamp])
}

// told is a problem in plain values: title is what the key that mends it is called.
export const told = ({ fix, ...one }) => ({ ...one, ...(fix && { title: fix.title }) })

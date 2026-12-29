// drawing.js: an SVG drawing as bodies: what is filled gets a thickness, a line becomes a round bar. What lies over
// something else in the drawing stands a little before it.
import { cleanName, freshName } from '../doc/scene.js'
import { colour } from '../doc/fields.js'
import { apart } from '../geo/apart.js'
import { crossing, linesOf } from '../geo/path.js'
import { round } from '../geo/vec.js'

const MOST = 200 // shapes one drawing gives

const number = (element, name, or = 0) => {
  const n = parseFloat(element.getAttribute(name))
  return Number.isFinite(n) ? n : or
}

// pathOf is what an element draws, as path data; null for what draws nothing.
export function pathOf(element) {
  const n = (name, or) => number(element, name, or)
  switch (element.localName) {
    case 'path':
      return element.getAttribute('d') || null
    case 'rect': {
      const [x, y, w, h] = [n('x'), n('y'), n('width'), n('height')]
      if (!(w > 0) || !(h > 0)) return null
      const rx = Math.min(n('rx', n('ry')), w / 2)
      const ry = Math.min(n('ry', n('rx')), h / 2)
      if (!(rx > 0) || !(ry > 0)) return `M${x} ${y}H${x + w}V${y + h}H${x}Z`
      return `M${x + rx} ${y}H${x + w - rx}A${rx} ${ry} 0 0 1 ${x + w} ${y + ry}V${y + h - ry}A${rx} ${ry} 0 0 1 ${x + w - rx} ${y + h}H${x + rx}A${rx} ${ry} 0 0 1 ${x} ${y + h - ry}V${y + ry}A${rx} ${ry} 0 0 1 ${x + rx} ${y}Z`
    }
    case 'circle':
    case 'ellipse': {
      const [cx, cy] = [n('cx'), n('cy')]
      const [rx, ry] = element.localName === 'circle' ? [n('r'), n('r')] : [n('rx'), n('ry')]
      if (!(rx > 0) || !(ry > 0)) return null
      return `M${cx - rx} ${cy}A${rx} ${ry} 0 1 0 ${cx + rx} ${cy}A${rx} ${ry} 0 1 0 ${cx - rx} ${cy}Z`
    }
    case 'line':
      return `M${n('x1')} ${n('y1')}L${n('x2')} ${n('y2')}`
    case 'polyline':
    case 'polygon': {
      const points = (element.getAttribute('points') ?? '').trim().split(/[\s,]+/).map(Number) // prettier-ignore
      if (points.length < 4 || points.some((one) => !Number.isFinite(one))) return null
      const pairs = Array.from({ length: Math.floor(points.length / 2) }, (_, i) => `${points[i * 2]} ${points[i * 2 + 1]}`)
      return `M${pairs.join('L')}${element.localName === 'polygon' ? 'Z' : ''}`
    }
    default:
      return null
  }
}

const SAME = [1, 0, 0, 1, 0, 0]
const after = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]]
const placed = (m, [x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]

// movedBy reads a transform attribute.
export function movedBy(text) {
  let m = SAME
  for (const [, what, list] of (text ?? '').matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
    const n = list.trim().split(/[\s,]+/).map(Number) // prettier-ignore
    const [sin, cos] = [Math.sin(((n[0] || 0) * Math.PI) / 180), Math.cos(((n[0] || 0) * Math.PI) / 180)]
    const own = {
      matrix: () => n.slice(0, 6),
      translate: () => [1, 0, 0, 1, n[0], n[1] || 0],
      scale: () => [n[0], 0, 0, n[1] ?? n[0], 0, 0],
      rotate: () => after(after([1, 0, 0, 1, n[1] || 0, n[2] || 0], [cos, sin, -sin, cos, 0, 0]), [1, 0, 0, 1, -(n[1] || 0), -(n[2] || 0)]),
      skewX: () => [1, 0, Math.tan((n[0] * Math.PI) / 180), 1, 0, 0],
      skewY: () => [1, Math.tan((n[0] * Math.PI) / 180), 0, 1, 0, 0],
    }[what]?.()
    if (own?.length === 6 && own.every(Number.isFinite)) m = after(m, own)
  }
  return m
}

// rulesOf reads what a drawing's own <style> says of its shapes, as Illustrator writes it: { of, set } each.
function rulesOf(doc) {
  const text = [...doc.querySelectorAll('style')].map((one) => one.textContent).join('\n')
  const plain = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@[^{};]*(;|\{([^{}]*\{[^{}]*\})*[^{}]*\})/g, '')
  return [...plain.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .map(([, of, body]) => ({ of: of.trim(), set: new Map(body.split(';').map((one) => one.split(/:(.*)/s).map((part) => part.trim())).filter(([name, value]) => name && value)) }))
    .filter(({ of }) => /^[\w\s.#,>*-]+$/.test(of))
}

// shapesOf lists what a drawing paints, from the lowest: { name, data, matrix, fill, rule, stroke, width, color }.
export function shapesOf(text) {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml')
  const root = doc.documentElement
  if (root.localName !== 'svg') throw new Error('this is no SVG drawing')
  const rules = rulesOf(doc)
  const paintOf = (element, name, over) => {
    const own = element.style?.getPropertyValue(name) || rules.findLast(({ of, set }) => set.has(name) && element.matches(of))?.set.get(name) || element.getAttribute(name)
    return own && own !== 'inherit' ? own.replace('!important', '').trim() : over
  }
  const out = []
  const go = (element, matrix, over, deep = 0) => {
    if (['defs', 'clipPath', 'mask', 'pattern', 'marker', 'title', 'desc', 'style', 'text', 'image'].includes(element.localName)) return
    if (element.localName === 'symbol' && !deep) return
    const paint = {
      fill: paintOf(element, 'fill', over.fill),
      rule: paintOf(element, 'fill-rule', over.rule),
      stroke: paintOf(element, 'stroke', over.stroke),
      width: parseFloat(paintOf(element, 'stroke-width', over.width)),
      color: paintOf(element, 'color', over.color),
      name: element.id || over.name,
    }
    if (paintOf(element, 'display', '') === 'none' || paintOf(element, 'visibility', '') === 'hidden' || Number(paintOf(element, 'opacity', 1)) === 0) return
    const here = after(matrix, movedBy(element.getAttribute('transform')))
    // What is drawn once and used in several places is a body in each.
    const used = element.localName === 'use' && (element.getAttribute('href') ?? element.getAttribute('xlink:href'))
    const target = used && deep < 8 && used.startsWith('#') && doc.getElementById(used.slice(1))
    if (target && !target.contains(element)) go(target, after(here, [1, 0, 0, 1, number(element, 'x'), number(element, 'y')]), paint, deep + 1)
    const data = pathOf(element)
    if (data) out.push({ ...paint, name: element.id || over.name || '', data, matrix: here })
    for (const child of element.children) go(child, here, paint, deep)
  }
  go(root, SAME, { fill: 'black', rule: 'nonzero', stroke: 'none', width: '1', color: 'black', name: '' })
  if (!out.length) throw new Error('the drawing has no shapes in it')
  return out
}

const short = (n) => String(round(n, 5))

// bodiesOf makes the objects of a drawing: { objects, materials }. height is how tall all of it is, depth how thick, in
// metres. It stands on the ground, in the middle, and looks to the front.
export function bodiesOf(text, { height = 1, depth = 0.08, bevel = 0.004, name = 'Drawing' } = {}) {
  const shapes = shapesOf(text).slice(0, MOST)
  const lines = shapes.map(({ data, matrix }) => linesOf(data).map((line) => ({ ...line, points: line.points.map((p) => placed(matrix, p)) })))
  const all = lines.flat().flatMap(({ points }) => points)
  if (!all.length) throw new Error('the drawing has no shapes in it')
  const [low, high] = [[0, 1].map((k) => Math.min(...all.map((p) => p[k]))), [0, 1].map((k) => Math.max(...all.map((p) => p[k])))]
  const k = height / (high[1] - low[1] || high[0] - low[0] || 1)
  const middle = (low[0] + high[0]) / 2
  // A drawing has y going down, a scene up.
  const place = ([x, y]) => [round((x - middle) * k, 5), round((high[1] - y) * k, 5)]
  const materials = {}
  const used = new Set()
  const material = (paint, current) => {
    let color
    try {
      color = colour(paint === 'currentColor' ? current : paint)
    } catch {
      color = '#8b8f94' // a gradient or a pattern
    }
    const known = Object.entries(materials).find(([, look]) => look.color === color)
    if (known) return known[0]
    const label = `${name} ${Object.keys(materials).length + 1}`
    materials[label] = { color, roughness: 0.5 }
    return label
  }
  const objects = []
  const step = Math.min(depth * 0.12, 0.01 * height)
  const call = (wanted) => {
    const one = freshName(used, cleanName(wanted) || 'Shape')
    used.add(one)
    return one
  }
  shapes.forEach(({ name: own, fill, rule, stroke, width, color, matrix }, i) => {
    const front = round(i * step, 5)
    if (fill !== 'none') {
      const loops = lines[i].filter(({ points }) => points.length > 2).map(({ points }) => points.map(place))
      // What it fills, by its own rule: here a hole is an outline within another, and nothing else is.
      const plain = loops.length > 1 || crossing(loops) ? apart(loops, rule) : loops
      const path = plain.map((loop) => `M${loop.map((p) => p.map(short).join(' ')).join('L')}Z`)
      if (path.length) objects.push({ name: call(own || 'Shape'), shape: 'extrude', path: path.join(''), depth: round(depth + front, 5), bevel: Math.min(bevel, depth / 4), ...(front ? { position: [0, 0, round(front / 2, 5)] } : {}), material: material(fill, color) })
    }
    if (stroke !== 'none' && width > 0) {
      const radius = round((width * k * Math.sqrt(Math.abs(matrix[0] * matrix[3] - matrix[1] * matrix[2]))) / 2, 5)
      for (const { points, closed } of lines[i]) {
        if (points.length < 2 || !(radius > 0)) continue
        objects.push({ name: call(own ? `${own} line` : 'Line'), shape: 'tube', points: points.map((p) => [...place(p), round(depth / 2 + front, 5)]), radius, smooth: false, ...(closed ? { closed: true } : {}), material: material(stroke, color) })
      }
    }
  })
  if (!objects.length) throw new Error('nothing in the drawing is painted')
  // The one colour of a sign has the sign's own name.
  const [first, ...others] = Object.keys(materials)
  if (!others.length) {
    materials[name] = materials[first]
    delete materials[first]
    for (const one of objects) one.material = name
  }
  return { objects: objects.length === 1 ? [{ ...objects[0], name }] : [{ name, children: objects }], materials }
}

// trace.js: a picture as a drawing: its parts as shapes that lie on each other, each as simple as it is.
import { number } from '../geo/number.js'
import { write as pathText } from '../geo/path.js'
import { write as colorText } from '../doc/color.js'
import { contours } from './edges.js'
import { outline } from './lines.js'
import { colorOf, palette } from './colors.js'
import { blocks, cells, MOST, squares } from './cells.js'
import { ink, penned } from './ink.js'
import { strokes } from './middle.js'
import { calm, FLAT, guess, prepare } from './picture.js'
import { inside, label, order, regions } from './regions.js'
import { shades } from './shades.js'
import { about, rectOf, roundOf } from './shape.js'

export const KINDS = ['auto', 'drawing', 'photo', 'ink', 'lines', 'pixels']

export const NORMAL = {
  kind: 'auto', // one of KINDS; auto is what kindOf says
  colors: 0, // how many at most; 0: as many as it has
  gradients: true, // of a drawing: whether a colour that changes evenly is one
  detail: 0.5, // 0 to 1: how small a part may be
  smooth: 0.5, // 0 to 1: how much an edge may be evened out
  corners: 0.5, // 0 to 1: how readily a bend is a corner
  layers: 'stacked', // or 'cut'
  ground: 'auto', // keep, around, all; or auto: paper goes, but for what is white in the middle of colours
  level: 0.5, // ink: 0 to 1, how readily something is ink
  light: null, // ink: whether the light part is the ink; null looks for itself
  paint: null, // ink: the colour it gets, such as currentColor; null: its own
  cell: 0, // pixels: how many pixels wide one is; 0 finds out
}

const SOLID = 240 // of 255: more than this shows nothing of what is beneath
const PAPER = 244 // of 255: from here on a ground is the paper something is drawn on, not a colour of it

// How small a part may be, in pixels, for a picture of this size.
const smallest = (picture, detail) => Math.max(2, 2 ** (7 - 8 * detail) * Math.min(1, picture.n / 40000) * (picture.soft ? 0.5 : 1))

// kindOf says which kind a picture looks like: pixel art, when all in it keeps to squares and it is more than a few boxes;
// else a drawing or a photo, and of a sketch that was photographed its ink.
export function kindOf(pixels) {
  const { size, across, down } = squares(pixels)
  if (size > 1 && Math.max(pixels.width, pixels.height) / size <= MOST && across > 5 && down > 5) return 'pixels'
  const kind = guess(pixels)
  return kind === 'photo' && penned(pixels) ? 'ink' : kind
}

// trace makes a drawing of a picture. on is told how far it is.
export function trace(pixels, settings = {}, on = () => {}) {
  const said = { ...NORMAL, ...settings }
  on('Looking at its colours')
  const kind = said.kind === 'auto' ? kindOf(pixels) : said.kind
  if (kind === 'pixels') return blocked(pixels, said)
  if (kind === 'ink') return inked(pixels, said, on)
  if (kind === 'lines') return lined(pixels, said, on)
  const picture = kind === 'photo' ? prepare(calm(pixels), true) : prepare(pixels)
  const faded = kind === 'drawing' && said.gradients && !said.palette ? shades(picture) : { shades: [], of: null }
  const some = faded.shades.length > 0
  const plain = said.palette ? said.palette.map((rgba) => colorOf({ rgba })) : palette(picture, { many: said.colors || (kind === 'photo' ? 24 : 0), skip: some ? faded.of : null })
  const colors = [...plain, ...faded.shades]
  on('Finding its parts')
  const labels = label(picture, colors, some ? faded.of : null, plain.length)
  const { region, parts, beside } = regions(picture, colors, labels, smallest(picture, said.detail))
  const { shapes, gone } = layered(picture, colors, { region, parts, beside, part: labels.part }, said, on)
  const say = ({ rgba }) => colorText(rgba.map((v) => v / 255))
  return { ...written(picture, colors, shapes), kind, colors: plain.map(say), gradients: faded.shades.length, parts: parts.length, gone: gone && say(gone) }
}

// inked traces what is drawn in one colour, on whatever ground.
function inked(pixels, said, on) {
  const { width, height } = pixels
  const photo = guess(pixels) === 'photo'
  const { data, color } = ink(pixels, { level: said.level, light: said.light, photo })
  on('Finding its parts')
  const { shapes, parts } = edged({ width, height, data }, said, photo ? 3 : 1, on)
  const paint = said.paint ?? colorText([...color.map((v) => v / 255), 1])
  return { ...written(pixels, [{ paint }], shapes), kind: 'ink', colors: [paint], parts }
}

// edged makes shapes of ink: {shapes, parts}. rough is how much larger the smallest part is than in a clean drawing.
function edged(pixels, said, rough = 1, on = () => {}) {
  const picture = { ...prepare(pixels), soft: true }
  const colors = [[0, 0, 0, 255], [0, 0, 0, 0]].map((rgba) => colorOf({ rgba }))
  const labels = label(picture, colors)
  const { region, parts, beside } = regions(picture, colors, labels, smallest(picture, said.detail) * rough)
  return { shapes: layered(picture, colors, { region, parts, beside, part: labels.part }, { ...said, layers: 'cut' }, on).shapes, parts: parts.length }
}

// lined draws what is drawn with a pen again as strokes, each with its width, rather than as shapes with two edges.
function lined(pixels, said, on) {
  const { width, height } = pixels
  const photo = guess(pixels) === 'photo'
  const { data, color } = ink(pixels, { level: said.level, light: said.light, photo })
  on('Following its lines')
  const found = strokes({ width, height, data }, { sigma: (photo ? 0.12 : 0.05) * 4 ** said.smooth, corner: 0.75 - 0.75 * said.corners + 0.12 })
  const paint = said.paint ?? colorText([...color.map((v) => v / 255), 1])
  const filled = found.solid.length ? edged({ width, height, data: only({ width, height, data }, found.solid) }, said) : null
  return { ...stroked({ width, height }, found, paint, filled), kind: 'lines', colors: [paint], parts: found.strokes.length + (filled?.shapes.length ?? 0) }
}

// only is the ink that hangs together with some points, and nothing else.
function only({ width, height, data }, points) {
  const out = new Uint8ClampedArray(data.length)
  const todo = points.map(([x, y]) => Math.min(height - 1, Math.max(0, Math.floor(y))) * width + Math.min(width - 1, Math.max(0, Math.floor(x))))
  while (todo.length) {
    const p = todo.pop()
    if (out[p * 4 + 3] || !data[p * 4 + 3]) continue
    out[p * 4 + 3] = data[p * 4 + 3]
    const x = p % width
    if (x > 0) todo.push(p - 1)
    if (x < width - 1) todo.push(p + 1)
    if (p >= width) todo.push(p - width)
    if (p < data.length / 4 - width) todo.push(p + width)
  }
  return out
}

// blocked keeps to the squares a picture is made of.
function blocked(pixels, said) {
  const small = cells(pixels, said.cell)
  const { colors, shapes } = blocks(small, said.colors)
  const { text } = written(small, colors, shapes.map((shape) => ({ kind: 'path', ...shape })))
  return { text: text.replace('>', ' shape-rendering="crispEdges">'), shapes: shapes.length, kind: 'pixels', colors: colors.map((color) => colorText(color.rgba.map((v) => v / 255))), parts: shapes.length }
}

// The colour all around, when there is one: what lies beneath everything.
function groundOf({ width, height, n }, region, parts, clear) {
  // A picture that is see-through somewhere has nothing beneath it.
  if (parts.reduce((sum, one) => sum + (clear(one.label) ? one.area : 0), 0) > n * 0.01) return -1
  const many = new Map()
  const see = (p) => many.set(parts[region[p]].label, (many.get(parts[region[p]].label) ?? 0) + 1)
  for (let x = 0; x < width; x++) [x, (height - 1) * width + x].forEach(see)
  for (let y = 1; y < height - 1; y++) [y * width, y * width + width - 1].forEach(see)
  const [[most, count] = [-1, 0]] = [...many].sort((a, b) => b[1] - a[1])
  return count > (width + height) * 2 * 0.55 ? most : -1
}

// layered answers the shapes, those beneath first, and the colour of the ground when that was left out.
function layered(picture, colors, cut, said, on) {
  const { region, parts, beside, part } = cut
  const { width, height, n } = picture
  const sigma = (picture.soft ? 0.035 : 0.17) * 4 ** said.smooth
  const options = { sigma, price: 16, corner: 0.75 - 0.75 * said.corners + 0.12, stride: picture.soft ? 1 : 2 }
  const thin = new Uint8Array(n)
  for (let p = 0; p < n; p++) {
    if (picture.solid[p] === FLAT || part[p] === 1) continue
    // Nowhere near a pixel of its own colour that is whole.
    const x = p % width
    let found = false
    for (let dy = -1; dy <= 1 && !found; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const q = p + dy * width + dx
        if (x + dx < 0 || x + dx >= width || q < 0 || q >= n) continue
        if (region[q] === region[p] && part[q] > 0.97) found = true
      }
    }
    thin[p] = found ? 0 : 1
  }
  const clear = (c) => colors[c].rgba[3] < 6
  // What one can see through has nothing beneath it: the parts around it end where it begins.
  const covers = colors.map((color) => (color.stops ?? [color]).every(({ rgba }) => rgba[3] >= SOLID))
  const ground = groundOf(picture, region, parts, clear)
  // What is beneath each part before anything is drawn on it: nothing, or the ground.
  const nothing = colors.findIndex((color) => color.rgba[3] < 6)
  const paper = ground >= 0 && !clear(ground) && picture.soft && Math.min(...colors[ground].rgba) >= PAPER
  const drop = said.ground !== 'auto' ? said.ground : paper ? 'paper' : 'keep'
  const under = ground >= 0 && drop !== 'around' ? ground : nothing
  const beneath = new Int32Array(parts.length).fill(under)
  const turns = order(picture, region, parts)
  const place = new Int32Array(parts.length)
  turns.forEach((id, i) => (place[id] = i))
  const shapes = []
  if (ground >= 0 && !clear(ground) && drop === 'keep') shapes.push({ color: ground, kind: 'rect', x: 0, y: 0, width, height, rx: 0 })
  const atEdge = (one) => one.x0 === 0 || one.y0 === 0 || one.x1 === width - 1 || one.y1 === height - 1
  const shown = (id) => parts[id].label === beneath[id] || clear(parts[id].label) || (drop === 'around' && parts[id].label === ground && atEdge(parts[id]))
  // What lies on a part and ends at a hole in it leaves a thin line of the part between the two. It shows, unless that
  // colour is between theirs, as a soft edge's is.
  const seam = (id, t) => [...parts[t].near.keys()].some((u) => shown(u) && aside(...[id, t, u].map((r) => colors[parts[r].label].look)) > 0.15)
  // Paper that shows through one colour is a hole in it, such as in an o. Between several it is white, as an eye is.
  if (drop === 'paper') {
    for (const [id, one] of parts.entries()) if (one.label === ground && !atEdge(one) && new Set([...one.near.keys()].map((t) => parts[t].label)).size > 1) beneath[id] = -1
  }
  const role = new Uint8Array(parts.length)
  const stacked = said.layers !== 'cut'
  for (const [turn, id] of turns.entries()) {
    if (turn % 50 === 0) on('Drawing its shapes', turn / turns.length)
    if (shown(id)) continue
    // Of a picture with no ground and nothing one sees through, the lowest part goes all the way: no gap can show then.
    if (!turn && stacked && nothing < 0 && ground < 0) {
      shapes.push({ color: parts[id].label, kind: 'rect', x: 0, y: 0, width, height, rx: 0 })
      beneath.fill(parts[id].label)
      continue
    }
    const one = parts[id]
    const own = [id]
    let band = false
    if (stacked) {
      const held = inside(parts, id)
      // What it holds is drawn on top of it, as far as no hole is meant to show what is beneath.
      const todo = [id]
      const seen = new Set(todo)
      while (todo.length) {
        for (const t of parts[todo.pop()].near.keys()) {
          if (seen.has(t) || !held.has(t) || shown(t) || !covers[parts[t].label] || seam(id, t)) continue
          seen.add(t)
          todo.push(t)
          own.push(t)
        }
      }
      for (const r of own) {
        for (const t of parts[r].near.keys()) {
          if (role[t] || seen.has(t) || place[t] < turn || shown(t)) continue
          role[t] = covers[parts[t].label] ? 2 : 3
          band = true
        }
      }
    }
    for (const r of own) role[r] = 1
    const near = band ? [...new Set(own.flatMap((r) => [...parts[r].near.keys()]))] : []
    const edges = contours(picture, { region, parts, colors, covers, beside, part, thin }, one, role, band)
    for (const r of [...own, ...near]) role[r] = 0
    for (const r of own.slice(1)) beneath[r] = one.label
    const drawn = shapeOf(edges, options)
    if (drawn) shapes.push({ color: one.label, ...drawn })
  }
  return { shapes, gone: ground >= 0 && !clear(ground) && drop !== 'keep' ? colors[ground] : null }
}

// aside is how far a colour is from all that a and b can be mixed to.
function aside(color, a, b) {
  const long = a.reduce((sum, v, k) => sum + (b[k] - v) ** 2, 0)
  const at = long ? Math.min(1, Math.max(0, a.reduce((sum, v, k) => sum + (color[k] - v) * (b[k] - v), 0) / long)) : 0
  return Math.hypot(...a.map((v, k) => color[k] - v - (b[k] - v) * at))
}

// shapeOf makes one shape of a part's edges: the ones around it, and the ones of its holes.
function shapeOf(edges, options) {
  const all = edges
    .map((edge) => ({ edge, ...about(edge.points) }))
    .filter(({ area }) => Math.abs(area) > 0.3)
    .sort((a, b) => Math.abs(b.area) - Math.abs(a.area))
    .map(({ edge }) => one(edge, options))
    .filter(Boolean)
  if (!all.length) return null
  if (all.length === 1) return all[0]
  // Two circles around one point are a line around it.
  if (all.length === 2 && all.every((shape) => shape.kind === 'circle')) {
    const [a, b] = all
    if (Math.hypot(a.cx - b.cx, a.cy - b.cy) < Math.max(0.12, options.sigma * 2) && a.r > b.r) return { kind: 'circle', cx: (a.cx + b.cx) / 2, cy: (a.cy + b.cy) / 2, r: (a.r + b.r) / 2, line: a.r - b.r }
  }
  return { kind: 'path', commands: all.flatMap((shape, i) => (i ? backwards(commandsOf(shape), shape.kind !== 'path') : commandsOf(shape))) }
}

function one(edge, options) {
  const round = roundOf(edge, options)
  if (round) return round
  const line = outline(edge, options)
  if (!line) return null
  return rectOf(line) ?? { kind: 'path', commands: commandsIn(line) }
}

function commandsIn({ from, pieces }, closed = true) {
  const out = [['M', ...from]]
  for (const { to, round, c } of pieces) {
    if (c) out.push(['C', ...c[0], ...c[1], ...to])
    else if (round) out.push(['A', round.r, round.r, 0, round.large, round.sweep, ...to])
    else out.push(['L', ...to])
  }
  if (!closed) return out
  // The last line goes back by itself.
  if (out.at(-1)[0] === 'L' && Math.hypot(out.at(-1)[1] - from[0], out.at(-1)[2] - from[1]) < 0.01) out.pop()
  out.push(['Z'])
  return out
}

export function commandsOf(shape) {
  if (shape.kind === 'path') return shape.commands
  if (shape.kind === 'rect') {
    const { x, y, width, height, rx } = shape
    const [r, b] = [x + width, y + height]
    if (!rx) return [['M', x, y], ['L', r, y], ['L', r, b], ['L', x, b], ['Z']]
    const arc = (...to) => ['A', rx, rx, 0, 0, 1, ...to]
    return [['M', x + rx, y], ['L', r - rx, y], arc(r, y + rx), ['L', r, b - rx], arc(r - rx, b), ['L', x + rx, b], arc(x, b - rx), ['L', x, y + rx], arc(x + rx, y), ['Z']]
  }
  const { cx, cy, rx = shape.r, ry = shape.r, turn = 0 } = shape
  const [dx, dy] = [Math.cos((turn * Math.PI) / 180) * rx, Math.sin((turn * Math.PI) / 180) * rx]
  return [['M', cx + dx, cy + dy], ['A', rx, ry, turn, 0, 1, cx - dx, cy - dy], ['A', rx, ry, turn, 0, 1, cx + dx, cy + dy], ['Z']]
}

// backwards turns a shape of its own around, so that it is a hole; an edge goes that way already.
function backwards(commands, turned) {
  if (!turned) return commands
  const points = commands.filter(([name]) => name !== 'Z').map((command) => command.slice(-2))
  const out = [['M', ...points.at(-1)]]
  for (let i = points.length - 1; i > 0; i--) {
    const command = commands[i]
    out.push(command[0] === 'A' ? ['A', ...command.slice(1, 5), 1 - command[5], ...points[i - 1]] : ['L', ...points[i - 1]])
  }
  return [...out, ['Z']]
}

// stroked is the text of a drawing made of strokes: what most of them have in common is said once.
function stroked({ width, height }, { strokes, wide, cap, join }, paint, filled) {
  const digits = Math.max(width, height) > 600 ? 1 : Math.max(width, height) > 60 ? 2 : 3
  const say = (value) => number(value, digits)
  const lines = strokes.map((one) => {
    const own = Math.abs(one.wide - wide) > 0.01 ? ` stroke-width="${say(one.wide)}"` : ''
    if (one.kind === 'dot') return `<path d="M${say(one.x)} ${say(one.y)}h.01"${own}/>`
    if (one.kind === 'path') return `<path d="${pathText(commandsIn(one, one.closed === true), digits)}"${own}/>`
    return element(one, say).replace('/>', `${own}/>`)
  })
  for (const shape of filled?.shapes ?? []) lines.push((shape.kind === 'path' ? `<path d="${pathText(shape.commands, digits)}"/>` : element(shape, say)).replace('/>', shape.line ? ` stroke-width="${say(shape.line)}"/>` : ` fill="${paint}" stroke="none"/>`))
  const root = `xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" fill="none" stroke="${paint}" stroke-width="${say(wide)}"${cap === 'round' ? ' stroke-linecap="round"' : ''}${join === 'round' ? ' stroke-linejoin="round"' : ''}`
  return { text: `<svg ${root}>\n${lines.map((line) => `  ${line}\n`).join('')}</svg>\n`, shapes: lines.length }
}

// element is a shape as text, without its colour.
function element(shape, say) {
  if (shape.kind === 'circle') return `<circle cx="${say(shape.cx)}" cy="${say(shape.cy)}" r="${say(shape.r)}"/>`
  if (shape.kind === 'ellipse') return `<ellipse cx="${say(shape.cx)}" cy="${say(shape.cy)}" rx="${say(shape.rx)}" ry="${say(shape.ry)}"${shape.turn ? ` transform="rotate(${number(shape.turn, 1)} ${say(shape.cx)} ${say(shape.cy)})"` : ''}/>`
  return `<rect${shape.x ? ` x="${say(shape.x)}"` : ''}${shape.y ? ` y="${say(shape.y)}"` : ''} width="${say(shape.width)}" height="${say(shape.height)}"${shape.rx ? ` rx="${say(shape.rx)}"` : ''}/>`
}

// written is the drawing's text; shapes of one colour that follow each other share it in a group.
function written({ width, height }, colors, shapes) {
  const digits = Math.max(width, height) > 600 ? 1 : Math.max(width, height) > 60 ? 2 : 3
  const say = (value) => number(value, digits)
  const defs = []
  const names = new Map()
  const paint = (color, name) => {
    const { rgba, paint, stops } = color
    if (paint) return `${name}="${paint}"`
    if (stops) {
      if (!names.has(color)) {
        names.set(color, names.size ? `shade-${names.size + 1}` : 'shade')
        defs.push(...gradient(color, names.get(color), say))
      }
      return `${name}="url(#${names.get(color)})"`
    }
    const text = `${name}="${colorText(rgba.map((v) => v / 255))}"`
    return rgba[3] >= SOLID ? text : `${text} ${name}-opacity="${number(rgba[3] / 255, 2)}"`
  }
  const drawn = (shape) => {
    if (shape.kind === 'path') return `<path d="${pathText(shape.commands, digits)}"/>`
    return element(shape, say).replace('/>', shape.line ? ` fill="none" ${paint(colors[shape.color], 'stroke')} stroke-width="${say(shape.line)}"/>` : '/>')
  }
  const lines = []
  for (let i = 0; i < shapes.length; ) {
    let j = i + 1
    while (j < shapes.length && shapes[j].color === shapes[i].color && !shapes[j].line && !shapes[i].line) j++
    const fill = paint(colors[shapes[i].color], 'fill')
    if (shapes[i].line) lines.push(`  ${drawn(shapes[i])}`)
    else if (j === i + 1) lines.push(`  ${drawn(shapes[i]).replace(/ ?\/>$/, ` ${fill}/>`)}`)
    else lines.push(`  <g ${fill}>`, ...shapes.slice(i, j).map((shape) => `    ${drawn(shape)}`), '  </g>')
    i = j
  }
  if (defs.length) lines.unshift('  <defs>', ...defs.map((line) => `    ${line}`), '  </defs>')
  return { text: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">\n${lines.join('\n')}\n</svg>\n`, shapes: shapes.length }
}

function gradient({ line, point, round, stops }, id, say) {
  const own = stops.map(({ at, rgba }) => `  <stop${at > 0.004 ? ` offset="${number(at, 3)}"` : ''} stop-color="${colorText([...rgba.slice(0, 3).map((v) => v / 255), 1])}"${rgba[3] < 250 ? ` stop-opacity="${number(rgba[3] / 255, 2)}"` : ''}/>`)
  if (line) return [`<linearGradient id="${id}" x1="${say(line[0])}" y1="${say(line[1])}" x2="${say(line[2])}" y2="${say(line[3])}" gradientUnits="userSpaceOnUse">`, ...own, '</linearGradient>']
  const [cx, cy, r] = point.map(say)
  // Its middle is said even at 0 0: with none it is that of the page.
  const at = round ? `cx="0" cy="0" r="1" gradientTransform="translate(${cx} ${cy}) rotate(${number(round.turn, 1)}) scale(${r} ${say(point[2] * round.flat)})"` : `cx="${cx}" cy="${cy}" r="${r}"`
  return [`<radialGradient id="${id}" ${at} gradientUnits="userSpaceOnUse">`, ...own, '</radialGradient>']
}

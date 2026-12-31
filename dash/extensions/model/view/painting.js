// painting.js: paint in a hand, on the body or on its flat texture. A stroke shows at once as a coat over the drawn mesh; when
// the brush comes up it is a line of places in the text, in the layer or the mask that texturing.js says, and the coat stays
// until the texture that is made of it is there. A press can also fill a side, or press a picture or words on.
import { nothing, svg } from '../~kit/html.js'
import { alike } from '../doc/fields.js'
import { linear } from '../doc/looks.js'
import { clamp, distance, moved } from '../geo/vec.js'
import { PAINTS } from '../paint/fields.js'
import { flatOf } from '../paint/flat.js'
import { thinned } from '../paint/strokes.js'
import { Color, DataTexture, FloatType, Mesh, MeshPhysicalMaterial, NearestFilter, RGBAFormat, Vector3 } from '../vendor/three.js'
import { Pads } from './pads.js'
import { digitsFor, shortly, tidied } from './sculpting.js'

export const USUAL = { tool: 'brush', color: '#c7382c', roughness: null, metalness: null, height: null, opacity: 1, strength: 1, soft: 0.4, size: 36, mirror: [], scope: 'side', file: null, text: '', sides: 'both', pane: 'materials', tip: null, stencil: null, from: null, width: {} }
export const TOOLS = { brush: 'Brush', erase: 'Eraser', smudge: 'Smudge', blur: 'Blur', sharpen: 'Sharpen', clone: 'Clone', fill: 'Fill', decal: 'Picture', text: 'Words' }
export const SCOPES = { all: 'All of it', side: 'A whole side', part: 'What hangs together', face: 'One face', picked: 'What is picked in Mesh' }
// What goes along a line: paint, the eraser, and what works on all that lies beneath it, each a layer of its own kind.
export const WORKS = { smudge: 'Smudge', blur: 'Blur', sharpen: 'Sharpen', clone: 'Clone' }
// cross marks a place of the view, with a dark border so that it shows on everything.
const cross = (spot) => (spot ? [' halo', ''].map((kind) => svg`<path class=${`ring${kind}`} d=${`M${spot[0] - 7} ${spot[1]}h14M${spot[0]} ${spot[1] - 7}v14`}/>`) : nothing)
const SPREADS = { blur: 0.012, sharpen: 0.005 } // of the length of the body: how far these two look around
export const DRAWS = ['brush', 'erase', ...Object.keys(WORKS)]
export const GOES_THROUGH = ['brush', 'fill', 'text'] // what a stencil is for

let strokes = 0 // moves of the hand so far
const APART = 0.25 // of its radius: how far the places of a stroke lie from one another as they are shown
const THIN = 0.04 // of its radius: how far off the line a place may be that is left out of the file
const LONG = 256 // places of a stroke that the coat over the mesh can show

const LOOK = ['color', 'roughness', 'metalness', 'height', 'opacity', 'stencil', 'from', 'width', 'only']
// lookOf is what a layer says of how it looks: only what is not as usual.
export const lookOf = (own) => ({ color: own.color, ...Object.fromEntries(['roughness', 'metalness', 'height'].filter((key) => own[key] !== null).map((key) => [key, own[key]])), ...(own.opacity === 1 ? {} : { opacity: own.opacity }), ...(own.stencil ? { stencil: own.stencil } : {}) })
// through is the same for what is no stroke: there a stencil is a mask by its pattern.
const through = ({ stencil, ...own }) => ({ ...lookOf({ ...own, stencil: null }), ...(stencil ? { mask: [{ by: 'pattern', pattern: stencil }] } : {}) })
// brushOf is the other way round: a brush that goes on as a layer looks.
export const brushOf = (layer) => ({ color: layer.color ?? PAINTS.strokes.base.color, roughness: layer.roughness ?? null, metalness: layer.metalness ?? null, height: layer.height ?? null, opacity: layer.opacity ?? 1, stencil: layer.stencil ?? null })

// strokeOf is a stroke of the brush as it is written down.
export const strokeOf = (own, points, radius, erase = false) => ({ points, radius, ...(own.soft === 0.4 ? {} : { soft: own.soft }), ...(own.strength === 1 ? {} : { strength: own.strength }), ...(erase ? { erase } : {}), ...(own.tip ? { tip: own.tip } : {}), ...(own.mirror.length ? { mirror: [...own.mirror] } : {}) })

// looksAs says whether a layer of strokes is what a brush would make, so that the next one goes into it as well.
export const looksAs = (layer, look) => LOOK.every((key) => alike(layer[key] ?? null, look[key] ?? null))

export class Painting {
  constructor(ways) {
    this.ways = ways
    this.studio = ways.studio
    this.stroke = null
    this.ending = null // a promise while a stroke is written down
    this.queue = []
    this.at = null
    this.coats = [] // what shows over the mesh until the texture has it
    this.pads = new Pads(this) // the texture that is painted on, kept ready
    this.last = null // where the stroke before ended, for a straight line from there: { at, looks, copy }
    if (!this.studio.images) this.studio.findImages().then(() => this.studio.draw('panes'), () => {})
  }

  get own() {
    return this.ways.set.paint
  }

  get works() {
    return this.studio.texturing
  }

  // erases says whether the brush takes away now: as the eraser does, or the brush with Ctrl held, and the eraser with Ctrl
  // puts on again.
  get erases() {
    return (this.own.tool === 'erase') !== Boolean(this.ways.keys.ctrl)
  }

  // kind is what sort of layer the tool makes, and look what such a one says besides its strokes.
  get kind() {
    return this.own.tool in WORKS ? this.own.tool : 'strokes'
  }

  get look() {
    const { own, kind } = this
    if (kind === 'strokes') return lookOf(own)
    // How far a blur spreads goes by how large the body is, until somebody says it.
    return { ...(kind === 'clone' ? { from: own.from } : {}), ...(SPREADS[kind] ? { width: own.width[kind] ?? tidied(this.held.long * SPREADS[kind]) } : {}), ...(own.opacity === 1 ? {} : { opacity: own.opacity }) }
  }

  // picks is told that another layer is picked: the brush goes on as that looks.
  picks() {
    const { layer, one, masks } = this.works
    if (!layer?.strokes || one.look !== null || masks) return
    const { kind, from = null, width, opacity = 1 } = layer
    if (kind === 'strokes') this.ways.change({ ...brushOf(layer), ...(this.own.tool in WORKS ? { tool: 'brush' } : {}) })
    else this.ways.change({ tool: this.own.tool === 'erase' ? 'erase' : kind, opacity, from, ...(SPREADS[kind] ? { width: { ...this.own.width, [kind]: width ?? null } } : {}) })
  }

  get stage() {
    return this.studio.stage
  }

  get held() {
    return this.ways.held
  }

  // radius is how far the brush reaches at a place, in the body's own metres: as wide as it shows where the pointer is.
  radius(hit) {
    return tidied(hit.flat ? this.own.size * this.studio.flat.metre(hit) : (this.own.size * this.stage.pixel(hit.place)) / hit.copy.size)
  }

  // meet is what lies under the pointer, on the body or on its flat texture.
  meet(x, y, flat, only = null) {
    return flat ? flat.meet(x, y, this.own.size * 0.75) : this.held.meet(x, y, only)
  }

  point(at, flat = null) {
    if (this.stroke) return
    this.at = at && this.held?.touch ? this.meet(at.x, at.y, flat) : null
    if (this.at && DRAWS.includes(this.own.tool)) this.ready()
  }

  // ready has the pad made for the stroke that may come next.
  ready() {
    if (this.kind === 'clone' && !this.own.from) return
    try {
      this.pads.want(this.works.goal(this.look, this.erases, this.kind), this.look, this.kind)
    } catch {
      // There is nothing there to rub out: a press says so.
    }
  }

  // ---- the pointer

  press({ x, y, flat = null }, event) {
    const { held, own, studio } = this
    if (event?.altKey) return false
    const there = held.ready(true)
    const hit = this.meet(x, y, flat)
    this.at = hit
    if (!hit) return false
    if (!there) return this.ways.says('It is being made anew: one moment'), true
    const radius = this.radius(hit)
    if (!DRAWS.includes(own.tool)) {
      studio.attempt(() => this[own.tool](hit, radius))
      return true
    }
    if (own.tool === 'clone' && !own.from) {
      this.ways.change({ from: shortly(hit.at, digitsFor(radius)) })
      return this.ways.says('It takes from there now: drag where it shall be as well'), true
    }
    const { last } = this
    const line = event?.shiftKey && last
    // With Shift it goes on in a straight line from where the last one ended: on the flat texture that is one across this.
    const from = line && flat ? this.placed(last, flat) : null
    if (!this.begin(from ? last : hit, { flat, radius, gesture: `stroke ${++strokes}` })) return true
    if (from) {
      const steps = Math.ceil(Math.hypot(x - from[0], y - from[1]) / Math.max(1, own.size * APART))
      for (let i = 1; i <= steps; i++) this.move(from[0] + ((x - from[0]) * i) / steps, from[1] + ((y - from[1]) * i) / steps)
      this.work()
    } else if (line) {
      this.stroke.points = []
      this.lay(last)
      this.lay(hit)
    }
    this.stage.update()
    return true
  }

  // begin has a stroke start at a place. gesture is what all have in common that one move of the hand makes: they are one step.
  begin(hit, { flat, radius, gesture, parts = 0 }) {
    const { erases: erase, kind, own } = this
    const { points: _, ...says } = strokeOf(own, [], radius, erase)
    const stroke = { hit, last: hit, flat, radius, gesture, parts, digits: digitsFor(radius), look: this.look, kind, says, erase, points: [], sent: 0, goal: null, pad: null, coat: null }
    // While the stroke before is being written down this one only gathers its places: where it goes hangs on that.
    if (!this.ending) {
      try {
        this.aim(stroke)
      } catch (error) {
        return this.ways.says(error.message), false
      }
    }
    this.stroke = stroke
    this.studio.doc.hand = true
    this.lay(hit)
    return true
  }

  // placed is where a place of the body lies in the view of the flat texture, or null.
  placed(hit, flat) {
    const at = flat.to(hit.at)
    return at && flat.spot(at)
  }

  // leaps says whether the brush has gone over a cut of the flat texture, to somewhere else on the body.
  leaps({ flat, last, radius }, hit) {
    return Boolean(flat) && hit.piece !== last.piece && distance(hit.at, last.at) > radius
  }

  // aim finds where a stroke goes, and has it show there: on the pad where that is ready, and else as a coat.
  aim(stroke) {
    stroke.goal = this.works.goal(stroke.look, stroke.erase, stroke.kind)
    stroke.pad = this.pads.want(stroke.goal, stroke.look, stroke.kind)
    if (stroke.pad) return void stroke.pad.begin(stroke.says).catch(() => {})
    this.held.paints(true)
    if (stroke.goal.mask || stroke.erase || stroke.kind !== 'strokes') return
    stroke.coat = new Coat(this, stroke.radius)
    this.coats.push(stroke.coat)
  }

  move(x, y) {
    if (!this.stroke) return
    this.queue.push({ x, y })
    this.stage.wake()
  }

  lay(hit) {
    const { points, digits, coat } = this.stroke
    const at = shortly(hit.at, digits)
    points.push(at)
    this.stroke.rest = null
    coat?.lay(at, hit.looks)
  }

  work() {
    let { stroke } = this
    if (!stroke) return
    while (this.queue.length) {
      const { x, y } = this.queue.shift()
      const hit = this.meet(x, y, stroke.flat, stroke.hit.copy)
      if (!hit) continue
      if (this.leaps(stroke, hit)) {
        // There another stroke begins: else a line would run over all of the body that lies between.
        const { flat, radius, gesture, parts } = stroke
        this.finish(stroke)
        this.at = hit
        if (!this.begin(hit, { flat, radius, gesture, parts: parts + 1 })) return
        ;({ stroke } = this)
        continue
      }
      this.at = stroke.last = hit
      const far = distance(hit.at, stroke.points.at(-1))
      if (far >= stroke.radius * APART) this.lay(hit)
      else stroke.rest = hit
    }
    this.send(stroke)
  }

  // send gives the pad the places that it has not had yet.
  send(stroke) {
    const { pad, points, sent } = stroke
    if (!pad || sent >= points.length) return
    stroke.sent = points.length
    pad.lay(points.slice(sent)).then(
      () => {
        if (stroke.coat) this.drop(stroke.coat)
        stroke.coat = null
        this.stage.wake()
      },
      () => {},
    )
  }

  // padded is told that the pad is there which was asked for: a stroke that is under way goes on it.
  padded(pad) {
    const { stroke } = this
    if (!stroke?.goal || stroke.pad) return
    stroke.pad = pad
    pad.begin(stroke.says).catch(() => {})
    this.send(stroke)
  }

  release(lost) {
    if (!lost) this.work()
    const { stroke } = this
    if (!stroke) return
    this.queue = []
    if (!lost) return this.finish(stroke)
    this.stroke = null
    stroke.pad?.cancel().then(() => this.stage.wake(), () => {})
    if (stroke.coat) this.drop(stroke.coat)
    if (!this.ending) this.studio.doc.hand = false
    // What the same move of the hand painted before it went over a cut goes with it.
    if (stroke.parts) this.studio.attempt(() => this.studio.back())
  }

  // finish has a stroke written down.
  finish(stroke) {
    const { rest, points, radius, digits } = stroke
    if (rest && distance(rest.at, points.at(-1)) > radius * 0.1) points.push(shortly(rest.at, digits))
    this.send(stroke)
    this.stroke = null
    this.last = stroke.last
    if (!this.ending && !stroke.pad) return void this.write(stroke)
    // One after the other: where the next one goes hangs on what this one leaves.
    const ending = (this.ending ?? Promise.resolve()).then(() => this.end(stroke)).finally(() => {
      if (this.ending !== ending) return
      this.ending = null
      this.studio.doc.hand = Boolean(this.stroke)
      if (this.stroke && !this.stroke.goal) this.studio.attempt(() => this.late(this.stroke))
      else this.ready()
    })
    this.ending = ending
  }

  // late has a stroke find its place that began while the one before it was written down.
  late(stroke) {
    this.aim(stroke)
    for (const at of stroke.points) stroke.coat?.lay(at, stroke.hit.looks)
    this.send(stroke)
  }

  // end closes a stroke on its pad, which says what is written down of it.
  async end(stroke) {
    if (!this.held) return
    if (!stroke.goal) await this.studio.attempt(() => this.late(stroke))
    if (!stroke.goal) return
    const { pad } = stroke
    this.write(stroke, pad && !pad.lost ? await pad.end().catch(() => null) : null)
  }

  // write makes a step of it.
  write({ goal, points, radius, erase, look, says, coat, gesture }, done = null) {
    const { studio, held, works } = this
    studio.doc.hand = false
    studio.attempt(() => {
      try {
        const title = `${erase ? 'Rub out' : 'Paint'} on ${goal.mask ? `the mask of ${works.called}` : held.name}`
        works.as(gesture, () => {
          if (done) works.wrote(goal, done.write, title)
          else works.stroke(goal, look, { points: thinned(points, radius * THIN), ...says }, title)
        })
      } catch (error) {
        if (coat) this.drop(coat)
        throw error
      }
    })
  }

  cancel() {
    this.release(true)
  }

  leave() {
    this.pads.close()
    for (const coat of this.coats.slice()) this.drop(coat)
  }

  drop(coat) {
    coat.gone()
    this.coats = this.coats.filter((one) => one !== coat)
    if (!this.coats.length) this.held.paints(false)
    this.stage.update()
  }

  // settle is asked before the scene is shown anew: it takes the coats away that the texture has.
  settle() {
    if (this.stroke || !this.coats.length || !this.held.painted()) return
    for (const coat of this.coats.slice()) this.drop(coat)
  }

  // after has every copy of the body wear the coats.
  drawn(meshes) {
    for (const coat of this.coats) coat.wear(meshes)
  }

  // ---- what one press does

  fill(hit) {
    const { own, held } = this
    const at = shortly(hit.at, 4)
    const near = this.ways.chosen
    const select = { all: null, side: { side: at }, part: { part: at }, face: { near: at }, picked: near?.name === held.name && near.key === held.key ? near.choice : null }[own.scope]
    if (own.scope === 'picked' && !select) throw new Error('Pick faces in Mesh first, then come back to fill them')
    const title = `Fill ${own.scope === 'all' ? held.name : `a part of ${held.name}`}`
    const { one, masks } = this.works
    if (masks) this.works.addMask(one, { by: 'select', select: select ?? { all: true }, how: this.erases ? 'less' : 'plus' }, title)
    else this.works.addPaint({ kind: 'fill', ...through(own), ...(select ? { select } : {}) }, title)
  }

  decal(hit, radius) {
    const { own, held } = this
    if (!own.file) throw new Error('Choose a picture first, or drop one on the body')
    this.works.addPaint({ kind: 'decal', file: own.file, at: shortly(hit.at, digitsFor(radius)), size: tidied(radius * 2), ...(own.mirror.length ? { mirror: [...own.mirror] } : {}), ...(own.opacity === 1 ? {} : { opacity: own.opacity }) }, `Picture on ${held.name}`)
  }

  text(hit, radius) {
    const { own, held } = this
    if (!own.text.trim()) throw new Error('Write the words first, in the strip above the view')
    this.works.addPaint({ kind: 'text', text: own.text, at: shortly(hit.at, digitsFor(radius)), size: tidied(radius), ...through(own), ...(own.mirror.length ? { mirror: [...own.mirror] } : {}) }, `Words on ${held.name}`)
  }

  // land presses a picture of the project on where somebody let go of it: { x, y } in the view.
  land({ x, y }, file) {
    const hit = this.held.ready(true) && this.held.meet(x, y)
    if (!hit) throw new Error(`Let go of the picture over ${this.held.name}`)
    this.ways.change({ file, tool: 'decal' })
    this.decal(hit, this.radius(hit))
  }

  // take has the brush look as the body does under the pointer: its colour, and how rough and how much metal it is there.
  take() {
    const { at, held } = this
    if (!at) throw new Error('Put the pointer over the body first')
    const spot = (map) => {
      const { made, data, size, byte, plain } = held.sheet(map) ?? {}
      if (!data) return plain?.startsWith('rgb') ? [Number(/\d+/.exec(plain)[0])] : plain
      const [u, v] = flatOf(made).to(at.at)
      const i = (Math.min(size - 1, Math.floor(v * size)) * size + Math.min(size - 1, Math.floor(u * size))) * 4
      return byte === null ? `#${[...data.subarray(i, i + 3)].map((n) => n.toString(16).padStart(2, '0')).join('')}` : [data[i + byte]]
    }
    const [color, rough, metal] = ['colour', 'roughness', 'metalness'].map(spot)
    const part = (one) => (one ? Math.round((one[0] / 255) * 100) / 100 : null)
    this.ways.change({ ...(color ? { color } : {}), roughness: part(rough), metalness: part(metal), ...(DRAWS.includes(this.own.tool) ? { tool: 'brush' } : {}) })
  }

  // ---- over the view

  over() {
    const { at, held, own } = this
    if (!at || !held?.touch || own.tool === 'fill') return nothing
    const radius = this.stroke?.radius ?? this.radius(at)
    const draws = DRAWS.includes(own.tool)
    const from = draws && !this.stroke && this.ways.keys.shift && this.last ? this.straight() : nothing
    const line = (spots) => (spots.length > 2 ? `M${spots.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}Z` : '')
    const ring = line(held.ring(at, radius))
    const spot = this.stage.spot(moved(at.copy.matrix, at.at))
    const source = this.source && this.stage.spot(moved(at.copy.matrix, this.source))
    return svg`${cross(source)}<path class="ring halo" d=${ring}/><path class="ring" d=${ring}/>${from}${draws && own.soft > 0.05 ? svg`<path class="ring in" d=${line(held.ring(at, radius * Math.max(0.05, 1 - own.soft), 32))}/>` : nothing}${spot ? svg`<circle class="paint-dot" cx=${spot[0]} cy=${spot[1]} r="4" style=${this.dot}/>` : nothing}`
  }

  // dot is what shows in the middle of the brush: its colour, or on a mask whether it puts on or takes away.
  get dot() {
    const { own } = this
    return `fill:${own.tool in WORKS ? 'none' : this.works.masks ? (this.erases ? '#000' : '#fff') : this.erases ? 'none' : own.color}`
  }

  // source is the place that clone takes from. It goes along with the brush from where the first stroke of the layer began.
  get source() {
    const { own, stroke, at } = this
    if (own.tool !== 'clone' || !own.from) return null
    const { layer } = this.works
    const begun = layer?.kind === 'clone' && alike(layer.from, own.from) ? layer.strokes[0]?.points[0] : null
    const first = begun ?? stroke?.points[0]
    return first && at ? own.from.map((n, k) => n + at.at[k] - first[k]) : own.from
  }

  // straight is the way that a line with Shift would go.
  straight() {
    const { last, at, stage, held } = this
    const spots = held.touch.along?.(last.at, at.at) ?? [last.at, at.at]
    const line = spots.map((one) => stage.spot(moved(at.copy.matrix, one))).filter(Boolean)
    return line.length > 1 ? svg`<path class="ring from" d=${`M${line.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}`}/>` : nothing
  }

  // overFlat is the same over the flat texture.
  overFlat(flat) {
    const { at, own } = this
    if (!at || !flat.flat || own.tool === 'fill') return nothing
    const radius = this.stroke?.radius ?? this.radius(at)
    const ring = this.held.circle(at, radius).map(({ at: place }) => flat.to(place))
    const middle = flat.to(at.at)
    const spot = middle && flat.spot(middle)
    const source = this.source && flat.to(this.source)
    // The line that Shift would draw from the last place goes straight across here.
    const from = DRAWS.includes(own.tool) && !this.stroke && this.ways.keys.shift && this.last ? this.placed(this.last, flat) : null
    return svg`${from && spot ? svg`<path class="ring from" d=${`M${from.join(' ')}L${spot.join(' ')}`}/>` : nothing}${cross(source && flat.spot(source))}${flat.line(ring, { closed: true })}${spot ? svg`<circle class="paint-dot" cx=${spot[0]} cy=${spot[1]} r="4" style=${this.dot}/>` : nothing}`
  }
}

const NEARS = `
  if ( vPaint.x < low.x || vPaint.y < low.y || vPaint.z < low.z || vPaint.x > high.x || vPaint.y > high.y || vPaint.z > high.z ) discard;
  float much = 0.0;
  for ( int s = 0; s < 8; s ++ ) {
    if ( s >= sides ) break;
    vec3 sign_ = signs[ s ];
    vec3 at = vPaint * sign_;
    vec3 out_ = vOut * sign_;
    vec3 a = texelFetch( line, ivec2( 0, 0 ), 0 ).xyz;
    vec3 la = texelFetch( line, ivec2( 0, 1 ), 0 ).xyz;
    for ( int i = 0; i < ${LONG}; i ++ ) {
      if ( i >= count ) break;
      vec3 b = texelFetch( line, ivec2( i, 0 ), 0 ).xyz;
      vec3 lb = texelFetch( line, ivec2( i, 1 ), 0 ).xyz;
      vec3 way = b - a;
      float square = dot( way, way );
      float t = square > 0.0 ? clamp( dot( at - a, way ) / square, 0.0, 1.0 ) : 0.0;
      float d = distance( at, a + way * t );
      if ( d < reach_ ) much = max( much, ( 1.0 - smoothstep( inner, reach_, d ) ) * smoothstep( -0.25, 0.2, dot( mix( la, lb, t ), out_ ) ) );
      a = b;
      la = lb;
    }
  }
  if ( much < 0.004 ) discard;
  diffuseColor.a *= much;
`

// Coat is a stroke of paint over the drawn mesh of a body, before the texture has it.
class Coat {
  constructor(painting, radius) {
    const { own, held, stage } = painting
    Object.assign(this, { radius, held, stage, worn: new Map(), count: 0 })
    this.data = new Float32Array(LONG * 2 * 4)
    this.line = Object.assign(new DataTexture(this.data, LONG, 2, RGBAFormat, FloatType), { minFilter: NearestFilter, magFilter: NearestFilter })
    const look = new MeshPhysicalMaterial({
      color: new Color().setRGB(...linear(own.color)),
      roughness: own.roughness ?? 0.6, metalness: own.metalness ?? 0, opacity: own.opacity,
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    }) // prettier-ignore
    look.userData = {}
    const signs = own.mirror.reduce((all, axis) => [...all, ...all.map((one) => one.map((n, k) => ('xyz'[k] === axis ? -n : n)))], [[1, 1, 1]])
    const place = (list) => new Vector3(...list)
    this.uniforms = {
      line: { value: this.line }, count: { value: 0 }, reach_: { value: radius }, inner: { value: radius * (1 - clamp(own.soft, 0.02, 1)) }, shift: { value: place(held.raw.shift ?? [0, 0, 0]) },
      low: { value: new Vector3() }, high: { value: new Vector3() }, sides: { value: signs.length }, signs: { value: Array.from({ length: 8 }, (_, i) => place(signs[i] ?? [1, 1, 1])) },
    } // prettier-ignore
    this.signs = signs
    stage.painter?.patch(look)
    const before = look.onBeforeCompile
    look.onBeforeCompile = (shader) => {
      before?.(shader)
      Object.assign(shader.uniforms, this.uniforms)
      shader.vertexShader = shader.vertexShader.replace('void main() {', 'uniform vec3 shift;\nvarying vec3 vPaint;\nvarying vec3 vOut;\nvoid main() {\nvPaint = position - shift;\nvOut = normal;')
      shader.fragmentShader = shader.fragmentShader
        .replace('void main() {', 'uniform sampler2D line;\nuniform int count;\nuniform int sides;\nuniform vec3 signs[ 8 ];\nuniform vec3 low;\nuniform vec3 high;\nuniform float reach_;\nuniform float inner;\nvarying vec3 vPaint;\nvarying vec3 vOut;\nvoid main() {')
        .replace('#include <color_fragment>', `#include <color_fragment>\n${NEARS}`)
    }
    look.customProgramCacheKey = () => 'model paint'
    this.look = look
  }

  lay(at, looks) {
    // One that goes on for very long shows every other place from then on: what is written down has them all.
    if (this.count === LONG) {
      for (let i = 0; i < LONG / 2; i++) for (const row of [0, 1]) this.data.copyWithin((row * LONG + i) * 4, (row * LONG + i * 2) * 4, (row * LONG + i * 2) * 4 + 4)
      this.count = LONG / 2
    }
    const i = this.count++
    this.data.set([...at, 1], i * 4)
    this.data.set([...looks, 0], (LONG + i) * 4)
    this.line.needsUpdate = true
    this.uniforms.count.value = this.count
    this.places = [...(this.places ?? []), at]
    // Where any of it can be, on all sides that it is mirrored to.
    const [low, high] = [this.uniforms.low.value, this.uniforms.high.value]
    'xyz'.split('').forEach((axis, k) => {
      const all = this.signs.map((sign) => at[k] * sign[k])
      const first = this.places.length === 1
      low[axis] = Math.min(first ? Infinity : low[axis], ...all.map((n) => n - this.radius))
      high[axis] = Math.max(first ? -Infinity : high[axis], ...all.map((n) => n + this.radius))
    })
  }

  // wear lays it over the meshes of the body, as many copies as there are.
  wear(meshes) {
    for (const mesh of meshes) {
      const own = this.worn.get(mesh)
      if (own) {
        own.geometry = mesh.geometry
        continue
      }
      const coat = Object.assign(new Mesh(mesh.geometry, this.look), { raycast: () => {}, renderOrder: 2, receiveShadow: true })
      coat.userData = { over: {}, coat: true }
      mesh.add(coat)
      this.worn.set(mesh, coat)
    }
  }

  gone() {
    for (const coat of this.worn.values()) coat.removeFromParent()
    this.worn.clear()
    this.look.dispose()
    this.line.dispose()
  }
}

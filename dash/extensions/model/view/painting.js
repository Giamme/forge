// painting.js: paint in a hand. A stroke shows at once as a coat over the drawn mesh; when the brush comes up it is a line
// of places in the object's `paint`, and the coat stays until the texture that is made of it is there. Strokes of one look
// after one another are one layer. A press can also fill a side, or press a picture or words on.
import { nothing, svg } from '../~kit/html.js'
import { change } from '../doc/edit.js'
import { linear } from '../doc/looks.js'
import { clamp, distance, moved } from '../geo/vec.js'
import { Color, DataTexture, FloatType, Mesh, MeshPhysicalMaterial, NearestFilter, RGBAFormat, Vector3 } from '../vendor/three.js'
import { digitsFor, shortly, tidied } from './sculpting.js'

export const USUAL = { tool: 'brush', color: '#c7382c', roughness: null, metalness: null, height: null, opacity: 1, soft: 0.4, size: 36, mirror: [], scope: 'side', file: null, text: '', sides: 'both' }
export const TOOLS = { brush: 'Brush', fill: 'Fill', decal: 'Picture', text: 'Words' }
export const SCOPES = { all: 'All of it', side: 'A whole side', part: 'What hangs together', face: 'One face', picked: 'What is picked in Mesh' }

const APART = 0.4 // of its radius: how far the places of a stroke that are written down lie from one another
const TOGETHER = 8 // strokes in one layer: as many masks as one may have
const LAYERS = 40 // that an object may have
const LONG = 256 // places of a stroke that the coat over the mesh can show

const LOOK = ['color', 'roughness', 'metalness', 'height', 'opacity']
// lookOf is what a layer says of how it looks: only what is not as usual.
export const lookOf = (own) => ({ color: own.color, ...Object.fromEntries(['roughness', 'metalness', 'height'].filter((key) => own[key] !== null).map((key) => [key, own[key]])), ...(own.opacity === 1 ? {} : { opacity: own.opacity }) })

// strokeOf is a stroke of paint as it is written down.
export const strokeOf = (own, points, radius) => ({ points, radius, ...(own.soft === 0.4 ? {} : { soft: own.soft }), ...(own.mirror.length ? { mirror: [...own.mirror] } : {}) })

const alike = (one, other) => JSON.stringify(LOOK.map((key) => one[key] ?? null)) === JSON.stringify(LOOK.map((key) => other[key] ?? null))
const PLAIN = new Set(['kind', 'points', 'radius', 'soft', 'mirror', 'mask', ...LOOK])

// strokesIn are those of a layer that is nothing but strokes, or null.
export function strokesIn(layer) {
  if (!layer || !Object.keys(layer).every((key) => PLAIN.has(key))) return null
  if (layer.kind === 'stroke' && !layer.mask) return [Object.fromEntries(['points', 'radius', 'soft', 'mirror'].filter((key) => layer[key] !== undefined).map((key) => [key, layer[key]]))]
  const masks = [layer.mask ?? []].flat()
  if (layer.kind !== 'fill' || !masks.length || !masks.every(({ by, how, from, to, ragged, invert }, n) => by === 'stroke' && (!n || how === 'plus') && [from, to, ragged, invert].every((one) => one === undefined))) return null
  return masks.map(({ by: _, how: __, ...stroke }) => stroke)
}

// painted is the paint of an object with one stroke more. One that looks as the last does goes into the same layer.
export function painted(paint, look, stroke) {
  const layers = paint?.layers ?? []
  const last = layers.at(-1)
  const strokes = strokesIn(last)
  if (strokes && strokes.length < TOGETHER && alike(last, look)) {
    const all = [...strokes, stroke].map((one, n) => ({ by: 'stroke', ...one, ...(n ? { how: 'plus' } : {}) }))
    return { ...paint, layers: [...layers.slice(0, -1), { kind: 'fill', ...look, mask: all }] }
  }
  return withLayer(paint, { kind: 'stroke', ...stroke, ...look })
}

export function withLayer(paint, layer) {
  const layers = paint?.layers ?? []
  if (layers.length >= LAYERS) throw new Error(`It has ${LAYERS} layers of paint, which is as many as it can: take some away`)
  return { ...paint, layers: [...layers, layer] }
}

export class Painting {
  constructor(ways) {
    this.ways = ways
    this.studio = ways.studio
    this.stroke = null
    this.queue = []
    this.at = null
    this.coats = [] // what shows over the mesh until the texture has it
    if (!this.studio.images) this.studio.findImages().then(() => this.studio.draw('panes'), () => {})
  }

  get own() {
    return this.ways.set.paint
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
    return flat ? flat.meet(x, y) : this.held.meet(x, y, only)
  }

  point(at, flat = null) {
    if (this.stroke) return
    this.at = at && this.held?.touch ? this.meet(at.x, at.y, flat) : null
  }

  // ---- the pointer

  press({ x, y, pressure = 1, flat = null }, event) {
    const { held, own, studio } = this
    if (event?.altKey) return false
    const there = held.ready(true)
    const hit = this.meet(x, y, flat)
    this.at = hit
    if (!hit) return false
    if (!there) return this.ways.says('It is being made anew: one moment'), true
    const radius = this.radius(hit)
    if (own.tool !== 'brush') {
      studio.attempt(() => this[own.tool](hit, radius))
      return true
    }
    const digits = digitsFor(radius)
    this.stroke = { hit, flat, radius, digits, points: [], coat: new Coat(this, radius) }
    held.paints(true)
    this.coats.push(this.stroke.coat)
    studio.doc.hand = true
    this.lay(hit, pressure)
    this.stage.update()
    return true
  }

  move(x, y, pressure = 1) {
    if (!this.stroke) return
    this.queue.push({ x, y, pressure })
    this.stage.wake()
  }

  lay(hit) {
    const { points, digits, coat } = this.stroke
    const at = shortly(hit.at, digits)
    points.push(at)
    this.stroke.rest = null
    coat.lay(at, hit.looks)
  }

  work() {
    const { stroke } = this
    if (stroke) {
      for (const { x, y } of this.queue.splice(0)) {
        const hit = this.meet(x, y, stroke.flat, stroke.hit.copy)
        if (!hit) continue
        this.at = hit
        const far = distance(hit.at, stroke.points.at(-1))
        if (far >= stroke.radius * APART) this.lay(hit)
        else stroke.rest = hit
      }
    }
  }

  release(lost) {
    const { stroke, studio, held, own } = this
    if (!stroke) return
    this.work()
    this.stroke = null
    this.queue = []
    studio.doc.hand = false
    if (lost) {
      this.drop(stroke.coat)
      return
    }
    const { rest, points, radius, digits } = stroke
    if (rest && distance(rest.at, points.at(-1)) > radius * 0.1) points.push(shortly(rest.at, digits))
    studio.attempt(() => this.paint(`Paint on ${held.name}`, (paint) => painted(paint, lookOf(own), strokeOf(own, points, radius)), stroke.coat))
  }

  cancel() {
    this.release(true)
  }

  leave() {
    for (const coat of this.coats.slice()) this.drop(coat)
  }

  // paint makes a step of what is painted. A coat over the mesh stays until its texture is there.
  paint(title, work, coat = null) {
    const { studio, held } = this
    const { name } = held
    try {
      studio.edit(title, (scene) => change(scene, name, { paint: work(held.object.paint) }))
    } catch (error) {
      if (coat) this.drop(coat)
      throw error
    }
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
    this.paint(`Fill ${own.scope === 'all' ? held.name : `a part of ${held.name}`}`, (paint) => withLayer(paint, { kind: 'fill', ...lookOf(own), ...(select ? { select } : {}) }))
  }

  decal(hit, radius) {
    const { own, held } = this
    if (!own.file) throw new Error('Choose a picture first, or drop one on the body')
    this.paint(`Picture on ${held.name}`, (paint) => withLayer(paint, { kind: 'decal', file: own.file, at: shortly(hit.at, digitsFor(radius)), size: tidied(radius * 2), ...(own.mirror.length ? { mirror: [...own.mirror] } : {}), ...(own.opacity === 1 ? {} : { opacity: own.opacity }) }))
  }

  text(hit, radius) {
    const { own, held } = this
    if (!own.text.trim()) throw new Error('Write the words first, in the strip above the view')
    this.paint(`Words on ${held.name}`, (paint) => withLayer(paint, { kind: 'text', text: own.text, at: shortly(hit.at, digitsFor(radius)), size: tidied(radius), ...lookOf(own), ...(own.mirror.length ? { mirror: [...own.mirror] } : {}) }))
  }

  // land presses a picture of the project on where somebody let go of it: { x, y } in the view.
  land({ x, y }, file) {
    const hit = this.held.ready(true) && this.held.meet(x, y)
    if (!hit) throw new Error(`Let go of the picture over ${this.held.name}`)
    this.ways.change({ file, tool: 'decal' })
    this.decal(hit, this.radius(hit))
  }

  // ---- over the view

  over() {
    const { at, held, own } = this
    if (!at || !held?.touch || own.tool === 'fill') return nothing
    const radius = this.stroke?.radius ?? this.radius(at)
    const line = (spots) => (spots.length > 2 ? `M${spots.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}Z` : '')
    const ring = line(held.ring(at, radius))
    const spot = this.stage.spot(moved(at.copy.matrix, at.at))
    return svg`<path class="ring halo" d=${ring}/><path class="ring" d=${ring}/>${own.tool === 'brush' && own.soft > 0.05 ? svg`<path class="ring in" d=${line(held.ring(at, radius * Math.max(0.05, 1 - own.soft), 32))}/>` : nothing}${spot ? svg`<circle class="paint-dot" cx=${spot[0]} cy=${spot[1]} r="4" style=${`fill:${own.color}`}/>` : nothing}`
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

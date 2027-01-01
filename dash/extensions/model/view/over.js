// over.js: what lies over the view: the handles of what is picked, the signs of lights and cameras, the little compass
// that says how the eye stands, and what a hand is just doing in numbers. It is drawn with each picture.
import { html, nothing, render, repeat, svg } from '../~kit/html.js'
import { filled } from '../doc/fields.js'
import { CAMERA, LIGHT, find, kindOf, walk } from '../doc/scene.js'
import { RAD, add, dot, moved, mul } from '../geo/vec.js'
import { AXES, around, freeOf, pivotOf, sidesOf } from './gesture.js'
import { signOf } from './signs.js'
import { newSize } from './spot.js'
import { VIEWS, seenFrom } from './eye.js'

const LONG = 86 // px of a handle
const SOON = 700 // ms after which the view says that a texture is on its way
const RING = 78
const line = (points) => `M${points.map((p) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('L')}`
const SIDES = [
  ['right', 'left'],
  ['top', 'bottom'],
  ['front', 'back'],
]

// spread moves signs that would lie on one another apart, each the shortest way, so that every one can be pressed. The
// nearest one, the last of the list, stays where it is.
export function spread(list, room = 26) {
  const taken = []
  for (const one of [...list].reverse()) {
    let [x, y] = one.spot
    for (let turn = 0; turn < 8; turn++) {
      const other = taken.find(([left, top]) => Math.abs(x - left) < room && Math.abs(y - top) < room)
      if (!other) break
      const [across, down] = [x - other[0], y - other[1]]
      if (Math.abs(across) >= Math.abs(down)) x = other[0] + (across < 0 ? -room : room)
      else y = other[1] + (down < 0 ? -room : room)
    }
    taken.push([x, y])
    one.spot = [x, y]
  }
  return list
}

// lateIn are the names of the objects that do not show their texture yet, not even a small one of it.
function lateIn(scene, coats) {
  if (!coats?.waiting.size || !scene) return []
  const names = []
  walk(scene, (object) => {
    const plan = coats.plans.get(object)?.plan
    if (plan && coats.waiting.has(plan.key) && !coats.known.has(plan.small) && !coats.pads.has(object.name)) names.push(object.name)
  })
  return names
}

export class Over {
  constructor(stage, studio) {
    this.stage = stage
    this.studio = studio
    this.el = document.createElement('div')
    this.el.className = 'over'
    stage.el.append(this.el)
    this.compassDrag()
  }

  draw() {
    const { stage, studio } = this
    const { gesture, playing } = studio
    render(
      html`${studio.ways?.clothes() ?? nothing}<svg class="lines" aria-hidden="true" ?data-front=${Boolean(studio.ways?.front)}>${this.lights()}${playing ? nothing : this.handles()}${gesture ? this.guide(gesture) : nothing}${this.box()}${this.lands ? this.ring() : nothing}${studio.ways?.over() ?? nothing}</svg>
        ${playing ? nothing : this.signs()}${gesture?.told ? this.told(gesture) : nothing}${stage.through ? nothing : this.compass()}${this.making()}`,
      this.el,
    )
  }

  // making says whose texture is on its way, once that takes longer than a moment: until a small one is there, the body
  // shows what it wore before.
  making() {
    const names = lateIn(this.stage.world.scene, this.studio.coats)
    if (!names.length) {
      clearTimeout(this.waits)
      this.since = this.waits = null
      return nothing
    }
    this.since ??= performance.now()
    const left = this.since + SOON - performance.now()
    if (left > 0) {
      this.waits ??= setTimeout(() => ((this.waits = null), this.draw()), left)
      return nothing
    }
    return html`<p class="making">Making the texture of ${names.length > 1 ? `${names.length} objects` : names[0]}…</p>`
  }

  // ---- handles

  // held is where the handles stand and how they lie: { pivot, sides, several }, or null where there is nothing to take.
  held() {
    const { stage, studio } = this
    if (studio.ways?.on) return studio.ways.handles()
    const names = studio.tops
    if (!names.length || stage.through === names[0]) return null
    const free = freeOf(stage, studio)
    return free.length ? { pivot: pivotOf(stage, free), sides: sidesOf(stage, studio, free), several: free.length > 1 } : null
  }

  handles() {
    const { stage, studio } = this
    const { gesture } = studio
    const { tool } = studio
    const held = studio.readOnly || gesture?.loose || tool === 'select' ? null : this.held()
    const spot = held && stage.spot(held.pivot)
    if (!spot) return nothing
    const { pivot, sides, several } = held
    this.pivot = pivot
    this.at = spot
    const k = stage.pixel(pivot)
    const on = gesture ? [gesture.kind, ...(gesture.axes ?? [])].join('-') : null
    const parts = tool === 'turn' ? this.rings(pivot, sides, k) : tool === 'size' ? this.sizes(pivot, sides, k, several) : this.arrows(pivot, sides, k)
    return parts.filter((part) => !on || part.id === on).map(({ id, tone, shape, title }) => svg`<g data-handle=${id} class=${tone} ?data-on=${id === on}><title>${title}</title>${shape}</g>`)
  }

  arrows(pivot, sides, k) {
    const { stage, at } = this
    const out = []
    const [, , back] = stage.axes()
    const end = (i, far) => stage.spot(add(pivot, mul(sides[i], far * k)))
    for (const [a, b] of [[0, 1], [1, 2], [0, 2]]) {
      const across = 3 - a - b
      if (Math.abs(dot(sides[across], back)) < 0.22) continue
      const corner = (u, v) => stage.spot(add(pivot, add(mul(sides[a], u * k), mul(sides[b], v * k))))
      const points = [corner(20, 20), corner(38, 20), corner(38, 38), corner(20, 38)]
      if (points.every(Boolean)) out.push({ id: `move-${a}-${b}`, tone: AXES[across], title: `Along ${AXES[a]} and ${AXES[b]}`, shape: svg`<path class="pad" d="${line(points)}Z"/>` })
    }
    for (const i of [0, 1, 2]) {
      const [from, to] = [end(i, 11), end(i, LONG)]
      if (!from || !to || Math.hypot(to[0] - at[0], to[1] - at[1]) < 16) continue
      const a = (Math.atan2(to[1] - from[1], to[0] - from[0]) / Math.PI) * 180
      out.push({ id: `move-${i}`, tone: AXES[i], title: `Along ${AXES[i]}`, shape: svg`<path class="hit" d=${line([from, to])}/><path class="bar" d=${line([from, to])}/><path class="tip" d="M-3 -5.5 9 0-3 5.5Z" transform="translate(${to[0]} ${to[1]}) rotate(${a})"/>` })
    }
    out.push({ id: 'move', tone: 'free', title: 'Any way, facing you', shape: svg`<circle class="knob" cx=${at[0]} cy=${at[1]} r="6"/>` })
    return out
  }

  rings(pivot, sides, k) {
    const { stage, at } = this
    const [, , back] = stage.axes()
    const out = [{ id: 'turn', tone: 'free', title: 'As you look at it', shape: svg`<circle class="hit" cx=${at[0]} cy=${at[1]} r=${RING + 14}/><circle class="bar" cx=${at[0]} cy=${at[1]} r=${RING + 14}/>` }]
    for (const i of [0, 1, 2]) {
      const [u, v] = around(sides[i])
      const near = []
      const far = []
      let part = null
      // Only the half of a ring that is on this side is taken; the other shows where it goes on.
      for (let step = 0; step <= 72; step++) {
        const a = (step / 72) * 2 * Math.PI
        const off = add(mul(u, Math.cos(a) * RING * k), mul(v, Math.sin(a) * RING * k))
        const spot = stage.spot(add(pivot, off))
        if (!spot) continue
        const list = dot(off, back) >= -1e-9 * k ? near : far
        if (part?.list !== list) {
          const last = part?.points.at(-1)
          part = { list, points: last ? [last] : [] }
          list.push(part)
        }
        part.points.push(spot)
      }
      const path = (list) => list.map((one) => line(one.points)).join('')
      out.push({ id: `turn-${i}`, tone: AXES[i], title: `About ${AXES[i]}`, shape: svg`<path class="far" d=${path(far)}/><path class="hit" d=${path(near)}/><path class="bar" d=${path(near)}/>` })
    }
    return out
  }

  sizes(pivot, sides, k, several) {
    const { stage, at } = this
    const out = []
    for (const i of several ? [] : [0, 1, 2]) {
      const to = stage.spot(add(pivot, mul(sides[i], LONG * k)))
      if (!to || Math.hypot(to[0] - at[0], to[1] - at[1]) < 16) continue
      out.push({ id: `size-${i}`, tone: AXES[i], title: `Along its ${AXES[i]}`, shape: svg`<path class="hit" d=${line([at, to])}/><path class="bar" d=${line([at, to])}/><rect class="tip" x=${to[0] - 5} y=${to[1] - 5} width="10" height="10" rx="1.5"/>` })
    }
    const corner = [at[0] + 30, at[1] - 30]
    out.push({ id: 'size', tone: 'free', title: 'All ways at once', shape: svg`<path class="hit" d=${line([at, corner])}/><path class="bar" d=${line([at, corner])}/><rect class="knob" x=${corner[0] - 6} y=${corner[1] - 6} width="12" height="12" rx="2"/>` })
    return out
  }

  // guide shows the way that something is held to, right across the view, and how far a turn has gone.
  guide(gesture) {
    const { stage } = this
    const { pivot, axes, sides, kind } = gesture
    const spot = stage.spot(pivot)
    if (!spot) return nothing
    if (kind === 'turn' && gesture.start !== null) {
      const { axis, by = 0 } = gesture
      const [u, v] = around(axis)
      const k = stage.pixel(pivot)
      const wide = axes ? RING : RING + 14
      const points = [spot]
      const go = Math.max(-360, Math.min(360, by))
      for (let i = 0; i <= 40; i++) {
        const a = (gesture.start + (go * i) / 40) * RAD
        const at = stage.spot(add(pivot, add(mul(u, Math.cos(a) * wide * k), mul(v, Math.sin(a) * wide * k))))
        if (at) points.push(at)
      }
      return svg`<path class="slice ${axes ? AXES[axes[0]] : 'free'}" d="${line(points)}Z"/>`
    }
    if (axes?.length !== 1) return nothing
    const ends = [-1, 1].map((side) => this.farthest(pivot, mul(sides[axes[0]], side)))
    return ends.every(Boolean) ? svg`<path class="guide ${AXES[axes[0]]}" d=${line(ends)}/>` : nothing
  }

  farthest(from, way) {
    const { stage } = this
    let last = null
    for (let far = stage.eye.state.far * 0.05; far < stage.eye.state.far * 60; far *= 1.6) last = stage.spot(add(from, mul(way, far))) ?? last
    return last
  }

  told({ told, x, y, axes, number }) {
    return html`<output class="told" data-axis=${axes?.length === 1 ? AXES[axes[0]] : nothing} style="transform:translate(${Math.min(x + 18, this.stage.width - 130)}px, ${Math.max(y - 34, 8)}px)">${told.length ? told.map((one) => html`<span>${one}</span>`) : html`<span>0</span>`}${number ? html`<kbd>${number}</kbd>` : nothing}</output>`
  }

  box() {
    const { box } = this.stage.hands
    if (!box) return nothing
    const { from, to } = box
    return svg`<rect class="lasso" x=${Math.min(from.x, to.x)} y=${Math.min(from.y, to.y)} width=${Math.abs(to.x - from.x)} height=${Math.abs(to.y - from.y)}/>`
  }

  // land shows where files come down that somebody carries over the view: { at } as pointed (spot.js) says it, or null.
  land(spot) {
    this.lands = spot
    this.draw()
  }

  ring() {
    const { stage, studio, lands } = this
    const wide = newSize(studio) / 2
    const points = Array.from({ length: 48 }, (_, i) => stage.spot(add(lands.at, [Math.cos((i / 24) * Math.PI) * wide, 0, Math.sin((i / 24) * Math.PI) * wide])))
    return points.every(Boolean) ? svg`<path class="lands" d="${line(points)}Z"/>` : nothing
  }

  // ---- lights, cameras and empty groups, which have no body to click on

  signs() {
    const { stage, studio } = this
    if (!studio.grid) return nothing
    const { world } = stage
    const list = []
    for (const [name, nodes] of world.nodes) {
      const object = world.objectOf(name)
      const kind = kindOf(object)
      if (kind !== 'light' && kind !== 'camera' && !(kind === 'group' && !object.children?.length)) continue
      if (name === stage.through) continue
      const m = nodes[0].own.matrixWorld.elements
      const spot = stage.spot([m[12], m[13], m[14]])
      if (spot && spot[0] > -20 && spot[1] > -20 && spot[0] < stage.width + 20 && spot[1] < stage.height + 20) list.push({ name, object, spot })
    }
    list.sort((a, b) => b.spot[2] - a.spot[2])
    return repeat(
      spread(list.slice(0, 200)),
      ({ name }) => name,
      ({ name, object, spot }) =>
        html`<button type="button" class="sign" aria-pressed=${studio.picked.includes(name)} aria-label=${name} data-tip=${name} style="transform:translate(${spot[0].toFixed(1)}px, ${spot[1].toFixed(1)}px)" @click=${(event) => studio.pick([name], { add: event.shiftKey })} @dblclick=${(event) => (event.stopPropagation(), object.camera && stage.lookThrough(name))}>
          <fd-icon name=${object.camera ? 'video' : signOf(object)} size="14"></fd-icon>
        </button>`,
    )
  }

  // lights draws how far a picked light or camera reaches.
  lights() {
    const { stage, studio } = this
    if (!studio.grid) return nothing
    return studio.picked.map((name) => {
      const object = find(studio.scene, name)?.object
      const matrix = object && (object.light || object.camera) && name !== stage.through && stage.world.matrixOf(name)
      if (!matrix) return nothing
      return this.reachOf(object, matrix).map((points) => svg`<path class="reach" d=${line(points)}/>`)
    })
  }

  reachOf(object, matrix) {
    const { stage } = this
    const spots = (list) => list.map((p) => stage.spot(moved(matrix, p)))
    const all = (lists) => lists.map(spots).filter((list) => list.every(Boolean))
    const k = stage.eye.state.far * 0.18
    const ring = (radius, at) => Array.from({ length: 49 }, (_, i) => at(Math.cos((i / 24) * Math.PI) * radius, Math.sin((i / 24) * Math.PI) * radius))
    if (object.camera) {
      const high = Math.tan((filled(CAMERA, object).fov * RAD) / 2) * k
      const wide = high * stage.shape
      const corners = [[-wide, -high, -k], [wide, -high, -k], [wide, high, -k], [-wide, high, -k]] // prettier-ignore
      return all([[...corners, corners[0]], ...corners.map((p) => [[0, 0, 0], p])])
    }
    const { angle, distance } = filled(LIGHT, object)
    if (object.light === 'spot') {
      const deep = distance || k * 1.6
      const wide = Math.tan((angle * RAD) / 2) * deep
      return all([ring(wide, (x, z) => [x, -deep, z]), ...[[wide, 0], [-wide, 0], [0, wide], [0, -wide]].map(([x, z]) => [[0, 0, 0], [x, -deep, z]])]) // prettier-ignore
    }
    if (object.light === 'sun') return all([ring(k * 0.3, (x, z) => [x, 0, z]), ...[[0, 0], [k * 0.3, 0], [-k * 0.3, 0], [0, k * 0.3], [0, -k * 0.3]].map(([x, z]) => [[x, 0, z], [x, -k, z]])]) // prettier-ignore
    if (!distance) return []
    const [right, up] = stage.axes()
    const middle = [matrix[12], matrix[13], matrix[14]]
    return [ring(distance, (x, y) => stage.spot(add(middle, add(mul(right, x), mul(up, y)))))].filter((list) => list.every(Boolean))
  }

  // ---- the compass

  // compass is a picture of how the eye looks, for the pointer: the keys and the menu of the views do the same, and are
  // what a keyboard and a screen reader use.
  compass() {
    const { stage } = this
    const [right, up, back] = stage.axes()
    const dots = SIDES.flatMap((names, i) =>
      names.map((name, k) => {
        const way = [0, 0, 0].map((_, j) => (j === i ? (k ? -1 : 1) : 0))
        return { name, axis: AXES[i], less: k === 1, x: dot(way, right) * 25, y: -dot(way, up) * 25, z: dot(way, back) }
      }),
    ).sort((a, b) => a.z - b.z)
    return html`<div class="compass" role="img" aria-label=${`Seen ${seenFrom(stage.eye.state)}`}>
      <svg viewBox="-36 -36 72 72" aria-hidden="true">${dots.filter((one) => !one.less).map((one) => svg`<path class="bar ${one.axis}" d="M0 0L${one.x} ${one.y}"/>`)}</svg>
      ${repeat(
        dots,
        ({ name }) => name,
        ({ name, axis, less, x, y, z }) =>
          html`<span class="dot ${axis}" ?data-less=${less} data-view=${name} data-tip=${VIEWS[name].label} data-tip-side="left" style="transform:translate(${x.toFixed(1)}px, ${y.toFixed(1)}px);z-index:${Math.round(z * 10) + 11}" @click=${() => !this.spun && stage.view(name)}>${less ? '' : axis.toUpperCase()}</span>`,
      )}
    </div>`
  }

  // A drag on the compass turns the eye.
  compassDrag() {
    const { stage, el } = this
    let last = null
    el.addEventListener('pointerdown', (event) => {
      if (!event.target.closest('.compass')) return
      event.stopPropagation()
      last = { x: event.clientX, y: event.clientY, far: 0 }
      this.spun = false
      const go = (now) => {
        const [dx, dy] = [now.clientX - last.x, now.clientY - last.y]
        last = { x: now.clientX, y: now.clientY, far: last.far + Math.hypot(dx, dy) }
        if (last.far < 4) return
        this.spun = true
        stage.turn(dx * 2, dy * 2)
      }
      const done = () => {
        window.removeEventListener('pointermove', go)
        setTimeout(() => (this.spun = false))
      }
      window.addEventListener('pointermove', go)
      window.addEventListener('pointerup', done, { once: true })
    })
  }
}

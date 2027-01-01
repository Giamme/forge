// eye.js: from where a scene is seen: round a point, at some distance, turned by two angles. The named views, how a
// box fills the picture, and the way from one view to another.
import { RAD, boxCentre, boxOf, boxSize, clamp, dot, isNothing, partsOf, spin } from '../geo/vec.js'
import { OrthographicCamera, PerspectiveCamera } from '../vendor/three.js'

// A view is { turn, lift }: degrees round the scene, 0 from the front and 90 from the right, and degrees above it.
export const VIEWS = {
  corner: { label: 'From a corner', turn: 34, lift: 22 },
  front: { label: 'Front', turn: 0, lift: 0 },
  right: { label: 'Right', turn: 90, lift: 0 },
  back: { label: 'Back', turn: 180, lift: 0 },
  left: { label: 'Left', turn: -90, lift: 0 },
  top: { label: 'Top', turn: 0, lift: 90 },
  bottom: { label: 'Bottom', turn: 0, lift: -90 },
  behind: { label: 'From behind', turn: 214, lift: 22 },
}

export const START = { target: [0, 0.4, 0], turn: 34, lift: 22, far: 4.5, fov: 32, flat: false }

export class Eye {
  constructor(state = START) {
    this.state = { ...START, ...state }
    this.deep = new PerspectiveCamera()
    this.even = new OrthographicCamera()
  }

  get camera() {
    return this.state.flat ? this.even : this.deep
  }

  // at is where the eye is.
  static at({ target, turn, lift, far }) {
    const [a, b] = [turn * RAD, lift * RAD]
    return [target[0] + Math.sin(a) * Math.cos(b) * far, target[1] + Math.sin(b) * far, target[2] + Math.cos(a) * Math.cos(b) * far]
  }

  // frame brings the camera in line with the state, for a picture of this shape. box is what has to be in reach.
  frame(shape, box = null) {
    const { target, turn, lift, far, fov, flat } = this.state
    const camera = this.camera
    const at = Eye.at(this.state)
    camera.position.fromArray(at)
    // Straight from above or below, up in the picture is the back of the scene.
    const [a, steep] = [turn * RAD, Math.abs(lift) > 89.9]
    if (steep) camera.up.set(-Math.sin(a) * Math.sign(lift), 0, -Math.cos(a) * Math.sign(lift))
    else camera.up.set(0, 1, 0)
    camera.lookAt(...target)
    let reach = far
    if (box && !isNothing(box)) reach = Math.hypot(...boxSize(box)) / 2 + Math.hypot(...boxCentre(box).map((n, k) => n - target[k]))
    const wide = Math.max(reach, far)
    if (flat) {
      const half = Math.tan((fov * RAD) / 2) * far
      Object.assign(camera, { left: -half * shape, right: half * shape, top: half, bottom: -half, near: -wide * 6, far: far + wide * 6 })
    } else Object.assign(camera, { fov, aspect: shape, near: Math.max(far * 0.01, 0.0005), far: far + wide * 12 })
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    return camera
  }
}

// sighted is how points are seen from a side with a target in the middle: each as [x, y, z] from there, z towards the eye,
// and how far away that has to be for all of them to be in the picture.
function sighted(state, points, target, shape, margin) {
  const eye = Eye.at({ ...state, target: [0, 0, 0], far: 1 })
  const steep = Math.abs(state.lift) > 89.9
  const a = state.turn * RAD
  const right = [Math.cos(a), 0, -Math.sin(a)]
  const up = steep ? [-Math.sin(a) * Math.sign(state.lift), 0, -Math.cos(a) * Math.sign(state.lift)] : cross(eye, right)
  const high = Math.tan((state.fov * RAD) / 2) * (1 - margin)
  const wide = high * shape
  let far = 0.002
  const seen = []
  for (let i = 0; i < points.length; i += 3) {
    const p = [points[i] - target[0], points[i + 1] - target[1], points[i + 2] - target[2]]
    const [x, y, z] = [dot(right, p), dot(up, p), state.flat ? 0 : dot(eye, p)]
    far = Math.max(far, z + Math.max(Math.abs(x) / wide, Math.abs(y) / high))
    seen.push([x, y, z])
  }
  return { seen, far, right, up }
}

// fitting is a view that has some points fill the picture: the state with another target and distance. points are
// three numbers each, one after the other. margin leaves a part of the picture free around them.
export function fitting(state, points, shape = 1, margin = 0.16) {
  const box = boxOf(points)
  if (isNothing(box)) return { ...state, target: START.target, far: START.far }
  let target = boxCentre(box)
  // What fills the picture from here may be more on one side: the target moves there, and it is measured again.
  for (let pass = 0; ; pass++) {
    const { seen, far, right, up } = sighted(state, points, target, shape, margin)
    if (pass === 3) return { ...state, target, far }
    const ends = [Infinity, -Infinity, Infinity, -Infinity]
    for (const [x, y, z] of seen) {
      const k = state.flat ? 1 : far / Math.max(far - z, far * 0.05)
      ends[0] = Math.min(ends[0], x * k)
      ends[1] = Math.max(ends[1], x * k)
      ends[2] = Math.min(ends[2], y * k)
      ends[3] = Math.max(ends[3], y * k)
    }
    const [dx, dy] = [(ends[0] + ends[1]) / 2, (ends[2] + ends[3]) / 2]
    target = target.map((n, k) => n + right[k] * dx + up[k] * dy)
  }
}

// around is a view from which one can go once round some points and have them all in the picture from every side.
export function around(state, points, shape = 1, margin = 0.12) {
  const box = boxOf(points)
  if (isNothing(box)) return { ...state, target: START.target, far: START.far }
  const target = boxCentre(box)
  const sides = Array.from({ length: 12 }, (_, i) => sighted({ ...state, turn: i * 30 }, points, target, shape, margin).far)
  return { ...state, target, far: Math.max(...sides) }
}

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]

// round is an angle from -180 to 180.
export const round = (angle) => ((((angle + 180) % 360) + 360) % 360) - 180

// way goes from one view to another, a part t of the way, the shorter way round.
export function way(from, to, t) {
  const by = round(to.turn - from.turn)
  return {
    ...to,
    turn: from.turn + by * t,
    lift: from.lift + (to.lift - from.lift) * t,
    target: from.target.map((n, k) => n + (to.target[k] - n) * t),
    far: Math.exp(Math.log(from.far) + (Math.log(to.far) - Math.log(from.far)) * t),
    fov: from.fov + (to.fov - from.fov) * t,
  }
}

// nearestView is the named view the eye is at, or null.
export function nearestView({ turn, lift }) {
  for (const [name, view] of Object.entries(VIEWS)) if (Math.abs(lift - view.lift) < 0.5 && (Math.abs(view.lift) === 90 || Math.abs(round(turn - view.turn)) < 0.5)) return name
  return null
}

const ROUND = ['front', 'front right', 'right', 'back right', 'back', 'back left', 'left', 'front left']

// seenFrom says in words how the eye stands: "from the front right and above".
export function seenFrom({ turn, lift }) {
  if (Math.abs(lift) > 80) return lift > 0 ? 'from above' : 'from below'
  const side = ROUND[((Math.round(turn / 45) % 8) + 8) % 8]
  return `from the ${side}${Math.abs(lift) < 5 ? '' : lift > 0 ? ' and above' : ' and below'}`
}

export const turned = (state, byTurn, byLift) => ({ ...state, turn: round(state.turn + byTurn), lift: clamp(state.lift + byLift, -90, 90) })

// seenBy is the view of a camera that stands somewhere in the scene, as a state of the eye. far is how far away the
// point is that it turns about.
export function seenBy(matrix, { fov, blur = 0, focus = 0 }, far) {
  const { position, turn } = partsOf(matrix)
  const to = spin(turn, [0, 0, -1])
  return { target: position.map((n, k) => n + to[k] * far), far, fov, ...(blur ? { blur, focus } : {}), flat: false, turn: round(Math.atan2(-to[0], -to[2]) / RAD), lift: Math.asin(clamp(-to[1], -1, 1)) / RAD }
}

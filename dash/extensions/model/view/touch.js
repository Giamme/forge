// touch.js: where a pointer meets the one body that somebody works on, and what of its surface is nearest to a place. It
// asks a tree of boxes (geo/tree.js) that is made once for the body. While a stroke goes on it answers by the surface as that
// was before: so a brush does not climb its own hill toward the eye.
import { pointOf } from '../geo/body.js'
import { Tree } from '../geo/tree.js'
import { cross, length, sub, unit } from '../geo/vec.js'

const HARD = 0.85 // the cosine of how far a corner may look away from its face before that is a hard edge
const LEAF = 4 // triangles in a box that is not divided any more, as the tree has them

export class Touch {
  // state is a Surface (geo/surface.js).
  constructor(state) {
    this.state = state
    this.stale = null // what is still to do after a stroke: 'renew' or 'refit'
    this.renew()
  }

  // renew looks at all of the surface anew: after a stroke that made other faces.
  renew() {
    const { faces, sides, first, corners, points } = this.state
    let many = 0
    for (let f = 0; f < faces; f++) many += Math.max(0, sides[f] - 2)
    const index = new Uint32Array(many * 3)
    this.faceOf = new Uint32Array(many)
    let t = 0
    for (let f = 0; f < faces; f++) {
      const o = first[f]
      for (let i = 1; i < sides[f] - 1; i++, t++) {
        index[t * 3] = corners[o]
        index[t * 3 + 1] = corners[o + i]
        index[t * 3 + 2] = corners[o + i + 1]
        this.faceOf[t] = f
      }
    }
    this.tree = new Tree(points, index)
    this.looks = this.state.normals
  }

  // hold has it go by the surface as it is before a stroke, and letGo by what came of that. anew says that faces and points
  // have other numbers since. The work for it waits until somebody asks.
  hold() {
    this.sharpen()
    this.tree.points = this.state.points.slice()
    this.looks = this.state.normals.slice()
  }

  letGo(anew) {
    this.stale = anew || this.stale === 'renew' ? 'renew' : 'refit'
  }

  sharpen() {
    const { stale } = this
    this.stale = null
    if (stale === 'renew') return this.renew()
    if (!stale) return undefined
    this.tree.points = this.state.points
    this.looks = this.state.normals
    return this.refit()
  }

  // refit has the boxes be round their triangles again, whose corners have moved.
  refit() {
    const { boxes, first, order, index, points, many } = this.tree
    for (let i = first * 6; i < boxes.length; i += 6) {
      boxes[i] = boxes[i + 1] = boxes[i + 2] = Infinity
      boxes[i + 3] = boxes[i + 4] = boxes[i + 5] = -Infinity
    }
    for (let i = 0; i < many; i++) {
      const box = (first + Math.floor(i / LEAF)) * 6
      const t = order[i] * 3
      for (let j = t; j < t + 3; j++) {
        const p = index[j] * 3
        for (let k = 0; k < 3; k++) {
          const n = points[p + k]
          if (n < boxes[box + k]) boxes[box + k] = n
          if (n > boxes[box + 3 + k]) boxes[box + 3 + k] = n
        }
      }
    }
    for (let i = (first - 1) * 6; i > 0; i -= 6) {
      for (let k = 0; k < 3; k++) {
        const [a, b, c, d] = [boxes[i * 2 + k], boxes[i * 2 + 6 + k], boxes[i * 2 + 3 + k], boxes[i * 2 + 9 + k]]
        boxes[i + k] = a < b ? a : b
        boxes[i + 3 + k] = c > d ? c : d
      }
    }
  }

  // meet is where a line of sight, in the body's own place, first meets it: { at, looks, face, corners, parts, far }, or null.
  meet(from, way) {
    this.sharpen()
    return this.tree.ray(...from, ...way) ? this.found() : null
  }

  // near is the place of the surface that is nearest to another, as meet gives it, or null beyond `most`.
  near(place, most) {
    this.sharpen()
    return this.tree.nearest(...place, most) ? this.found() : null
  }

  found() {
    const { tree, faceOf, looks } = this
    const { found, index } = tree
    const parts = Array.from(tree.parts)
    const corners = [index[found * 3], index[found * 3 + 1], index[found * 3 + 2]]
    // At a hard edge the corners look between its sides: there the face itself says where it looks.
    const [a, b, c] = corners.map((i) => pointOf(tree.points, i))
    const flat = unit(cross(sub(b, a), sub(c, a)))
    const hard = corners.some((i) => looks[i * 3] * flat[0] + looks[i * 3 + 1] * flat[1] + looks[i * 3 + 2] * flat[2] < HARD)
    const out = hard && length(flat) ? flat : unit([0, 1, 2].map((k) => corners.reduce((sum, i, n) => sum + looks[i * 3 + k] * parts[n], 0)))
    return { at: Array.from(tree.at), looks: out, face: faceOf[found], corners, parts, far: tree.far }
  }
}

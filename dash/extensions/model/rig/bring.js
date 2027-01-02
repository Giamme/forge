// bring.js: a body out of a 3D file with the bones and the forms that its file has for it. What is done to it after moves
// its points and may give it others: then each holds on to what is nearest to it on the body as it came.
import { boxOf, matrixOf, product, sub } from '../geo/vec.js'
import { Sight } from './sight.js'

// fleshIn is what an object takes of that from its file: { skin, forms }, or undefined where it takes nothing.
export function fleshIn({ shape, skin, forms }) {
  if (shape !== 'file') return undefined
  const [bones, own] = [skin?.from === 'file', Object.values(forms ?? {}).some(({ from }) => from)]
  return bones || own ? { skin: bones, forms: own } : undefined
}

const away = (binds, shift) => (shift.some((n) => n) ? binds.map((one) => product(one, matrixOf(shift.map((n) => -n), [0, 0, 0, 1], [1, 1, 1]))) : binds)

// held is a skin as make.js gives one, of what a file says; names are the bones in the scene, one for each of the file.
function held({ skin }, names, shift) {
  if (!skin) throw new Error('its file has no skin for it: name the bones without "from"')
  if (skin.names !== names.length) throw new Error(`its skin names ${names.length} bones, and in its file it holds on to ${skin.names}: "bones" are those of the file one by one, in their order`)
  return { bones: names, joints: skin.joints, weights: skin.weights, binds: away(skin.binds, shift) }
}

function formIn({ forms }, from) {
  if (!forms?.[from]) throw new Error(`its file has no form called ${from}${forms && Object.keys(forms).length ? `: there are ${Object.keys(forms).slice(0, 60).join(', ')}` : ''}`)
  return forms[from]
}

// brought is a body with nothing else done to it: { skin, forms }. shift is how far its mesh was moved.
export function brought(flesh, { bones, forms }, shift) {
  return {
    ...(bones ? { skin: held(flesh, bones, shift) } : {}),
    ...(forms ? { forms: Object.fromEntries(Object.entries(forms).map(([name, { from }]) => [name, formIn(flesh, from)])) } : {}),
  }
}

// Carried has the corners of a mesh hold on to what those of the one that came from the file do.
export class Carried {
  // came is the mesh of the file, was its body and body the one that is left of it, whose mesh is made of its points: from
  // says of each corner which.
  constructor(came, flesh, was, body, { from }) {
    Object.assign(this, { flesh, count: from.length })
    const box = boxOf(came.positions)
    const step = Math.max(...sub(box.max, box.min), 1e-6) * 1e-6
    const key = (list, i) => `${Math.round(list[i * 3] / step)},${Math.round(list[i * 3 + 1] / step)},${Math.round(list[i * 3 + 2] / step)}`
    const at = new Map()
    for (let i = came.positions.length / 3 - 1; i >= 0; i--) at.set(key(came.positions, i), i)
    // Three corners of the one that came, and how much of each: for every corner of the mesh.
    this.corners = new Uint32Array(this.count * 3)
    this.parts = new Float32Array(this.count * 3)
    if (body.points.length === was.points.length) {
      from.forEach((p, i) => {
        this.corners[i * 3] = at.get(key(was.points, p)) ?? 0
        this.parts[i * 3] = 1
      })
      return
    }
    const sight = new Sight(came.positions, came.index)
    const known = new Map()
    from.forEach((p, i) => {
      if (!known.has(p)) known.set(p, sight.nearest(body.points[p * 3], body.points[p * 3 + 1], body.points[p * 3 + 2]))
      const { triangle, parts } = known.get(p)
      for (let k = 0; k < 3; k++) {
        this.corners[i * 3 + k] = came.index[triangle * 3 + k]
        this.parts[i * 3 + k] = parts[k]
      }
    })
  }

  skin(names, shift) {
    const { joints, weights, ...rest } = held(this.flesh, names, shift)
    const out = { ...rest, joints: new Uint16Array(this.count * 4), weights: new Float32Array(this.count * 4) }
    for (let i = 0; i < this.count; i++) {
      const much = new Map()
      for (let k = 0; k < 3; k++) {
        const part = this.parts[i * 3 + k]
        const from = this.corners[i * 3 + k] * 4
        if (part > 0) for (let j = 0; j < 4; j++) if (weights[from + j] > 0) much.set(joints[from + j], (much.get(joints[from + j]) ?? 0) + weights[from + j] * part)
      }
      const most = [...much].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 4)
      const sum = most.reduce((all, [, n]) => all + n, 0) || 1
      most.forEach(([joint, n], j) => {
        out.joints[i * 4 + j] = joint
        out.weights[i * 4 + j] = n / sum
      })
    }
    return out
  }

  // form is what a form of the file does to the corners of the mesh, added to what is there of it already.
  form(from, more = null) {
    const all = formIn(this.flesh, from)
    const carry = (list, other) => {
      const out = other ? Float32Array.from(other) : new Float32Array(this.count * 3)
      for (let i = 0; i < this.count * 3; i++) for (let k = 0; k < 3; k++) out[i - (i % 3) + k] += this.parts[i] * list[this.corners[i] * 3 + k]
      return out
    }
    return { positions: carry(all.positions, more?.positions), normals: carry(all.normals, more?.normals) }
  }
}

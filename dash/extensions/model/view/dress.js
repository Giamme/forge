// dress.js: the texture that a body wears while a hand works on it. Where its mesh is cut finer the new corners need a place on
// the picture, which only the faces of before have, as the texture was laid out for those: each corner lies on it where its place was
// on the face that it came of. So wood stays wood under a row of stamps, until the texture of the new body is there.
//
//   const dress = new Dress(state, mesh, starts, many)    state is the surface (geo/surface.js), mesh what is drawn of it now, whose
//                                                         corners say of which point they are (from). A face has many[f]
//                                                         triangles there, from starts[f] on
//   dress.lay(corner, point)                              where that corner of the surface lies: dress.u and dress.v
//   dress.off()                                           nobody asks any more

const PLACES = 'dress' // the layer of the surface that keeps where a point was

export class Dress {
  constructor(state, mesh, starts, many) {
    Object.assign(this, { state, mesh, starts: starts.slice(), many: many.slice(), places: state.points.slice(), u: 0, v: 0 })
    state.piece = Int32Array.from({ length: state.sides.length }, (_, f) => f)
    // A point that comes lies between two others there too, and one that slides along the surface slides here.
    state.layers.set(PLACES, { wide: 3, data: state.points.slice() })
  }

  lay(c, i) {
    const { state, mesh, places: at, starts, many } = this
    const f = state.piece[state.owner[c]]
    const { data } = state.layers.get(PLACES)
    const { uvs, index, from } = mesh
    const [x, y, z] = [data[i * 3], data[i * 3 + 1], data[i * 3 + 2]]
    let best = -Infinity
    this.u = this.v = 0
    // Of a face of more corners it is the triangle which the place lies in, or is the least outside of.
    for (let t = starts[f]; t >= 0 && t < starts[f] + many[f] * 3; t += 3) {
      const [a, b, d] = [index[t], index[t + 1], index[t + 2]]
      const [p, q, r] = [from[a] * 3, from[b] * 3, from[d] * 3]
      const [ax, ay, az] = [at[p], at[p + 1], at[p + 2]]
      const [bx, by, bz] = [at[q] - ax, at[q + 1] - ay, at[q + 2] - az]
      const [dx, dy, dz] = [at[r] - ax, at[r + 1] - ay, at[r + 2] - az]
      const [px, py, pz] = [x - ax, y - ay, z - az]
      const [nx, ny, nz] = [by * dz - bz * dy, bz * dx - bx * dz, bx * dy - by * dx]
      const size = nx * nx + ny * ny + nz * nz
      if (!(size > 0)) continue
      const two = ((by * pz - bz * py) * nx + (bz * px - bx * pz) * ny + (bx * py - by * px) * nz) / size // how much of it is the third corner,
      const one = ((py * dz - pz * dy) * nx + (pz * dx - px * dz) * ny + (px * dy - py * dx) * nz) / size // and the second
      const least = Math.min(one, two, 1 - one - two)
      if (least <= best) continue
      best = least
      for (const [key, k] of [['u', 0], ['v', 1]]) this[key] = Math.fround(uvs[a * 2 + k] * (1 - one - two) + uvs[b * 2 + k] * one + uvs[d * 2 + k] * two)
      if (least >= 0) break
    }
    return this
  }

  off() {
    this.state.layers.delete(PLACES)
    this.state.piece = null
  }
}

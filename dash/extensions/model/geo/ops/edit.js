// edit.js: cuts, pulls and joins faces, edges and points: what makes and shapes the mesh itself.
import { bevel } from './bevel.js'
import { connect, divide, knife, loopcut, triangulate } from './cut.js'
import { delete as remove, dissolve, merge, split } from './less.js'
import { extrude, inset } from './pull.js'
import { bridge, fill } from './seam.js'
import { flip, hold, mirror, outward, shade, solidify } from './shell.js'
import { relax } from './relax.js'
import { circle, level, move, slide } from './shift.js'
import { boolean } from './solid.js'

export const EDITS = {
  extrude, inset, bevel, loopcut, knife, divide, connect, bridge, fill, delete: remove, dissolve, merge, split,
  move, level, circle, slide, relax, solidify, mirror, boolean, hold, shade, triangulate, flip, outward,
} // prettier-ignore
// All of it is made beside the page, where what was done before is still at hand.
for (const edit of Object.values(EDITS)) Object.assign(edit, { group: 'mesh', heavy: true })

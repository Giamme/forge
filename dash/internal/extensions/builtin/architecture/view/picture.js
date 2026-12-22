// picture.js: the map as a still picture, for the app's own pages, for a message and for an AI: the same cards and
// roads as on the page, drawn once, without it being open.
import { changesOf } from '../map/compare.js'
import { findingsOf } from '../map/health.js'
import { sketch } from '../map/sketch.js'
import { readColours } from './colours.js'
import { Painter } from './paint.js'
import { Scene } from './scene.js'
import { againstOf, lensOf, marksOf, spotFor, wrongOf } from './spot.js'

const CARD = { width: 138, height: 42 } // of a sketch

// still draws on a canvas and answers it. size is the picture's, {width, height}; scale how many dots one of them has.
//   only     just these parts, side by side, with what joins them; else
//   of       the parts to go close to: by default all of the project
//   changes  tell the two states of the atlas apart: 'both', 'before' or 'after'
//   road, parts, one, step   what stays bright, as spotFor takes it; flow the flow the step is of
//   layers, lens, health, history   how the map is looked at
export function still(canvas, atlas, { size, scale = 2, only = null, of = [''], changes = atlas.before ? 'both' : '', layers = false, lens = '', health = false, history = null, flow = null, step = 0, colours = readColours(), ground = '', ...lit }) {
  const scene = new Scene(only ? sketch(atlas, only) : atlas, { layers, shape: size.width / size.height, ...(only && { card: CARD }) })
  const shown = scene.atlas
  const spot = only ? null : spotFor(atlas, shown, { ...lit, step: flow?.steps[step] })
  const painter = new Painter(canvas)
  painter.draw({
    scene,
    at: scene.view(of, { x: 0, y: 0, ...size }),
    size,
    scale,
    colours,
    look: {
      calm: true,
      mode: changes ? 'changes' : health ? 'health' : '',
      show: changes,
      lit: spot,
      wrong: changes ? wrongOf(changesOf(atlas)) : null,
      picked: only ? [] : (lit.parts ?? []).flatMap((id) => shown.standing(id)),
      lens: changes ? null : lensOf(atlas, lens, { colours, history }),
      ...(health ? marksOf(shown, findingsOf(atlas, history)) : scene.layers && !changes && { bad: againstOf(atlas, shown) }),
      flow: flow && { flow, step },
    },
  })
  if (ground) {
    const { ctx } = painter
    ctx.globalCompositeOperation = 'destination-over'
    ctx.fillStyle = colours[ground] ?? ground
    ctx.fillRect(0, 0, size.width, size.height)
  }
  return canvas
}

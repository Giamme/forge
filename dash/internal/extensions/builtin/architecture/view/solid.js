// solid.js: the same map standing up. A part is a block: what the flat map writes on its card lies on its roof, and its
// height says how large it is, how often it changes, or how much leans on it. A folder one comes near loses its lid, and
// what is in it rises from its floor. In their layers the parts stand on floors, one lower than the other.
//
// It draws with the painter of the flat map (paint.js), which knows nothing of heights: this one tells it on which level
// it draws, and puts walls under what lies there.
import { SYSTEM_ICONS } from '../map/sorts.js'
import { briefly, labelOf } from '../map/names.js'
import { bent, bowed } from './bows.js'
import { LOWEST, turned } from './camera.js'
import { mix } from './colours.js'
import { cut, fitted, font, glyph, lines, widthOf } from './glyphs.js'
import { GROUND, HEIGHT, lowered, tall } from './heights.js'
import { factsOf, Painter, shows, smooth, widthFor } from './paint.js'
import { pictureOf } from './pictures.js'

const QUARTER = Math.PI / 2
const MANY = 48 // bows from what is in an open folder one picked: of more it is the folder they leave from
const SMALL = 5.5 // the smallest letters: a name that is whole is worth more here than one that is large, as one can go near
// Where the light comes from, as one looks: from the left, a little from the front. Shadows fall the other way.
const LIGHT = [-0.62, 0.78]
const FALL = [0.62, 0.3]

export class Solid extends Painter {
  constructor(canvas, ctx) {
    super(canvas, ctx)
    this.fade = 260
    this.rises = new Map() // how high each block stands now: it goes to its height, and does not jump there
    this.quarter = 0
  }

  // camera: from where one looks (camera.js); look.heights: what the heights say (heights.js).
  draw(what) {
    const { camera, scale, at } = what
    Object.assign(this, { camera, scale, at, cards: new Map(), opened: [], dimmed: 1, grown: 1, quarter: turned(camera.yaw, this.quarter) })
    this.standing = smooth(0.08, 0.6, camera.tilt) // the colours, the shades and the bows come little by little
    // What is written on them is that of the flat map or that of the blocks: nobody stays where a part of each shows.
    this.told = smooth(0, LOWEST, camera.tilt)
    this.tones = this.shades(what.colours)
    this.passed = this.clocked ? Math.min(60, performance.now() - this.clocked) : 16
    this.clocked = performance.now()
    this.raised = []
    this.roofs = null
    super.draw(what)
    this.flags()
  }

  // ---- levels

  // level has all that follows lie at a height over the sheet; window has it stand in the window's own pixels.
  level(z) {
    const { ctx, scale, at, camera } = this
    const [a, b, c, d] = camera.matrix
    this.z = z
    ctx.setTransform(scale * a, scale * b, scale * c, scale * d, scale * at.x, scale * (at.y - z * camera.up))
  }
  window() {
    this.ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0)
  }
  // seenAt is where a place of the sheet, at a height, is in the window.
  seenAt(x, y, z = this.z) {
    const [px, py] = this.camera.put(x, y, z)
    return [this.at.x + px, this.at.y + py]
  }
  seen(x, y, width, height, room = 0) {
    const { at, size, z, flip } = this
    if (flip) [x, y] = [flip[0] - x - width, flip[1] - y - height]
    const box = this.camera.around({ x, y, width, height }, z, z + Math.max(24, height * 1.2))
    const [left, top] = [at.x + box.x, at.y + box.y]
    return left < size.width + room && top < size.height + room && left + box.width > -room && top + box.height > -room
  }
  late(draw) {
    const { z } = this
    this.top.push(() => {
      this.level(z)
      draw()
    })
  }
  // edge draws the line of a shape as wide as it is said to be, however it lies.
  edge(colour, width = 1, dash = null) {
    const { ctx } = this
    ctx.save()
    this.window()
    ctx.lineWidth = width
    ctx.lineJoin = 'round'
    ctx.strokeStyle = colour
    if (dash) ctx.setLineDash(dash)
    ctx.stroke()
    ctx.restore()
  }

  // order is from the back to the front: rows down the sheet, and in each from one side to the other. Nothing in one row
  // reaches into the next, so this is right from wherever one looks.
  order(id, map) {
    return ordered(this.atlas.get(id).parts, map, this.camera)
  }

  // ---- the ground

  sheet(at) {
    const { width, height } = this.scene.whole
    const [edge, zoom] = [GROUND.edge * at.zoom, at.zoom]
    if (this.scene.layers) {
      this.stripes(width * zoom, zoom)
      this.floors(width * zoom + edge, zoom)
    } else {
      this.plate({ x: -edge, y: -edge, width: width * zoom + edge * 2, height: height * zoom + edge * 2 }, -15 * zoom, 0, zoom)
      this.level(0)
      this.inside('', 0, 0, zoom, 1, null, '')
    }
    this.bows()
  }

  // stripes are the layers as the flat map shows them: they fade while the floors come out of them.
  stripes(width, zoom) {
    const alpha = 1 - this.told
    if (alpha <= 0) return
    const { ctx, scene, atlas, colours } = this
    const far = width + this.size.width * 3
    this.level(0)
    ctx.save()
    ctx.globalAlpha = alpha
    let n = 0
    for (const { band, from, to } of scene.floors) {
      if (atlas.book.layers[band]) {
        ctx.fillStyle = mix(colours.module, colours.desk, n++ % 2 ? 0.2 : 0.42)
        ctx.fillRect(-far, from * zoom, far * 2, (to - from) * zoom)
      }
    }
    ctx.restore()
  }
  // floors has the parts stand in their layers: the first layer on the highest floor, and each under the one before.
  floors(right, zoom) {
    const { ctx, scene, camera, colours } = this
    const map = scene.inside('')
    const names = GROUND.names * zoom
    const step = HEIGHT.step * scene.apart * zoom
    const { layers } = this.atlas.book
    this.opened.push('')
    for (const floor of camera.down ? scene.floors : [...scene.floors].reverse()) {
      const { from, to, start, under, band, title, parts } = floor
      const high = under * step
      const at = { x: -names, y: from * zoom, width: right + names, height: (to - from) * zoom }
      this.plate(at, -15 * zoom, high, zoom)
      this.facing(
        // The roof of the first block there comes a little over what is left of it.
        { ...at, width: names + (Math.max(0, start) - 34) * zoom },
        (wide, tall) => {
          const pad = Math.max(7, 22 * zoom)
          const name = fitted(ctx, colours, title, { width: wide - pad, height: tall - pad, most: Math.max(11.5, 34 * zoom), least: 8.5, lead: 1.15 })
          ctx.globalAlpha = this.told * (layers[band] ? 0.85 : 0.6)
          ctx.fillStyle = colours.ink2
          this.name(name.rows, pad, tall / 2, name, { lead: 1.15 })
        },
        camera.down ? 0 : 2,
      )
      this.draped(floor, map, zoom, step)
      this.level(high)
      this.shade('', map, 0, 0, zoom, { alpha: 1, frame: null }, parts)
      const own = new Set(parts)
      for (const child of this.order('', map)) if (own.has(child)) this.place('', child, map, 0, 0, zoom, 1, '')
    }
  }
  // draped draws the roads of a floor, and where one comes down to it from the floor before, or goes up there, the piece
  // on the wall between the two.
  draped({ roads, under }, map, zoom, step) {
    const { ctx, camera } = this
    const high = under * step
    const small = Math.min(1.25, Math.max(0.4, zoom * 1.05))
    const all = []
    for (const piece of roads) {
      const road = map.own.get(piece.road)
      const paint = this.paintOf(road, map.roads.get(piece.road), '')
      if (paint && !this.hides(map, road, paint)) all.push([piece, road, paint])
    }
    all.sort((a, b) => a[2].over - b[2].over)
    for (const [{ points, falls, last }, road, { colour, alpha, dash, wide }] of all) {
      const width = widthFor(road, small) * wide
      this.window()
      ctx.save()
      ctx.globalAlpha = alpha
      ctx.strokeStyle = ctx.fillStyle = colour
      ctx.lineWidth = width
      ctx.lineJoin = 'round'
      if (dash?.length) ctx.setLineDash(dash.map((one) => one * Math.max(0.6, Math.min(1.2, zoom * 1.2))))
      ctx.beginPath()
      // The wall is that of the higher of the two floors.
      if (falls && camera.down) ctx.moveTo(...this.seenAt(points[0][0] * zoom, points[0][1] * zoom, high + falls * step))
      points.forEach(([x, y], i) => ctx[i || (falls && camera.down) ? 'lineTo' : 'moveTo'](...this.seenAt(x * zoom, y * zoom, high)))
      ctx.stroke()
      ctx.setLineDash([])
      if (last && zoom > 0.22) {
        const [a, b] = points.slice(-2)
        this.level(high)
        this.head([b[0] * zoom, b[1] * zoom], Math.atan2(b[1] - a[1], b[0] - a[0]), width, zoom)
      }
      ctx.restore()
      if (last && this.isWrong(road)) {
        this.level(high)
        this.late(() => this.warn(map.roads.get(road.id), 0, 0, zoom))
      }
    }
  }

  // plate is a slab the parts stand on, with a double line around it.
  plate(at, low, high, zoom) {
    const { ctx, tones } = this
    const round = Math.min(26 * zoom, 40)
    this.wall(at, round, low, high, tones.plate)
    this.level(high)
    ctx.beginPath()
    ctx.roundRect(at.x, at.y, at.width, at.height, round)
    ctx.fillStyle = tones.ground
    ctx.fill()
    this.edge(tones.rim)
    const inner = Math.min(9 * zoom, 12)
    ctx.beginPath()
    ctx.roundRect(at.x + inner, at.y + inner, at.width - inner * 2, at.height - inner * 2, Math.max(2, round - inner))
    this.edge(tones.faint)
  }

  // shade is what the blocks of a folder throw on its ground, all in one shape: where two meet it is no darker. What is
  // lit throws light.
  shade(id, map, x, y, unit, { alpha, frame }, parts = this.atlas.get(id).parts) {
    const { ctx, camera, tones } = this
    if (unit < 0.05) return
    const [cos, sin] = [Math.cos(camera.yaw), Math.sin(camera.yaw)]
    const fall = [cos * FALL[0] + sin * FALL[1], cos * FALL[1] - sin * FALL[0]]
    const all = []
    for (const child of parts) {
      const box = map.boxes.get(child)
      const at = { x: x + box.x * unit, y: y + box.y * unit, width: box.width * unit, height: box.height * unit }
      if (this.seen(at.x, at.y, at.width, at.height, 40) && this.isShown(child)) all.push([child, at, this.riseOf(child, at, unit) * unit * this.grown])
    }
    ctx.save()
    if (frame) {
      ctx.beginPath()
      ctx.roundRect(frame.x, frame.y, frame.width, frame.height, frame.round)
      ctx.clip()
    }
    // A second one, a little longer and fainter, makes its end soft.
    for (const [long, share] of [[1, 0.72], [1.1, 0.28]]) {
      ctx.beginPath()
      for (const [child, at, high] of all) cast(ctx, at, this.atlas.get(child).kind === 'system' ? at.height / 2 : Math.min(10, at.height * 0.1), fall[0] * high * long, fall[1] * high * long)
      ctx.globalAlpha = alpha * tones.shadow * share
      ctx.fillStyle = '#000'
      ctx.fill()
    }
    for (const [child, at] of all) {
      const [colour, bright] = this.glowOf(child, at, unit)
      if (!bright) continue
      const [cx, cy, far] = [at.x + at.width / 2, at.y + at.height / 2, Math.max(at.width, at.height) * 0.62 + 46 * unit]
      const light = ctx.createRadialGradient(cx, cy, 0, cx, cy, far)
      light.addColorStop(0, `${colour}${tones.dark ? '66' : '55'}`)
      light.addColorStop(0.55, `${colour}${tones.dark ? '30' : '26'}`)
      light.addColorStop(1, `${colour}00`)
      ctx.globalAlpha = alpha * bright
      ctx.fillStyle = light
      ctx.beginPath()
      ctx.arc(cx, cy, far, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.restore()
  }
  // glowOf is the light a part throws on the ground: [colour, how bright].
  glowOf(id, at, unit) {
    const { look, colours } = this
    const part = this.atlas.get(id)
    // Of one that is open the light stands inside.
    const shut = part.parts.length ? 1 - this.share(id, this.opens(part, at, unit)) : 1
    if (look.lit?.whole.has(id)) return [colours.uses, shut]
    if ((look.mode === 'changes' || look.mode === 'past') && part.was === 'new') return [colours.addInk, shut]
    return [colours.amber, look.lens?.glows?.(id) ? shut : 0]
  }
  isShown(id) {
    const { mode, show } = this.look
    const { was } = this.atlas.get(id)
    return mode !== 'changes' || !((was === 'new' && show === 'before') || (was === 'gone' && show === 'after'))
  }

  // ---- a block

  opens(part, at, unit) {
    return shows(this.scene, part, at, unit, this.camera.near, this.look.near)
  }

  // riseOf is how high a part stands in the units of its folder, now: on the way to where it belongs.
  riseOf(id, at, unit) {
    const { look, atlas, rises, turn } = this
    const known = rises.get(id)
    if (known?.turn === turn) return known.now
    const part = atlas.get(id)
    const solid = part.outside && part.kind !== 'folder'
    const to = solid ? HEIGHT.system : tall(part, look.heights?.of(id) ?? 0.2)
    let high = to
    // As a project grows what is new comes out of the ground, and nothing hurries.
    const past = look.mode === 'past'
    const from = known?.turn === turn - 1 ? known.high : past && look.morph && !look.morph.from.holds(id) ? 0 : null
    if (from !== null && !look.calm) {
      high = from + (to - from) * (1 - Math.exp(-this.passed / (past ? 210 : 80)))
      if (Math.abs(to - high) < 0.2) high = to
      else this.fading = true
    }
    const open = part.parts.length ? this.share(id, this.opens(part, at, unit)) : 0
    const seen = lowered(high, unit)
    const now = seen + (HEIGHT.floor - seen) * open
    rises.set(id, { high, now, turn })
    return now
  }

  inside(id, x, y, unit, alpha, ...how) {
    // Blocks that only come or go now are none a bow leads to: see card.
    this.opened.push(alpha > 0.5 ? id : `${id} `)
    super.inside(id, x, y, unit, alpha, ...how)
  }
  // card notes where each block stands, also one that is out of sight: a bow may lead there.
  card(id, box, at, unit, alpha, state, least) {
    if (alpha > 0.5) this.cards.set(id, { part: this.atlas.get(id), at, low: this.z, high: this.z + this.riseOf(id, at, unit) * unit * this.grown })
    super.card(id, box, at, unit, alpha, state, least)
  }

  stand(card) {
    const { ctx, tones, colours, dimmed, grown, z: low } = this
    const { id, part, at, unit, was, open, alpha, dim } = card
    this.dimmed = dimmed * dim
    if (part.kind === 'system') card.round = Math.min(at.height / 2, at.width / 2)
    const high = (card.high = low + this.riseOf(id, at, unit) * unit * grown)
    card.low = low
    const picked = card.bright
    const tint = picked ? colours.uses : was === 'changed' && !open ? colours.amber : null
    // What steps back is nearer to the ground's colour: a block one could look through would show those behind it.
    const quiet = (colour) => (this.dimmed < 1 ? mix(colour, tones.ground, 0.35 + this.dimmed * 0.65) : colour)
    const under = card.under === colours.module ? tones.roof : card.under
    // On the floor of one that is open others stand: there the colour is only a breath.
    const roof = quiet(tint ? mix(tint, under, picked ? 0.2 - 0.13 * open : 0.1) : under)
    ctx.globalAlpha = alpha * (was === 'gone' ? 0.42 : 1)
    this.wall(at, card.round, low, high, { left: quiet(tint ? mix(tint, tones.wall.left, 0.16) : tones.wall.left), right: quiet(tint ? mix(tint, tones.wall.right, 0.12) : tones.wall.right) })
    this.level(high)
    ctx.beginPath()
    ctx.roundRect(at.x, at.y, at.width, at.height, card.round)
    ctx.fillStyle = roof
    ctx.fill()
    ctx.globalAlpha = alpha
    const line = quiet(tint ?? (was === 'new' || was === 'gone' ? card.edge : card.edge === colours.rule2 ? tones.line : card.edge))
    this.edge(line, picked ? 1.6 : 1, was === 'gone' ? [4, 3] : null)
    this.foot(at, card.round, low, high, mix(line, tones.wall.right, tint || was === 'new' || was === 'gone' ? 0.7 : 0.45), was === 'gone' ? [4, 3] : null)
    this.level(high)
    this.grown = grown * (open || 1)
    return () => {
      Object.assign(this, { dimmed, grown })
      this.level(low)
    }
  }
  // ground has the name of an open folder lie on its floor, behind what stands there. Where a block of its own hides it,
  // it stands up on a post.
  ground(card) {
    const { id, at, open } = card
    if (at.width < 34 || at.height < 13) return
    const sign = this.signOf(card)
    const line = sign.y + sign.size * 0.56 // that the lowest of its letters reach down to
    const hides = this.before(card, [sign.left, sign.left + sign.long / 2, sign.left + sign.long].map((x) => this.onSign(card, x, line)))
    const up = this.share(`${id} up`, hides.length > 0)
    this.ctx.save()
    this.ctx.globalAlpha = this.strength(card) * open * (1 - up)
    if (up < 1) this.sign(card, sign)
    this.ctx.restore()
    if (up) this.post(card, sign, hides, open * up)
  }
  folderName({ id, part, at, open }, least) {
    if (open >= 1 || at.width < 34 || at.height < 13) return
    this.ctx.save()
    this.ctx.globalAlpha *= 1 - open
    this.shut(id, part, at, least)
    this.ctx.restore()
  }
  strength({ alpha }) {
    return alpha * this.dimmed
  }
  through({ alpha, open }) {
    return alpha * open
  }

  // front is the part of a block's outline that one sees from the side: from the place furthest to the left, by the
  // corner nearest to who looks, to that furthest to the right. With back it is drawn the other way round.
  front({ x, y, width, height }, r, back = false) {
    const { ctx, camera } = this
    const corners = [
      [x + width - r, y + height - r],
      [x + r, y + height - r],
      [x + r, y + r],
      [x + width - r, y + r],
    ]
    const [start, end] = [Math.PI - camera.yaw, -camera.yaw]
    const steps = []
    for (let from = start; from > end + 1e-6; ) {
      const turn = Math.ceil(from / QUARTER - 1e-6) - 1
      const to = Math.max(end, turn * QUARTER)
      steps.push([corners[((turn % 4) + 4) % 4], from, to])
      from = to
    }
    for (const [[cx, cy], from, to] of back ? steps.reverse() : steps) {
      if (back) ctx.arc(cx, cy, r, to, from)
      else ctx.arc(cx, cy, r, from, to, true)
    }
    return corners
  }

  // wall is what one sees of a block's sides: between its front at one height and at the other.
  wall(box, r, low, high, { left, right }) {
    const { ctx, camera, at } = this
    if ((high - low) * camera.up < 0.3) return
    ctx.beginPath()
    this.level(high)
    this.front(box, r)
    this.level(low)
    const corners = this.front(box, r, true)
    ctx.closePath()
    // Its colour changes where the front corner is.
    const [cos, sin] = [Math.cos(camera.yaw), Math.sin(camera.yaw)]
    const ends = [corners[cos >= 0 ? (sin >= 0 ? 1 : 2) : sin >= 0 ? 0 : 3], corners[cos >= 0 ? (sin >= 0 ? 0 : 1) : sin >= 0 ? 3 : 2], corners[cos >= 0 ? (sin >= 0 ? 3 : 0) : sin >= 0 ? 2 : 1]]
    const [from, front, to] = ends.map(([cx, cy]) => cos * cx - sin * cy)
    const wide = to - from + r * 2
    this.window()
    if (wide < 14) ctx.fillStyle = to - front > front - from ? right : left
    else {
      const paint = ctx.createLinearGradient(at.x + from - r, 0, at.x + to + r, 0)
      const share = (px) => Math.min(1, Math.max(0, (px - from + r) / wide))
      const soft = Math.max(r * 0.8, 0.75)
      paint.addColorStop(0, left)
      paint.addColorStop(share(front - soft), left)
      paint.addColorStop(share(front + soft), right)
      paint.addColorStop(1, right)
      ctx.fillStyle = paint
    }
    ctx.fill()
  }
  // foot is the line where a block stands, and those up its two ends.
  foot(box, r, low, high, colour, dash) {
    if ((high - low) * this.camera.up < 3) return
    this.ctx.beginPath()
    this.level(low)
    this.front(box, r)
    this.edge(colour, 1, dash)
  }

  // shades are the colours of the blocks and their ground under the theme, as the light falls now.
  shades(colours) {
    const { dark } = colours
    const { yaw } = this.camera
    const [cos, sin] = [Math.abs(Math.cos(yaw)), Math.abs(Math.sin(yaw))]
    // The wall on the left of the front corner looks to the left by one angle, that on the right to the right by the other.
    const front = Math.cos(yaw) >= 0 === Math.sin(yaw) >= 0
    const [l, r] = front ? [[-sin, cos], [cos, sin]] : [[-cos, sin], [sin, cos]]
    const bright = ([x, y]) => Math.max(0, 0.5 + 0.5 * (x * LIGHT[0] + y * LIGHT[1]))
    const { module, desk, ink, stageLine } = colours
    const tone = (n) => (dark ? mix(mix(module, stageLine, 0.9), '#000000', 0.4 + 0.52 * bright(n)) : mix(module, ink, 0.66 + 0.24 * bright(n)))
    const floor = (n) => (dark ? mix(mix(desk, stageLine, 0.76), '#000000', 0.6 + 0.4 * bright(n)) : mix(desk, ink, 0.62 + 0.24 * bright(n)))
    // From right above there are cards on a desk, and no slab: it comes out as one goes down beside it.
    const { standing } = this
    const ground = mix(mix(module, desk, dark ? 0.3 : 0.42), desk, standing)
    const line = dark ? mix(stageLine, module, 0.86) : mix(colours.rule2, module, 0.9)
    return {
      dark,
      wall: { left: tone(l), right: tone(r) },
      plate: { left: floor(l), right: floor(r) },
      ground,
      roof: mix(dark ? mix(stageLine, module, 0.08) : colours.key, module, standing),
      line,
      rim: mix(line, desk, standing),
      faint: mix(dark ? mix(stageLine, desk, 0.36) : mix(colours.rule2, desk, 0.5), ground, standing),
      shadow: dark ? 0.5 : 0.17,
    }
  }

  // ---- what stands on a block

  // facing draws words in the quarter turn in which they read from left to right: their place is then as wide and as
  // high as it is said to be, from 0, 0. On a card that is much longer than wide they go along it, from wherever one
  // looks.
  facing({ x, y, width, height }, draw, turn = this.quarter % 2 && width > height * 2 ? null : this.quarter) {
    const { ctx, camera } = this
    const quarter = turn ?? (camera.down ? 0 : 2)
    const [place, wide, high] = [
      [[1, 0, 0, 1, x, y], width, height],
      [[0, -1, 1, 0, x, y + height], height, width],
      [[-1, 0, 0, -1, x + width, y + height], width, height],
      [[0, 1, -1, 0, x + width, y], height, width],
    ][quarter]
    ctx.save()
    ctx.transform(...place)
    draw(wide, high)
    ctx.restore()
  }

  // both draws what the flat map has and what stands here in its place: on the way from one to the other a part of each.
  both(flat, solid) {
    const { ctx, told } = this
    for (const [share, draw] of [[1 - told, flat], [told, solid]]) {
      if (share < 0.02) continue
      ctx.save()
      ctx.globalAlpha *= share
      draw()
      ctx.restore()
    }
  }

  shut(id, part, at, least) {
    this.both(
      () => super.shut(id, part, at, least),
      () => {
        const { ctx, colours, atlas } = this
        this.facing(at, (wide, high) => {
          const pad = Math.min(wide, high) * 0.1 + 2
          // On one that is long and low what is in it stands beside its name.
          const long = part.group && wide > high * 4
          const [room, tall] = [(long ? wide * 0.42 : wide) - pad * 2, high - pad * 2]
          const most = Math.min(high * 0.34, wide * 0.18, 44)
          const fit = (foot) => fitted(ctx, colours, labelOf(atlas, id), { width: room, height: tall - foot, most, least: SMALL, lead: 1.12, short: briefly(atlas, id) })
          // Its picture and what it counts stand under its name, where that does not make the name much smaller.
          let pic = wide > 70 && high > 40 ? Math.min(high * 0.19, wide * 0.13, 24) : 0
          let name = fit(pic && pic * 1.45)
          const alone = pic ? fit(0) : name
          if (alone.size * 0.82 > name.size || (alone.whole && !name.whole)) [pic, name] = [0, alone]
          ctx.fillStyle = colours.strong
          this.name(name.rows, pad, pad + (name.size * (1 + 1.12 * (name.rows.length - 1))) / 2, name, { lead: 1.12 })
          if (long) this.roster(part, { x: wide * 0.42, y: pad, width: wide * 0.58 - pad, height: tall }, Math.max(6.5, Math.min(14, name.size * 0.56)))
          if (!pic) return
          glyph(ctx, pictureOf(atlas, id), pad, high - pad - pic, pic, this.faint)
          ctx.font = font(colours, Math.max(7.5, Math.min(13, pic * 0.66)))
          ctx.fillStyle = this.faint
          ctx.textBaseline = 'middle'
          ctx.fillText(cut(ctx, factsOf(part, this.look.mode, wide < 190), room - pic * 1.45), pad + pic * 1.45, high - pad - pic / 2 + 0.5)
        })
      },
    )
    this.sides(part, at)
  }

  fileName(id, part, at, was) {
    this.both(
      () => super.fileName(id, part, at, was),
      () => {
        const { ctx, colours, atlas } = this
        this.facing(at, (wide, high) => {
          const pad = Math.min(wide, high) * 0.16
          const words = labelOf(atlas, id)
          const name = fitted(ctx, colours, words, { width: wide - pad * 2, height: high - pad * 1.4, most: Math.min(high * 0.46, wide * 0.2, 30), least: SMALL, weight: 500, lead: 1.12, short: briefly(atlas, id) })
          ctx.fillStyle = was === 'gone' ? colours.delInk : was === 'new' ? colours.addInk : part.unread ? this.faint : colours.ink
          this.name(name.rows, pad, high / 2, name, { weight: 500, lead: 1.12 })
        })
      },
    )
    this.sides(part, at)
  }

  systemName(part, at) {
    this.both(
      () => super.systemName(part, at),
      () => {
        const { ctx, colours } = this
        this.facing(at, (wide, high) => {
          const pad = Math.max(high * 0.3, 4)
          const most = Math.min(high * 0.42, wide * 0.17, 30)
          const pic = wide > 60 && high > 18 ? most * 1.15 : 0
          const name = fitted(ctx, colours, part.name, { width: wide - pad * 2 - (pic && pic * 1.4), height: high * 0.8, most, least: SMALL, weight: 500, lead: 1.12, known: true })
          if (pic) glyph(ctx, SYSTEM_ICONS[part.sort] ?? 'cloud', pad, high / 2 - pic / 2, pic, colours.muted)
          ctx.fillStyle = colours.ink
          this.name(name.rows, pad + (pic && pic * 1.4), high / 2, name, { weight: 500, lead: 1.12 })
        })
      },
    )
  }

  // on draws on one of the two walls one sees, in its own measure: from its left end at the roof's edge to the right and
  // down. side is 'long' for the one along the sheet's rows, else 'deep'.
  on(side, { x, y, width, height }, draw) {
    const { ctx, camera, scale, z } = this
    const [a, b, c, d] = camera.matrix
    const { down, right } = camera
    const [ux, uy, ox, oy, long] = side === 'long' ? (down ? [a, b, x, y + height, width] : [-a, -b, x + width, y, width]) : right ? [-c, -d, x + width, y + height, height] : [c, d, x, y, height]
    if (ux < 0.12) return
    const [px, py] = this.seenAt(ox, oy, z)
    ctx.save()
    ctx.setTransform(scale * ux, scale * uy, 0, scale * camera.up, scale * px, scale * py)
    draw(long)
    ctx.restore()
  }

  // sides writes on the walls: what a part is written in along the edge of its roof, and a slit for each thing in it.
  sides(part, at) {
    const { ctx, colours, standing, tones } = this
    const card = this.cards.get(part.id)
    const deep = card ? card.high - card.low : 0
    if (standing < 0.3 || deep * this.camera.up < 7 || at.width < 46) return
    ctx.save()
    ctx.globalAlpha *= standing
    const r = Math.min(10, at.height * 0.1)
    this.on('long', at, (long) => this.bar(part, r, Math.min(5, deep * 0.32), long - r * 2, Math.min(2, deep * 0.12)))
    const slits = Math.min(26, part.parts.length)
    if (slits > 1 && deep * this.camera.up > 11) {
      this.on('deep', at, (long) => {
        const step = Math.min(5, (long - r * 2) / slits)
        ctx.fillStyle = mix(colours.muted, tones.wall.right, 0.6)
        for (let i = 0; i < slits; i++) ctx.fillRect(long - r - i * step - 1, deep * 0.3, Math.min(1.4, step * 0.4), deep * 0.42)
      })
    }
    ctx.restore()
  }

  // thingName: code reads in rows, so it lies on a roof as it does on its card, or upside down where one looks from
  // behind.
  thingName(id, part, at, was, unit) {
    const { ctx, camera } = this
    ctx.save()
    if (!camera.down) {
      this.flip = [at.x * 2 + at.width, at.y * 2 + at.height]
      ctx.transform(-1, 0, 0, -1, ...this.flip)
    }
    super.thingName(id, part, at, was, unit)
    this.flip = null
    ctx.restore()
  }

  // signOf is where the name of an open folder lies, at the edge of its floor, and how large it is there: {size, y, left,
  // long, facts, right}, long being the name and right the room for what it counts.
  signOf({ id, box, part, at, unit, free }) {
    const { ctx, colours, atlas, camera, look } = this
    // What is in a file stands close under its name, and hides a part of that strip: it lies in what one sees of it.
    const clear = part.kind === 'folder' || !camera.down ? free : this.clearOf(id, box, unit)
    const size = Math.max(9, Math.min(30, clear * 0.72, Math.max(Math.min(12.5, free * 0.72), free * 0.36)))
    const y = (camera.down ? 0 : at.height - free) + Math.min(free * 0.46, Math.max(size * 0.5, clear / 2))
    const left = free * 0.28 + 6 + size * 1.5
    ctx.font = font(colours, size, { weight: 600 })
    const long = Math.min(widthOf(ctx, labelOf(atlas, id)), at.width - left - 14)
    ctx.font = font(colours, size * 0.62)
    // Where a walkthrough goes, the numbers of its steps stand at that corner.
    const facts = part.kind === 'file' && look.flow ? '' : this.factsOn(id, part, at)
    // The name comes first.
    const beside = widthOf(ctx, facts) + 18
    return { size, y, left, long, facts, right: at.width > 330 && left + long + 14 + beside <= at.width ? beside : 0 }
  }
  // clearOf is how much one sees of an open file over what is in it, where the highest there would be in the first row.
  clearOf(id, box, unit) {
    const { scene, camera } = this
    const { y, scale } = scene.hold(id, box)
    const own = unit * scale
    const first = Math.min(...[...scene.inside(id).boxes.values()].map((one) => one.y))
    return y * unit + first * own - HEIGHT.thing * own * Math.cos(camera.yaw) * Math.tan(camera.tilt)
  }
  // onSign is a place of that strip on the sheet.
  onSign({ at }, x, y) {
    return this.camera.down ? [at.x + x, at.y + y] : [at.x + at.width - x, at.y + at.height - y]
  }
  sign({ id, at }, { size, y, left, facts, right }) {
    const { ctx, colours, atlas, camera } = this
    this.facing(
      at,
      (wide) => {
        glyph(ctx, pictureOf(atlas, id), left - size * 1.5, y - size * 0.55, size * 1.1, colours.muted)
        ctx.textBaseline = 'middle'
        if (right) {
          ctx.font = font(colours, size * 0.62)
          ctx.fillStyle = colours.muted
          ctx.textAlign = 'right'
          ctx.fillText(facts, wide - 14, y)
          ctx.textAlign = 'left'
        }
        ctx.font = font(colours, size, { weight: 600 })
        ctx.fillStyle = colours.strong
        ctx.fillText(cut(ctx, labelOf(atlas, id), wide - left - 14 - right), left, y)
      },
      camera.down ? 0 : 2,
    )
  }
  // before are the blocks in an open folder that hide some places of its floor, as one looks now: [[box, how high]].
  before({ id, box, at, unit }, places) {
    const { scene, camera, grown } = this
    const hold = scene.hold(id, box)
    const { boxes } = scene.inside(id)
    const own = unit * hold.scale
    const [x, y] = [at.x + hold.x * unit, at.y + hold.y * unit]
    // What is one higher is seen where something on the floor is that lies this far behind it.
    const [near, far] = [camera.take(0, 0, 1), camera.take(0, 0, 0)]
    const slope = [near[0] - far[0], near[1] - far[1]]
    const all = []
    for (const child of this.atlas.get(id).parts) {
      if (!this.isShown(child)) continue
      const one = boxes.get(child)
      const on = { x: x + one.x * own, y: y + one.y * own, width: one.width * own, height: one.height * own }
      const high = this.riseOf(child, on, own) * own * grown
      if (places.some((place) => crosses(on, place, [slope[0] * high, slope[1] * high]))) all.push([on, high])
    }
    return all
  }
  // post has that name stand over the corner of the floor, higher than what would hide it, on a flag: they are drawn last,
  // over the bows that pass there. It flies to the other side of its post where it would lie over another name, and moves
  // in, off its post, where the edge of the window would cut it.
  post(card, sign, hides, alpha) {
    const { ctx, colours, atlas, size, free, z } = this
    const { id, at, round } = card
    const strong = this.strength(card) * alpha
    this.top.push(() => {
      const [x, y] = this.seenAt(...this.onSign(card, round, round), z)
      ctx.font = font(colours, 11.5, { weight: 600 })
      const words = cut(ctx, labelOf(atlas, id), Math.max(60, Math.min(200, at.width)))
      const width = widthOf(ctx, words) + 33
      const roofs = hides.map(([{ x: left, y: top, width: wide, height: long }, high]) => [[left, top], [left + wide, top], [left + wide, top + long], [left, top + long]].map(([px, py]) => this.seenAt(px, py, z + high)))
      const over = (from, to) => Math.min(...roofs.map((roof) => topOf(roof, from, to)))
      const [first, last] = [(free.left ?? 0) + 6, size.width - (free.right ?? 0) - 6 - width]
      const flies = (from) => {
        const left = from > first - width && from < last + width ? Math.max(first, Math.min(last, from)) : from
        return { x: left, y: Math.min(y - 10, over(left, left + width) - 4) - 21, width, height: 21 }
      }
      const [right, left] = [flies(x - 5), flies(x + 5 - width)]
      const turned = this.share(`${id} left`, this.covers(left) + 1 < this.covers(right))
      const flag = turned ? flies(x - 5 + (10 - width) * turned) : right
      this.signs.push(flag)
      this.raised.push(() => this.flag(id, words, { ...flag, pole: x > flag.x && x < flag.x + width ? [x, Math.min(y, over(x, x))] : null, strong }))
    })
  }
  // covers says how much of a flag would lie over the roofs around it, which bear names, and over the flags there are, by
  // some of its places.
  covers({ x, y, width, height }) {
    this.roofs ??= [...this.cards].filter(([id]) => !this.opened.includes(id)).map(([, card]) => this.corners({ card }))
    const places = [0.02, 0.18, 0.34, 0.5, 0.66, 0.82, 0.98].flatMap((share) => [0, 0.5, 1].map((down) => [x + width * share, y + height * down]))
    const under = [...this.roofs, ...this.signs.map((one) => [[one.x, one.y], [one.x + one.width, one.y], [one.x, one.y + one.height]])]
    return places.filter((place) => under.some((roof) => holds(roof, place))).length
  }
  flags() {
    for (const raise of this.raised.splice(0)) raise()
  }
  flag(id, words, { x, y, width, height, pole, strong }) {
    const { ctx, colours, atlas } = this
    const foot = y + height
    ctx.save()
    this.window()
    ctx.globalAlpha = strong
    ctx.font = font(colours, 11.5, { weight: 600 })
    ctx.lineWidth = 1
    if (pole) {
      ctx.beginPath()
      ctx.moveTo(...pole)
      ctx.lineTo(pole[0], foot)
      ctx.strokeStyle = colours.muted
      ctx.stroke()
    }
    ctx.beginPath()
    ctx.roundRect(x, y, width, height, 5)
    ctx.fillStyle = colours.module2
    ctx.fill()
    ctx.strokeStyle = colours.rule2
    ctx.stroke()
    glyph(ctx, pictureOf(atlas, id), x + 7, foot - 17, 13, colours.muted)
    ctx.fillStyle = colours.strong
    ctx.textBaseline = 'middle'
    ctx.fillText(words, x + 25, foot - 10)
    ctx.restore()
  }

  // ring marks a block that is picked, or under the pointer: around its roof, and down to where it stands.
  ring(card, picked) {
    const { ctx, colours, camera } = this
    const colour = picked ? colours.uses : colours.muted
    const { at, round, low, high } = card
    this.level(high)
    ctx.beginPath()
    ctx.roundRect(at.x, at.y, at.width, at.height, round)
    this.edge(colour, picked ? 2 : 1.25)
    if ((high - low) * camera.up < 2) return
    const [cos, sin] = [Math.cos(camera.yaw), Math.sin(camera.yaw)]
    this.window()
    ctx.beginPath()
    for (const way of [1, -1]) {
      const [cx, cy] = [cos * way > 0 ? at.x + at.width - round : at.x + round, sin * way > 0 ? at.y + round : at.y + at.height - round]
      const [px, py] = [cx + cos * way * round, cy - sin * way * round]
      ctx.moveTo(...this.seenAt(px, py, high))
      ctx.lineTo(...this.seenAt(px, py, low))
    }
    ctx.lineWidth = picked ? 2 : 1.25
    ctx.strokeStyle = colour
    ctx.stroke()
  }

  // mark is a lamp that stands on a block: what the health says of it.
  mark(id, part, at, was, open) {
    const { look, colours, ctx, z } = this
    const colour = look.mode === 'health' ? { high: colours.red, mid: colours.amber, low: colours.muted }[look.marks?.get(id)] : null
    if (!colour || at.width < 16 || open > 0.9) return
    const long = Math.min(22, Math.max(9, at.width * 0.14))
    this.late(() => {
      const [x, y] = this.seenAt(at.x + at.width * 0.88, at.y + at.height * 0.14, z)
      this.window()
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.lineTo(x, y - long)
      ctx.lineWidth = 1.25
      ctx.strokeStyle = colour
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(x, y - long, Math.min(5, long * 0.28), 0, Math.PI * 2)
      ctx.fillStyle = colour
      ctx.fill()
    })
  }

  // ---- links in the air

  // blockOf is the smallest block that shows a part now.
  blockOf(path) {
    const id = this.atlas.at(path)
    if (id === null) return null
    const chain = this.atlas.chain(id)
    for (let i = chain.length - 1; i > 0; i--) if (this.cards.has(chain[i])) return chain[i]
    return null
  }

  // roster is what is in a group, as many names as find room.
  roster({ rest, parts }, { x, y, width, height }, size) {
    const { ctx, colours, atlas } = this
    ctx.font = font(colours, size)
    ctx.fillStyle = colours.ink2
    ctx.textBaseline = 'middle'
    const names = rest.filter((id) => parts.includes(id)).map((id) => labelOf(atlas, id))
    lines(ctx, names.join(', '), width, Math.max(1, Math.floor(height / (size * 1.5)))).forEach((words, i) => ctx.fillText(words, x, y + size * (0.6 + i * 1.5)))
  }

  // aired are the links that go through the air now, as the blocks show them: {from, to, way, weight, wrong}, way being
  // 'uses', 'used', 'felt', 'new' or 'gone'. They are those one looks at, or in a comparison all that came and went.
  // They are gathered again only when a folder opens or closes: there may be thousands.
  aired() {
    const { look, atlas, opened } = this
    const { lit, show } = look
    const changes = look.mode === 'changes'
    const some = lit?.uses.size || lit?.used.size ? [[lit.tone ?? 'uses', lit.uses], ['used', lit.used]] : changes && !lit?.dims ? [['', atlas.once('news', () => atlas.links.filter((link) => link.was))]] : []
    const key = opened.join('\n')
    if (this.air?.key === key && this.air.lit === lit && this.air.atlas === atlas && this.air.show === show) return this.air.all
    // Where a file is open, its functions say who of them it is.
    const finer = (link) => {
      const own = atlas.inner.get(link)?.filter((one) => !changes || !link.was || one.was === link.was)
      return own?.length ? own : [link]
    }
    const between = (blockOf) => {
      const all = new Map()
      for (const [said, links] of some) {
        for (const link of [...links].flatMap(finer)) {
          const way = (changes && link.was) || said
          if ((way === 'new' && show === 'before') || (way === 'gone' && show === 'after')) continue
          const [from, to] = [blockOf(link.from), blockOf(link.to)]
          if (!from || !to || from === to || atlas.holds(from, to) || atlas.holds(to, from)) continue
          const pair = `${way}\n${from}\n${to}`
          const one = all.get(pair) ?? all.set(pair, { from, to, way, weight: 0, wrong: false }).get(pair)
          one.weight++
          one.wrong ||= show !== 'before' && !!look.wrong?.links.has(link)
        }
      }
      return all
    }
    let all = between((path) => this.blockOf(path))
    const wide = all.size > MANY ? opened.filter((id) => id !== '' && lit?.whole.has(id)) : []
    if (wide.length) all = between((path) => {
      const id = this.blockOf(path)
      return id && (wide.find((one) => atlas.holds(one, id)) ?? id)
    })
    // The strongest are drawn last, over the others.
    this.air = { key, lit, atlas, show, all: [...all.values()].sort((a, b) => a.weight - b.weight).slice(-90) }
    return this.air.all
  }
  // bows draws them, from roof to roof: over all that stands between.
  bows() {
    if (this.standing < 0.05) return
    const all = this.aired()
    if (!all.length) return
    const { colours, cards } = this
    // Many of them are thinner and fainter: together they would hide what they join.
    const few = Math.min(1, 24 / all.length)
    const [thin, quiet] = [0.4 + 0.6 * few, 0.5 + 0.5 * few]
    this.top.push(() => {
      const wrongs = []
      for (const { from, to, way, weight, wrong } of all) {
        if (!cards.has(from) || !cards.has(to)) continue
        const colour = { uses: colours.uses, used: colours.used, felt: colours.felt, new: colours.newLine, gone: colours.goneLine }[way]
        const at = this.bow(cards.get(from), cards.get(to), { colour, width: Math.min(3.4, 1.3 + Math.log2(weight) * 0.45) * thin, alpha: 0.92 * quiet * this.standing, dash: way === 'gone' ? [6, 5] : null })
        this.trails.push({ at: way === 'felt' ? (share) => at(1 - share) : at, long: at.long, colour })
        if (wrong) wrongs.push(at(0.5))
      }
      if (!this.look.flow) this.flags()
      for (const place of wrongs) super.warn({ points: [[0, 0], [0, 0]] }, ...place, 1)
    })
  }

  // bow is one of them, and answers the place on it at a share of its way.
  bow(from, to, { colour, width, alpha = 1, dash = null, turn = 0 }) {
    const { ctx, standing } = this
    const middle = ({ at }) => [at.x + at.width / 2, at.y + at.height / 2]
    const [a, b] = [middle(from), middle(to)]
    const far = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    // It leaves a roof at the edge where it goes to, and comes to one at the edge it comes from: no name is written over.
    const off = ({ at, part }) => Math.min(...[at.width, at.height].map((long, k) => (long / 2 - (part.kind === 'thing' ? 0 : Math.min(4, long * 0.1))) / Math.max(0.01, Math.abs(b[k] - a[k]))), 0.5)
    const [p, q] = [off(from), off(to)]
    const [one, two] = [[a[0] + (b[0] - a[0]) * p, a[1] + (b[1] - a[1]) * p, from.high], [b[0] - (b[0] - a[0]) * q, b[1] - (b[1] - a[1]) * q, to.high]]
    const top = Math.max(from.high, to.high) + Math.min(220, far * 0.36) * (1 + turn * 0.4) + 10
    const [start, end] = [this.seenAt(...one), this.seenAt(...two)]
    // Seen from above there is no height to bow in: there it does so to its side.
    const [up, side] = [this.seenAt((one[0] + two[0]) / 2, (one[1] + two[1]) / 2, top), bent(start, end, turn)]
    const over = [0, 1].map((k) => up[k] * standing + side[k] * (1 - standing))
    this.window()
    ctx.save()
    ctx.globalAlpha = alpha
    ctx.strokeStyle = ctx.fillStyle = colour
    ctx.lineWidth = width
    if (dash) ctx.setLineDash(dash)
    ctx.beginPath()
    ctx.moveTo(...start)
    ctx.quadraticCurveTo(...over, ...end)
    ctx.stroke()
    ctx.setLineDash([])
    ctx.beginPath()
    ctx.arc(...start, width * 1.05, 0, Math.PI * 2)
    ctx.fill()
    this.tip(end, Math.atan2(end[1] - over[1], end[0] - over[0]), 6 + width * 1.7)
    ctx.restore()
    return Object.assign(bowed(start, over, end), { long: Math.hypot(end[0] - start[0], end[1] - start[1]) + Math.hypot(over[0] - (start[0] + end[0]) / 2, over[1] - (start[1] + end[1]) / 2) })
  }

  // A flow goes from roof to roof the same way.
  shown(path) {
    const id = path ? this.blockOf(path) : null
    return id && { id, card: this.cards.get(id) }
  }
  leap(from, to, how) {
    return Object.assign(this.bow(from.card, to.card, how), { seen: () => true })
  }
  corners({ card: { at, high } }) {
    return [[at.x, at.y], [at.x + at.width, at.y], [at.x, at.y + at.height], [at.x + at.width, at.y + at.height]].map(([x, y]) => this.seenAt(x, y, high))
  }
  roof(one) {
    const all = this.corners(one)
    const [x, y] = [0, 1].map((i) => Math.min(...all.map((place) => place[i])))
    return { x, y, width: Math.max(...all.map(([a]) => a)) - x, height: Math.max(...all.map(([, b]) => b)) - y }
  }
  brow(one) {
    // On the roof's corner to the right: at the one behind stands the name of its folder. While the map is turned it goes
    // from one corner to the next along the edge between them.
    const all = this.corners(one)
    const most = Math.max(...all.map(([x]) => x))
    const near = all.map(([x]) => Math.exp((x - most) / 4))
    const sum = near.reduce((a, b) => a + b)
    const flat = super.brow({ box: this.roof(one) })
    this.window()
    return flat.map((from, k) => from + (all.reduce((so, corner, i) => so + corner[k] * near[i], 0) / sum - from) * this.standing)
  }
  flow(flow, at) {
    this.window()
    super.flow(flow, at)
  }

  trail() {}

  // paintOf: what is looked at goes through the air (bows), so its road on the ground is only a trace of it.
  paintOf(road, line, state) {
    const paint = super.paintOf(road, line, state)
    if (paint && (this.look.flow || (this.look.mode === 'changes' && road.was) || (this.look.lit && this.way(road, state)))) return { ...paint, alpha: paint.alpha * (1 - 0.62 * this.standing), wide: 1 }
    return paint
  }

  // warn stands where a road does something wrong, and looks at who looks at the map; on one that goes through the air it
  // stands up there (bows).
  warn(line, x, y, unit) {
    if (this.standing >= 0.05 && this.aired().some((one) => one.wrong)) return
    const { points } = line
    const i = points.length >> 1
    const [px, py] = this.seenAt(x + ((points[i - 1][0] + points[i][0]) / 2) * unit, y + ((points[i - 1][1] + points[i][1]) / 2) * unit)
    this.window()
    super.warn({ points: [[0, 0], [0, 0]] }, px, py, unit)
  }
}

// holds says whether a place lies on a roof, by one of its corners and the two next to that.
export function holds([[ax, ay], [bx, by], [cx, cy]], [x, y]) {
  const whole = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
  const [along, down] = [((x - ax) * (cy - ay) - (y - ay) * (cx - ax)) / whole, ((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / whole]
  return along >= 0 && along <= 1 && down >= 0 && down <= 1
}
// crosses says whether a line from a place on goes over a box.
export function crosses({ x, y, width, height }, [px, py], [dx, dy]) {
  let [from, to] = [0, 1]
  for (const [at, by, low, high] of [[px, dx, x, x + width], [py, dy, y, y + height]]) {
    if (Math.abs(by) < 1e-9) {
      if (at < low || at > high) return false
      continue
    }
    const [a, b] = [(low - at) / by, (high - at) / by]
    from = Math.max(from, Math.min(a, b))
    to = Math.min(to, Math.max(a, b))
  }
  return from <= to
}
// topOf is how far up a shape goes between two places from left to right; Infinity where it is beside them.
export function topOf(shape, left, right) {
  let top = Infinity
  shape.forEach(([ax, ay], i) => {
    const [bx, by] = shape[(i + 1) % shape.length]
    const [from, to] = [Math.max(left, Math.min(ax, bx)), Math.min(right, Math.max(ax, bx))]
    if (from > to) return
    const at = (x) => (ax === bx ? Math.min(ay, by) : ay + ((by - ay) * (x - ax)) / (bx - ax))
    top = Math.min(top, at(from), at(to))
  })
  return top
}

// ordered are parts of a folder from the back to the front.
export function ordered(parts, map, { down, right }) {
  const name = `${down} ${right}`
  map.orders ??= new Map()
  if (!map.orders.has(name)) {
    const place = (one, two) => (map.boxes.get(one).row - map.boxes.get(two).row) * (down ? 1 : -1) || (map.boxes.get(one).x - map.boxes.get(two).x) * (right ? 1 : -1)
    map.orders.set(name, [...parts].sort(place))
  }
  return map.orders.get(name)
}

// cast is the shape a block throws on the ground: its foot moved, and all between.
function cast(ctx, { x, y, width, height }, r, dx, dy) {
  const far = Math.hypot(dx, dy)
  if (far < 0.4) return
  // The two places of its outline that are furthest to either side of the way.
  const side = (nx, ny) => [(nx > 0 ? x + width - r : x + r) + nx * r, (ny > 0 ? y + height - r : y + r) + ny * r]
  const [a, b] = [side(-dy / far, dx / far), side(dy / far, -dx / far)]
  ctx.moveTo(...b)
  ctx.lineTo(b[0] + dx, b[1] + dy)
  ctx.lineTo(a[0] + dx, a[1] + dy)
  ctx.lineTo(...a)
  ctx.closePath()
  ctx.roundRect(x + dx, y + dy, width, height, r)
}

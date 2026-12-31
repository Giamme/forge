// paint-over.js: what a hand that paints (painting.js) shows over the body, and over its texture laid flat: how far the brush
// reaches, the line that Shift would draw, and where clone takes from.
import { nothing, svg } from '../~kit/html.js'
import { alike } from '../doc/fields.js'
import { moved } from '../geo/vec.js'
import { DRAWS, WORKS } from './paint-tools.js'

const pathOf = (spots) => `M${spots.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}`
const ringOf = (spots) => (spots.length > 2 ? `${pathOf(spots)}Z` : '')
// cross marks a place of the view, with a dark border so that it shows on everything.
const cross = (spot) => (spot ? [' halo', ''].map((kind) => svg`<path class=${`ring${kind}`} d=${`M${spot[0] - 7} ${spot[1]}h14M${spot[0]} ${spot[1] - 7}v14`}/>`) : nothing)
const dot = (spot, style) => (spot ? svg`<circle class="paint-dot" cx=${spot[0]} cy=${spot[1]} r="4" style=${style}/>` : nothing)

// fillOf is what shows in the middle of the brush: its colour, or on a mask whether it puts on or takes away.
function fillOf({ own, works, erases }) {
  if (own.tool in WORKS || (erases && !works.masks)) return 'fill:none'
  return `fill:${works.masks ? (erases ? '#000' : '#fff') : own.color}`
}

// sourceOf is the place that clone takes from. It goes along with the brush from where the first stroke of the layer began.
function sourceOf({ own, stroke, at, works: { layer } }) {
  if (own.tool !== 'clone' || !own.from) return null
  const begun = layer?.kind === 'clone' && alike(layer.from, own.from) ? layer.strokes[0]?.points[0] : null
  const first = begun ?? stroke?.points[0]
  return first ? own.from.map((n, k) => n + at.at[k] - first[k]) : own.from
}

// goesStraight says whether a press now would draw a line from where the last stroke ended.
const goesStraight = ({ own, stroke, last, ways }) => DRAWS.includes(own.tool) && !stroke && ways.keys.shift && Boolean(last)

export function overBody(hand) {
  const { at, held, own, stage, last } = hand
  if (!at || !held?.touch || own.tool === 'fill') return nothing
  const spotOf = (place) => stage.spot(moved(at.copy.matrix, place))
  const radius = hand.stroke?.radius ?? hand.radius(at)
  const ring = ringOf(held.ring(at, radius))
  const straight = goesStraight(hand) ? (held.touch.along?.(last.at, at.at) ?? [last.at, at.at]).map(spotOf).filter(Boolean) : []
  const source = sourceOf(hand)
  return svg`${cross(source && spotOf(source))}<path class="ring halo" d=${ring}/><path class="ring" d=${ring}/>
    ${straight.length > 1 ? svg`<path class="ring from" d=${pathOf(straight)}/>` : nothing}
    ${DRAWS.includes(own.tool) && own.soft > 0.05 ? svg`<path class="ring in" d=${ringOf(held.ring(at, radius * Math.max(0.05, 1 - own.soft), 32))}/>` : nothing}${dot(spotOf(at.at), fillOf(hand))}`
}

export function overFlat(hand, flat) {
  const { at, own, held, last } = hand
  if (!at || !flat.flat || own.tool === 'fill') return nothing
  const spotOf = (place) => {
    const found = flat.to(place)
    return found && flat.spot(found)
  }
  const radius = hand.stroke?.radius ?? hand.radius(at)
  const spot = spotOf(at.at)
  const from = goesStraight(hand) ? spotOf(last.at) : null
  const source = sourceOf(hand)
  return svg`${from && spot ? svg`<path class="ring from" d=${pathOf([from, spot])}/>` : nothing}${cross(source && spotOf(source))}
    ${flat.line(held.circle(at, radius).map(({ at: place }) => flat.to(place)), { closed: true })}${dot(spot, fillOf(hand))}`
}

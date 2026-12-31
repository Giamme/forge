// paint-tools.js: what a brush can be, what it can be told, and how that is written down: in a layer how it looks, in a stroke
// how it goes. painting.js has the hand that works with it.
import { alike } from '../doc/fields.js'
import { PAINTS } from '../paint/fields.js'

export const USUAL = { tool: 'brush', color: '#c7382c', roughness: null, metalness: null, height: null, opacity: 1, strength: 1, soft: 0.4, size: 36, wide: null, mirror: [], scope: 'side', file: null, text: '', sides: 'both', pane: 'materials', tip: null, stencil: null, from: null, width: {} }
export const TOOLS = { brush: 'Brush', erase: 'Eraser', smudge: 'Smudge', blur: 'Blur', sharpen: 'Sharpen', clone: 'Clone', fill: 'Fill', decal: 'Picture', text: 'Words' }
export const SCOPES = { all: 'All of it', side: 'A whole side', part: 'What hangs together', face: 'One face', picked: 'What is picked in Mesh' }
// What goes along a line: paint, the eraser, and what works on all that lies beneath it, each a layer of its own kind.
export const WORKS = { smudge: 'Smudge', blur: 'Blur', sharpen: 'Sharpen', clone: 'Clone' }
export const SPREADS = { blur: 0.012, sharpen: 0.005 } // of the length of the body: how far these two look around
export const DRAWS = ['brush', 'erase', ...Object.keys(WORKS)]
export const GOES_THROUGH = ['brush', 'fill', 'text'] // what a stencil is for

const LOOK = ['color', 'roughness', 'metalness', 'height', 'opacity', 'stencil', 'from', 'width', 'only']
// lookOf is what a layer says of how it looks: only what is not as usual.
export const lookOf = (own) => ({ color: own.color, ...Object.fromEntries(['roughness', 'metalness', 'height'].filter((key) => own[key] !== null).map((key) => [key, own[key]])), ...(own.opacity === 1 ? {} : { opacity: own.opacity }), ...(own.stencil ? { stencil: own.stencil } : {}) })
// through is the same for what is no stroke: there a stencil is a mask by its pattern.
export const through = ({ stencil, ...own }) => ({ ...lookOf({ ...own, stencil: null }), ...(stencil ? { mask: [{ by: 'pattern', pattern: stencil }] } : {}) })
// brushOf is the other way round: a brush that goes on as a layer looks.
export const brushOf = (layer) => ({ color: layer.color ?? PAINTS.strokes.base.color, roughness: layer.roughness ?? null, metalness: layer.metalness ?? null, height: layer.height ?? null, opacity: layer.opacity ?? 1, stencil: layer.stencil ?? null })

// strokeOf is a stroke of the brush as it is written down.
export const strokeOf = (own, points, radius, erase = false) => ({ points, radius, ...(own.soft === 0.4 ? {} : { soft: own.soft }), ...(own.strength === 1 ? {} : { strength: own.strength }), ...(erase ? { erase } : {}), ...(own.tip ? { tip: own.tip } : {}), ...(own.mirror.length ? { mirror: [...own.mirror] } : {}) })

// looksAs says whether a layer of strokes is what a brush would make, so that the next one goes into it as well.
export const looksAs = (layer, look) => LOOK.every((key) => alike(layer[key] ?? null, look[key] ?? null))

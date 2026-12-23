// held.js: the elements that must stay as they are in their own numbers, wherever they are to stand: one that a <use>
// draws again in another place, as the others would go along with it, and one that an animation moves, as that says where
// it goes in those numbers. What is done to where such an element is, is done to a group around it.
import { drawnKids, isGroup, kindOf, targetOf } from './measure.js'
import { stylesOf } from './style.js'
import { attr, isElement } from './xml.js'

const PLACES = /^(transform|d|points|x|y|width|height|cx|cy|r|rx|ry|x1|y1|x2|y2)$/

const known = new WeakMap()
function of(drawing) {
  if (known.has(drawing)) return known.get(drawing)
  const [uses, all, moving, lively] = [new Map(), new Map(), new Set(), new Set()]
  const add = (map, target, node) => map.set(target, [...(map.get(target) ?? []), node])
  for (const node of drawing.elements.values()) {
    const kind = kindOf(node)
    if (/^(use|textPath|mpath)$/.test(kind)) {
      const target = targetOf(drawing, node)
      if (target) for (const map of kind === 'use' ? [uses, all] : [all]) add(map, target, node)
    } else if (/^(animate\w*|set)$/.test(kind)) {
      const target = targetOf(drawing, node) ?? node.parent
      lively.add(target)
      if (/^animate(Transform|Motion)$/.test(kind) || PLACES.test(attr(node, 'attributeName') ?? '')) moving.add(target)
    }
  }
  // An animation of the drawing's styles turns and moves things about places of the page.
  const styles = stylesOf(drawing)
  if (styles.sheets.some(({ text }) => /@keyframes/.test(text)) || [...drawing.elements.values()].some((node) => /animation/.test(attr(node, 'style') ?? ''))) {
    for (const node of drawing.elements.values()) if (['animation', 'animation-name'].some((name) => styles.said(node, name))) for (const some of [moving, lively]) some.add(node)
  }
  const found = { uses, all, moving, lively }
  known.set(drawing, found)
  return found
}

// shownBy lists what draws again what: Map(element -> the ones that do). after counts what goes by an element's shape
// too: words on a path, what moves along one.
export const shownBy = (drawing, { after = false } = {}) => of(drawing)[after ? 'all' : 'uses']

// animated says that something of an element changes with time.
export const animated = (drawing, node) => of(drawing).lively.has(node)

// stays says that an element must keep its own numbers, and holds that something in a group must.
export const stays = (drawing, node) => of(drawing).uses.has(node) || of(drawing).moving.has(node)
export function holds(drawing, node) {
  const { uses, moving } = of(drawing)
  const any = (one) => drawnKids(one).some((kid) => stays(drawing, kid) || (isGroup(kid) && any(kid)))
  return uses.size + moving.size > 0 && isGroup(node) && any(node)
}

// alone is the group that an element stands in by itself, with nothing that would go along with it; null where it has
// none.
function alone(drawing, node) {
  const { parent } = node
  if (parent === drawing.root || kindOf(parent) !== 'g' || drawnKids(parent).length > 1 || stays(drawing, parent)) return null
  return ['clip-path', 'mask', 'filter'].some((name) => stylesOf(drawing).said(parent, name)) ? null : parent
}

// held gives each element that must stay as it is a group to stand in, and answers the keys with those groups in their
// place.
export function held(draft, keys) {
  const which = ({ drawing }) => keys.map((key) => drawing.get(key)).filter((node) => node && node !== drawing.root && stays(drawing, node))
  const bare = which(draft).filter((node) => !alone(draft.drawing, node))
  if (bare.length) enclose(draft, bare.map((node) => node.key))
  const own = new Map(which(draft).map((node) => [node.key, alone(draft.drawing, node).key]))
  return [...new Set(keys.map((key) => own.get(key) ?? key))]
}

// enclose puts each of some elements in a group of its own.
export const enclose = (draft, keys) => draft.do((change, drawing) => keys.forEach((key) => change.group([drawing.get(key)], '<g>')))

// store puts texts of elements in the drawing's <defs>, where nothing is drawn.
export function store(change, texts) {
  const { root } = change.drawing
  const defs = root.kids.find((kid) => isElement(kid) && kindOf(kid) === 'defs')
  if (defs) change.insert(defs, Infinity, texts)
  else change.insert(root, 0, [{ open: '<defs>', close: '</defs>', parts: texts }])
}

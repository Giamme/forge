// words.js: drawings as an AI reads them: a project's, the elements of one, what is wrong with it. A line begins with what
// to call the thing by in the next tool call.
import { colorsOf } from '../doc/colors.js'
import { said } from '../doc/family.js'
import { hasLock } from '../doc/lock.js'
import { boxOf, drawnKids, fontOf, isDrawn, isGroup, isShape, kindOf, targetOf, viewOf, wordsOf } from '../doc/measure.js'
import { selectorOf } from '../doc/names.js'
import { stylesOf } from '../doc/style.js'
import { attr, isElement } from '../doc/xml.js'
import { plain } from '../geo/number.js'
import { bytes, sizeWords } from '../view/words.js'

const D = 90 // characters of a path's d in a line
const NAMES = 400 // drawings of one folder called by name

export const clip = (text, most) => (text.length > most ? `${text.slice(0, most - 1).trimEnd()}…` : text)
export const quoted = (text, most = 60) => `"${clip(String(text).replace(/\s+/g, ' ').trim(), most)}"`
export const count = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`
export const listed = (names, most = 12) => `${names.slice(0, most).join(', ')}${names.length > most ? ` and ${names.length - most} more` : ''}`
export const homeOf = (folder) => folder || 'the project’s own folder'
const boxSay = (box) => (box ? `${plain(box.width)}×${plain(box.height)} at ${plain(box.x)},${plain(box.y)}` : 'not drawn')

// ---- one drawing

// paintSay is how an element is painted: what it says itself for a group, what is seen for a shape.
function paintSay(drawing, node) {
  const styles = stylesOf(drawing)
  const own = (name) => (isGroup(node) ? styles.said(node, name)?.value : styles.get(node, name))
  const [fill, stroke] = [own('fill'), own('stroke')]
  const words = []
  if (fill && fill !== 'none') words.push(`fill ${fill}`)
  if (stroke && stroke !== 'none') words.push(`stroke ${stroke} ${own('stroke-width') ?? 1}`)
  if (!isGroup(node) && !words.length) words.push('no paint')
  for (const name of ['opacity', 'display', 'visibility', 'clip-path', 'mask', 'filter']) {
    const value = styles.said(node, name)?.value
    if (value && !/^(1|none|visible|inline)$/.test(value)) words.push(`${name} ${value}`)
    else if (name === 'display' && value === 'none') words.push('hidden')
  }
  return words
}

// lineOf is an element in a line.
export function lineOf(drawing, node, name = selectorOf(drawing, node)) {
  const kind = kindOf(node)
  if (!isDrawn(node)) return `${name}: ${kind}${attr(node, 'id') ? '' : ', without an id'}`
  const words = [boxSay(boxOf(drawing, node)), ...paintSay(drawing, node)]
  if (kind === 'text') words.unshift(quoted(wordsOf(node)), `${fontOf(drawing, node).family.split(',')[0]} ${plain(fontOf(drawing, node).size)}`)
  if (kind === 'use') words.unshift(`of #${attr(targetOf(drawing, node) ?? node, 'id') ?? '?'}`)
  if (isGroup(node)) words.unshift(`holds ${drawnKids(node).length}`)
  if (hasLock(node)) words.push('locked by the user')
  if (attr(node, 'transform')) words.push(`transform ${clip(attr(node, 'transform'), 60)}`)
  if (kind === 'path') words.push(`d ${clip((attr(node, 'd') ?? '').replace(/\s+/g, ' ').trim(), D)}`)
  return `${name}: ${kind}, ${words.join(', ')}`
}

// outline is an element and what it holds, a line each.
export function outline(drawing, node, { depth = 12, most = 160 } = {}) {
  const lines = []
  let left = 0
  const go = (one, deep) => {
    if (lines.length >= most) return void left++
    lines.push('  '.repeat(deep) + lineOf(drawing, one))
    const kids = one.kids.filter(isElement)
    if (kids.length && deep >= depth) return void lines.push(`${'  '.repeat(deep + 1)}… ${count(kids.length, 'element')} in it`)
    // Of the definitions only what they are is said: what they hold draws nothing by itself.
    for (const kid of kids) if (isDrawn(kid) || /^(defs|style|title|desc)$/.test(kindOf(kid))) (kindOf(kid) === 'defs' ? defs : go)(kid, deep + 1)
  }
  const defs = (one, deep) => {
    const kids = one.kids.filter(isElement)
    if (kids.length) lines.push(`${'  '.repeat(deep)}defs: ${listed(kids.map((kid) => `${kindOf(kid)}${attr(kid, 'id') ? ` #${attr(kid, 'id')}` : ''}`), 24)}`)
  }
  if (node === drawing.root) for (const kid of node.kids.filter(isElement)) (kindOf(kid) === 'defs' ? defs : go)(kid, 0)
  else go(node, 0)
  if (left) lines.push(`… and ${left} more: read one element, by element`)
  return lines.join('\n')
}

export const colorsSay = (colors) => colors.map(({ key, value, count: n }) => `${key === 'currentcolor' ? 'currentColor (the colour of the text around it)' : value}: ${n}×`)

// headOf is a drawing in a line.
export function headOf(path, drawing) {
  const view = viewOf(drawing)
  const n = [...drawing.elements.values()].filter(isShape).length
  const at = view.said && (view.x || view.y) ? `, its viewBox begins at ${plain(view.x)},${plain(view.y)}` : ''
  const colors = colorsOf(drawing).map((one) => (one.key === 'currentcolor' ? 'currentColor' : one.value))
  return `${path}: ${sizeWords(view)}${at}, ${count(n, 'shape')}, ${bytes(new Blob([drawing.text]).size)}${colors.length ? `, in ${listed(colors, 8)}` : ''}`
}

// ---- what is wrong

const LAMPS = { fail: 'broken', warn: 'wrong elsewhere', info: 'could be better' }

// problemsSay are the problems of one drawing, each with the id that mend takes.
export const problemsSay = (problems) => problems.map((one) => `- ${LAMPS[one.lamp]}: ${one.say}${mended(one)}`)
const mended = ({ id, title, ground }) => (title ? ` mend "${id}" does: ${title}.` : ground ? ` copy with ground ${ground} makes one that is seen there.` : '')

// checkSay are those of many: each problem once, with the drawings that have it.
export function checkSay(all) {
  const found = new Map()
  for (const { path, problems } of all) {
    for (const one of problems) {
      const key = `${one.id} ${one.say}`
      if (!found.has(key)) found.set(key, { ...one, paths: [] })
      found.get(key).paths.push(path)
    }
  }
  const order = Object.keys(LAMPS)
  const list = [...found.values()].sort((a, b) => order.indexOf(a.lamp) - order.indexOf(b.lamp) || b.paths.length - a.paths.length)
  return list.map((one) => `- ${LAMPS[one.lamp]}: ${one.say}${mended(one)}\n  ${listed(one.paths, 30)}`)
}

// ---- an app's icons

const PARTS = { mark: 'its mark alone (part all takes all of it)', all: 'all of it', name: 'its name alone' }
const percent = (share) => `${Math.round(share * 100)}%`
// planSay is how icons are made of a drawing (doc/tile.js).
export function planSay(source, plan) {
  const bare = plan.tab === 'bare' || (plan.lifts && source.bleeds)
  return [
    source.parts ? `Of the logo: ${PARTS[source.part]}.` : '',
    source.own ? `It has a ground of its own, which ${plan.lifts ? 'fills the icon' : 'stands in the icon as it is drawn'}.` : '',
    `Ground ${plan.ground}${source.takesInk ? `, currentColor on it ${plan.ink}` : ''}. Space ${percent(plan.room)}, corners ${percent(plan.round)}.`,
    bare ? `In a tab bare${plan.tint && (source.takesInk || source.dyes) ? `, in ${plan.tint}` : ''}${plan.adapts ? ', light in a dark one' : ''}${plan.thick ? ', with thicker lines' : ''}.` : `In a tab on its ground${plan.thick ? ', with thicker lines' : ''}.`,
  ].filter(Boolean).join(' ')
}
export const filesSay = (files) => files.map(({ path, px, sizes, about }) => `- ${path}${sizes || px ? ` (${sizes?.join(', ') ?? px} px)` : ''}: ${about}`)
export const textsSay = (texts) => texts.flatMap(({ title, path, about, text }) => [`${path ?? title}. ${about}`, text.trimEnd()])

// ---- a project's

// foldersSay are drawings by their folders, each with what its drawings share.
export function foldersSay(library, entries) {
  const folders = new Map()
  for (const entry of entries) folders.set(entry.folder, [...(folders.get(entry.folder) ?? []), entry])
  return [...folders].map(([folder, all]) => {
    const set = library.set(folder)
    const names = all.map((entry) => entry.name).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
    const apart = all.filter((entry) => library.stray(entry))
    return [
      `${homeOf(folder)} (${all.length})${set ? `, most of them ${said(set)}` : ''}`,
      `  ${listed(names, NAMES)}`,
      ...(apart.length ? [`  Unlike the others there: ${listed(apart.map((entry) => entry.name), 20)}`] : []),
    ].join('\n')
  })
}

const ENGINES = { tracer: 'traced', model: 'drawn by the small model', ai: 'drawn by an AI' }
// takeSay is a result in a line.
export const takeSay = ({ id, title, engine, by, about, from, why, kept }) => `- ${id} ${quoted(title)}: ${ENGINES[engine] ?? 'drawn'}${engine === 'ai' && by ? ` (${by})` : ''}${from ? ` from ${from}` : ''}${why ? ', not done' : ''}${about ? `, for ${quoted(about, 120)}` : ''}${kept ? `. Kept as ${kept}` : ''}`

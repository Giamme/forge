// wide-fields.js: controls for the fields that hold more than a number or a word: which faces a change is about, a way, an
// object, a list of things with fields of their own. fields.js has the others, and asks here for these.
import { html, live, nothing, typing } from '../~kit/html.js'
import { alike, filled } from '../doc/fields.js'
import { find, kindOf, walk } from '../doc/scene.js'
import { PARTS, sizeOf } from '../geo/parts.js'
import { piecesOf } from '../geo/shapes.js'
import { WAYS } from '../geo/select.js'
import { sectionOf } from '../geo/sweep.js'
import { round, rounded } from '../geo/vec.js'
import { SAYS } from '../paint/formula.js'
import { Outline } from './outline.js'
import { choice, control, labelOf, number, part, row, text, three } from './fields.js'
import { LINES } from './flowing.js'
import { LAID } from './laying.js'

const MANY = 8 // of a long list that are shown until somebody wants to see the rest
const NAMED = ['up', 'down', 'front', 'back', 'left', 'right']
const cap = (words) => words[0].toUpperCase() + words.slice(1)
const at = (p) => p.map((n) => round(n, 2)).join(', ')
const count = (n, one) => `${n.toLocaleString('en')} ${one}${n === 1 ? '' : 's'}`

// saysChoice tells in words what a choice (geo/select.js) means, for whoever reads the list of changes.
export function saysChoice(said) {
  if (!said) return 'All of it'
  if (typeof said === 'string') return said === 'all' ? 'All of it' : said
  const { soft, grow, not, any, outline, every, within: _, radius, ...rest } = said
  const words = {
    all: () => 'all of it',
    facing: (way) => `what looks ${typeof way === 'string' ? { front: 'to the front', back: 'to the back', left: 'left', right: 'right' }[way] ?? way : `toward ${at(way)}`}`,
    box: () => 'what lies in a box',
    near: (p) => (radius === undefined ? `the one nearest to ${at(p)}` : `within ${round(radius, 3)} m of ${at(p)}`),
    loop: (p) => `the loop at ${at(p)}`,
    ring: (p) => `the band at ${at(p)}`,
    part: (p) => `all that hangs together at ${at(p)}`,
    side: (p) => `the side at ${at(p)}`,
    sharp: (n) => `edges sharper than ${n}°`,
    rim: (p) => (Array.isArray(p) ? `the open rim at ${at(p)}` : 'open rims'),
    tag: (name) => ({ new: 'what the change before made', around: 'the walls that the change before made' })[name] ?? [name].flat().join(', '),
    mark: (name) => `the mark ${[name].flat().join(', ')}`,
    material: (name) => `what has ${[name].flat().join(', ')}`,
    faces: (list) => `${count(list.length, 'face')} by number`,
    points: (list) => `${count(list.length, 'point')} by number`,
  }
  const parts = Object.entries(rest).map(([key, value]) => words[key]?.(value) ?? key)
  if (any) parts.push(any.length > 3 ? `${any.length} places` : any.map((one) => lower(saysChoice(one))).join(', and '))
  let out = parts.join(', and ') || 'all of it'
  if (outline) out = `the outline of ${out}`
  if (every) out = `each ${every}. of ${out}`
  if (not) out = parts.length ? `${out}, but not ${lower(saysChoice(not))}` : `all but ${lower(saysChoice(not))}`
  if (grow) out += grow > 0 ? `, and ${count(grow, 'row')} round it` : `, less ${count(-grow, 'row')}`
  if (soft) out += `, fading out over ${round(soft, 3)} m`
  return cap(out)
}
const lower = (words) => words[0].toLowerCase() + words.slice(1)

// bodies are the objects of a scene that have one, but for what `without` is or lies in.
export function bodies(scene, without = null) {
  const out = []
  walk(scene, (one) => {
    if (one.name === without) return false
    if (['shape', 'join', 'file', 'group'].includes(kindOf(one))) out.push(one.name)
    return !one.join
  })
  return out
}

// tidy leaves out of something with fields what is as it is when nothing is said.
export const tidy = (fields, one) => Object.fromEntries(Object.entries(one).filter(([key, value]) => value !== undefined && (!fields[key] || !alike(value, fields[key].of))))

const less = (title, run) => html`<button type="button" class="fd-tool" aria-label=${title} data-tip=${title} @click=${run}><fd-icon name="x" size="12"></fd-icon></button>`
const more = (title, run) => html`<button type="button" class="fd-key wide-key" data-size="small" @click=${run}><fd-icon name="plus" size="13"></fd-icon>${title}</button>`

const CLOUDS = 'smooth(0.4, 0.6, noise(x*8, y*8, z*8))' // what a formula begins with
const curves = new Map() // whose -> the curve that is drawn on
const BLACK_TO_WHITE = [[0, '#000000'], [1, '#ffffff']] // prettier-ignore
const opened = new Set() // the long lists that somebody wants to see all of
const cutOff = (list, of, draw) => (list.length > MANY && !opened.has(of) ? html`<button type="button" class="fd-key wide-key" data-size="small" data-variant="ghost" @click=${() => (opened.add(of), draw?.())}>And ${list.length - MANY} more</button>` : nothing)
const shownOf = (list, of) => (opened.has(of) ? list : list.slice(0, MANY))

// grouped sorts the names of what a person can have by what of it they are about: [[title, names]].
const ABOUT = [['Ears', /^ear/], ['Nose', /^nos/], ['Mouth', /^(mouth|upper lip|lower lip|lip|cupid|philtrum|dimples|smile)/], ['Brows and eyes', /^(brow|eye|lid)/], ['Cheeks, chin and jaw', /^(cheek|chin|jaw)/], ['Head', /^(head|forehead|temples|skull)/], ['Neck', /^(neck|double)/], ['Arms and hands', /^(upper arms|lower arms|shoulders muscle|hand|finger)/], ['Legs and feet', /^(thighs|calves|knock|feet)/], ['Body', /./]] // prettier-ignore
function grouped(names) {
  const out = new Map(ABOUT.map(([title]) => [title, []]))
  for (const name of names) out.get(ABOUT.find(([, is]) => is.test(name))[0]).push(name)
  return [...out].filter(([, list]) => list.length)
}

// wide is the control of such a field, or undefined where fields.js has one. studio is what a choice of objects and of what
// is picked goes by; adds gives the menu of what a list of kinds can have more of, where that is another one.
export function wide(field, { name, value, set, disabled, of, studio, adds, layers }) {
  const label = labelOf(name)
  const own = `${of} ${name}`
  const draw = () => studio?.draw('panes')
  switch (field.kind) {
    case 'way': {
      const named = typeof value === 'string'
      return html`<div class="wide-field">${choice({ label, disabled, value: value === null || value === undefined ? '' : named ? value : 'own', options: [...(field.of === null ? [{ value: '', title: 'Automatic' }] : []), ...NAMED.map((way) => ({ value: way, title: cap(way) })), { value: 'own', title: 'Another way' }], set: (way) => set(way === '' ? null : way === 'own' ? (named ? [...WAYS[value]] : [0, 1, 0]) : way) })}
        ${Array.isArray(value) ? three({ kind: 'point', name: label, value, step: 0.1, disabled, set }) : nothing}</div>`
    }
    case 'object': {
      const all = studio ? bodies(studio.scene, of.split('\n')[0]) : []
      return choice({ label, disabled, placeholder: 'Choose one', value, options: all.map((one) => ({ value: one, title: one })), set })
    }
    case 'names': {
      const list = value ?? []
      if (field.from?.every((one) => one.length === 1)) return html`<div class="fd-tools letters">${field.from.map((one) => html`<button type="button" class="fd-tool" aria-pressed=${list.includes(one)} aria-label=${`${label}: ${one}`} ?disabled=${disabled} @click=${() => set(list.includes(one) ? nullable(list.filter((other) => other !== one)) : [...list, one])}>${one.toUpperCase()}</button>`)}</div>`
      const all = field.from ?? (studio ? bodies(studio.scene, of.split('\n')[0]) : [])
      const pick = (event) => studio.bridge.menu(event.currentTarget, all.slice(0, 60).map((one) => ({ title: field.from ? labelOf(one) : one, checked: list.includes(one), run: () => studio.attempt(() => set(list.includes(one) ? nullable(list.filter((other) => other !== one)) : [...list, one])) })))
      return html`<button type="button" class="fd-key wide-key plain-key" data-size="small" aria-haspopup="menu" aria-label=${label} ?disabled=${disabled || !studio} @click=${pick}><span>${(field.from ? list.map(labelOf) : list).join(', ') || (field.from ? 'All' : 'None')}</span></button>`
    }
    case 'scale':
      return three({ kind: 'scale', name: label, value: Array.isArray(value) ? value : [value, value, value], step: 0.05, disabled, colours: false, set: (next, now) => set(next, now) })
    case 'pair':
      return html`<div class="three two">${['X', 'Y'].map((letter, i) => number({ label: letter, tip: `${label} ${letter}`, value: value[i], step: 0.1, disabled, set: (n, now) => n !== null && set(value.with(i, n), now) }))}</div>`
    case 'points': {
      const list = value ?? []
      const change = (next, now) => set(next.length >= (field.least ?? 0) && next.length ? next : null, now)
      const next = () => (list.length > 1 ? list.at(-1).map((n, k) => round(n * 2 - list.at(-2)[k], 4)) : [0, 0, 0])
      return html`<div class="wide-field"><ol class="points">${shownOf(list, own).map((point, i) => html`<li>${three({ kind: 'point', name: `${label} ${i + 1}`, value: point, step: 0.05, disabled, set: (to, now) => change(list.with(i, to), now) })}${disabled ? nothing : less(`Take point ${i + 1} away`, () => change(list.toSpliced(i, 1)))}</li>`)}</ol>
        ${cutOff(list, own, draw)}${disabled ? nothing : more('A point at its end', () => change([...list, next()]))}</div>`
    }
    case 'select': {
      const mesh = studio?.ways?.way === 'mesh' ? studio.ways.hand : null
      const take = () => studio.attempt(() => set(mesh.choice()))
      return html`<div class="wide-field choice-of"><p data-tip=${value ? JSON.stringify(value).slice(0, 300) : nothing}>${saysChoice(value)}</p>
        ${mesh?.picked.size && !disabled ? html`<button type="button" class="fd-key wide-key" data-size="small" @click=${take}>Take what is picked</button>` : nothing}
        <details class="more"><summary>As it is written</summary>${text({ value: value ? JSON.stringify(value) : '', of: own, label, disabled, set: (words) => set(words ? read(words) : null) })}</details></div>`
    }
    case 'list':
      // What a hand has painted is no list to read: how many there are says enough.
      if (field.item.points && field.item.erase) return html`<p class="fd-caption with-key">${count(value?.length ?? 0, 'stroke')} by hand</p>`
      return items(value ?? [], { of: own, disabled, draw, label, fresh: () => ({}), titleOf: (one, i) => [i + 1, sortsIn(field.item)?.names[sortOf(sortsIn(field.item), one)]].filter(Boolean).join('. '), set: (next, now) => set(nullable(next), now), page: (one, put, i) => lines(field.item, one, put, { of: `${own} ${i}`, disabled, studio, only: onlyOf(field.item, one) }) })
    case 'text':
      if (field.refers === 'picture') return pictured({ value, set, disabled, label, studio })
      // The layers below are there to choose from, and one that is not there any more where it is said.
      if (field.layer && layers) return choice({ label, disabled, placeholder: 'Choose a layer', value: value ?? '', options: [...new Set([...(value ? [value] : []), ...layers])].map((one) => ({ value: one, title: one })), set: (one) => set(one || null) })
      return field.check ? formula(field, { value, set, disabled, label, own, draw }) : undefined
    case 'profile':
      return name === 'curve' ? curve(value, { set, disabled, label, own, draw }) : undefined
    case 'ramp':
      return ramp(value, { set, disabled })
    case 'span':
      return span(value, { most: field.most ?? 3, set, disabled, label, usual: () => usualOf(studio, of) })
    case 'section': {
      const isOwn = value !== null && !field.from.includes(value)
      return html`<div class="wide-field">${choice({ label, disabled, value: isOwn ? 'own' : (value ?? ''), set: (next) => set(next === '' ? null : next === 'own' ? SQUARE : next), options: [...(field.of === null ? [{ value: '', title: 'As the others' }] : []), ...field.from.map((one) => ({ value: one, title: cap(one) })), { value: 'own', title: 'An outline of its own' }] })}
        ${isOwn ? text({ value: typeof value === 'string' ? value : JSON.stringify(value), of: own, label: `${label}, as a path`, disabled, set: (words) => set(words ? read(words) : null) }) : nothing}</div>`
    }
    case 'mix': {
      const has = Object.entries(value ?? {})
      const all = Object.entries(field.from)
      // One that is at 0 stays in the list, as somebody is just moving it, and as a fold at 0 is one that is not there.
      const put = (key, n, now) => {
        const { [key]: _, ...next } = value ?? {}
        if (n !== undefined) Object.assign(next, { [key]: n })
        set(Object.keys(next).length ? Object.fromEntries(all.map(([one]) => one).filter((one) => one in next).map((one) => [one, next[one]])) : null, now)
      }
      const fresh = (key) => ({ title: cap(key), run: () => studio.attempt(() => put(key, 0.5)) })
      const open = all.map(([key]) => key).filter((key) => value?.[key] === undefined)
      // A menu has a hundred entries at most, so of many one first says which part of the body they are about.
      const add = ({ currentTarget: from }) => studio.bridge.menu(from, all.length > 30 ? grouped(open).map(([title, keys]) => ({ title: `${title} …`, run: () => studio.bridge.menu(from, keys.map(fresh)) })) : open.map(fresh))
      // Most of it is within what people have: a slider goes that far, and on where somebody went on.
      const end = (n) => (n > 1 ? field.max : Math.min(1, field.max))
      const low = (n) => (n < -1 ? field.min : Math.max(-1, field.min))
      return html`<div class="wide-field ${has.length ? 'mix' : ''}">${has.map(([key, n]) => row(cap(key), html`<div class="mixed">${part({ value: n, set: (next, now) => put(key, next, now), min: low(n), max: end(n), least: field.min, most: field.max, label: cap(key), disabled })}${disabled ? nothing : less(`Without ${key}`, () => put(key, undefined))}</div>`, field.from[key]))}
        ${disabled || !open.length ? nothing : html`<button type="button" class="fd-key wide-key" data-size="small" aria-haspopup="menu" aria-label=${`Add to ${label.toLowerCase()}`} @click=${add}><fd-icon name="plus" size="13"></fd-icon>${has.length ? 'Another' : 'Add'}</button>`}</div>`
    }
    case 'pieces': {
      const whose = studio && find(studio.scene, of.split('\n')[0])?.object
      const tags = (whose && piecesOf(whose).tags) ?? Object.keys(value ?? {})
      const all = Object.keys(studio?.scene.materials ?? {})
      if (!tags.length) return html`<p class="fd-caption with-key">It is of one piece</p>`
      const put = (tag, name) => set(nothingIn({ ...value, [tag]: name || undefined }))
      return html`<div class="wide-field">${tags.map((tag) => row(cap(tag), choice({ label: `${cap(tag)} is of`, disabled, value: value?.[tag] ?? '', options: [{ value: '', title: 'As the part itself' }, ...[...new Set([...(value?.[tag] ? [value[tag]] : []), ...all])].map((name) => ({ value: name, title: name }))], set: (name) => put(tag, name) })))}</div>`
    }
    case 'seats': {
      const list = value ?? []
      return html`<div class="wide-field"><ol class="points">${shownOf(list, own).map((seat, i) => html`<li>${three({ kind: 'point', name: `${label} ${i + 1}`, value: seat.slice(0, 3), step: 0.01, disabled, set: (to, now) => set(list.with(i, [...to, ...seat.slice(3)]), now) })}${disabled || list.length < 2 ? nothing : less('Take the one here away', () => set(list.toSpliced(i, 1)))}</li>`)}</ol>
        ${cutOff(list, own, draw)}</div>`
    }
    case 'kinds': {
      const list = [value ?? []].flat()
      // Of some there is only one.
      const put = (next, now) => set(field.single ? (next[0] ?? null) : nullable(next), now)
      const add = (event) => studio.bridge.menu(event.currentTarget, adds?.() ?? Object.entries(field.table).map(([kind, one]) => ({ title: one.label ?? cap(kind), run: () => studio.attempt(() => put([...list, { [field.by]: kind, ...needs(one.fields) }])) })))
      return items(list, { of: own, disabled, draw, label, add: field.single && list.length ? null : add, full: field.single && list.length > 0, titleOf: (one) => one.name ?? field.table[one[field.by]]?.label ?? one[field.by], set: put, page: (one, put, i) => lines({ ...field.table[one[field.by]].fields, ...field.common }, one, put, { of: `${own} ${i}`, disabled, studio, layers, keep: [field.by] }) })
    }
    default:
      return undefined
  }
}

const SQUARE = 'M-0.5 -0.5H0.5V0.5H-0.5Z' // what an outline of one's own begins as
const nothingIn = (value) => (Object.values(value).some(Boolean) ? Object.fromEntries(Object.entries(value).filter(([, one]) => one)) : null)

// usualOf is how large a part or a section is that says no size, or only its width.
function usualOf(studio, of) {
  const object = studio && find(studio.scene, of.split('\n')[0])?.object
  if (object?.shape === 'part') return sizeOf(PARTS[object.part ?? 'hex bolt'], object.size)
  return object?.shape === 'sweep' ? sectionOf({ section: 'angle', size: null, ...object }) : null
}

// span is a width alone, with the others as they usually are to it, or each of them.
function span(value, { most, set, disabled, label, usual }) {
  const letters = ['W', 'H', 'D'].slice(0, most)
  if (Array.isArray(value)) return html`<div class="wide-field"><div class=${most === 2 ? 'three two' : 'three'}>${letters.map((letter, i) => number({ label: letter, tip: `${label} ${letter}`, value: value[i] ?? null, long: true, min: 0.0001, step: 0.001, disabled, set: (n, now) => n !== null && set((usual() ?? value).map((old, k) => (k === i ? n : (value[k] ?? old))).slice(0, most), now) }))}</div>
    ${disabled ? nothing : away('As large as it usually is', () => set(null))}</div>`
  const each = () => set(rounded(usual() ?? letters.map(() => value ?? 0.05), 5).slice(0, most))
  return html`<div class="wide-field">${number({ tip: `${label}, across`, unit: 'm', value, min: 0.0001, step: 0.001, clearable: true, placeholder: 'as usual', disabled, set: (n, now) => set(n, now) })}${disabled ? nothing : away('Say each side', each)}</div>`
}

// pictured is a choice among the pictures of the project. The one that is said stands among them, also where it is not there any more.
function pictured({ value, set, disabled, label, studio }) {
  if (studio && !studio.images) studio.findImages().then(() => studio.draw('panes'), () => {})
  const all = [...new Set([...(value ? [value] : []), ...(studio?.images ?? []).slice(0, 400)])]
  return choice({ label, disabled, placeholder: 'Choose a picture', value: value ?? '', options: [{ value: '', title: 'None' }, ...all.map((path) => ({ value: path, title: path }))], set: (path) => set(path || null) })
}

const nullable = (list) => (list.length ? list : null)
const read = (words) => {
  try {
    return JSON.parse(words)
  } catch {
    return words
  }
}
// needs are the fields that have to be said, with something to begin with.
export const needs = (fields) => Object.fromEntries(Object.entries(fields).filter(([, field]) => field.needed).map(([key, { kind, by, table, check }]) => [key, { kinds: table && { [by]: Object.keys(table)[0] }, point: [0, 0, 0], points: [[0, 0, 0]], text: check ? CLOUDS : 'mask', select: { all: true } }[kind] ?? null]))

// SORTS are the lists in which one of several fields says what each of them is: a line of an edge flow, or a piece that is laid. says
// has what else each of these can say.
const SORTS = [
  { names: LINES, says: { path: ['closed'], ring: ['way'], round: ['radius', 'rings'], sharp: [] } },
  { names: LAID, says: { quad: [], strip: ['closed', 'width', 'count'], ring: ['radius', 'way', 'width', 'count'], patch: ['along', 'across'] } },
]
const sortsIn = (item) => SORTS.find(({ names }) => Object.keys(names).every((key) => item[key]))
const sortOf = ({ names }, one) => Object.keys(names).find((key) => one[key])

// onlyOf are the fields of one of a list that have to do with it: all of them where it is not said yet what it is.
function onlyOf(item, one) {
  const sorts = sortsIn(item)
  const sort = sorts && sortOf(sorts, one)
  const others = Object.keys(sorts?.names ?? {}).filter((key) => key !== sort)
  const says = Object.values(sorts?.says ?? {}).flat()
  return Object.keys(item).filter((key) => !sort || (!others.includes(key) && (sorts.says[sort].includes(key) || !says.includes(key))))
}

// items is a list of things with fields: each a line that opens, with a key that takes it away.
function items(list, { of, disabled, draw, label, add, full = false, fresh, titleOf, set, page }) {
  return html`<div class="wide-field items">${shownOf(list, of).map((one, i) => {
    const key = `${of} ${i} open`
    const open = opened.has(key)
    const turn = () => {
      if (open) opened.delete(key)
      else opened.add(key)
      draw()
    }
    return html`<div class="item"><div class="step-head">${folder(titleOf(one, i), open, turn, summaryOf(one))}${disabled ? nothing : less(`Take ${label.toLowerCase()} ${i + 1} away`, () => set(list.toSpliced(i, 1)))}</div>${open ? page(one, (next, now) => set(list.with(i, next), now), i) : nothing}</div>`
  })}${cutOff(list, of, draw)}${disabled || full ? nothing : add ? html`<button type="button" class="fd-key wide-key" data-size="small" aria-haspopup="menu" @click=${add}><fd-icon name="plus" size="13"></fd-icon>Add</button>` : more('Add', () => set([...list, fresh()]))}</div>`
}

// formula is something written down that has to read: where it does not, why stands below it, and what was typed stays.
const unread = new Map() // whose -> { words, why }
function formula(field, { value, set, disabled, label, own, draw }) {
  const wrong = unread.get(own)
  const take = (event) => {
    const words = event.target.value.trim()
    try {
      field.check(words)
      unread.delete(own)
      if (words !== value) return set(words)
    } catch (error) {
      unread.set(own, { words, why: error.message })
    }
    return draw()
  }
  return html`<div class="wide-field formula"><textarea class="words" rows="4" spellcheck="false" autocomplete="off" aria-label=${label} aria-invalid=${wrong ? 'true' : nothing} ?disabled=${disabled} .value=${typing(wrong?.words ?? value ?? '', own)} @change=${take} @keydown=${(event) => event.key === 'Enter' && (event.ctrlKey || event.metaKey) && (event.preventDefault(), event.target.blur())}></textarea>
    ${wrong ? html`<p class="wrong" role="alert">${wrong.why[0].toUpperCase() + wrong.why.slice(1)}</p>` : nothing}
    <details class="more"><summary>What it can say</summary><ul>${SAYS.map((one) => html`<li>${one}</li>`)}</ul></details></div>`
}

// curve is a line from dark to light that somebody bends.
function curve(value, { set, disabled, label, own, draw }) {
  if (!value) return disabled ? undefined : more('Bend it', () => set([[0, 0], [0.25, 0.18], [0.75, 0.82], [1, 1]])) // prettier-ignore
  if (!curves.has(own)) curves.set(own, new Outline(draw))
  return html`<div class="wide-field">${curves.get(own).view({ points: value, curve: true, label, disabled, of: own, set })}${disabled ? nothing : away('Straight again', () => set(null))}</div>`
}

// ramp is colours from dark to light: a bar that shows them, and each with its place.
function ramp(value, { set, disabled }) {
  if (!value) return disabled ? undefined : more('Colours of its own', () => set(BLACK_TO_WHITE))
  const sorted = (next) => next.toSorted((a, b) => a[0] - b[0])
  // Another one goes into the widest gap, in the middle of what is there.
  const add = () => {
    const gaps = value.slice(1).map(([to], i) => to - value[i][0])
    const i = gaps.indexOf(Math.max(...gaps))
    const mixed = [1, 3, 5].map((k) => Math.round((parseInt(value[i][1].slice(k, k + 2), 16) + parseInt(value[i + 1][1].slice(k, k + 2), 16)) / 2).toString(16).padStart(2, '0')).join('')
    set(value.toSpliced(i + 1, 0, [round((value[i][0] + value[i + 1][0]) / 2, 3), `#${mixed}`]))
  }
  return html`<div class="wide-field ramp"><i style=${`background:linear-gradient(90deg, ${value.map(([at, colour]) => `${colour} ${at * 100}%`).join(', ')})`}></i>
    ${value.map(([place, colour], i) => html`<div class="stop"><fd-color label=${`Colour ${i + 1}`} ?disabled=${disabled} .value=${live(colour)} @input=${({ detail }) => detail.value && set(value.with(i, [place, detail.value.slice(0, 7)]), true)} @change=${({ detail }) => detail.value && set(value.with(i, [place, detail.value.slice(0, 7)]), false)}></fd-color>${number({ tip: `Where colour ${i + 1} is, 0 being dark and 1 light`, value: place, min: 0, max: 1, step: 0.05, digits: 2, disabled, set: (n, now) => n !== null && set(now ? value.with(i, [n, colour]) : sorted(value.with(i, [n, colour])), now) })}${disabled || value.length < 3 ? nothing : less(`Take colour ${i + 1} away`, () => set(value.toSpliced(i, 1)))}</div>`)}
    ${disabled ? nothing : html`<div class="wide-row">${value.length < 16 ? more('Add', add) : nothing}${away('Take them away', () => set(null))}</div>`}</div>`
}
const away = (title, run) => html`<button type="button" class="fd-key wide-key" data-size="small" data-variant="ghost" @click=${run}>${title}</button>`

// folder is the head of something that opens: a key with its name and, beside that, what it says in short.
export const folder = (title, open, turn, about = '') => html`<button type="button" class="folder" aria-expanded=${open} @click=${turn}><b>${title}</b>${about ? html`<small>${about}</small>` : nothing}</button>`

// summaryOf tells the first few things that something says besides its kind.
export function summaryOf(one, { skip = ['kind', 'by', 'select', 'name', 'from'], most = 2 } = {}) {
  const say = (key, value) => {
    if (typeof value === 'number') return `${labelOf(key).toLowerCase()} ${round(value, 3)}`
    if (typeof value === 'string') return /^#/.test(value) ? null : value
    return value === true ? labelOf(key).toLowerCase() : null
  }
  return Object.entries(one).filter(([key]) => !skip.includes(key)).map(([key, value]) => say(key, value)).filter(Boolean).slice(0, most).join(', ')
}

// lines are the controls of all fields of something, each with its name. put(next, live) writes it. means says what comes of it where that
// is not what a field says, as a bend that leans along itself.
export function lines(fields, one, put, { of, disabled, studio, layers, keep = [], only = Object.keys(fields), means = (has) => has }) {
  const has = means(filled(fields, one))
  return only.map((key) => {
    const field = fields[key]
    const set = (value, now) => put({ ...Object.fromEntries(keep.map((name) => [name, one[name]])), ...tidy(fields, { ...one, [key]: value ?? field.of }) }, now)
    return row(labelOf(key), control(field, { name: key, value: has[key], disabled, of, studio, layers, set }), field.about)
  })
}


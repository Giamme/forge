// modes.js: when a rule of the tokens holds. One for the root of a page holds always, in the light or in the dark, or in a
// mode of a group, as the density compact, which that root wears: data-density="compact". A mode is told as {group: name},
// {scheme: 'dark'} for the dark and {} for always, and in one word as density=compact, dark and base.
import * as css from './css.js'

export const SCHEME = 'scheme'

const sorted = (when) => Object.entries(when).sort(([a], [b]) => (a === SCHEME) - (b === SCHEME) || (a < b ? -1 : 1))
// keyOf is a mode in one word: base, dark, density=compact, or theme=ocean&dark for a theme in the dark.
export const keyOf = (when) => sorted(when).map(([group, name]) => (group === SCHEME ? name : `${group}=${name}`)).join('&') || 'base'
// whenOf reads such a word, or takes a mode as it is.
export const whenOf = (mode) =>
  typeof mode === 'object' && mode
    ? mode
    : Object.fromEntries(
        String(mode ?? 'base')
          .split('&')
          .filter((part) => part && part !== 'base')
          .map((part) => (part.includes('=') ? [part.slice(0, part.indexOf('=')), part.slice(part.indexOf('=') + 1)] : [SCHEME, part])),
      )

// lookOf is what a page is looked at in, {scheme, ...modes}, said as a scheme alone or as {scheme, modes}.
export const lookOf = (look) => (typeof look === 'string' ? { [SCHEME]: look } : { ...look?.modes, [SCHEME]: look?.scheme ?? 'light' })
// holdsIn says that a rule holds in such a look.
export const holdsIn = (when, look) => Object.entries(when).every(([group, name]) => look[group] === name)

// ---- what a selector says

const DARK_OR_LIGHT = /^(dark|light)$/
const ABOUT_SCHEME = /^(theme|mode|scheme|color-scheme|color-mode|colour-mode|appearance|bs-theme|mantine-color-scheme)$/
const KNOWN = /^(theme|brand|density|contrast|palette|skin|mode)-(.+)$/

function ofClass(name) {
  const scheme = /^(dark|light)(?:-(?:mode|theme|scheme))?$/.exec(name)?.[1] ?? /^(?:theme|mode|scheme|color-scheme)-(dark|light)$/.exec(name)?.[1]
  if (scheme) return [SCHEME, scheme]
  const [, group, rest] = KNOWN.exec(name) ?? []
  return group ? [group, rest] : ['theme', name]
}
function ofAttribute(name, value) {
  const group = name.slice(5)
  return ABOUT_SCHEME.test(group) && DARK_OR_LIGHT.test(value) ? [SCHEME, value] : [group, value]
}

// close is where the bracket that is open before i ends.
function close(text, i) {
  for (let depth = 1; i < text.length; i++) {
    if (text[i] === '(') depth++
    else if (text[i] === ')' && !--depth) return i
  }
  return text.length
}

const none = { when: {}, worn: [], isRoot: false }
const both = (a, b) => {
  const clash = Object.entries(b.when).some(([group, name]) => a.when[group] !== undefined && a.when[group] !== name)
  return clash ? [] : [{ when: { ...a.when, ...b.when }, worn: [...a.worn, ...b.worn], isRoot: a.isRoot || b.isRoot }]
}
const cross = (all, others) => all.flatMap((a) => others.flatMap((b) => both(a, b)))

// alternatives are the ways in which a selector of one element can mean the root of a page, each with the mode that it asks
// for; null for one that means anything else.
function alternatives(text) {
  let all = [none]
  let i = 0
  while (i < text.length) {
    const rest = text.slice(i)
    const root = /^(:root|:host|html|&)(?![\w(-])/.exec(rest)
    const called = /^\.(-?[_a-zA-Z][\w-]*)/.exec(rest)
    const attribute = /^\[\s*(data-[\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([\w-]+))\s*\]/.exec(rest)
    const list = /^:(where|is|host|not)\(/.exec(rest)
    if (list) {
      const from = i + list[0].length
      const to = close(text, from)
      const inner = css.split(text.slice(from, to)).map(alternatives)
      if (inner.some((one) => !one)) return null
      // What a mode is not says nothing of its own: :root:not(.light).
      if (list[1] !== 'not') all = cross(all, inner.flat().map((one) => ({ ...one, isRoot: one.isRoot || list[1] === 'host' })))
      i = to + 1
      continue
    }
    const found = root ?? called ?? attribute
    if (!found) return null
    if (root) all = all.map((one) => ({ ...one, isRoot: true }))
    else {
      const value = attribute && (attribute[2] ?? attribute[3] ?? attribute[4])
      const [group, name] = called ? ofClass(called[1]) : ofAttribute(attribute[1].toLowerCase(), value)
      if (!name) return null
      all = cross(all, [{ when: { [group]: name }, worn: [called ? called[0] : `[${attribute[1]}="${value}"]`], isRoot: false }])
    }
    i += found[0].length
  }
  return text ? all : null
}

// inMedia reads a condition: the scheme and the contrast are modes, and any other one is not told here.
function inMedia(query) {
  let all = [none]
  for (const part of query.toLowerCase().split(/\s+and\s+/)) {
    const [, scheme] = /^\(\s*prefers-color-scheme\s*:\s*(dark|light)\s*\)$/.exec(part) ?? []
    const [, contrast] = /^\(\s*prefers-contrast\s*:\s*(more|less|custom)\s*\)$/.exec(part) ?? []
    if (scheme || contrast) all = cross(all, [{ when: scheme ? { [SCHEME]: scheme } : { contrast }, worn: ['media'], isRoot: false }])
    else if (!/^((only\s+)?(all|screen))$/.test(part)) return null
  }
  return all
}

// contextsOf says when what stands in a block holds for the root of a page: [{when, key, worn, weight, isRoot, isLayered,
// isTheme}], one for each mode, none where it means anything else. worn is what the root wears for it, [data-density="compact"],
// .dark or, where it is the browser's to say, media. isTheme is the @theme of Tailwind.
export function contextsOf(block) {
  const chain = []
  for (let up = block; up; up = up.parent) chain.unshift(up)
  let all = [{ ...none, weight: 0 }]
  let [isLayered, isTheme, isIn] = [false, false, false]
  for (const item of chain) {
    if (item.kind === 'at') {
      if (item.name === 'layer') isLayered = true
      else if (item.name === 'theme') {
        isTheme = true
        all = all.map((one) => ({ ...one, isRoot: true }))
      } else if (item.name === 'media' || (item.name === 'variant' && DARK_OR_LIGHT.test(item.prelude))) {
        const more = item.name === 'media' ? inMedia(item.prelude) : [{ when: { [SCHEME]: item.prelude }, worn: ['media'], isRoot: false }]
        if (!more) return []
        all = all.flatMap((one) => onto(one, more, 0))
      } else if (item.name !== 'supports') return []
      continue
    }
    if (item.kind !== 'rule') return []
    const parts = css.split(item.selector).filter((part) => !isIn || part.startsWith('&'))
    all = parts.flatMap((part) => {
      const read = alternatives(part)
      return read ? all.flatMap((one) => onto(one, read, css.weight(part.replace(/&/g, '')))) : []
    })
    isIn = true
  }
  const found = new Map()
  for (const one of all) {
    const key = keyOf(one.when)
    if (!found.has(key) || found.get(key).weight < one.weight) found.set(key, { ...one, key, isLayered, isTheme })
  }
  return [...found.values()]
}
const onto = (one, more, weight) => more.flatMap((other) => both(one, other).map((next) => ({ ...next, weight: one.weight + weight })))

// ---- saying one

// blockFor writes a rule for a mode, from the left margin. how is {dark, worn}: how the file has the dark come, and a function that
// gives what the root wears for a mode of a group.
export function blockFor(when, lines, unit, { dark = null, worn = () => null } = {}) {
  const wraps = []
  let selector = ':root'
  for (const [group, name] of sorted(when)) {
    if (group === SCHEME) {
      if (name === 'dark' && dark && dark !== 'media') selector += dark
      else wraps.push(`@media (prefers-color-scheme: ${name})`)
    } else {
      const has = worn(group, name)
      if (has === 'media' || (!has && group === 'contrast' && /^(more|less)$/.test(name))) wraps.push(`@media (prefers-contrast: ${name})`)
      else selector += has ?? `[data-${group}="${name}"]`
    }
  }
  const rule = `${selector} {\n${lines.map((line) => `${unit}${line}\n`).join('')}}`
  return wraps.reduceRight((inner, wrap) => `${wrap} {\n${inner.replace(/^(?=.)/gm, unit)}\n}`, rule)
}

// wearing is what the root of a page has to wear for a look, as attributes: [{name, value}]. Of what the browser says by itself
// there is nothing.
export function wearing(tokens, look) {
  const list = []
  const { [SCHEME]: scheme, ...modes } = lookOf(look)
  const words = [scheme === 'dark' ? tokens.dark : tokens.light, ...Object.entries(modes).map(([group, name]) => tokens.groups?.find(({ id }) => id === group)?.names.find((one) => one.name === name)?.worn[0] ?? `[data-${group}="${name}"]`)]
  for (const word of words) {
    const [, name, value] = /^\[([\w-]+)="?([^"\]]*)"?\]$/.exec(word ?? '') ?? (word?.startsWith('.') ? [null, 'class', word.slice(1)] : [])
    if (name) list.push({ name, value })
  }
  return list
}

// inMode reads a selector that asks for something the root of a page wears in a mode, as .dark: {word, text}, text being it once the
// root does, and null for one that asks for none. words are all that a root may wear (rootWords): .dark:p-4 is none of them. root is
// what stands for that one then.
export function inMode(selector, words, root = ':root') {
  for (const word of words) {
    const text = selector.replace(new RegExp(`${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w\\\\-])`, 'g'), root)
    if (text !== selector) return { word, text }
  }
  return null
}
// rootWords are those of the tokens of a board, and what a library calls the dark and the light.
export const rootWords = ({ dark, light, groups }) => [...new Set(['.dark', '.light', dark, light, ...groups.flatMap(({ names }) => names.flatMap(({ worn }) => worn))])].filter((word) => /^[.[]/.test(word ?? ''))
// whileOn is what a rule for one element asks for besides, for it to hold in a mode.
export const whileOn = (word) => `:where(${word}, ${word} *)`

// ---- which mode a frame shows

// shownIn is the look of a frame: what is said of it in board.json, and over that what the whole canvas is switched to for a
// look. A frame that says its scheme keeps it.
export function shownIn(frame, { scheme = 'light', modes = {} } = {}) {
  const { [SCHEME]: own, ...said } = typeof frame?.modes === 'object' && frame.modes ? frame.modes : {}
  return { scheme: DARK_OR_LIGHT.test(own) ? own : scheme, modes: { ...said, ...modes } }
}

// setMode has frames show a mode of a group, or, with null, what the page shows without one.
export function setMode(draft, ids, group, name) {
  for (const id of ids) {
    const { [group]: _, ...rest } = draft.data.frames.find((one) => one.id === id)?.modes ?? {}
    const next = name === null ? rest : { ...rest, [group]: name }
    draft.set(id, { modes: Object.keys(next).length ? next : undefined })
  }
}

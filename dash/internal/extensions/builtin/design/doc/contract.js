// contract.js: what is said of a component beside how it looks: what it is for and when not to use it, whether it is ready, what
// of a copy is called what, and the code that it stands for. It stands in components.json beside components.css. What the markup
// and the rules say already is not said there again (properties.js reads both).
import { apply } from '../~kit/css.js'
import { calledIn, wordsFor } from './beside.js'
import { fileOf } from './home.js'
import * as json from './json.js'

export const STATUSES = ['draft', 'ready', 'outdated']
const WORDS = ['about', 'use', 'avoid', 'status', 'instead']
const FIELDS = [...WORDS, 'properties', 'source']
// How long each may be: the format says the same (components.schema.json of dash/internal/boards).
export const MOST = { about: 600, use: 2000, avoid: 2000, label: 60, file: 400, export: 120, import: 400 }

const pageOf = (from, name) => fileOf(name, from)

function read(text) {
  try {
    const all = JSON.parse(text ?? '{}')?.components
    return all && typeof all === 'object' && !Array.isArray(all) ? all : {}
  } catch {
    return {}
  }
}
const isPlain = (value) => !!value && typeof value === 'object' && !Array.isArray(value)

// contractOf is what a board says of a component: {about, use, avoid, status, instead, properties, source}, with empty words, no
// status and no properties where it says nothing. A word that is none is left out.
export function contractOf(from, name) {
  const said = read(from.text(wordsFor(pageOf(from, name))))[name]
  const one = isPlain(said) ? said : {}
  const words = Object.fromEntries(WORDS.map((field) => [field, typeof one[field] === 'string' ? one[field] : '']))
  return {
    ...words,
    status: STATUSES.includes(words.status) ? words.status : null,
    properties: Object.fromEntries(Object.entries(isPlain(one.properties) ? one.properties : {}).filter(([, value]) => isPlain(value))),
    source: Object.fromEntries(Object.entries(isPlain(one.source) ? one.source : {}).filter(([, value]) => typeof value === 'string')),
  }
}

// isTold says that a board says anything of a component there.
export const isTold = (from, name) => isPlain(read(from.text(wordsFor(pageOf(from, name))))[name])
// isOutdated says that a component is not to be used any more.
export const isOutdated = (from, name) => contractOf(from, name).status === 'outdated'

// full is a value without what says nothing in it, undefined where nothing is left.
function full(value) {
  if (!isPlain(value)) return value === '' || value === null ? undefined : value
  const entries = Object.entries(value).flatMap(([key, one]) => (full(one) === undefined ? [] : [[key, full(one)]]))
  return entries.length ? Object.fromEntries(entries) : undefined
}

// put writes a value in a JSON file, on lines of its own where it holds others.
function put(text, path, value) {
  const now = apply(text, json.set(text, path, isPlain(value) ? {} : value))
  if (!isPlain(value)) return now
  const node = path.reduce((at, key) => at.members.findLast((one) => one.key === key).value, json.parse(now))
  const indent = /^[ \t]*/.exec(now.slice(now.lastIndexOf('\n', node.start - 1) + 1))[0]
  return `${now.slice(0, node.start)}${JSON.stringify(value, null, 2).replace(/\n/g, `\n${indent}`)}${now.slice(node.end)}`
}

const EMPTY = '{\n  "forge_design_components": 1,\n  "components": {}\n}\n'
// say writes what is said of a component in a file of them, undefined for nothing. The file goes with the last one.
function say(draft, path, name, value) {
  const text = draft.text(path)
  if (text === null && value === undefined) return
  let data
  try {
    data = JSON.parse(text ?? EMPTY)
  } catch (error) {
    throw new Error(`${path} does not read: ${error.message}`, { cause: error })
  }
  const all = isPlain(data?.components) ? data.components : {}
  if (value === undefined) {
    if (!(name in all)) return
    if (Object.keys(all).length === 1) return void draft.write(path, null)
    return void draft.write(path, apply(text, json.remove(text, ['components', name])))
  }
  const isFirst = !Object.keys(all).length
  draft.write(path, put(text ?? EMPTY, isFirst ? ['components'] : ['components', name], isFirst ? { [name]: value } : value))
}

// setContract has a board say something else of a component: fields are those that change, null for one to say no more. properties
// are given whole, in their order.
export function setContract(draft, name, fields) {
  const wrong = Object.keys(fields).find((field) => !FIELDS.includes(field))
  if (wrong) throw new Error(`Nothing of a component is called ${wrong}: ${FIELDS.join(', ')}`)
  if (fields.status && !STATUSES.includes(fields.status)) throw new Error(`A component is ${STATUSES.join(', ')}, and not ${fields.status}`)
  const long = [...Object.entries(fields), ...Object.entries(fields.source ?? {}), ...Object.entries(fields.properties ?? {}).flatMap(([label, one]) => [['label', label], ['about', one.about]])].find(([field, said]) => typeof said === 'string' && said.length > MOST[field])
  if (long) throw new Error(`${long[0] === 'label' ? 'The name of what a copy can set' : `What is said as ${long[0]}`} has at most ${MOST[long[0]]} letters, and this has ${long[1].length}`)
  const path = wordsFor(pageOf(draft, name))
  const now = read(draft.text(path))[name]
  const next = { ...(isPlain(now) ? now : {}), ...fields }
  if (fields.source) next.source = { ...(isPlain(now?.source) ? now.source : {}), ...fields.source }
  if (next.status !== 'outdated') delete next.instead
  const said = full(next)
  if (JSON.stringify(said) !== JSON.stringify(full(now ?? {}))) say(draft, path, name, said)
}

// moveContract takes what is said of a component along when its page goes from one file to another, under another name or in
// another folder; to null, it goes with the component. isCopy leaves it with the first one, too.
export function moveContract(draft, from, to, isCopy = false) {
  const [path, name] = [wordsFor(from), calledIn(from)]
  const all = read(draft.text(path))
  // Others that are to be used less for it name it, too.
  if (!isCopy) for (const [other, one] of Object.entries(all)) if (other !== name && one?.instead === name) say(draft, path, other, full({ ...one, instead: to && calledIn(to) }))
  if (!(name in all)) return
  if (!isCopy) say(draft, path, name, undefined)
  if (to) say(draft, wordsFor(to), calledIn(to), all[name])
}

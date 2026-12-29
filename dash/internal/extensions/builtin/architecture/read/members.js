// members.js: what one value holds by many names: the settings of a program, { port, database }, or small values that
// stand one after the other and are told together. Where a change touches some of them, only who asks for one of these
// feels it: a new setting is felt by nobody who was there before.
import { calledHere } from './calls.js'
import { pastType, uncommented } from './inside.js'
import { closing, pieces } from './lang/each.js'

const LONG = 200_000 // letters that are gone through for one value
const MOST = 20 // lines that are kept of a use (calls.js): of one with more, some may be missing
const ABOVE = 12 // lines over a name that may belong to what is taken out of it: const { a, b } = config

const rowsOf = (one) => (one.said ??= one.text.split('\n'))
const codeRows = (one) => (one.code ??= uncommented(one.path, one.raw).split('\n'))
const squeezed = (text) => text.replace(/\s+/g, '')
const word = (names) => String.raw`(?<![\w$])(?:${names.map((name) => name.replace(/\$/g, String.raw`\$`)).join('|')})(?![\w$])`

// sayingOf is what a thing says without its comments and its spaces, its lines being given: only that is felt.
export const sayingOf = (one, lines) => squeezed(lines.map((line) => codeRows(one)[line - 1] ?? '').join(''))

// What stands before a colon, and what is said by itself or with brackets: { port, 'max-age': 3, retry() {} }.
const NAME = /^\s*(?:(?:async|get|set)\s+(?=[\w$"'])|\*\s*)*(?:([\w$]+)|"([^"\n]*)"|'([^'\n]*)'|:(\w+))\s*(?=:(?!:)|=|\(|$)/
// In these a name without quotes is that of a variable, whose own name does not say what it stands for.
const QUOTED = new Set(['py', 'php'])

// heldBy answers what a value holds by names: { held: Map(name -> what is said of it), rest }, rest being what belongs
// to none of them; null where it holds nothing that way.
function heldBy(one, thing) {
  if (thing.names) {
    const code = codeRows(one)
    const at = thing.lines
    // The bracket that ends them all belongs to none.
    const end = /^\s*[)}]\s*;?\s*$/.test(code[thing.end - 1] ?? '') ? thing.end : thing.end + 1
    const said = thing.names.map((_, i) => code.slice(at[i] - 1, (at[i + 1] ?? end) - 1).join('\n'))
    // Go counts them by their places.
    const counted = said.some((text) => /\biota\b/.test(text))
    return { held: new Map(thing.names.map((name, i) => [name, counted ? `${i} ${said[i]}` : said[i]])), rest: '' }
  }
  const [text, code] = [rowsOf(one), codeRows(one)].map((rows) => rows.slice(thing.line - 1, thing.end).join('\n'))
  if (text.length > LONG || /\bthis\b/.test(text)) return null
  const from = /^\s*export\s+default\b/.exec(text)?.[0].length ?? pastType(text, 0)
  const open = text.slice(from).search(one.language === 'php' ? /[{[]/ : /\{/) + from
  const close = open < from ? -1 : closing(text, open, LONG)
  const parts = close < 0 ? null : pieces(text, open + 1, close)
  if (!parts) return null
  const held = new Map()
  let rest = code.slice(0, open) + code.slice(close + 1)
  for (const [a, b] of parts) {
    const [, plain, ...quoted] = NAME.exec(text.slice(a, b)) ?? []
    const name = QUOTED.has(one.language) ? quoted.find(Boolean) : (plain ?? quoted.find(Boolean))
    if (name) held.set(name, `${held.get(name) ?? ''}${code.slice(a, b)}`)
    else rest += `,${code.slice(a, b)}`
  }
  return { held, rest: squeezed(rest) }
}
// saidBefore is what a file said of a small value by its name, which may have stood alone or among others.
function saidBefore(one, name) {
  const thing = one.things.find((thing) => thing.over < 0 && /^values?$/.test(thing.kind) && (thing.names ?? [thing.name]).includes(name))
  return thing && (thing.names ? heldBy(one, thing).held.get(name) : codeRows(one).slice(thing.line - 1, thing.end).join('\n'))
}

// changedIn says which of the names that a value holds changed: { names, all }, two Sets; null where that cannot be told
// apart. thing is the value in a file, was the same as it stood in the file before, if it had that name then.
export function changedIn(one, thing, before, was) {
  const now = /^values?$/.test(thing.kind) && before && (thing.names || was) ? heldBy(one, thing) : null
  if (!now) return null
  const names = new Set()
  if (thing.names) {
    for (const [name, said] of now.held) if (squeezed(said) !== squeezed(saidBefore(before, name) ?? '')) names.add(name)
    // What is made of one that changed changes with it. The list grows while it is gone through.
    for (const name of names) for (const [other, said] of now.held) if (new RegExp(word([name])).test(said)) names.add(other)
    return { names, all: new Set(now.held.keys()) }
  }
  const then = was.names ? null : heldBy(before, was)
  if (!then || then.rest !== now.rest) return null
  const all = new Set([...now.held.keys(), ...then.held.keys()])
  for (const name of all) if (squeezed(now.held.get(name) ?? '') !== squeezed(then.held.get(name) ?? '')) names.add(name)
  return { names, all }
}

// linesFor are those of some lines of a file that ask for one of the names of a value that changed. Where it cannot be
// told what a line asks for, it counts.
export function linesFor(one, lines, thing, { names, all }) {
  if (!one) return lines
  const rows = rowsOf(one)
  const asks = thing.names ? asksOne : asksOf
  const out = lines.filter((line) => asks(one, rows, line, thing, names, all))
  return !out.length && lines.length >= MOST ? lines : out
}
// One of small values goes by its own name.
function asksOne(one, rows, line, thing, names, all) {
  const said = [...all].filter((name) => new RegExp(word(calledHere(one, name))).test(rows[line - 1] ?? ''))
  return !said.length || said.some((name) => names.has(name))
}
// What an object holds is asked of it, config.port or config['port'], or taken out of it, const { port } = config.
function asksOf(one, rows, line, thing, names, all) {
  const row = rows[line - 1] ?? ''
  const asked = new RegExp(String.raw`${word(calledHere(one, thing.name, thing.given))}(?:\s*[!?]?\.\s*([A-Za-z_$][\w$]*)|\s*(?:\?\.)?\[\s*(?:"([^"]*)"|'([^']*)'|:(\w+))\s*\])?`, 'g')
  const said = [...row.matchAll(asked)].flatMap(({ index, 1: plain, 2: double, 3: single, 4: symbol }) => {
    const name = plain ?? double ?? single ?? symbol
    if (name !== undefined) return [name]
    const before = [...rows.slice(Math.max(0, line - 1 - ABOVE), line - 1), row.slice(0, index)].join('\n')
    const [, taken] = /\{([^{}]*)\}\s*(?::[^={}]*)?=\s*(?:await\s+)?$/.exec(before) ?? []
    return taken === undefined ? [''] : taken.split(',').filter((text) => text.trim()).map((text) => /^\s*["']?([\w$]+)["']?\s*(?:[:=]|$)/.exec(text)?.[1] ?? '')
  })
  return !said.length || said.some((name) => !all.has(name) || names.has(name))
}

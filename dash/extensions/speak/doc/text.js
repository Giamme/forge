// text.js: texts that were not written as a script: words that are pasted, a dialogue with names, a document that somebody
// wants to listen to.
import { VOICES, voiceOf } from '../engine/voices.js'
import { plain } from '../engine/words.js'
import { empty, line, other, saidBy, tidyText } from './script.js'

// nameIn is who says a text, as it begins: "Ada: …", or "**Ada:** …"; null for "Note: …", "Step 2: …" and "Two things
// matter: …", which are said themselves.
const SAID = /^\**(\p{Lu}[\p{L}\p{N}.'’-]*(?: [\p{Lu}\p{N}][\p{L}\p{N}.'’-]*){0,2})\**:\**\s+(?=\S)/u
const COUNTED = /^(answer|chapter|day|example|fact|figure|lesson|option|part|phase|point|question|rule|scene|section|step|task|tip|version|week) \S+$/i
const SAYING = /^(but|caution|example|finally|first|goal|hint|how|important|last|n\.?b\.?|next|notes?|p\.?s\.?|remember|reminder|results?|second|so|step|summary|then|third|tips?|update|warning|what|when|where|why)$/i
export function nameIn(text) {
  const [all, name] = text.match(SAID) ?? []
  return name && !COUNTED.test(name) && !SAYING.test(name) ? { name, length: all.length } : null
}

// titleOf is a name for a text: its first sentence, or the first words of it.
export const titleOf = (text) =>
  (text.trim().match(/^[^\n]*?[^\s.!?](?=[.!?]+(?:\s|$)|\n|$)/)?.[0] ?? text.trim()).split(/\s+/).slice(0, 7).join(' ').slice(0, 60).replace(/[.,;:!?]+$/, '')

// paragraphs of a text that was pasted: what an empty row parts, or each row where there is none.
export function paragraphs(text) {
  const clean = text.replace(/\r\n?/g, '\n').trim()
  const parts = /\n\s*\n/.test(clean) ? clean.split(/\n\s*\n/) : clean.split('\n')
  return parts.map(tidyText).filter(Boolean)
}

// spokenLines makes lines of a pasted text. Where its paragraphs begin with names ("Ada: …"), each name becomes one of the
// cast, with a voice that nobody else has. cast is the one that is there, taken the names of the voices that speak already;
// it answers {lines, cast}.
export function spokenLines(text, { cast = {}, who, taken: others = [] }) {
  const parts = paragraphs(text)
  const known = { ...empty(), cast }
  const named = parts.map((part) => {
    const said = saidBy(known, part)
    return said ? { name: said.who, length: part.length - said.text.length } : nameIn(part)
  })
  const count = new Map()
  for (const found of named) if (found) count.set(found.name, (count.get(found.name) ?? 0) + 1)
  const isName = (name) => name in cast || !!voiceOf(name)
  // One name in a text is no dialogue. Two, or one that comes again and again, are.
  const dialogue = parts.length > 1 && [...count.values()].reduce((n, one) => n + one, 0) >= parts.length / 2 && (count.size > 1 || [...count.values()][0] > 1)
  const out = { ...cast }
  let now = who
  const lines = parts.map((part, i) => {
    const name = named[i]?.name
    if (!name || !(isName(name) || dialogue)) return line(part, now)
    now = voiceOf(name)?.name ?? name
    if (!isName(name) && !(now in out)) {
      const taken = new Set([...others, ...Object.values(out), ...[...count.keys()].map((one) => voiceOf(one)?.name)])
      out[now] = (VOICES.find((voice) => !taken.has(voice.name)) ?? VOICES[Object.keys(out).length % VOICES.length]).name
    }
    return line(part.slice(named[i].length), now)
  })
  return { lines, cast: out }
}

// A heading is said as a sentence: the full stop that it does not have is put to it, and `added` says so.
const sentence = (text) => (/[.!?…:;]["”’)]*$/.test(text) ? { text } : { text: `${text}.`, added: true })

// listen makes a script of a document, to be listened to: headings and paragraphs are spoken by one voice, each item of a
// list is a line, and code, tables and pictures stand there as what they are, unspoken.
export function listen(text, { name = '', who = VOICES[0].name, markdown = true } = {}) {
  const script = empty(name)
  if (!markdown) return { ...script, items: paragraphs(text).map((part) => line(part, who)) }
  const { items } = script
  const say = (words, kind) => {
    const said = plain(words.replace(/\s*\n\s*/g, ' ')).trim()
    if (/[\p{L}\p{N}]/u.test(said)) items.push({ ...line(said, who), ...(kind && { ...sentence(said), look: kind }) })
  }
  const rows = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/^---\n[\s\S]*?\n---(\n|$)/, '').replace(/<!--[\s\S]*?-->/g, '').split('\n')
  let some = []
  const flush = () => {
    if (some.length) say(some.join('\n'))
    some = []
  }
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]
    const fence = row.match(/^\s*(`{3,}|~{3,})\s*([\w+-]*)/)
    if (fence) {
      flush()
      const from = i
      do i++
      while (i < rows.length && !(rows[i].trim().startsWith(fence[1]) && /^\s*[`~]+\s*$/.test(rows[i])))
      items.push(other('note', `Code${fence[2] ? ` in ${fence[2]}` : ''}, ${count(i - from - 1, 'row')}`))
      continue
    }
    if (/^\s*\|.*\|\s*$/.test(row) && /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(rows[i + 1] ?? '')) {
      flush()
      const from = i
      while (/\|/.test(rows[i + 1] ?? '')) i++
      items.push(other('note', `A table, ${count(i - from - 1, 'row')}`))
      continue
    }
    const heading = row.match(/^ {0,3}(#{1,6})\s+(.*?)\s*#*$/)
    const item = row.match(/^\s*(?:[-*+]|(\d+)[.)])\s+(?:\[([ xX])\]\s+)?(.*)$/)
    if (heading) {
      flush()
      const words = heading[2]
      // Its first heading is its name.
      if (heading[1].length === 1 && !items.length) script.title = plain(words)
      say(words, heading[1].length === 1 ? 'title' : 'head')
    } else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(row) || !row.trim()) flush()
    else if (/^(=+|-+)\s*$/.test(row) && some.length === 1) {
      const [words] = some
      some = []
      if (row[0] === '=' && !items.length) script.title = plain(words)
      say(words, row[0] === '=' ? 'title' : 'head')
    } else if (item) {
      flush()
      some = [`${item[1] ? `${item[1]}: ` : ''}${item[3]}`]
      while (/^\s{2,}\S/.test(rows[i + 1] ?? '') && !/^\s*([-*+]|\d+[.)])\s/.test(rows[i + 1])) some.push(rows[++i].trim())
      const words = some.join(' ')
      some = []
      const before = items.length
      say(words)
      if (items.length > before) items.at(-1).look = item[1] ? 'step' : 'item' // a step says its number itself
    } else some.push(row.replace(/^\s*>\s?(\[!\w+\]\s*)?/, ''))
  }
  flush()
  return script
}

const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

// find.js: looking for something in the project by a few letters: a part, a system, and what files define or answer:
// functions, types, addresses, tables, settings.
import { titleOf } from '../map/names.js'
import { baseOf, dirOf } from '../read/resolve.js'

// score says how well a text answers a query: the whole word first, then its beginning, then the beginning of a word
// in it, then anywhere, then its letters in order. 0 is no answer.
export function score(text, query) {
  const low = text.toLowerCase()
  if (low === query) return 100
  const at = low.indexOf(query)
  if (at === 0) return 80 - Math.min(20, low.length - query.length)
  if (at > 0) {
    const start = /[^a-z0-9]/.test(low[at - 1]) || (/[A-Z]/.test(text[at]) && /[a-z0-9]/.test(text[at - 1]))
    return (start ? 55 : 35) - Math.min(15, (low.length - query.length) / 4)
  }
  if (query.length < 3) return 0
  let [i, gaps] = [0, 0]
  for (let j = 0; j < low.length && i < query.length; j++) {
    if (low[j] === query[i]) i++
    else if (i) gaps++
  }
  return i === query.length && gaps <= query.length * 1.5 ? 12 - gaps / 4 : 0
}

const OFFERS = { route: ['globe', 'address'], call: null, table: ['database', 'table'], setting: ['settings', 'setting'], rpc: ['radio-tower', 'call'] }

// search answers the best parts, and the best things in files: {parts: [{id, title, note}], names: [{path, line, title, icon, what}]}
export function search(atlas, words, { parts: most = 40, names: many = 40 } = {}) {
  const query = words.trim().toLowerCase()
  if (!query) return { parts: [], names: [] }
  const parts = []
  for (const part of atlas.parts.values()) {
    if (part.id === '') continue
    const title = titleOf(atlas, part.id)
    const path = query.includes('/') ? score(part.id, query) : 0
    const best = Math.max(score(title, query), score(part.kind === 'file' ? baseOf(part.id) : part.name, query), path)
    if (best > 0) parts.push({ id: part.id, title, note: part.outside ? '' : dirOf(part.id), score: best + (part.kind === 'folder' ? 3 : 0) - part.deep * 0.2 })
  }
  const names = []
  const take = (path, line, title, icon, what) => {
    const best = score(title, query)
    if (best > 11) names.push({ path, line, title, icon, what, score: best })
  }
  for (const [path, { after, before }] of atlas.files) {
    const { said } = after ?? before
    for (const [line, name] of said.names) take(path, line, name, 'braces', '')
    for (const [line, kind, text] of said.offers) if (OFFERS[kind]) take(path, line, text, ...OFFERS[kind])
  }
  const best = (all, count) => all.sort((a, b) => b.score - a.score || a.title.length - b.title.length || (a.title < b.title ? -1 : 1)).slice(0, count)
  return { parts: best(parts, most), names: best(names, many), more: parts.length > most || names.length > many }
}

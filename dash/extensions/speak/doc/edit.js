// edit.js: what hands do with the parts of a script, one of which is a line, a part's name or a note. Each of these changes
// the script it is given, and answers where the hands are then: {id, at}, the letter that the next one comes before.
import { people, understand } from './cast.js'
import { line, lines, other, read, saidBy, voiceOfName } from './script.js'
import { spokenLines } from './text.js'

const place = (script, id) => script.items.findIndex((item) => item.id === id)
export const itemOf = (script, id) => script.items.find((item) => item.id === id) ?? null
const isLine = (item) => item?.kind === 'line'

// speaker is who speaks where nobody is named: whoever spoke before, or speaks next.
export function speaker(script, i) {
  const { items } = script
  return (items.slice(0, i).findLast(isLine) ?? items.slice(i).find(isLine))?.who ?? read('.').items[0].who
}

// write puts words in the place of others.
export function write(script, id, from, to, text) {
  const item = itemOf(script, id)
  item.text = item.text.slice(0, from) + text + item.text.slice(to)
  return { id, at: from + text.length }
}

// split makes two of one at a letter, or an empty line beside it at one of its ends.
export function split(script, id, from, to = from) {
  const i = place(script, id)
  const item = script.items[i]
  const [head, tail] = [item.text.slice(0, from).trimEnd(), item.text.slice(to).trimStart()]
  const fresh = (text, at) => line(text, isLine(item) ? item.who : speaker(script, at))
  if (!head && tail) {
    script.items.splice(i, 0, fresh('', i))
    item.text = tail
    return { id, at: 0 }
  }
  const next = fresh(tail, i + 1)
  if (isLine(item)) [next.pause, item.pause] = [item.pause, null] // the silence comes after its last words
  item.text = head
  script.items.splice(i + 1, 0, next)
  return { id: next.id, at: 0 }
}

// join puts one behind the last words of the one above.
export function join(script, id) {
  const i = place(script, id)
  const [above, item] = [script.items[i - 1], script.items[i]]
  // What is no line becomes one first.
  if (!isLine(item)) {
    script.items[i] = { ...line(item.text, speaker(script, i)), id }
    return { id, at: 0 }
  }
  if (!above) return { id, at: 0 }
  if (!item.text.trim()) {
    script.items.splice(i, 1)
    if (isLine(above) && item.pause !== null) above.pause = item.pause
    return { id: above.id, at: above.text.length }
  }
  if (!isLine(above)) return { id: above.id, at: above.text.length }
  if (!above.text.trim()) {
    script.items.splice(i - 1, 1)
    return { id, at: 0 }
  }
  const at = above.text.trimEnd().length
  above.text = `${above.text.trimEnd()} ${item.text.trimStart()}`
  above.pause = item.pause
  script.items.splice(i, 1)
  return { id: above.id, at }
}

// below is the one after it, and above the one before.
export const below = (script, id) => script.items[place(script, id) + 1] ?? null
export const above = (script, id) => script.items[place(script, id) - 1] ?? null

// move takes some of them one place up (-1) or down (1), as they stand together. It answers whether there was room.
export function move(script, ids, by) {
  const { items } = script
  const all = by < 0 ? items : items.toReversed()
  const moved = [...all]
  for (let i = 1; i < moved.length; i++) if (ids.includes(moved[i].id) && !ids.includes(moved[i - 1].id)) [moved[i - 1], moved[i]] = [moved[i], moved[i - 1]]
  if (moved.every((item, i) => item === all[i])) return false
  script.items = by < 0 ? moved : moved.toReversed()
  return true
}

// carry puts some of them before another one, or last where that is null.
export function carry(script, ids, before) {
  const some = script.items.filter(({ id }) => ids.includes(id))
  const rest = script.items.filter(({ id }) => !ids.includes(id))
  const at = rest.findIndex(({ id }) => id === before)
  script.items = at < 0 ? [...rest, ...some] : rest.toSpliced(at, 0, ...some)
}

// remove takes some of them out. A script always has a line to write in.
export function remove(script, ids) {
  const at = script.items.findIndex(({ id }) => ids.includes(id))
  const who = speaker(script, at)
  script.items = script.items.filter(({ id }) => !ids.includes(id))
  if (!lines(script).length) script.items.push(line('', who))
  const next = script.items[Math.min(at, script.items.length - 1)]
  return { id: next.id, at: 0 }
}

// typed has the page understand what one would write in the file: "## " begins a part, "Host: " says who speaks, and
// "[pause 2]" how long it is silent. It answers how many letters went from the beginning, or null where there was nothing
// of the kind.
export function typed(script, id) {
  const i = place(script, id)
  const item = script.items[i]
  if (!isLine(item)) return null
  const part = item.text.match(/^#{1,6}\s+/)
  if (part) {
    script.items[i] = { ...other('part', item.text.slice(part[0].length)), id }
    return part[0].length
  }
  const said = saidBy(script, `${item.text}.`) // the full stop stands for words that are not there yet
  if (said && said.who !== item.who) {
    const gone = item.text.length + 1 - said.text.length
    Object.assign(item, { who: said.who, text: item.text.slice(gone) })
    return gone
  }
  const before = script.items.slice(0, i).findLast(isLine)
  const [pause] = before ? read(`.\n\n${item.text.trim()}`).items : []
  if (/^\[pause/i.test(item.text) && pause && pause.pause !== null) {
    before.pause = pause.pause
    const { length } = item.text
    item.text = ''
    return length
  }
  return null
}

// paste puts a text in the place of some letters: words into the line, whole paragraphs as lines, a dialogue with its
// people.
export function paste(script, id, from, to, text) {
  const i = place(script, id)
  const item = script.items[i]
  const who = isLine(item) ? item.who : speaker(script, i)
  const { items, cast } = /^(#{1,6}\s|<!--|\[pause\s)/m.test(text) ? asScript(script, text, who, { half: true }) : spokenParts(script, text, who)
  if (items.length < 2 && !items.some((one) => one.kind !== 'line' || one.who !== who)) return write(script, id, from, to, items[0]?.text ?? text.replace(/\s+/g, ' '))
  const [head, tail] = [item.text.slice(0, from).trim(), item.text.slice(to).trim()]
  script.cast = cast
  const last = items.at(-1)
  const at = last.text.length
  if (tail) isLine(last) ? (last.text = `${last.text} ${tail}`) : items.push(line(tail, who))
  item.text = head
  script.items.splice(i + 1, 0, ...items)
  if (!head) script.items.splice(i, 1)
  return { id: last.id, at }
}

// insert puts a text in the form of the file, with its names, parts and silences, after an item, or before all where id is
// null. It answers {ids: those of what came, came: the people whom the script did not have}.
export function insert(script, id, text) {
  const i = id === null ? 0 : place(script, id) + 1
  const { items, cast, came } = asScript(script, text, speaker(script, i))
  script.cast = cast
  script.items.splice(i, 0, ...items)
  return { ids: items.map((item) => item.id), came }
}

const voicesIn = (script) => people(script).map((who) => voiceOfName(script, who).name)

function spokenParts(script, text, who) {
  const { lines: items, cast } = spokenLines(text, { cast: script.cast, who, taken: voicesIn(script) })
  return { items, cast }
}

function asScript(script, text, who, how) {
  const { script: theirs, came } = understand(text, { cast: script.cast, who, taken: voicesIn(script), ...how })
  // What would be a script's name is a part of this one.
  return { items: [...(theirs.title ? [other('part', theirs.title)] : []), ...theirs.items], cast: theirs.cast, came }
}

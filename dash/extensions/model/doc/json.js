// json.js: where a text stops being JSON, and why, in plain words. Each browser says it in its own way, and one of them
// does not say where.

const SPACE = /[ \t\r\n]*/y
// What stands in a text as it is: every sign from the space on but " and \.
const TEXT = /"(?:[ !#-[\]-\uffff]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"/y
const LOOSE = /"(?:[ !#-[\]-\uffff]|\\.)*/y // a text that has no end, or a \ in it that says nothing
const PLAIN = /(?:-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)(?![\w.+-])/y
const WORD = /[^\s,:{}[\]"]+/y
const CLOSES = { '{': '}', '[': ']' }
const SHORT = 24

const lineOf = (text, at) => text.slice(0, at).split('\n').length
const short = (word) => (word.length > SHORT ? `${word.slice(0, SHORT)}…` : word)

// faultIn finds where a text stops being JSON: { at, line, says }, or null of one that is JSON all through.
export function faultIn(text) {
  const open = [] // what is not closed yet: { sign, at }
  let at = text[0] === '\ufeff' ? 1 : 0 // some editors on Windows begin a file with this sign
  let wants = 'value' // value; first and next, a value of a list or a name; after, a comma or the end of it; end
  const take = (pattern) => {
    pattern.lastIndex = at
    const [found] = pattern.exec(text) ?? []
    if (found) at += found.length
    return found
  }
  const fault = (says) => ({ at, line: lineOf(text, at), says })

  const merge = /^<{7}(?=\s)/m.exec(text)
  if (merge) {
    at = merge.index
    return fault('git left both sides of a merge here')
  }
  for (;;) {
    take(SPACE)
    const within = open.at(-1)
    const sign = text[at]
    if (sign === undefined) {
      if (wants === 'end') return null
      return fault(within ? `the text ends, and the ${within.sign} of line ${lineOf(text, within.at)} is not closed` : 'there is nothing in it')
    }
    if (wants === 'end') return fault('there is more after its end')
    const closes = within && sign === CLOSES[within.sign]
    if (closes && wants !== 'value' && wants !== 'next') {
      at += 1
      open.pop()
      wants = open.length ? 'after' : 'end'
      continue
    }
    if (closes) return fault(wants === 'next' ? `there is a comma too many before the ${sign}` : `a value is missing before the ${sign}`)
    if (wants === 'after') {
      if (sign !== ',') return fault(sign === '}' || sign === ']' ? `a ${CLOSES[within.sign]} is missing before the ${sign}` : `a comma is missing before ${short(peek(text, at))}`)
      at += 1
      wants = 'next'
      continue
    }
    if (within?.sign === '{' && wants !== 'value') {
      const name = take(TEXT)
      if (!name) return fault(sign === '"' ? badText(text, at) : `a name in double quotes is missing before ${short(peek(text, at))}`)
      take(SPACE)
      if (text[at] !== ':') return fault(`a colon is missing after ${short(name)}`)
      at += 1
      wants = 'value'
      continue
    }
    if (CLOSES[sign]) {
      open.push({ sign, at })
      at += 1
      wants = 'first'
      continue
    }
    if (!take(sign === '"' ? TEXT : PLAIN)) return fault(sign === '"' ? badText(text, at) : badValue(text, at))
    wants = open.length ? 'after' : 'end'
  }
}

// peek is the word that stands at a place, or the sign.
function peek(text, at) {
  WORD.lastIndex = at
  return WORD.exec(text)?.[0] ?? (text[at] === '"' ? (LOOSE.lastIndex = at, LOOSE.exec(text)[0] + (text[LOOSE.lastIndex] === '"' ? '"' : '')) : text[at])
}

function badText(text, at) {
  LOOSE.lastIndex = at
  const [loose] = LOOSE.exec(text)
  return text[at + loose.length] === '"' ? `${short(loose)}" has a \\ in it that says nothing: write \\\\` : `${short(loose)} has no closing quote`
}

function badValue(text, at) {
  const word = peek(text, at)
  if (/^\/[/*]/.test(word)) return 'JSON has no comments'
  if (/^(true|false|null)$/i.test(word)) return `${word} is written ${word.toLowerCase()}`
  if (/^([+-]?(nan|infinity)|undefined|none)$/i.test(word)) return `${word} is no value of JSON`
  if (/^[+\-.\d]/.test(word)) return `${short(word)} is no number here: they are written like 0.5, -2 and 12`
  return /^[\w'`]/.test(word) ? `${short(word)} must stand in double quotes` : `a value is missing before ${short(word)}`
}

// around has the lines round a place of a text: [{ n, text, here }]. A long one is cut down to what stands near it.
export function around(text, at, { by = 2, wide = 100 } = {}) {
  const lines = text.split(/\r?\n/)
  const line = lineOf(text, at) - 1
  const column = at - (text.lastIndexOf('\n', at - 1) + 1)
  const from = Math.max(0, line - by)
  return lines.slice(from, line + by + 1).map((one, i) => {
    const start = Math.max(0, Math.min(column - wide * 0.7, one.length - wide)) | 0
    const cut = one.length > wide ? `${start ? '…' : ''}${one.slice(start, start + wide)}${start + wide < one.length ? '…' : ''}` : one
    return { n: from + i + 1, text: cut, here: from + i === line }
  })
}

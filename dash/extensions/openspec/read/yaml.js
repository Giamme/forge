// yaml.js: as much of YAML as OpenSpec's own files have in them: keys and lists by their depth, a text in quotes or bare, one
// that goes over several lines (| and >), and short lists in brackets. What it cannot make sense of it leaves out.
import { linesOf } from './paper.js'

const NOTHING = /^\s*(?:#|$|---\s*$)/
const ITEM = /^\s*-(?:\s|$)/
const KEY = /^\s*("[^"]*"|'[^']*'|[^\s:#"'[{-][^:]*?|-[^\s:][^:]*?)\s*:(?:\s+(.*))?$/
const depthOf = (line) => line.search(/\S/)

// wordsOf is a text that stands on one line: bare, or in quotes.
function wordsOf(text) {
  const [, fat] = /^"((?:[^"\\]|\\.)*)"/.exec(text) ?? []
  if (fat !== undefined) return fat.replace(/\\(.)/g, (_, one) => ({ n: '\n', t: '\t' })[one] ?? one)
  const [, thin] = /^'((?:[^']|'')*)'/.exec(text) ?? []
  if (thin !== undefined) return thin.replace(/''/g, "'")
  const bare = text.replace(/(?:^|\s+)#.*$/, '').trim()
  return /^(?:null|~|)$/i.test(bare) ? null : bare
}

export function yamlOf(text) {
  const lines = linesOf(text)
  let at = 0
  const more = () => {
    while (at < lines.length && NOTHING.test(lines[at])) at++
    return at < lines.length
  }

  // below is what stands under a key, or behind a dash, on the lines after it. A list may be as deep as its key.
  function below(depth, isKey) {
    if (!more()) return null
    const own = depthOf(lines[at])
    if (ITEM.test(lines[at]) && (own > depth || (isKey && own === depth))) return list(own)
    return own > depth ? map(own) : null
  }

  function list(depth) {
    const all = []
    while (more() && depthOf(lines[at]) === depth && ITEM.test(lines[at])) {
      const rest = lines[at].slice(depth + 1)
      if (!rest.trim()) {
        at++
        all.push(below(depth, false))
      } else if (KEY.test(rest) && !/^\s*["']/.test(rest)) {
        // Keys behind the dash are as deep as the first of them stands.
        lines[at] = ` ${rest}`.padStart(lines[at].length)
        all.push(map(depthOf(lines[at])))
      } else all.push(value(rest.trim(), depth))
    }
    return all
  }

  function map(depth) {
    const all = Object.create(null)
    while (more() && depthOf(lines[at]) === depth) {
      const [, key, rest = ''] = KEY.exec(lines[at]) ?? []
      if (key === undefined) at++
      else if (/^(?:#.*)?$/.test(rest.trim())) {
        at++
        all[wordsOf(key)] = below(depth, true)
      } else all[wordsOf(key)] = value(rest.trim(), depth)
    }
    // What is deeper than the keys, and belongs to none of them, ends nothing.
    while (more() && depthOf(lines[at]) > depth) at++
    return all
  }

  // value is what begins on this line: a list in brackets, a text over several lines, or words, which may go on below.
  function value(said, depth) {
    at++
    const under = []
    const [, fold] = /^([|>])[+-]?\d?[+-]?\s*(?:#.*)?$/.exec(said) ?? []
    while (at < lines.length && (depthOf(lines[at]) > depth || (fold && !lines[at].trim()))) under.push(lines[at++])
    if (fold) {
      const inset = depthOf(under.find((line) => line.trim()) ?? '')
      const own = under.map((line) => line.slice(Math.max(0, inset)).trimEnd())
      return (fold === '|' ? own.join('\n') : own.join('\n').replace(/([^\n])\n(?=[^\n])/g, '$1 ')).trimEnd()
    }
    const whole = [said, ...under.filter((line) => !NOTHING.test(line)).map((line) => line.trim())].join(' ')
    if (/^\[/.test(whole)) return whole.replace(/^\[|\].*$/g, '').split(',').map((one) => wordsOf(one.trim())).filter((one) => one !== null)
    return wordsOf(whole)
  }

  return more() ? below(-1, false) : null
}

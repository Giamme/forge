// tick.js: the box of a task, ticked or not. All else in the file stays as it is, to the byte.
import { tasksOf } from '../read/tasks.js'
import { rawOf } from './lines.js'

const BOX = /^(\ufeff?\s*(?:[-*+]|\d{1,9}[.)])\s*\[)\s*[^\]\s]?\s*(\])/

// ticked is the file with the box of a task turned, as somebody saw it: {n, text, done, line}. Where others wrote in the
// file since, it is the one that says the same. null: there is none any more, or its box is as it is to be already.
export function ticked(text, { n, text: words, done, line }) {
  const own = tasksOf(text).flatMap(({ tasks }) => tasks).filter((one) => one.n === n && one.text === words)
  const one = own.find((task) => task.line === line) ?? own[0]
  if (!one) throw new Error('This task is not in the file any more')
  if (one.done !== done) return null
  const raw = rawOf(text)
  raw[one.line - 1] = raw[one.line - 1].replace(BOX, (_, before, after) => `${before}${done ? ' ' : 'x'}${after}`)
  return raw.join('')
}

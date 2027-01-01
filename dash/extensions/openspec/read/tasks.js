// tasks.js: the steps of a change, tasks.md, with those that are done. A box in any list counts, whatever is in it: only an
// x says that it is done, as OpenSpec has it.
import { paperOf } from './paper.js'

const TASK = /^\s*(?:[-*+]|\d{1,9}[.)])\s*\[(?:\s*([^\]\s]?)\s*\](?![([])|\s+\])\s*(.*)/
const OVER = /^\s*$|^\s*#{1,6}(?:\s|$)|^\s*(?:```|~~~)|^\s*>|^\s*<[!?]|^\s*(?:[-*+]|\d{1,9}[.)])(?:\s|$)/

// tasksOf are the tasks under their headings: [{title, tasks: [{n, text, done, line}]}]. n is the number that somebody
// wrote before it, or ''.
export function tasksOf(text) {
  const { lines, heads } = paperOf(text)
  const groups = []
  lines.forEach((line, i) => {
    const [found, mark, said] = TASK.exec(line) ?? []
    if (found === undefined) return
    const head = heads.findLast((one) => one.line <= i)
    const under = head && head.depth > 1 ? head : null
    if (!groups.length || groups.at(-1).line !== (under?.line ?? 0)) groups.push({ title: (under?.title ?? '').replace(/^\d+(?:\.\d+)*[.)]?\s+/, ''), line: under?.line ?? 0, tasks: [] })
    let words = said.trim()
    for (let n = i + 1; n < lines.length && !OVER.test(lines[n]); n++) words += ` ${lines[n].trim()}`
    const [, n = '', rest = words] = /^(\d+(?:\.\d+)*)[.)]?\s+(.+)$/s.exec(words) ?? []
    groups.at(-1).tasks.push({ n, text: rest, done: mark === 'x' || mark === 'X', line: i + 1 })
  })
  return groups.map(({ title, tasks }) => ({ title, tasks }))
}

// doneOf counts them: {all, done}.
export function doneOf(groups) {
  const all = groups.flatMap(({ tasks }) => tasks)
  return { all: all.length, done: all.filter(({ done }) => done).length }
}

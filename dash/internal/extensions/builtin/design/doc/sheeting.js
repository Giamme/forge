// sheeting.js: rules that go into a stylesheet that is there, each to its place in the order: which of two rules wins is often
// a matter of which one comes later. What somebody wrote in the sheet stays as it is.
import { cssOf, declText, ruleOf, rulesIn, signOf } from './blend.js'
import * as css from './css.js'

const wrapsOf = (item) => {
  const wraps = []
  for (let up = item.parent; up; up = up.parent) wraps.unshift(up)
  return wraps
}
const starts = (text, at) => text.lastIndexOf('\n', at - 1) + 1
const indented = (text, by) => text.replace(/^(?=.)/gm, by)

// putRules gives a sheet the rules that it lacks: list are all rules as they are to stand, those of the sheet with their item
// (rulesIn of blend.js). What such a one says more than the sheet does is added to it.
export function putRules(text, list) {
  const step = css.step(text)
  const edits = []
  const put = (at, rules, by, isBefore) => {
    const block = indented(cssOf(rules, step), by)
    edits.push({ start: at, end: at, text: isBefore ? block : `\n${block.trimEnd()}` })
  }
  for (let i = 0; i < list.length; i++) {
    const rule = list[i]
    if (rule.item) {
      edits.push(...more(text, rule))
      continue
    }
    const from = i
    while (i + 1 < list.length && !list[i + 1].item) i++
    const some = list.slice(from, i + 1)
    const [before, after] = [list[from - 1]?.item, list[i + 1]?.item]
    if (!before && !after) return text.trim() ? `${text.trimEnd()}\n\n${cssOf(some, step)}` : cssOf(some, step)
    if (before) {
      // After the block that it stands in, unless all of the new ones are for that one too.
      const around = wrapsOf(before)
      const isIn = some.every(({ wraps }) => wraps.join('{') === list[from - 1].wraps.join('{'))
      const place = isIn || !around.length ? before : around[0]
      put(place.end, isIn ? some.map((one) => ({ ...one, wraps: [] })) : some, isIn ? css.indentAt(text, before.start) : '', false)
    } else put(starts(text, (wrapsOf(after)[0] ?? after).start), some, '', true)
  }
  return css.apply(text, edits.sort((a, b) => a.start - b.start))
}

// more are the words that a rule of the sheet lacks.
function more(text, rule) {
  if (rule.kind !== 'rule') return []
  const has = new Set(rule.item.items.filter(({ kind }) => kind === 'decl').map(({ name }) => name))
  const lacks = rule.decls.filter(({ name }) => !has.has(name))
  const selectors = css.split(rule.item.selector)
  const others = rule.selectors.filter((one) => !selectors.includes(one))
  const last = rule.item.items.findLast(({ kind }) => kind === 'decl')
  return [
    ...(others.length ? [{ start: rule.item.start, end: rule.item.start, text: `${others.join(', ')}, ` }] : []),
    ...(lacks.length && last ? [{ start: last.end + (last.ended ? 1 : 0), end: last.end + (last.ended ? 1 : 0), text: `${last.ended ? '' : ';'}${lacks.map((decl) => `\n${css.indentAt(text, last.start)}${declText(decl)}`).join('')}` }] : []),
  ]
}

// putTokens has a sheet say the tokens of some rules: each where the sheet says others for the same, and else at its end.
export function putTokens(text, rules) {
  let now = text
  const at = new Map() // a name -> how far down the sheet it is said last
  for (const { selectors, wraps, decls } of rules) {
    for (const decl of decls) {
      const list = rulesIn(now)
      const sign = signOf(ruleOf(selectors, [], wraps))
      const i = list.findLastIndex((rule) => rule.kind === 'rule' && signOf(rule) === sign)
      if (i >= 0 && i > (at.get(decl.name) ?? -1)) {
        now = css.apply(now, css.setDecl(now, list[i].item, decl.name, decl.value, { important: decl.important }))
        at.set(decl.name, i)
      } else {
        now = `${now.trimEnd()}${now.trim() ? '\n\n' : ''}${cssOf([ruleOf(selectors, [decl], wraps)], css.step(now))}`
        at.set(decl.name, rulesIn(now).length - 1)
      }
    }
  }
  return now
}

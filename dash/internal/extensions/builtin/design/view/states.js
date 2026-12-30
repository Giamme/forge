// states.js: how the things of a page look while somebody is at them: under the pointer, with the focus, pressed, or off. Only what
// some rule of the page says of that is looked at, on one of all that look alike. Each is seen in that state for a moment that no
// picture falls in, so it works on the canvas that a person looks at, too.
import * as css from '../doc/css.js'
import { nameOf } from '../doc/edit.js'
import { texts, value, walk } from '../doc/markup.js'
import { compounds } from '../doc/selector.js'
import { addCss, envOf, selectorOf } from '../doc/style.js'
import { clip } from '../doc/text.js'
import { tokensOf } from '../doc/tokens.js'
import { once, twins } from './shows.js'

export const SAYS = { hover: 'under the pointer', focus: 'with the focus', active: 'pressed', disabled: 'off' }

const NAMES = { hover: 'hover', active: 'active', focus: 'focus', 'focus-visible': 'focus', disabled: 'disabled' }
const PASSES = /:(hover|active|focus-visible|focus|disabled)(?![\w-])/g
const NOT = /:not\((?:[^()]|\([^()]*\))*\)/g
const ONE_OF = /:(?:is|where)\(([^()]*)\)/g
const PAINTS = /color$|^background|^opacity$|^(fill|filter|mix-blend-mode|font|font-size|font-weight)$/
const FORM = /^(button|input|select|textarea|fieldset)$/

// isMet says that the conditions that a rule stands in hold in a frame.
function isMet(rule, env) {
  for (let up = rule.parent; up; up = up.parent) if (up.kind === 'at' && (up.name === 'media' ? !css.media(up.prelude, env) : /keyframes$/.test(up.name))) return false
  return true
}

// passing takes the states out of one compound of a selector: {states, rest}. What it says of a state that is not, stays.
function passing(compound) {
  const kept = []
  let text = compound.replace(NOT, (words) => `\u0001${kept.push(words) - 1}\u0002`)
  const states = new Set()
  const take = (_, state) => (states.add(state), '')
  text = text.replace(ONE_OF, (words, inner) => (new RegExp(PASSES).test(inner) ? (inner.replace(PASSES, take), '') : words)).replace(PASSES, take)
  // eslint-disable-next-line no-control-regex
  return { states: [...states], rest: text.replace(/\u0001(\d+)\u0002/g, (_, i) => kept[i]) || '*' }
}

// rulesIn are the rules of a drawn page that ask for a state: {state, by, part, rule, sheet, order, weight}, by the selector of what is
// in it, and part that of what the rule dresses.
function* rulesIn(view, isMeant) {
  const env = envOf(view)
  let order = 0
  for (const sheet of view.sheets) {
    if (!css.media(sheet.media, env)) continue
    for (const rule of css.walk(sheet.items)) {
      order++
      if (rule.kind !== 'rule' || !isMeant(rule) || !isMet(rule, env)) continue
      for (const part of css.split(selectorOf(rule))) {
        const list = compounds(part)
        const at = list.findLastIndex((one, i) => i % 2 === 0 && passing(one).states.length)
        const { states, rest } = at < 0 ? { states: [], rest: '' } : passing(list[at])
        const lead = list.slice(0, Math.max(at, 0)).map((one, i) => (i % 2 ? one : passing(one).rest)).join('')
        yield { states, by: at < 0 ? part : `${lead}${rest}`, part, rule, sheet, order, weight: css.weight(part) }
      }
    }
  }
}

const findIn = (view, selector) => {
  try {
    return view.find(css.scopedSelector(selector))
  } catch {
    return [] // one that this browser does not know, or a part that no element stands for
  }
}

// during has a thing be in a state while work looks at it.
export function during(view, key, state, work) {
  const el = view.el(key)
  const isOff = state === 'disabled'
  if (!el || (isOff ? el.disabled : (view.marks.get(key) ?? '').split(' ').includes(state))) return null
  const turn = (on) => {
    if (!isOff) return view.mark(key, state, on)
    el.toggleAttribute('disabled', on)
    return view.said.delete(el)
  }
  turn(true)
  try {
    return work()
  } finally {
    turn(false)
  }
}

// inStates looks at the words of what a rule has in some state. judging() answers a function that says of an element, by its key,
// how well its words are read as it is then: {got, least, ink, ground}, or null for no matter. It gives what is only then hard to
// read: {key, keys, state, words, got, least, ink, ground}.
export function* inStates({ view, page, nodes }, judging) {
  const isShown = (key) => !!view.box(key)
  const seen = new Set()
  const wanted = new Map() // a state -> the elements that some rule has in it
  for (const { states, by, part } of rulesIn(view, (rule) => rule.items.some((item) => item.kind === 'decl' && PAINTS.test(item.name)))) {
    for (const said of states) {
      const state = NAMES[said]
      const name = `${state} ${by}`
      if (!wanted.has(state)) wanted.set(state, new Map())
      const list = wanted.get(state)
      if (!seen.has(name)) for (const key of findIn(view, by)) if (!list.has(key)) list.set(key, new Set())
      seen.add(name)
      // What stands beside it and changes along with it.
      if (/[+~]/.test(part)) for (const parts of list.values()) parts.add(part)
      yield null
    }
  }
  const place = new Map(nodes.map((node, i) => [node.key, i]))
  for (const [state, list] of wanted) {
    const those = [...list.keys()].map((key) => page.node(key)).filter((node) => node && node !== page.body && place.has(node.key) && (state !== 'disabled' || FORM.test(node.tag)))
    for (const like of twins(page, those)) {
      yield null
      const lead = like.find(({ key }) => isShown(key))
      if (!lead) continue
      const said = [...walk(lead)].filter(({ type }) => type === 'element').map(({ key }) => key)
      const found = during(view, lead.key, state, () => {
        const more = [...list.get(lead.key)].flatMap((part) => findIn(view, part))
        const judge = judging()
        return [...new Set([...said, ...more])].slice(0, 120).map((key) => ({ key, is: judge(key) })).filter(({ is }) => is && is.got < is.least).sort((a, b) => a.is.got - b.is.got)[0]
      })
      const before = found && judging()(found.key)
      if (!found || (before && before.got < before.least)) continue
      yield { key: lead.key, keys: like.map(({ key }) => key), state, words: clip(texts(page.text, page.node(found.key)) || nameOf(page, page.node(found.key)), 40), ...found.is }
    }
  }
}

// ---- the focus

const TAKES_AWAY = (decl) => /^outline(-style|-width|-color)?$/.test(decl.name) && /^(none|0(px)?|transparent)$|\btransparent\b|(^|\s)(none|0)(\s|$)/.test(decl.value)
const SHOWS = /^(outline|box-shadow|border|background|color|text-decoration|text-underline|transform|scale|translate|filter|opacity|font-weight)/
const isFocus = /:focus(-visible|-within)?(?![\w-])/
const canHave = (node) => /^(button|input|select|textarea|summary)$/.test(node.tag) || (node.tag === 'a' && value(node, 'href') !== null) || Number(value(node, 'tabindex')) >= 0 && value(node, 'tabindex') !== null

// unseen finds what a rule takes the outline of the focus away from, where nothing else shows that it has it.
export function* unseen({ board, file, view, page, nodes }) {
  const isIn = new Set(nodes.map(({ key }) => key))
  const taken = new Map() // key -> the rule that takes its outline away
  const shown = new Map() // key -> what shows its focus: how heavy an outline is, Infinity for anything else
  const says = (rule) => rule.items.filter((item) => item.kind === 'decl')
  const least = ({ weight, order }) => weight + order / 1e6
  const kidsOf = once((key) => [...walk(page.node(key))].filter((node) => node.type === 'element').map((node) => node.key))
  for (const one of rulesIn(view, (rule) => says(rule).some((decl) => /^outline/.test(decl.name)) || isFocus.test(rule.selector))) {
    yield null
    const decls = says(one.rule)
    const bare = one.part.replace(NOT, '')
    const takes = decls.find(TAKES_AWAY)
    if (takes && !/:not\([^)]*:focus-visible/.test(one.part) && !/::/.test(one.part)) {
      for (const key of findIn(view, one.by)) if (isIn.has(key) && !(least(taken.get(key) ?? { weight: -1, order: 0 }) > least(one))) taken.set(key, { ...one, important: takes.important })
    }
    const does = isFocus.test(bare) && decls.filter((decl) => SHOWS.test(decl.name) && !TAKES_AWAY(decl) && !/^(none|0|transparent)$/.test(decl.value))
    if (!does?.length) continue
    const isWithin = /:focus-within/.test(bare)
    const by = isWithin ? bare.slice(0, bare.indexOf(':focus-within')) || '*' : one.by
    const how = does.every((decl) => /^outline/.test(decl.name)) ? least(one) : Infinity
    for (const key of isWithin ? findIn(view, by).flatMap(kidsOf) : findIn(view, by)) shown.set(key, Math.max(shown.get(key) ?? 0, how))
  }
  const list = [...taken].filter(([key, rule]) => canHave(page.node(key)) && !((shown.get(key) ?? 0) > least(rule)) && view.box(key)).map(([key]) => page.node(key))
  for (const like of twins(page, list)) {
    yield null
    for (const { key } of like) {
      yield {
        key, title: 'The focus does not show', text: 'A rule takes its outline away and puts nothing in its place: who goes by the keys does not see where they are.', same: `focus ${taken.get(key).part}`,
        mend: { title: 'Give it an outline', work: (draft, keys) => outlined(draft, board, file, keys.map((one) => taken.get(one)).filter(Boolean)) },
      }
    }
  }
}

// outlined has what those rules are for show the focus: by an outline in the colour that the board has for it.
function outlined(draft, board, file, rules) {
  const colours = tokensOf(board).list.filter(({ kind }) => kind === 'color')
  const token = [/focus|ring/, /^--(color-)?(accent|primary|brand)$/, /accent|primary|brand/].map((words) => colours.find(({ name }) => words.test(name) && !/text|on-|foreground/.test(name))).find(Boolean)
  for (const { by, sheet, important } of new Map(rules.map((rule) => [rule.by, rule])).values()) {
    const more = important ? ' !important' : ''
    addCss(draft, file, `${by}:focus-visible {\n  outline: 2px solid ${token ? `var(${token.name})` : 'currentcolor'}${more};\n  outline-offset: 2px${more};\n}`, sheet.path)
  }
}

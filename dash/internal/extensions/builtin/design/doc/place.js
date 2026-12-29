// place.js: what an element says of its place on a page: how it stands among its neighbours, or free of them. Another one can
// stand there as it did.
import * as css from './css.js'
import { PLACE } from './home.js'
import { setStyle, unsaid } from './style.js'
import { limitIn } from './within.js'

// What a word of a place comes to where nobody says it.
const FIRST = [[/^position$/, 'static'], [/^(margin|flex-grow|order)/, '0'], [/^flex-shrink$/, '1'], [/^flex$/, '0 1 auto'], [/./, 'auto']]
const first = (name) => FIRST.find(([is]) => is.test(name))[1]

// placeOf are the words of an element's place at every size of its page, {name: value}, each as the strongest rule says it.
// How it is turned is no matter of its place.
export function placeOf({ rules }) {
  const words = {}
  for (const { rule, state } of rules) {
    if (state || limitIn(rule)) continue
    for (const { kind, name, value } of rule.items) {
      if (kind !== 'decl' || !PLACE.test(name) || name === 'rotate') continue
      for (const weaker of Object.keys(words)) if (weaker === name || css.covers(weaker).includes(name)) delete words[weaker]
      words[name] = value
    }
  }
  return words
}

// takePlace has an element stand as another did (box.js says what is held of both).
export function takePlace(draft, held, old) {
  const words = placeOf(old)
  const mine = placeOf(held)
  // What is free in it is counted from it all the same.
  if (mine.position === 'relative' && !words.position) delete mine.position
  const gone = Object.keys(mine).filter((name) => !(name in words))
  setStyle(draft, held.view, held.key, { ...Object.fromEntries(gone.map((name) => [name, unsaid(held, name, first(name))])), ...words }, null, held.rules)
}

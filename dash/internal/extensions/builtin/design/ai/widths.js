// widths.js: a page that stands in several frames, each a window of another width, as an AI hears of it: at which sizes holds
// what it says on one of them (doc/reach.js).
import * as css from '../doc/css.js'
import { nameIn } from '../doc/home.js'
import { reachOf, saysReach } from '../doc/reach.js'
import { sets } from '../doc/style.js'
import { elsewhere, limitIn } from '../doc/within.js'

const lower = (words) => words[0].toLowerCase() + words.slice(1)
const list = (names) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0])
const othersOf = ({ frames }, one) => frames.filter((frame) => frame.id !== one.id && frame.file === one.file)

// whenSay says at which widths a rule holds, or nothing for every size.
export const whenSay = (rule) => {
  const limit = limitIn(rule)
  return limit ? lower(saysReach(limit)) : ''
}

// pageSay says of a frame which others show the same page, and how far a style goes that change gives there.
export function pageSay(board, frame) {
  const others = othersOf(board, frame)
  if (!others.length || nameIn(frame.file)) return ''
  const reach = reachOf(board, frame)
  return `the same page as ${list(others.map(({ id }) => id))}: a style that change gives here holds ${reach ? lower(saysReach(reach)) : 'at every size'}`
}

// reaching is a drawn frame to change a style on: how far that goes is as for a person there, or as sizes says, "here" or
// "every".
export function reaching(board, view, frame, sizes) {
  const reach = reachOf(board, frame)
  if (sizes === 'here' && !reach) {
    const others = othersOf(board, frame).map(({ id }) => id)
    throw new Error(others.length ? `What a page looks like at every size is said on ${frame.id}, the first of its frames. For another width alone, change it on ${list(others)}.` : `No other frame shows the page of ${frame.id}: copy, with same_page and a size, makes one, and a style given there holds at its width alone.`)
  }
  return reach ? Object.create(view, { reach: { value: { ...reach, wide: sizes === 'every' } } }) : view
}

// waysSay says what gave way where a page has too little room on a narrower frame, and how: ways are {how, n, name, ref}, in turn,
// name the component that says so for all of its copies.
const WAYS = {
  stack: 'one under another',
  wrap: 'on in the next line',
  closer: 'closer together',
  hug: 'with columns as wide as what is in them',
  scroll: 'scrolls sideways',
  fill: 'as wide as the room there is',
  edges: 'with narrower edges',
  inset: 'with an edge at its end',
  type: 'in smaller type',
  larger: 'in larger type',
  text: 'with its words in fewer columns',
  break: 'with its words on more lines',
  whole: 'in one line',
  flow: 'in the flow of the page',
  grow: 'as high as what is in it',
}
export function waysSay(ways) {
  const last = new Map() // a row that gave way twice stands as it did the second time
  for (const { how, n, name = null, ref } of ways) last.set(`${ref} ${how in WAYS && !/^(stack|wrap|closer|hug|scroll)$/.test(how) ? how : 'row'}`, { ref, name, way: WAYS[how] ?? `in ${n} columns` })
  const some = (refs) => (refs.length > 12 ? `${refs.slice(0, 12).join(', ')} and ${refs.length - 12} more` : list(refs))
  const said = (those) => [...Map.groupBy(those, ({ way }) => way)].map(([way, ones]) => `${some(ones.map(({ ref }) => ref))} ${way}`).join('; ')
  const parts = [...Map.groupBy(last.values(), ({ name }) => name)].sort(([a], [b]) => !!a - !!b)
  const all = parts.map(([name, those]) => `${name ? `in the component ${name}, for all of its copies at that width, ` : ''}${said(those)}`)
  return all.length ? `What had too little room there gave way, at its width alone: ${all.join('; ')}. Look at it, and change there what should be different.` : ''
}

// widthsSay says of a change where it holds, and what another width keeps. styled are the styles it gave, {keys, names}, reach is
// how far they went (that of the draft), and text the CSS that came with it.
export function widthsSay(board, frame, view, { styled, reach, text = '' }) {
  const others = othersOf(board, frame)
  if (!others.length || nameIn(frame.file)) return []
  const at = (limit) => others.filter(({ width }) => (limit.most !== undefined ? width <= limit.most : width >= limit.least)).map(({ id }) => id)
  const kept = new Map() // the words of a width -> {ids, names}
  for (const { keys, names } of styled) {
    for (const key of keys) {
      for (const { rule } of elsewhere(view, key)) {
        const limit = limitIn(rule)
        const own = names.filter((name) => sets(rule, name))
        if (!own.length || !at(limit).length) continue
        const words = saysReach(limit)
        kept.set(words, { ids: at(limit), names: new Set([...(kept.get(words)?.names ?? []), ...own]) })
      }
    }
  }
  const away = reach ? others.filter(({ width }) => reach.others.includes(width)).map(({ id }) => id) : []
  const everywhere = text && reachOf(board, frame) && [...css.walk(css.parse(text).items)].some((item) => item.kind === 'rule' && item.parent?.kind !== 'rule' && !limitIn(item))
  return [
    away.length ? `The style holds ${lower(saysReach(reach))}: ${list(away)} ${away.length > 1 ? 'look as they did' : 'looks as it did'}. With sizes "every" it holds there, too.` : '',
    everywhere ? `What css says outside a condition holds at every size, on ${list(others.map(({ id }) => id))} too.` : '',
    ...[...kept].map(([words, { ids, names }]) => `${words}, as on ${list(ids)}, the page says another ${list([...names])}, and that stays: change it there.`),
  ].filter(Boolean)
}

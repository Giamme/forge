// drawing.js: what an AI draws: new frames, HTML and copies of components in them, and changes of what is there. Several frames,
// and a list of copies with their words, are one call and one step.
import { icons } from '../~kit/lucide.js'
import { inCss, led } from '../doc/addresses.js'
import { colorsIn, recolor } from '../doc/colors.js'
import { fits, markupOf } from '../doc/components.js'
import { addFrame, removeAll, spotFor } from '../doc/edit.js'
import { pageOf } from '../doc/leaves.js'
import { calledGuise } from '../doc/guise.js'
import { nameIn } from '../doc/home.js'
import { value } from '../doc/markup.js'
import { saysReach } from '../doc/reach.js'
import { replaceWords } from '../doc/replace.js'
import { named, sheetOf } from '../doc/sizes.js'
import { addPoint, lower, pointOf } from '../doc/starters.js'
import { addCss, settle } from '../doc/style.js'
import { tokensOf } from '../doc/tokens.js'
import { checkFrame } from '../view/check.js'
import { pageCalled, putInSection, spotIn } from './areas.js'
import { change, linkTokens, mindRules, partIn, place, unknownClasses, valuesOf } from './change.js'
import { besides, ofSystem, tidied } from './review.js'
import { fill, ready } from './rows.js'
import { before, brought, drawn, foundSay, framesOf, reachSay, said, tell, warnings } from './told.js'
import { become, wanted, wantedComponent, wantedGuise } from './variants.js'
import { reaching, widthsSay } from './widths.js'
import { called, clip, count, lostSay, outline, quoted } from './words.js'

const NEW = 'frames/new.html' // a page that has no file yet stands with the others

export function drawing(desk) {
  // begin puts one new frame into a draft, and answers {id, file, parts, lost, says, html, css}.
  async function begin(sheet, draft, one, { at = null } = {}) {
    const { title, html = '', css, size = 'laptop', width, height, below, beside, page, note, start } = one
    const { html: whole, lost } = await drawn(html)
    const { parts, says } = await brought(sheet, NEW, whole, css)
    const box = { width: width ?? named(size).width, height: height ?? named(size).height }
    const findIn = (name) => draft.data.frames.find(({ id, title: words }) => id === name || words === name) ?? sheet.frame(name, { placed: true })
    const near = below ?? beside ? findIn(below ?? beside) : null
    const there = page === undefined ? pageOf(draft, near ?? {}) : pageCalled(draft, page)
    const next = near && pageOf(draft, near) === there ? near : null
    const { frames } = draft.data
    const id = addFrame(draft, { title, ...box, x: 0, y: 0, note, page: there ?? undefined, html: parts.whole ? parts.html : undefined })
    const { file } = draft.data.frames.find((f) => f.id === id)
    if (!parts.whole && parts.html) place(draft, file, null, 'inside', parts.html)
    if (parts.css) addCss(draft, file, parts.css)
    linkTokens(draft, file)
    // Without a height it is as high as what it holds, and as its size at least; a slide is as high as a slide.
    if (height === undefined && !sheetOf(box)) box.height = Math.max(box.height, await sheet.heightIn(draft, id))
    const all = { data: { ...draft.data, frames } }
    draft.set(id, { ...(at ? at(all, there) : spotFor(all, box, next, { under: !!below, page: there })), height: box.height })
    if (start || frames.length === 0) draft.set(null, { start: id })
    return { id, file, parts, lost, says, html, css }
  }

  // started puts the frames of a starting point (doc/starters.js) on the board, in its look.
  async function started(sheet, from, { section, title, page, beside }) {
    const point = await pointOf(from)
    const draft = sheet.board.draft()
    if (page !== undefined) draft.onto = pageCalled(draft, page)
    const ids = addPoint(draft, point, { beside: beside ? sheet.frame(beside, { placed: true }) : null })
    if (section) putInSection(draft, section, ids)
    if (!sheet.board.frames.length) draft.set(null, { start: ids[0] })
    await sheet.commit(draft, title ?? `Begin with ${lower(point.title)}`, ids.map((id) => ({ frame: { id } })))
    return said(
      `${count(ids.length, 'frame')} to begin with, of ${quoted(point.title)}: ${ids.map((id) => { const one = sheet.board.frame(id); return `${id} ${one.width}×${one.height}` }).join(', ')}.`,
      'Their words and pictures stand for nothing yet: read each, and make it this product\'s with change and write. What the board has a component for, take from there.',
    )
  }

  // together is what one change of several frames works on: the frames, drawn, each page once unless sizes are of one width.
  async function drawnOf(sheet, names) {
    const list = []
    for (const name of names) {
      const one = sheet.frame(name)
      if (!list.some((other) => other.one.id === one.id)) list.push({ one, view: await sheet.draw(one) })
    }
    return list
  }

  return {
    add_frame({ board, frames, title: step, section, starts_with: from, ...single }, call) {
      return desk.on(call, board, async (sheet) => {
        if (from) {
          if (frames || single.html !== undefined) throw new Error('starts_with brings frames that are drawn already: change them after, or give html without it.')
          return started(sheet, from, { section, title: step, ...single })
        }
        const list = frames?.length ? frames : [{ ...single, title: step }]
        if (!list.every(({ title }) => title)) throw new Error('Say in title what each frame is called.')
        const draft = sheet.board.draft()
        const made = []
        // Those of a section stand in a row of it, one beside the other.
        for (const one of list) {
          const last = section && made.length && !one.below ? { beside: made.at(-1).id } : {}
          const isFirst = section && !made.length && !one.below && !one.beside
          made.push(await begin(sheet, draft, { page: single.page, ...last, ...one }, isFirst ? { at: (all, page) => spotIn(all, section, page) } : {}))
        }
        if (section) putInSection(draft, section, made.map(({ id }) => id))
        await sheet.commit(draft, frames?.length ? (step ?? `New frames ${list.map(({ title }) => title).join(', ')}`) : `New frame ${step}`, made.map(({ id, file }) => ({ frame: { id, file } })))
        const says = []
        for (const { id, parts, lost, says: more, html, css } of made) {
          const now = sheet.frame(id)
          const view = await sheet.draw(now)
          const found = checkFrame(sheet.board, now, view)
          const isMany = made.length > 1
          says.push(
            `The frame ${id} is on the board, ${now.width}×${now.height} at ${now.x},${now.y}: ${now.file}`,
            isMany ? '' : outline(view, view.page.body, { board: sheet.board, depth: 3, most: 40 }),
            foundSay(found, new Map([[id, view.page]]), 'The check says:', isMany ? 5 : 12),
            await ofSystem(sheet, parts),
            await warnings(sheet, now, { text: `${html} ${css ?? ''}`, html: parts.whole ? '' : html, css: parts.css, lost }),
            more,
          )
        }
        return said(says)
      })
    },

    write({ board, frame, element, where = 'inside', html, component, variant, rows, css, title }, call) {
      return desk.on(call, board, async (sheet) => {
        if ((html === undefined) === (component === undefined)) throw new Error('Give html, or component: one of the two.')
        if ((variant !== undefined || rows) && component === undefined) throw new Error(`${rows ? 'rows are' : 'variant is'} of a component: say which one in component.`)
        const one = sheet.frame(frame)
        const { board: now } = sheet
        const draft = now.draft()
        let filled = null
        if (component !== undefined) {
          const made = wantedComponent(now, component)
          component = made.name
          if (!fits(now, component, one.file)) throw new Error('A component cannot stand in itself.')
          if (rows?.length) filled = await ready(sheet, one.file, component, rows)
          html = Array.from({ length: rows?.length || 1 }, () => markupOf(made, one.file, now)).join('\n')
        }
        const as = variant === undefined ? [] : wanted(now, component, variant)
        const { html: whole, lost } = await drawn(html)
        const { parts, says } = await brought(sheet, one.file, whole, css)
        const was = before(sheet, one)
        const beside = await besides(sheet, one)
        const n = rows?.length > 1 ? `${rows.length}` : ''
        const words = title ?? (component ? ['Add', n, component, variant === undefined ? '' : calledGuise(wantedGuise(now, component, variant)).toLowerCase()].filter(Boolean).join(' ') : `${where === 'replace' ? 'Write' : 'Add to'} ${one.title || one.id}`)
        const missing = new Set()
        let keys
        if (parts.whole) {
          if (where !== 'replace' || element) throw new Error('A whole page takes the place of the frame\'s: where "replace", and no element.')
          const page = now.page(one.file)
          if (page) sheet.mind(page, [page.body.key], { whole: true })
          draft.write(one.file, parts.html)
          if (nameIn(one.file)) settle(draft, one.file)
          if (parts.css) addCss(draft, one.file, parts.css)
          keys = [draft.page(one.file).body.key]
        } else {
          const view = await sheet.draw(one)
          const { page } = view
          const key = element ? sheet.key(view, one, element) : null
          const isBeside = key && (where === 'before' || where === 'after')
          sheet.mind(page, [isBeside ? page.node(key).parent.key : (key ?? page.body.key)], { whole: where === 'replace' })
          if (!parts.html && where !== 'replace') throw new Error('There is no HTML in html.')
          keys = parts.html ? place(draft, one.file, key, where, parts.html) : (key ? removeAll(draft, one.file, [key]) : place(draft, one.file, null, 'replace', ''), [])
          if (parts.css) addCss(draft, one.file, parts.css)
        }
        if (component !== undefined) {
          for (const key of keys) become(draft, one.file, key, as)
          filled?.rows.forEach((row, i) => keys[i] && fill(draft, one.file, keys[i], row, filled.library).forEach((label) => missing.add(label)))
        }
        linkTokens(draft, one.file)
        const done = await sheet.commit(draft, words, [{ frame: one, keys }])
        if (!done) return 'Nothing changed: the frame said this already.'
        const held = await ofSystem(sheet, component === undefined ? parts : { css: parts.css })
        return tell(sheet, one, keys, done, {
          beside,
          more: [
            missing.size ? `${component} has no place for ${[...missing].join(', ')} as this copy is.` : '',
            held,
            reachSay(sheet, one, was),
            says,
            filled?.says ?? [],
            await warnings(sheet, one, { text: `${parts.html} ${parts.css}`, html: parts.whole ? '' : html, css: parts.css, lost: [...lost, ...(filled?.lost ?? [])] }),
          ],
        })
      })
    },

    change({ board, frame, frames, changes = [], css, words, title }, call) {
      return desk.on(call, board, async (sheet) => {
        const swaps = Object.entries(words ?? {})
        if (!changes.length && !css && !swaps.length) throw new Error('Say what to change: changes, css, or words.')
        mindRules(css)
        const names = [...new Set([...(frames ?? []), ...(frame === undefined ? [] : [frame])])]
        if (!names.length && (changes.length || css)) throw new Error('Say in frame, or frames, where to change that.')
        const draft = sheet.board.draft()
        const told = swaps.length ? sayWords(sheet, draft, swaps, names) : null
        if (!changes.length && !css) {
          if (!told.n) return told.says
          await sheet.commit(draft, title ?? `Say “${clip(swaps[0][1], 24)}” instead of “${clip(swaps[0][0], 24)}”`, [])
          return `${told.says} Longer words may stick out: check tells.`
        }
        const library = changes.some(({ attributes }) => attributes?.['data-icon']) ? await icons() : null
        const { css: clean, says: slips } = tidied(css)
        const all = await drawnOf(sheet, names)
        const isMany = all.length > 1
        const lost = new Map()
        const found = new Set()
        const missing = new Set()
        const strange = []
        const says = []
        for (const at of all) {
          const { one, view } = at
          const got = await sheet.bring(one.file, (lead) => ({ changes: changes.map((item) => led(item, lead)), css: clean && inCss(clean, lead) }))
          says.push(...got.says)
          Object.assign(at, { was: before(sheet, one), beside: await besides(sheet, one), touched: [], styled: [] })
          for (const [i, item] of got.said.changes.entries()) {
            const to = item.leads_to ? sheet.frame(item.leads_to).id : item.leads_to
            const { selector } = partIn(item.element)
            if (isMany && !view.find(selector).length) continue
            found.add(i)
            const keys = sheet.keys(view, one, selector)
            sheet.mind(view.page, keys, { whole: item.text !== undefined })
            const seen = item.style ? reaching(sheet.board, view, one, item.sizes) : view
            if (item.style) at.styled.push({ keys, names: Object.keys(valuesOf(item.style)) })
            change(draft, seen, one, keys, { ...item, leads_to: to }, sheet.board, library, (name, things) => lost.set(name, [...(lost.get(name) ?? []), ...things]))
            if (item.colors) paint(sheet, draft, view, one, keys, item)
            if (item.classes?.add) strange.push(...unknownClasses(view, [item.classes.add].flat()))
            if (item.set) for (const key of keys) (await setsOf(sheet, draft, one, key, item)).forEach((label) => missing.add(label))
            at.touched.push(...keys)
          }
          if (clean) addCss(draft, one.file, got.said.css)
          linkTokens(draft, one.file)
          at.keys = [...new Set(at.touched)]
        }
        const none = changes.filter((_, i) => !found.has(i))
        if (none.length) throw new Error(`Nothing in ${all.map(({ one }) => one.id).join(', ')} fits ${none.map(({ element }) => element).join(', ')}.`)
        const [{ one, view, keys }] = all
        const on = isMany ? `${all.length} frames` : one.title || one.id
        const step = title ?? `${keys.length ? `Change ${isMany && keys.length ? changes[0].element : called(view.page, keys)}` : `Style ${on}`}${draft.reach ? `, ${saysReach(draft.reach).toLowerCase()}` : ''}`
        const done = await sheet.commit(draft, step, all.map(({ one: at, keys: its }) => ({ frame: at, keys: its })))
        if (!done) return said(slips, 'Nothing changed: it was so already.')
        const held = await ofSystem(sheet, { css: clean, styles: changes.filter((item) => item.style) })
        const lines = []
        for (const at of all) {
          const widths = widthsSay(sheet.board, at.one, await sheet.draw(at.one), { styled: at.styled, reach: draft.reach, text: clean })
          const own = await tell(sheet, at.one, at.keys, done, { each: true, most: isMany ? 3 : 12, beside: isMany ? null : at.beside, more: [widths, reachSay(sheet, at.one, at.was)] })
          if (own) lines.push(isMany ? `${at.one.id}:\n${own}` : own)
        }
        return said(
          told?.n ? told.says : '',
          lines,
          [...lost].map(([name, things]) => lostSay(name, things)),
          missing.size ? `There is no place for ${[...missing].join(', ')} in a copy as it is.` : '',
          [...new Map(strange.map((one) => [one.name, one])).values()].map(({ name, near }) => `No stylesheet of the page has the class ${name}, so it does nothing.${near.length ? ` There are ${near.join(', ')}.` : ''}`),
          slips,
          held,
          [...new Set(says)],
          await warnings(sheet, one, { text: JSON.stringify(changes) + (clean ?? ''), css: isMany ? '' : clean }),
        ) || 'Done.'
      })
    },
  }
}

// sayWords has a draft say some words another way on frames, or on all, and answers {n, says}.
function sayWords(sheet, draft, swaps, names) {
  const only = names.length ? names.map((name) => sheet.frame(name).file) : null
  // Each goes by what those before it left.
  const now = { board: { texts: sheet.board.texts, page: (file) => draft.page(file) }, edit: (file, edits) => draft.edit(file, edits) }
  let n = 0
  const says = swaps.map(([from, to]) => {
    const got = replaceWords(now, from, to, { only })
    n += got.n
    const kept = got.locked ? ` ${got.locked === 1 ? 'One place is locked by the user and stays' : `${got.locked} places are locked by the user and stay`}.` : ''
    if (!got.n) return `Nothing ${only ? 'there' : `on ${sheet.board.name}`} says ${quoted(from)}.${kept}`
    return `${count(got.n, 'place')} ${got.n === 1 ? 'says' : 'say'} ${quoted(to)} now: ${got.files.map(({ file, n: times }) => `${framesOf(sheet, file)} ${times}`).join(', ')}.${kept}`
  })
  return { n, says: says.join(' ') }
}

// paint has other colours stand where some elements, and what is in them, say those that an AI names.
const asValue = (text) => {
  const plain = String(text).trim()
  return plain.startsWith('--') ? `var(${plain})` : plain
}
const flat = (text) => {
  const plain = asValue(text).toLowerCase()
  return /^#[0-9a-f]{3,4}$/.test(plain) ? `#${[...plain.slice(1)].map((one) => one + one).join('')}` : plain
}
function paint(sheet, draft, view, one, keys, { element, colors }) {
  const there = colorsIn(view, keys, tokensOf(sheet.board))
  for (const [from, to] of Object.entries(colors)) {
    const found = there.find(({ value: is }) => flat(is) === flat(from))
    if (!found) throw new Error(`Nothing in ${element} on ${one.id} has the colour ${from}. ${there.length ? `Its colours are ${there.slice(0, 12).map(({ value: is }) => is).join(', ')}.` : 'It has no colour of its own.'}`)
    recolor(draft, found, asValue(to))
  }
}

// setsOf has a copy of a component say what an AI calls by the names of its things.
async function setsOf(sheet, draft, one, key, { element, set }) {
  const name = value(draft.page(one.file).node(key), 'data-component')
  if (!name) throw new Error(`${element} is no copy of a component: set is for those. Say how it looks in style, and what it says in text or attributes.`)
  const { rows: [row], library } = await ready(sheet, one.file, name, [set])
  return fill(draft, one.file, key, row, library)
}

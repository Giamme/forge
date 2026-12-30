// spoken.js: what a page is to somebody who hears it, or goes over it with the keys: names of what can be pressed, words for the
// pictures, headings in their order, parts that one can go to. It is all in the page's own text: nothing has to be drawn for it.
// Each rule answers {key, title, text, grave, same, mend} for what it finds, as view/check.js has them.
import { labelled, setAttribute } from './edit.js'
import { nameIn } from './home.js'
import { sheetOf } from './sizes.js'
import * as css from './css.js'
import { sheetsFor } from './links.js'
import { attr, elements, find, inside, setAttr, setTag, texts, value, walk } from './markup.js'

export const says = (page, node) => node.children.some((child) => child.type === 'text' && /[\p{L}\p{N}]/u.test(page.text.slice(child.start, child.end)))
export const decorates = (node) => value(node, 'aria-hidden') === 'true' || attr(node, 'alt')?.value === ''

const EMPTY = /^(script|style|template|noscript|link|meta|title|head)$/
// isSilent says that nobody hears of an element: it is hidden, or in something that is.
export function isSilent(node) {
  for (let up = node; up?.type === 'element'; up = up.parent) if (EMPTY.test(up.tag) || value(up, 'hidden') !== null || value(up, 'inert') !== null || value(up, 'aria-hidden') === 'true') return true
  return false
}
const roleOf = (node) => (value(node, 'role') ?? '').trim().split(/\s+/)[0]

// ---- what something is called

const byId = (page, id) => find(page.root, (node) => value(node, 'id') === id)
const plain = (words) => (words ?? '').replace(/\s+/g, ' ').trim()

// wordsOf is what somebody hears of what an element holds.
function wordsOf(page, node) {
  return plain(
    node.children
      .map((child) => {
        if (child.type === 'text') return texts(page.text, child)
        if (child.type !== 'element' || EMPTY.test(child.tag) || value(child, 'aria-hidden') === 'true' || value(child, 'hidden') !== null) return ''
        return value(child, 'aria-label') || (child.tag === 'img' ? value(child, 'alt') : child.tag === 'svg' ? texts(page.text, { ...child, children: child.children.filter(({ tag }) => tag === 'title' || tag === 'text') }) : wordsOf(page, child))
      })
      .join(' '),
  )
}
// spokenName is what an element is called for who hears the page, '' for nothing.
export function spokenName(page, node) {
  const by = plain(value(node, 'aria-labelledby')).split(' ').filter(Boolean).map((id) => byId(page, id)).filter(Boolean)
  if (by.length) return plain(by.map((one) => value(one, 'aria-label') || wordsOf(page, one)).join(' '))
  const own = plain(value(node, 'aria-label'))
  if (own) return own
  if (node.tag === 'input') return plain(value(node, /^image$/i.test(value(node, 'type') ?? '') ? 'alt' : 'value')) || plain(value(node, 'title'))
  return wordsOf(page, node) || plain(value(node, 'title'))
}

// What the icons of the library mean on a button. One that is not here is called as the library calls it.
const MEANS = {
  x: 'Close', 'circle-x': 'Close', trash: 'Delete', plus: 'Add', 'circle-plus': 'Add', minus: 'Less', pencil: 'Edit', pen: 'Edit', 'square-pen': 'Edit', search: 'Search', menu: 'Menu', 'align-justify': 'Menu', ellipsis: 'More', 'ellipsis-vertical': 'More', settings: 'Settings', cog: 'Settings',
  'sliders-horizontal': 'Filter', 'list-filter': 'Filter', funnel: 'Filter', bell: 'Notifications', user: 'Account', 'user-round': 'Account', 'circle-user': 'Account', 'shopping-cart': 'Cart', 'shopping-bag': 'Bag', heart: 'Like', star: 'Favourite', bookmark: 'Save', house: 'Home', home: 'Home', check: 'Done',
  copy: 'Copy', eye: 'Show', 'eye-off': 'Hide', download: 'Download', upload: 'Upload', share: 'Share', send: 'Send', 'log-out': 'Log out', 'log-in': 'Log in', 'refresh-cw': 'Refresh', 'arrow-left': 'Back', 'chevron-left': 'Back', 'arrow-right': 'Next', 'chevron-right': 'Next', 'chevron-down': 'Open', 'chevron-up': 'Close',
  play: 'Play', pause: 'Pause', printer: 'Print', 'external-link': 'Open', 'circle-help': 'Help', 'circle-question-mark': 'Help', info: 'About', calendar: 'Pick a date', phone: 'Call', mail: 'Write a mail', 'map-pin': 'Place', moon: 'Dark', sun: 'Light', lock: 'Lock', globe: 'Language', paperclip: 'Attach', mic: 'Speak', camera: 'Take a picture',
}
// meantBy is what a button with only an icon does, by the icon's name; null for one that has none.
export function meantBy(name) {
  if (!name) return null
  const own = name.replace(/-\d+$/, '')
  return MEANS[name] ?? MEANS[own] ?? own.replace(/-/g, ' ').replace(/^./, (first) => first.toUpperCase())
}
const iconIn = (node) => find(node, (one) => one.tag === 'svg')
const iconName = (node) => {
  const icon = iconIn(node)
  return icon && (value(icon, 'data-icon') || value(icon, 'data-lucide') || /(?:^|\s)lucide-([a-z\d-]+)/.exec(value(icon, 'class') ?? '')?.[1] || null)
}

const PRESSED = /^(button|link|tab|menuitem|menuitemcheckbox|menuitemradio|checkbox|radio|switch|option)$/
const isPressed = (node) => PRESSED.test(roleOf(node)) || /^(button|summary)$/.test(node.tag) || (node.tag === 'a' && value(node, 'href') !== null) || (node.tag === 'input' && /^(button|image)$/i.test(value(node, 'type') ?? ''))
const calledOf = (node) => (node.tag === 'a' || roleOf(node) === 'link' ? 'A link' : node.tag === 'button' || roleOf(node) === 'button' ? 'A button' : 'Something to press')

const say = (name, to) => (draft, keys, { file }) => keys.forEach((key) => setAttribute(draft, file, key, name, to))

// ---- the rules

// each has a rule say what it finds of one element after the other, and can be interrupted before each.
const ofEach = (test) =>
  function* rule(at) {
    for (const node of at.nodes) {
      yield null
      if (!isSilent(node)) yield* test(node, at)
    }
  }

const FIELD = /^(input|select|textarea)$/
const isLabelled = (page, node) => ['aria-label', 'aria-labelledby', 'title'].some((name) => value(node, name)) || !!labelled(page, node)

// retag gives an element another tag and keeps what it looks like, where it is drawn (live): what a browser gives a tag of its
// own, and what a rule says of it.
const KEEPS = ['font-size', 'font-weight', 'line-height', 'margin-top', 'margin-bottom', 'margin-left', 'margin-right', 'padding-left', 'text-align', 'letter-spacing', 'color']
export function retag(draft, { file, keep = () => {} }, key, tag) {
  const page = draft.page(file)
  const was = page.node(key)
  if (!was || was.tag === tag) return
  const looks = keep(key, tag, KEEPS)
  draft.edit(file, setTag(page.text, was, tag))
  looks?.()
}

// What headings come to where each is one step under the last above it: key -> the level it should have.
function levelsOf(list) {
  const open = []
  const now = new Map()
  for (const { key, level } of list) {
    while (open.length && open.at(-1).level > level) open.pop()
    const top = open.at(-1)
    const to = !top ? level : top.level === level ? top.to : Math.min(level, top.to + 1)
    if (!top || top.level < level) open.push({ level, to })
    now.set(key, to)
  }
  return now
}
const levelOf = (node) => (/^h[1-6]$/.test(node.tag) ? Number(node.tag[1]) : roleOf(node) === 'heading' ? Number(value(node, 'aria-level') ?? 2) : 0)
const setLevel = (draft, at, key, level) => (/^h[1-6]$/.test(draft.page(at.file).node(key)?.tag ?? '') ? retag(draft, at, key, `h${level}`) : setAttribute(draft, at.file, key, 'aria-level', String(level)))

const LANDMARK = /^(header|nav|footer|aside|main|search)$/
const landmarkOf = (node) => ({ banner: 'header', navigation: 'nav', contentinfo: 'footer', complementary: 'aside', main: 'main', search: 'search' })[roleOf(node)] ?? (LANDMARK.test(node.tag) && !roleOf(node) ? node.tag : null)
// Where a header or a footer stands in a part of the page, it is that part's.
const isOfPage = (node) => {
  for (let up = node.parent; up?.type === 'element'; up = up.parent) if (/^(article|aside|main|nav|section|dialog)$/.test(up.tag)) return false
  return true
}

const NAMING = /^(for|form|list|headers|popovertarget|aria-(labelledby|describedby|controls|owns|details|errormessage|activedescendant|flowto))$/
// scopeOf is the largest part of a page around an element that has nothing else by its id in it.
function scopeOf(node, id) {
  let scope = node
  const n = (one) => [...walk(one)].filter((other) => other.type === 'element' && value(other, 'id') === id).length
  while (scope.parent?.type === 'element' && n(scope.parent) === 1) scope = scope.parent
  return scope
}
// ownId gives an element that has an id of others one of its own, and what stands around it and means it goes along.
function ownId(draft, file, key) {
  const page = draft.page(file)
  const node = page.node(key)
  const id = value(node, 'id')
  const taken = new Set([...walk(page.root)].filter((one) => one.type === 'element').map((one) => value(one, 'id')))
  let next
  for (let n = 2; taken.has((next = `${id.replace(/-\d+$/, '')}-${n}`)); n++);
  const edits = [...walk(scopeOf(node, id))].flatMap((one) =>
    (one.attrs ?? []).flatMap((a) => {
      if (one === node && a.name === 'id') return setAttr(page.text, one, 'id', next)
      const to = NAMING.test(a.name) ? a.value.split(/\s+/).map((word) => (word === id ? next : word)).join(' ') : a.value === `#${id}` ? `#${next}` : a.value
      return to === a.value ? [] : setAttr(page.text, one, a.name, to)
    }),
  )
  draft.edit(file, edits)
}

export const SPOKEN = {
  names: ofEach(function* names(node, { page }) {
    if (!isPressed(node) || spokenName(page, node)) return
    const kind = node.tag === 'input' ? 'Something to press' : calledOf(node)
    const icon = iconName(node)
    const picture = find(node, (one) => one.tag === 'img')
    // An icon that a stylesheet draws, or none at all: what it does nobody can know here.
    const to = meantBy(icon)
    const has = icon ? `It shows the icon ${icon} and no words` : iconIn(node) ? 'It shows an icon and no words' : picture ? 'It shows a picture and no words' : 'It has no words'
    yield { key: node.key, title: `${kind} without a name`, text: `${has}: who hears the page does not know what it does. Say it in aria-label.`, same: `${node.tag} ${icon}`, ...(to && { mend: { title: `Call it ${to}`, work: say('aria-label', to) } }) }
  }),

  pictures: ofEach(function* pictures(node, { page }) {
    if (node.tag !== 'img' || attr(node, 'alt') || value(node, 'aria-label') || /^(presentation|none)$/.test(roleOf(node))) return
    // Beside the words of a button or a link it says nothing more.
    let press = node.parent
    while (press?.type === 'element' && !isPressed(press)) press = press.parent
    const isBeside = press?.type === 'element' && !!wordsOf(page, press)
    yield { key: node.key, title: 'A picture without words', text: 'Say in alt what it shows, or leave alt empty when it only decorates.', same: `alt ${isBeside}`, ...(isBeside && { mend: { title: 'Say that it only decorates', work: say('alt', '') } }) }
  }),

  labels: ofEach(function* labels(node, { page }) {
    if (node.tag === 'label' && value(node, 'for') !== null && !byId(page, value(node, 'for'))) {
      const id = value(node, 'for')
      const inOwn = find(node, (one) => FIELD.test(one.tag))
      const kin = elements(node.parent)
      const next = kin.slice(kin.indexOf(node) + 1).map((one) => find(one, (other) => FIELD.test(other.tag) && value(other, 'type') !== 'hidden')).find(Boolean)
      const field = inOwn ?? (next && !isLabelled(page, next) ? next : null)
      const work = (draft, keys, { file }) => (value(field, 'id') ? setAttribute(draft, file, node.key, 'for', value(field, 'id')) : setAttribute(draft, file, field.key, 'id', id))
      yield { key: node.key, title: 'A label that names nothing', text: `It is for ${id}, and nothing on the page has that id: a press on it does nothing.`, ...(field && { mend: { title: 'Join it to its field', work } }) }
    }
    if (!FIELD.test(node.tag) || /^(hidden|submit|button|reset|image)$/i.test(value(node, 'type') ?? '') || isLabelled(page, node)) return
    const hint = plain(value(node, 'placeholder'))
    yield { key: node.key, title: 'A field without a label', text: 'A hint in it is no label: it goes when somebody types.', same: `label ${hint}`, ...(hint && { mend: { title: 'Call it what its hint says', work: say('aria-label', hint) } }) }
  }),

  * headings({ page, file, nodes }) {
    if (nameIn(file)) return
    const list = nodes.filter((node) => levelOf(node) && !isSilent(node)).map((node) => ({ node, key: node.key, level: levelOf(node) }))
    const first = list.filter(({ level }) => level === 1)
    for (const { key } of first.slice(1)) yield { key, title: 'More than one first heading', text: 'One <h1> says what the page is, and the others are parts of it: <h2>.', same: 'h1', mend: { title: 'Make it a second one', work: (draft, keys, at) => keys.forEach((one) => setLevel(draft, { ...at, file }, one, 2)) } }
    const to = levelsOf(list)
    for (const { node, key, level } of list) {
      if (to.get(key) === level) continue
      const before = list[list.findIndex((one) => one.key === key) - 1]
      yield { key, title: 'A heading skips a step', text: `“${texts(page.text, node).slice(0, 40)}” is an h${level} after an h${before.level}: who goes from heading to heading looks for what is between them.`, same: 'step', mend: { title: 'Put them in order', work: (draft, keys, at) => keys.forEach((one) => setLevel(draft, { ...at, file }, one, to.get(one))) } }
    }
  },

  * ids(at) {
    const { file, nodes } = at
    const all = Map.groupBy(nodes.filter((node) => !node.svg && value(node, 'id')), (node) => value(node, 'id'))
    const twice = [...all].filter(([, list]) => list.length > 1)
    if (!twice.length) return
    const named = new Set(sheetsFor(at.board, file).flatMap(({ items }) => [...css.walk(items)].flatMap((item) => (item.kind === 'rule' ? [...item.selector.matchAll(/#([\w-]+)/g)].map(([, id]) => id) : []))))
    const isMeant = (id) => named.has(id) || nodes.some((node) => node.attrs.some((a) => (NAMING.test(a.name) ? a.value.split(/\s+/).includes(id) : a.value === `#${id}`)))
    for (const [id, list] of twice) {
      for (const node of list.slice(1)) {
        yield {
          key: node.key, title: 'Two things with one id', text: `${list.length} elements are called ${id}. A label, a link or a script that means one of them finds the first.`, grave: isMeant(id), same: `id ${id}`,
          // A rule that names it would leave the others.
          ...(!named.has(id) && { mend: { title: 'Give each its own', work: (draft, keys) => keys.forEach((key) => ownId(draft, file, key)) } }),
        }
      }
    }
  },

  order: ofEach(function* order(node) {
    const said = Number(value(node, 'tabindex'))
    if (said > 0) yield { key: node.key, title: 'Its turn is out of order', text: `tabindex ${said} has Tab come here before all else on the page. 0 leaves it where it stands.`, same: 'tabindex', mend: { title: 'Leave it where it stands', work: say('tabindex', '0') } }
  }),

  * landmarks({ page, file, frame, nodes }) {
    if (nameIn(file) || (frame && sheetOf(frame))) return
    const parts = nodes.filter((node) => landmarkOf(node) && !isSilent(node) && (/^(nav|aside|main|search)$/.test(landmarkOf(node)) || isOfPage(node)))
    const kinds = new Set(parts.map(landmarkOf))
    if (kinds.has('main') || kinds.size < 2) return
    // What is beside them and is none of them is the page's own part, where there is one such.
    const isPart = (node) => parts.some((part) => inside(part, node))
    const rest = (node) => elements(node).filter((kid) => !EMPTY.test(kid.tag) && !isSilent(kid) && !landmarkOf(kid) && kid.tag !== 'dialog')
    let own = rest(page.body)
    while (own.length === 1 && isPart(own[0])) own = rest(own[0])
    const [one] = own.length === 1 && /^(div|section|article)$/.test(own[0].tag) ? own : []
    yield { key: one?.key ?? null, title: 'No main part', text: `The page has ${[...kinds].map((kind) => `<${kind}>`).join(' and ')}, and nothing says where its own matter begins: <main>.`, ...(one && { mend: { title: 'Make this the main part', work: (draft, keys, at) => retag(draft, { ...at, file }, one.key, 'main') } }) }
  },

  dialogs: ofEach(function* dialogs(node, { page }) {
    if (!(node.tag === 'dialog' || /^(dialog|alertdialog)$/.test(roleOf(node))) || ['aria-label', 'aria-labelledby', 'title'].some((name) => value(node, name))) return
    const heading = find(node, (one) => levelOf(one) > 0)
    const work = (draft, keys, { file }) => {
      let id = value(heading, 'id')
      if (!id) {
        const taken = new Set([...walk(draft.page(file).root)].filter((one) => one.type === 'element').map((one) => value(one, 'id')))
        id = 'dialog-title'
        for (let n = 2; taken.has(id); n++) id = `dialog-title-${n}`
        setAttribute(draft, file, heading.key, 'id', id)
      }
      setAttribute(draft, file, node.key, 'aria-labelledby', id)
    }
    yield { key: node.key, title: 'A dialog without a name', text: heading ? `Who hears it open does not hear what it is about. Its heading says so: “${texts(page.text, heading).slice(0, 40)}”.` : 'Who hears it open does not hear what it is about. Say it in aria-label.', same: 'dialog', ...(heading && { mend: { title: 'Call it as its heading', work } }) }
  }),

  tables: ofEach(function* tables(node) {
    if (node.tag !== 'table' || /^(presentation|none)$/.test(roleOf(node))) return
    const mine = [...walk(node)].filter((one) => one.type === 'element' && nearest(one.parent, 'table') === node)
    const rows = mine.filter(({ tag }) => tag === 'tr')
    if (rows.length < 2 || Math.max(...rows.map((row) => elements(row).length)) < 2 || mine.some((one) => one.tag === 'th' || /^(columnheader|rowheader)$/.test(roleOf(one)))) return
    const heads = rows.filter((row) => row.parent.tag === 'thead').flatMap(elements)
    yield {
      key: node.key, title: 'A table without headers', text: 'Nothing says what its columns are to who hears one cell after the other: the first row wants <th>.', same: 'table',
      ...(heads.length && { mend: { title: 'Make its head headers', work: (draft, keys, at) => heads.forEach(({ key }) => (retag(draft, at, key, 'th'), setAttribute(draft, at.file, key, 'scope', 'col'))) } }),
    }
  }),
}
function nearest(node, tag) {
  let up = node
  while (up && up.tag !== tag) up = up.parent
  return up ?? null
}

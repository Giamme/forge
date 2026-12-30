// pages.js: what there is to say of a page of a board by its files alone: what it asks for that is not there, copies of what is
// gone, CSS that no browser takes, a page with nothing on it. Nothing has to be drawn for it (view/check.js has what does). Each
// rule answers {key, title, text, grave, same, mend} for what it finds.
import { LOADS } from './addresses.js'
import { setAttribute, linksOf, within } from './edit.js'
import { calledProp, calledValue } from './guise.js'
import { componentOf, nameIn } from './home.js'
import { sheetsFor } from './links.js'
import { attr, find, value, walk } from './markup.js'
import { goes, righted, saysSlip, slipsIn, without } from './slips.js'
import { says } from './spoken.js'
import { apart, clip } from './text.js'
import { lostOn, wear } from './variants.js'

const FAR = /^(https?:)?\/\//

// language is what the other pages of a board say of theirs, null where none does.
function language(board) {
  for (const { file } of board.frames) {
    const html = board.page(file) && find(board.page(file).root, (node) => node.tag === 'html')
    if (html && value(html, 'lang')) return value(html, 'lang')
  }
  return null
}

// rootedIn lists the stylesheets and pictures that a page names from the root of a site, /_next/app.css: nothing of them loads
// from a board. Each is {key, address, isSheet}, key null for one of the page itself.
const FROM_ROOT = /^\s*\/(?!\/)/
function rootedIn(page) {
  const list = []
  for (const { type, tag, svg, key, attrs } of walk(page.root)) {
    if (type !== 'element') continue
    const said = (name) => value({ attrs }, name) ?? ''
    if (tag === 'link' && /\bstylesheet\b/i.test(said('rel')) && FROM_ROOT.test(said('href'))) list.push({ key: null, address: said('href').trim(), isSheet: true })
    const loads = attrs.filter((a) => LOADS[a.name]?.test(tag.toLowerCase()) && (svg || a.name !== 'href')).map((a) => a.value ?? '')
    const more = said('srcset').split(/,\s+/).map((one) => one.trim().split(/\s+/)[0])
    const [address] = [...loads, ...more].filter((one) => FROM_ROOT.test(one))
    if (address) list.push({ key, address: address.trim(), isSheet: false })
  }
  return list
}

export const PAGES = {
  files({ board, page, file, nodes }) {
    const found = []
    const has = (path) => board.text(path) !== null || board.assets.some((asset) => asset.path === path)
    for (const node of nodes) {
      const src = /^(img|source|video|audio)$/.test(node.tag) ? value(node, 'src') : null
      const path = src && within(file, src)
      if (path && !has(path)) found.push({ key: node.key, title: 'Its picture is not there', text: `${path} is not in the board’s folder.`, grave: true })
      if (src && FAR.test(src)) found.push({ key: node.key, title: 'A picture from elsewhere', text: 'The board shows only what is in its folder: keep the picture there.', grave: true, same: 'far' })
    }
    for (const { key, address } of linksOf(page)) {
      const path = within(file, address)
      if (path && !has(path)) found.push({ key, title: 'Leads nowhere', text: `${path} is not on the board.`, grave: true, same: `to ${path}`, mend: { title: 'Take the link away', takes: true, work: (draft, keys) => keys.forEach((one) => setAttribute(draft, file, one, attr(draft.page(file).node(one), 'href') ? 'href' : 'formaction', null)) } })
    }
    for (const node of walk(page.root)) {
      if (node.type !== 'element' || node.tag !== 'link' || !/stylesheet/i.test(value(node, 'rel') ?? '')) continue
      const href = value(node, 'href') ?? ''
      const path = within(file, href)
      if (path && !has(path)) found.push({ key: null, title: 'A stylesheet is not there', text: `The page links ${path}.`, grave: true })
      if (FAR.test(href)) found.push({ key: null, title: 'A stylesheet from elsewhere', text: `${href.slice(0, 80)} does not load here: keep what it says in the board’s folder.`, grave: true })
    }
    for (const { key, address, isSheet } of rootedIn(page)) found.push({ key, title: isSheet ? 'A stylesheet from the root of a site' : 'A picture from the root of a site', text: `${clip(address, 80)} counts from where the product is served, and the board is a folder: keep the file in it, and say its path from this page.`, grave: true, ...(!isSheet && { same: 'root' }) })
    if (/@import\s+(url\()?["']?https?:|src:\s*url\(["']?https?:/i.test(page.text)) found.push({ key: null, title: 'A font from elsewhere', text: 'Fonts load only from the board’s folder.', grave: true })
    return found
  },

  * copies({ board, file, nodes }) {
    for (const node of nodes) {
      yield null
      const name = value(node, 'data-component')
      if (!name) continue
      if (!componentOf(board, name)) {
        yield { key: node.key, title: 'A copy of nothing', text: `The board has no component ${name}, so this one follows none.`, same: `gone ${name}` }
        continue
      }
      for (const { attribute, to, others } of lostOn(board, file, node)) {
        const near = others.find((other) => apart(other.toLowerCase(), to.toLowerCase()) < Math.min(3, to.length / 2))
        const may = others.length ? ` ${calledProp(attribute)} may be ${others.join(' or ')}.` : ''
        yield {
          key: node.key,
          title: 'No such variant',
          text: `Nothing answers to ${attribute}="${to}", so this copy of ${name} looks as it does without.${may}`,
          same: `${name} ${attribute} ${to}`,
          mend: near && { title: `Make it ${calledValue(near).toLowerCase()}`, work: (draft, keys) => keys.forEach((key) => wear(draft, file, key, [attribute, near])) },
        }
      }
    }
  },

  page({ board, page, file, nodes }) {
    const things = nodes.filter((node) => node !== page.body && !/^(script|style|template|noscript|link|meta)$/.test(node.tag))
    const shows = things.some((node) => says(page, node) || /^(img|svg|video|canvas|input|select|textarea|button|hr)$/.test(node.tag))
    const scripts = [...walk(page.root)].some((node) => node.type === 'element' && node.tag === 'script')
    if (!shows && scripts) return [{ key: null, title: 'Drawn by a script', text: 'The canvas runs no scripts: write what the page shows as HTML.', grave: true }]
    if (!things.length) return [{ key: null, title: 'Nothing on it yet', text: 'The page is empty.', blank: true }]
    if (nameIn(file)) return []
    const html = find(page.root, (node) => node.tag === 'html')
    if (!html || value(html, 'lang')) return []
    const lang = language(board)
    return [{ key: null, title: 'No language', text: 'Say it on <html lang="en">, so that the page is read aloud right.', ...(lang && { mend: { title: `Say it is ${lang}, as the others`, work: (draft) => setAttribute(draft, file, html.key, 'lang', lang) } }) }]
  },

  // What a stylesheet of the board says, checkBoard has once for all pages: here is what the page says itself.
  * slips({ page, file, nodes }) {
    for (const { path, node, text } of sheetsFor({ page: () => page, text: () => null }, file)) {
      if (path) continue
      yield null
      yield* slipped(slipsIn(text), (work) => (draft) => {
        const sheet = draft.sheet(file, node)
        sheet.edit([{ start: 0, end: sheet.text.length, text: work(sheet.text) }])
      })
    }
    for (const node of nodes) {
      const style = value(node, 'style')
      if (!style) continue
      yield null
      for (const slip of slipsIn(style, { isInline: true })) {
        const mend = slip.near && slip.kind !== 'end' && { title: `Make it ${slip.near}`, work: (draft, keys) => keys.forEach((key) => setAttribute(draft, file, key, 'style', righted(value(draft.page(file).node(key), 'style') ?? '', (other) => other.said === slip.said, { isInline: true }))) }
        yield { key: node.key, title: 'CSS that no browser takes', text: `On its tag, ${saysSlip(slip, { isLined: false })}.`, same: `style ${slip.said}`, ...(mend && { mend }) }
      }
    }
  },
}

// slipped are findings for the slips of a stylesheet, one for each: on(work) is a step that has the sheet say what work makes of it.
export function* slipped(slips, on, where = '') {
  for (const slip of slips) {
    const isIt = (other) => other.kind === slip.kind && other.said === slip.said
    const mend = slip.near && slip.kind !== 'end' ? { title: `Make it ${slip.near.slice(0, 40)}`, work: on((text) => righted(text, isIt)) } : goes(slip) ? { title: 'Take it out', takes: true, work: on((text) => without(text, slipsIn(text).filter(isIt))) } : null
    yield { key: null, title: 'CSS that no browser takes', text: `${where}${saysSlip(slip)}.`.replace(/^./, (first) => first.toUpperCase()), same: `css ${slip.said}`, ...(mend && { mend }) }
  }
}

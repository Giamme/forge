// measure.mjs: what the files of a board say, for the scores: read as text alone, by nothing of Design, so that a fault there does
// not hide in its own measure.
export const SHOP = 'design/boards/shop/'
export const SHARED = 'design/system/'

export const boardIn = (files, folder = SHOP) => {
  const text = files[`${folder}board.json`]
  return text ? JSON.parse(text) : { frames: [] }
}
// pageOf is the text of a frame's page, '' where it has none.
export const pageOf = (files, frame, folder = SHOP) => files[`${folder}${frame.file}`] ?? ''
const bodyOf = (html) => /<body[^>]*>([\s\S]*?)<\/body>/i.exec(html)?.[1] ?? html
export const framesOf = (files) => boardIn(files).frames.map((frame) => ({ ...frame, html: pageOf(files, frame), body: bodyOf(pageOf(files, frame)) }))
export const added = (before, after) => {
  const had = new Set(boardIn(before).frames.map(({ id }) => id))
  return framesOf(after).filter(({ id }) => !had.has(id))
}

const ENTITIES = { '&amp;': '&', '&nbsp;': ' ', '&euro;': '€', '&lt;': '<', '&gt;': '>', '&#39;': "'", '&quot;': '"' }
// wordsOf are the texts of some HTML, one for each run of words.
export const wordsOf = (html) => bodyOf(html).replace(/<(style|script|svg)[\s\S]*?<\/\1>/gi, '\n').split(/<[^>]+>/).map((text) => text.replace(/&#?\w+;/g, (sign) => ENTITIES[sign] ?? sign).replace(/\s+/g, ' ').trim()).filter(Boolean)
// kept is the share of some texts that are still said.
export const kept = (texts, now) => {
  const said = now.join('\n')
  return texts.length ? texts.filter((text) => said.includes(text)).length / texts.length : 1
}
export const copiesIn = (html, name) => [...html.matchAll(/data-component="([^"]+)"/g)].filter(([, one]) => !name || one === name).map(([, one]) => one)

const COLOR = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab|lab|lch)\([^)]*\)/gi
const dressOf = (html) => [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map(([, css]) => css).join('\n') + [...html.matchAll(/\sstyle="([^"]*)"/gi)].map(([, css]) => `\n${css};`).join('')
// writtenOut are the colours, sizes of type and corners that a page says by themselves and not by a token.
export const writtenOut = (html) => {
  const css = dressOf(html)
  return [...(css.match(COLOR) ?? []), ...[...css.matchAll(/(?:font-size|border-radius)\s*:\s*([^;}]*\d(?:px|rem)[^;}]*)/gi)].map(([, value]) => value.trim())]
}
// tokensIn are the custom properties of a sheet, as {name: value}, the last one that is said outside of a mode or the dark.
export const tokensIn = (css = '') => {
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const root = [...plain.matchAll(/(^|[};])\s*(:root|@theme)[^{]*\{([^}]*)\}/g)].map(([, , , rules]) => rules).join('\n')
  return Object.fromEntries([...(root || plain).matchAll(/(--[\w-]+)\s*:\s*([^;}]+)/g)].map(([, name, value]) => [name, value.trim()]))
}

const VOID = /^(area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/
// shapeOf is how a page is built: the way from the top to each element, by their tags and their components.
export const shapeOf = (html) => {
  const [open, ways] = [[], []]
  for (const [, end, tag, rest] of bodyOf(html).replace(/<svg[\s\S]*?<\/svg>/gi, '<svg></svg>').matchAll(/<(\/?)([a-z][\w-]*)([^>]*)>/gi)) {
    if (end) {
      while (open.length && open.pop() !== tag.toLowerCase());
      continue
    }
    const part = /data-component="([^"]+)"/.exec(rest)?.[1]
    ways.push([...open, part ?? tag.toLowerCase()].join('>'))
    if (!VOID.test(tag.toLowerCase()) && !/\/$/.test(rest)) open.push(tag.toLowerCase())
  }
  return ways
}
// alike is how much two pages are built the same, from 0 to 1. Of a thing that comes many times the first two count.
export const alike = (one, other) => {
  const bag = (html) => {
    const n = new Map()
    for (const way of shapeOf(html)) n.set(way, Math.min(2, (n.get(way) ?? 0) + 1))
    return n
  }
  const [a, b] = [bag(one), bag(other)]
  const sum = (bags) => [...new Set([...a.keys(), ...b.keys()])].reduce((all, way) => all + bags(a.get(way) ?? 0, b.get(way) ?? 0), 0)
  return sum(Math.max) ? sum(Math.min) / sum(Math.max) : 1
}

// leadsOf says where each frame leads, and which links lead nowhere: {reached, dead}, reached from the start of the prototype on.
export const leadsOf = (files) => {
  const board = boardIn(files)
  const byFile = new Map(board.frames.map((frame) => [frame.file.split('/').at(-1), frame]))
  const [reached, dead] = [new Set(), []]
  const from = [board.start ?? board.frames[0]?.id]
  while (from.length) {
    const id = from.pop()
    const frame = board.frames.find((one) => one.id === id)
    if (!frame || reached.has(id)) continue
    reached.add(id)
    for (const [, to] of pageOf(files, frame).matchAll(/(?:href|action)="([^"#]+\.html)"/g)) {
      const next = byFile.get(to.split('/').at(-1))
      if (next) from.push(next.id)
      else if (!/system|components/.test(to)) dead.push(`${id} → ${to}`)
    }
  }
  return { reached: [...reached], dead }
}

// foundIn counts what an answer of the tool check says: {grave, all}. A finding begins with a dash or its name in brackets.
export const foundIn = (check = '') => {
  const all = Number(/^(\d+|One) things? to see to/m.exec(check)?.[1]?.replace('One', '1') ?? 0)
  return { all, isRead: /to see to/i.test(check) }
}
// questionsIn counts what an AI asks in what it says at the end.
export const questionsIn = (said = '') => (said.match(/\?(?=\s|["'”)*_]|$)/g) ?? []).length

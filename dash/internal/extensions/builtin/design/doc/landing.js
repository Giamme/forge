// landing.js: what came out of a capture (bring.js) as files of a board, its frames laid out in rows, one for each part of the
// app, with the widths of a screen beside each other. It makes a new board of them, or one step on a board that is there. How a
// page came is kept in imported/, for when the app has moved on (resync.js): its HTML and all of its CSS as they were then.
import { inCss, leads } from './addresses.js'
import { newBoard, sheets as starters, systemIn } from './begin.js'
import { cssOf } from './blend.js'
import { at, Board, Draft, SHARED, SYSTEM, unique } from './board.js'
import { assetsIn, convert, pageText } from './bring.js'
import { compare, takeIn } from './bringing.js'
import { placeOf } from './calling.js'
import { readCapture } from './capture.js'
import { addressOf } from './edit.js'
import * as json from './json.js'
import { setAttr, value, walk } from './markup.js'
import { ownTokens } from './own.js'
import { putRules } from './sheeting.js'
import { newSystem } from './system.js'
import { tokensIn, tokensOf } from './tokens.js'

const TOKENS = 'tokens.css'
const SHEET = 'shared.css'
const BASE = 'imported/'
const STYLES = 'styles/' // as deep as the pages are: an address says the same in both
export const ABOUT = `${BASE}about.json`
export const baseOf = (name) => ({ html: `${BASE}${name}.html`, css: `${BASE}${name}.css` })

// A text goes to a file in one call, which has room for so much of it.
export const LARGEST = 950_000
export const sizeOf = (text) => JSON.stringify(text).length
const FRAMES = 200 // of a board
const mb = (size) => `${(size / 2 ** 20).toFixed(1)} MB`

// ---- where the frames go

const APART = { width: 80, screen: 200, row: 280 } // px between two widths of a screen, two screens, and two rows
const ACROSS = 6 // screens of a row before the next one begins
const EDGE = 100 // px around the frames of a section
const TALLEST = 20_000

// laid places the pages from a spot on: {frames: [{page, width, height, x, y}], sections}. A section goes around each part of
// the app, where there is more than one.
export function laid(pages, { x: left = 0, y: top = 0 } = {}) {
  const [frames, sections] = [[], []]
  const flows = Map.groupBy(pages, ({ flow }) => flow)
  let y = top
  for (const [flow, some] of [...flows].sort(([a], [b]) => (a !== '') - (b !== ''))) {
    const from = frames.length
    const screens = [...Map.groupBy(some, ({ screen }) => screen).values()]
    const start = y
    for (let i = 0; i < screens.length; i += ACROSS) {
      let [x, high] = [left, 0]
      for (const page of screens.slice(i, i + ACROSS).flat()) {
        const isNext = x > left && frames.at(-1).page.screen !== page.screen
        if (isNext) x += APART.screen - APART.width
        for (const [n, width] of page.widths.entries()) {
          const height = Math.min(TALLEST, Math.max(16, Math.round(page.heights[n])))
          frames.push({ page, width, height, x, y })
          x += width + APART.width
          high = Math.max(high, height)
        }
      }
      y += high + APART.row
    }
    const own = frames.slice(from)
    const right = Math.max(...own.map((one) => one.x + one.width))
    if (flows.size > 1) sections.push({ title: flow || 'Main', x: left - EDGE, y: start - EDGE, width: right - left + EDGE * 2, height: y - APART.row - start + EDGE * 2 })
  }
  return { frames, sections }
}

// ---- files

// cutUp makes sheets of some rules, none of them larger than a file can be.
function cutUp(rules) {
  const text = cssOf(rules)
  if (sizeOf(text) <= LARGEST || rules.length < 2) return [text]
  const half = Math.ceil(rules.length / 2)
  return [...cutUp(rules.slice(0, half)), ...cutUp(rules.slice(half))]
}

const inRoot = (text) => inCss(text, leads('frames/any.html', 'any.css'))
const free = (name, taken) => {
  const [, stem, ending] = /^(.+?)(\.\w+)?$/.exec(name)
  const path = `${unique(stem, (one) => taken.has(`${one}${ending ?? ''}`.toLowerCase()))}${ending ?? ''}`
  taken.add(path.toLowerCase())
  return path
}
const said = (fields) => Object.fromEntries(Object.entries(fields).filter(([, one]) => one !== undefined && one !== null && one !== '' && !(Array.isArray(one) && !one.length)))
const cut = (text, most) => (text === undefined || text === null ? undefined : String(text).slice(0, most))
const isDay = (text) => !Number.isNaN(Date.parse(text ?? ''))

// sourceFor is what a frame says of where it is from.
export const sourceFor = (page, data) =>
  said({
    url: page.screen.url?.length <= 2000 ? page.screen.url : undefined,
    route: cut(page.screen.route, 400),
    state: cut(page.screen.state, 80),
    files: page.files.filter((path) => path.length <= 400),
    commit: /^[0-9a-f]{7,64}$/.test(data.commit ?? '') ? data.commit : undefined,
    hash: page.sign,
    at: isDay(data.at) ? data.at : undefined,
  })

export const originOf = (url) => {
  try {
    return new URL(url).origin
  } catch {
    return ''
  }
}

// asAt is a capture as if the app had been at another origin.
export function asAt(capture, origin) {
  const at = (url) => (originOf(url) ? origin + url.slice(originOf(url).length) : url)
  const { data } = capture
  return { ...capture, data: { ...data, from: origin, screens: data.screens.map((screen) => ({ ...screen, url: at(screen.url) })) } }
}

// steady has an app that forge started without its port, which is another one each time.
export function steady(capture, { starts } = {}) {
  const origin = originOf(capture.data.screens[0]?.url)
  return starts && origin ? asAt(capture, origin.replace(/:\d+$/, '')) : capture
}

// landed makes all files of a board of what convert made. has says what is there: {paths, ids, frames, sheet, system}, sheet the
// shared one that goes on, or null. It answers
//   texts     a Map(path -> text) of the files that are new
//   shared    the text of the shared sheet that goes on, null where there is none
//   files     the pictures and typefaces to copy, a Map(path on the board -> path in the capture), and pictures those of the
//             screens, which are kept beside the pages as they came
//   frames, sections, about    what board.json and imported/about.json get
//   left      what could not come, [{title, why}]
function landed(made, data, { paths = [], ids = [], sections: areas = [], frames: known = [], sheet = null, links = [TOKENS], spot, canvas, ending } = {}) {
  const taken = new Set([...paths, TOKENS, 'components.css', 'board.json', 'comments.json', 'components.json'].map((path) => path.toLowerCase()))
  const texts = new Map()
  const left = []
  const pages = []
  const shared = sheet && made.shared.length ? putRules(sheet.text, inOwn(made.shared)) : null
  const sheets = []
  if (sheet) sheets.push(sheet.path)
  else if (made.shared.length) for (const text of cutUp(inOwn(made.shared))) texts.set(sheets[sheets.push(free(SHEET, taken)) - 1], text)

  const places = new Map(known.map(({ url, file }) => [url, file]))
  for (const page of made.pages) {
    const path = free(`frames/${page.id}.html`, taken)
    pages.push(Object.assign(page, { file: path, name: path.slice(7, -5) }))
    const place = placeOf(page.screen.url, page.screen)
    if (place !== null && !page.screen.state && !page.screen.component && !places.has(place)) places.set(place, path)
  }
  const good = pages.filter((page) => {
    const to = (place) => (places.has(place) ? addressOf(page.file, places.get(place)) : null)
    const say = (some) => pageText(page, { links: some.map((path) => (path.startsWith('./') ? path.slice(2) : addressOf(page.file, path))), to })
    // What a page says itself stands in a sheet of its own: in its <style> it would be rules made by hand for this page, and a
    // component that is made of a part of it would take its classes along under other names.
    const own = [...page.over, ...page.own]
    const more = own.length ? cutUp(own).map((some) => [free(`${STYLES}${page.name}.css`, taken), some]) : []
    const text = say([...links, ...sheets, ...more.map(([path]) => path)])
    if (sizeOf(text) > LARGEST) {
      left.push({ title: page.title, why: `its HTML is ${mb(sizeOf(text))}, and a page of a board has at most ${mb(LARGEST)}. A list that shows fewer rows would do` })
      return false
    }
    texts.set(page.file, text)
    for (const [path, some] of more) texts.set(path, some)
    const [base, css] = [say([`./${page.name}.css`]), cssOf(page.all)]
    page.base = sizeOf(css) <= LARGEST ? page.name : null
    if (page.base) texts.set(baseOf(page.name).html, base).set(baseOf(page.name).css, css)
    return true
  })
  const room = Math.max(0, FRAMES - ids.length)
  const { frames: all, sections } = laid(good, spot)
  if (all.length > room) left.push({ title: `${all.length - room} frames`, why: `a board has at most ${FRAMES}` })
  const names = new Set(ids)
  const isTaken = (set) => (one) => set.has(one)
  const about = { pages: {}, frames: {}, components: Object.fromEntries(made.pages.flatMap(({ screen }) => (screen.hints ?? []).filter(({ component, file }) => component && file).map(({ component, file }) => [component, file]))) }
  const [files, pictures] = [new Map(made.assets.map((path) => [path, path])), new Map()]
  const frames = all.slice(0, room).map(({ page, width, height, x, y }) => {
    const id = unique(width === page.widths[0] ? page.name : `${page.name}-${width}`, isTaken(names))
    names.add(id)
    const view = page.views.find((one) => one.width === width)
    const picture = pictureFor(id, view, ending)
    if (picture) pictures.set(picture, view.picture)
    about.frames[id] = said({ match: view.match, picture, height })
    if (page.base) about.pages[page.file] = said({ base: page.base, from: originOf(page.screen.url) || data.from, sheet: sheets[0], title: cut(page.screen.title, 200), widths: page.widths })
    return said({ id, title: page.title, file: page.file, x, y, width, height, page: canvas, source: sourceFor(page, data) })
  })
  const parts = new Set(areas.map(({ id }) => id))
  const marked = sections.map((one) => {
    const id = unique(slugOf(one.title), isTaken(parts))
    parts.add(id)
    return said({ id, ...one, page: canvas })
  })
  return { texts, shared, sheets, files, pictures, frames, sections: marked, about, left, places }
}
// pictureFor is where the picture of a view is kept for a frame.
export const pictureFor = (id, view, ending) => (view.picture ? `${BASE}${id}${ending ?? /\.\w+$/.exec(view.picture)[0]}` : null)
const slugOf = (title) => title.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'part'
// A sheet stands above the pages, so what it shows is at another address.
const inOwn = (rules) => rules.map((rule) => (rule.item ? rule : rule.kind === 'at' ? { ...rule, text: inRoot(rule.text) } : { ...rule, decls: rule.decls.map((decl) => ({ ...decl, value: inRoot(decl.value) })) }))

const HEAD = '/* The design tokens, as the app has them. */\n'
// tokensText is the sheet of the tokens of a board, or a design system, that begins with them.
function tokensText(made, own) {
  const draft = new Draft({ texts: new Map(), assets: [], pageOf: () => null, tokensPath: TOKENS })
  draft.write('board.json', JSON.stringify({ tokens: TOKENS, frames: [] }))
  draft.write(TOKENS, HEAD + cssOf(inOwn([...made.faces, ...made.tokens])))
  goBy(draft, TOKENS, own, namesOf(made.tokens))
  return draft.text(TOKENS)
}
// settle has a sheet that is there say what comes to it: typefaces, and tokens in the places where it says its own.
function settle(draft, sheet, made, own) {
  const faces = cssOf(inOwn(made.faces))
  if (faces) draft.write(sheet, `${(draft.text(sheet) ?? '').trimEnd()}\n\n${faces}`)
  const inSheet = (value) => (value === null ? null : inRoot(value))
  if (made.rows.length) takeIn(draft, made.rows.map((row) => ({ ...row, token: { ...row.token, value: inSheet(row.token.value), modes: Object.fromEntries(Object.entries(row.token.modes).map(([mode, value]) => [mode, inSheet(value)])) } })), sheet)
  goBy(draft, sheet, own, new Set(made.rows.map(({ token }) => token.name)))
}
// goBy has tokens that came with a page be those of the project's files (own), where both say the same by one name: these know
// what one is for, and the modes that the page was not seen in. What they say otherwise is not what the app showed.
function goBy(draft, sheet, own, came) {
  const now = tokensIn(draft, sheet)
  const same = new Map()
  for (const token of own) {
    if (!came.has(token.name) || same.has(token.name)) continue
    const [row] = compare(now, [token])
    const [bare] = compare(now, [{ ...token, about: null, outdated: null, modes: {} }])
    if (row.was && row.state === 'changed' && bare.state === 'same') same.set(token.name, row)
  }
  if (same.size) takeIn(draft, [...same.values()], sheet)
}
const namesOf = (rules) => new Set(rules.flatMap(({ decls }) => decls.map(({ name }) => name)))

// remembered is imported/about.json with what a capture adds to it, how being what this was asked for.
export function remembered(text, about, data, how) {
  const was = text ? JSON.parse(text) : { forge_design_import: 1, runs: [], pages: {}, frames: {} }
  const run = said({ from: data.from, at: data.at, commit: data.commit, framework: data.framework, ...how })
  return `${JSON.stringify({ ...was, runs: [...(was.runs ?? []), run].slice(-20), pages: { ...was.pages, ...about.pages }, frames: { ...was.frames, ...about.frames }, components: { ...was.components, ...about.components } }, null, 2)}\n`
}

const putAll = async (bridge, name, files) => {
  for (const [path, data] of files) await bridge.files.put({ ...at(name, path), data })
}
export const bytesOf = async (files, bytes) => {
  const all = new Map()
  for (const [path, from] of files) {
    const data = await bytes(from)
    if (data) all.set(path, data)
  }
  return all
}

// noneOf says why nothing came.
const noneOf = ([first]) => new Error(first ? `${first.title} did not come: ${first.why}` : 'None of the screens came')

// ---- a new board

// bringNew makes a board of the screens of a capture and answers {name, notes, left}. into says where the tokens go: 'board', or
// 'system' for the project's design system, which begins with them where there is none. read(path) and bytes(path) answer a text
// and the bytes of a file of the capture's folder; picture(path) those of the picture of a screen, which may be of another kind
// (ending). only are the ids of the screens to bring, how is what the capture was asked for,
// and own are the tokens of the project's own files (ownTokens).
export async function bringNew(bridge, { read, bytes, picture = bytes, ending }, { title, about = '', into = 'board', only = null, how = {}, apart, own: theirOwn = null } = {}) {
  const capture = steady(await readCapture(read, only), how)
  const { data } = capture
  const isSystem = into === 'system'
  const known = theirOwn ?? (await ownTokens(bridge))
  const theirs = isSystem ? await systemIn(bridge) : []
  const system = theirs.length ? await Board.open(bridge, SYSTEM) : null
  const made = convert(capture, { apart, known: system ? [system.text(TOKENS) ?? ''] : [], now: system ? tokensOf(system) : null, isOver: false })
  const links = [...(isSystem ? [`${SHARED}${TOKENS}`] : []), TOKENS]
  const all = landed(made, data, { links, ending })
  if (!all.frames.length) throw noneOf([...capture.left, ...all.left])
  const files = new Map([...(await bytesOf(all.files, bytes)), ...(await bytesOf(all.pictures, picture))])
  const own = await starters()
  if (isSystem) {
    const shown = new Set(assetsIn(cssOf([...made.faces, ...made.tokens])))
    await putAll(bridge, SYSTEM, [...files].filter(([path]) => shown.has(path)))
    if (system) {
      await system.follow()
      await system.change(`Tokens of ${title}`, 'You', (draft) => settle(draft, TOKENS, made, known))
    } else await newSystem(bridge, { sheets: { tokens: tokensText(made, known), components: own.components } })
  }
  const texts = new Map([...all.texts, [ABOUT, remembered(null, all.about, data, how)]])
  const more = { frames: all.frames, ...(all.sections.length && { sections: all.sections }), start: all.frames[0].id }
  const tokens = isSystem ? [own.own, cssOf(inOwn(made.other))].filter(Boolean).join('\n') : tokensText(made, known)
  const name = await newBoard(bridge, { title, about, tokens, files, texts, more, system: isSystem, frame: null })
  return { name, notes: made.notes, left: [...capture.left, ...all.left] }
}

// ---- a board that is there

// knownOf are the frames of a board that came from an app, by the address that they had there.
export const knownOf = (board, screen) =>
  board.frames.flatMap(({ file, source }) => {
    const url = source?.url && !source.state ? placeOf(source.url, screen) : null
    return url === null ? [] : [{ url, file }]
  })

// relead has the pages that came before lead to those that come now, where the app does: their links say still where.
function relead(draft, places) {
  const screens = new Map(draft.board.frames.filter(({ source }) => source?.url).map(({ file, source }) => [file, { url: source.url }]))
  for (const [file, screen] of screens) {
    const page = draft.page(file)
    const edits = [...(page ? walk(page.root) : [])].flatMap((node) => {
      const said = node.type === 'element' && node.tag === 'a' && value(node, 'href') === '#' ? value(node, 'data-href') : null
      const to = said ? places.get(placeOf(said, screen)) : null
      return to ? [...setAttr(page.text, node, 'href', addressOf(file, to)), ...setAttr(page.text, node, 'data-href', null)] : []
    })
    draft.edit(file, edits)
  }
}

// bringOn brings the screens of a capture onto a board as one step, and answers {step, saved, frames, notes, left}. What it is
// given is as for bringNew; canvas is the page of the board that they go to, and by who does it.
export async function bringOn(board, { read, bytes, picture = bytes, ending }, { into = 'board', only = null, how = {}, apart, canvas, own: theirOwn = null, by = 'You' } = {}) {
  const capture = steady(await readCapture(read, only), how)
  const { data } = capture
  await board.follow()
  const before = await board.readAside(ABOUT)
  const past = before ? JSON.parse(before) : { pages: {} }
  const origin = originOf(data.screens[0]?.url)
  const same = Object.entries(past.pages ?? {}).filter(([file, one]) => one.from === origin && board.text(file) !== null)
  const was = (await Promise.all(same.map(([, { base }]) => board.readAside(baseOf(base).css)))).filter((text) => text !== null)
  const titles = same.map(([, one]) => one.title).filter(Boolean)
  const known = board.tokenSheets.map(({ text }) => text)
  const taken = board.frames.map(({ title }) => title)
  const sheetPath = same.map(([, { sheet }]) => sheet).find((path) => path && board.text(path) !== null)
  const goesOn = sheetPath ? board.text(sheetPath) : null
  const now = tokensOf(board)
  let made = convert(capture, { apart, taken, titles, known, now, was, there: goesOn })
  const isOn = goesOn !== null && !made.isStray
  if (goesOn !== null && !isOn) made = convert(capture, { apart, taken, titles, known, now, was })
  const system = board.system ? [`${SHARED}${TOKENS}`] : []
  const own = board.tokensPath ?? TOKENS
  const isSystem = into === 'system' && board.system
  const onCanvas = board.frames.filter((frame) => (frame.page ?? null) === (canvas ?? null) || (!frame.page && canvas === board.data.pages?.[0]?.id))
  const spot = { x: Math.min(0, ...onCanvas.map(({ x }) => x)), y: onCanvas.length ? Math.max(...onCanvas.map(({ y, height }) => y + height)) + APART.row + EDGE : 0 }
  const paths = [...board.texts.keys(), ...board.assets.map(({ path }) => path), ...Object.values(past.pages ?? {}).map(({ base }) => baseOf(base).html)]
  const all = landed(made, data, { paths, ids: board.frames.map(({ id }) => id), sections: board.data.sections, frames: knownOf(board, capture.data.screens[0]), sheet: isOn ? { path: sheetPath, text: goesOn } : null, links: [...system, own], spot, canvas, ending })
  if (!all.frames.length) throw noneOf([...capture.left, ...all.left])

  const there = new Set(board.assets.map(({ path }) => path))
  const shown = isSystem ? assetsIn(cssOf(made.faces)).map((path) => [SHARED + path, path]) : []
  const files = new Map([...(await bytesOf([...all.files, ...shown].filter(([path]) => !there.has(path)), bytes)), ...(await bytesOf(all.pictures, picture))])
  const added = []
  try {
    for (const [path, data] of files) {
      await board.bridge.files.put({ ...at(board.name, path), data })
      added.push(path)
    }
    for (const [path, text] of all.texts) {
      await board.bridge.files.write({ ...at(board.name, path), text })
      added.push(path)
    }
    await board.follow()
    const draft = board.draft()
    draft.assets.push(...added)
    const sheet = isSystem ? `${SHARED}${TOKENS}` : own
    settle(draft, sheet, made, theirOwn ?? (await ownTokens(board.bridge)))
    if (all.shared !== null) draft.write(sheetPath, all.shared)
    for (const frame of all.frames) draft.addFrame(frame)
    if (all.sections.length) draft.edit('board.json', json.set(draft.text('board.json'), ['sections'], [...(board.data.sections ?? []), ...all.sections]))
    relead(draft, all.places)
    draft.write(ABOUT, remembered(before, all.about, data, how))
    const n = new Set(all.frames.map(({ file }) => file)).size
    const done = board.commit(draft, { title: n === 1 ? `Bring in ${all.frames[0].title}` : `Bring in ${n} screens`, by })
    await done.saved
    return { step: done.step, frames: all.frames.map(({ id }) => id), notes: made.notes, left: [...capture.left, ...all.left] }
  } catch (error) {
    for (const path of added) await board.bridge.files.remove(at(board.name, path)).catch(() => {})
    throw error
  }
}

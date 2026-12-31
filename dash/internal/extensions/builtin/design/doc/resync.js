// resync.js: a screen brought in again, once its app has moved on. A page is there three times then: as it came (imported/), as
// the app has it by now, and as somebody made it on the board. What changed in the app goes to the board, in the place where it
// stands there by now, and all that a person did stays; where both changed the same, the person says which one it is.
import { cssOf, rulesIn } from './blend.js'
import { at } from './board.js'
import { convert, pageText } from './bring.js'
import { placeOf } from './calling.js'
import { found, readCapture } from './capture.js'
import { refreshAll } from './components.js'
import { addressOf } from './edit.js'
import { ABOUT, asAt, baseOf, bytesOf, LARGEST, knownOf, originOf, pictureFor, remembered, sizeOf, sourceFor, steady } from './landing.js'
import { Page } from './markup.js'
import { isItself, redress } from './itself.js'
import { pairsOf } from './pairing.js'
import { changesOf, remark } from './remark.js'
import { documentOf, restyle, restyled } from './restyle.js'
import { classesIn, lasting } from './selector.js'
import { SYSTEM_TOKENS } from './system.js'

// againOf says what of a board can be brought in again: [{file, frames, route, state, url, widths}], a page of an app each, and
// how the last capture was taken. ids are the frames that are meant, null for all.
export async function againOf(board, ids = null) {
  const text = await board.readAside(ABOUT)
  const about = text ? JSON.parse(text) : { pages: {}, frames: {}, runs: [] }
  const pages = Object.entries(about.pages ?? {}).flatMap(([file, one]) => {
    const frames = board.frames.filter((frame) => frame.file === file && frame.source?.url)
    if (!frames.length || (ids && !frames.some(({ id }) => ids.includes(id)))) return []
    const { url, route, state } = frames[0].source
    return [{ file, frames, url, route, state: state ?? null, widths: one.widths ?? frames.map(({ width }) => width), base: one.base, from: one.from }]
  })
  return { pages, about, run: about.runs?.at(-1) ?? {}, text }
}

const isOf = ({ url, state }, screen) => (screen.state ?? null) === state && placeOf(url, screen) !== null && placeOf(url, screen) === placeOf(screen.url, screen)

// asKnown is a capture that says the addresses which the board knows its screens by: a server that is started anew may be at
// another port. Where screens of the board come from several apps nobody can say that.
function asKnown(capture, pages) {
  const origins = [...new Set(pages.map(({ url }) => originOf(url)))]
  const isThere = capture.data.screens.some((screen) => pages.some((page) => isOf(page, screen)))
  return isThere || origins.length !== 1 ? capture : asAt(capture, origins[0])
}

// merged writes what became of the screens of a capture into a draft of the board. theirs is the set of the conflicts, by their
// ids, that the app is to win, and words says whether what the texts say comes too. It answers {pages, conflicts, n, lost,
// missing, about, files}.
async function merged(board, draft, capture, { pages, about }, { theirs = new Set(), words = true, ending } = {}) {
  const { data } = capture
  const all = pages.map((page) => ({ ...page, screen: data.screens.find((screen) => isOf(page, screen)) }))
  const wanted = all.filter(({ screen }) => screen)
  const missing = all.filter(({ screen }) => !screen)
  // A width that is a page of its own is so again, and the others stay on one.
  const byScreen = Map.groupBy(wanted, ({ screen }) => screen)
  const apart = new Map([...byScreen].map(([screen, some]) => [screen.id, some.map(({ widths }) => widths[0]).sort((a, b) => b - a).slice(1)]))
  const made = convert({ data: { ...data, screens: [...byScreen.keys()] }, texts: capture.texts }, { apart, isOne: true })
  const places = new Map(data.screens.length ? knownOf(board, data.screens[0]).map(({ url, file }) => [url, file]) : [])
  const conflicts = []
  const result = { pages: [], conflicts, n: 0, lost: [], missing, assets: made.assets, about: { pages: {}, frames: {} }, pictures: new Map() }
  const decide = (page) => (one) => {
    const isTheirs = theirs.has(one.id)
    if (!conflicts.some(({ id }) => id === one.id)) conflicts.push({ ...one, title: page.frames[0].title, frame: page.frames[0].id, isTheirs })
    return isTheirs
  }
  const tokens = board.system && board.tokensPath === null ? SYSTEM_TOKENS : (board.tokensPath ?? 'tokens.css')
  const merges = []
  for (const page of wanted) {
    const now = made.pages.find((one) => one.screen === page.screen && one.widths[0] === page.widths[0]) ?? made.pages.find((one) => one.screen === page.screen)
    const paths = baseOf(page.base)
    const [html, css] = await Promise.all([board.readAside(paths.html), board.readAside(paths.css)])
    if (html === null || css === null) {
      result.missing.push(page)
      continue
    }
    const to = (place) => (places.has(place) ? addressOf(page.file, places.get(place)) : null)
    const text = pageText(now, { links: [`${page.base}.css`], to })
    merges.push({ page, now, paths, text, html, css, base: Page.of(html), next: Page.of(text), had: rulesIn(css), rules: now.all })
  }
  for (const one of merges) {
    const { page, now, base, next, had, rules } = one
    const all = changesOf(base, next)
    const changes = all.filter(({ kind, name }) => words || !(kind === 'words' || (kind === 'attr' && /^(value|placeholder|title|alt|aria-label)$/.test(name))))
    const { pairs } = pairsOf(base, draft.page(page.file))
    const shown = documentOf(next).doc
    const isDressing = (rule) => rule.selectors.some((selector) => found(shown, selector).length) && !merges.some((other) => other !== one && other.rules.some((their) => cssOf([their]) === cssOf([rule])))
    const styled = restyled(had, rulesIn(cssOf(rules)), isDressing)
    // What hangs on the state of something around it goes by its class in a component, too.
    const isMeant = isItself(draft, new Set(had.flatMap(({ selectors = [] }) => selectors.filter((one) => lasting(one).state !== null).flatMap(classesIn))))
    const marked = remark(draft, page.file, base, changes, decide(page), isMeant)
    const n = marked.n + restyle(draft, page.file, styled, { base, pairs, swaps: marked.swaps, had, theirs: rules, tokens, decide: decide(page) }) + redress(draft, page.file, { before: { page: base, text: one.css }, after: { page: next, text: cssOf(rules) }, pairs, twins: all.twins, isMeant, decide: decide(page) })
    result.lost.push(...marked.lost.map((lost) => ({ ...lost, title: page.frames[0].title })))
    result.n += n
    result.pages.push({ file: page.file, title: page.frames[0].title, frames: page.frames.map(({ id }) => id), n, isSame: !changes.length && !styled.length })
    // How it came is what the app has now, whoever won: the same is not asked again.
    const sheet = cssOf(rules)
    if (sizeOf(sheet) <= LARGEST && sizeOf(one.text) <= LARGEST) {
      if (one.text !== one.html) draft.write(one.paths.html, one.text)
      if (sheet !== one.css) draft.write(one.paths.css, sheet)
    }
    for (const frame of page.frames) {
      const view = now.views.find(({ width }) => width === frame.width)
      if (!view) continue
      const was = about.frames?.[frame.id]
      const height = Math.min(20_000, Math.max(16, Math.round(now.heights[now.widths.indexOf(frame.width)])))
      const source = { ...frame.source, ...sourceFor(now, data) }
      // One that is as high as it came follows the page.
      draft.set(frame.id, { ...(was?.height === frame.height && height !== frame.height && { height }), source })
      const picture = pictureFor(frame.id, view, ending)
      if (picture) result.pictures.set(picture, view.picture)
      result.about.frames[frame.id] = { ...was, match: view.match, ...(picture && { picture }), height }
    }
    result.about.pages[page.file] = { ...about.pages[page.file], widths: page.widths, from: originOf(now.screen.url) || page.from }
  }
  if (result.n) refreshAll(draft)
  return result
}

// compareAgain says what bringing some screens in again would do, without doing it: {pages, conflicts, n, lost, missing, draft}.
// A conflict is {id, title, frame, file, key, called, kind, name, mine, theirs}, and draft is the board as it would be.
export async function compareAgain(board, { read }, { frames = null, theirs, words, how = {} } = {}) {
  await board.follow()
  const again = await againOf(board, frames)
  const capture = asKnown(steady(await readCapture(read), how), again.pages)
  const draft = board.draft()
  const result = await merged(board, draft, capture, again, { theirs, words })
  return { ...result, draft }
}

// bringAgain does it, as one step: {step, n, conflicts, lost, missing}. step is null where nothing changed anywhere.
export async function bringAgain(board, { read, bytes, picture = bytes, ending }, { frames = null, theirs, words, how = {}, by = 'You' } = {}) {
  await board.follow()
  const again = await againOf(board, frames)
  const capture = asKnown(steady(await readCapture(read), how), again.pages)
  const probe = await merged(board, board.draft(), capture, again, { theirs, words, ending })
  const there = new Set(board.assets.map(({ path }) => path))
  const files = await bytesOf(new Map(probe.assets.filter((path) => !there.has(path)).map((path) => [path, path])), bytes)
  const pictures = await bytesOf(probe.pictures, picture)
  const added = []
  try {
    for (const [path, data] of files) {
      await board.bridge.files.put({ ...at(board.name, path), data })
      added.push(path)
    }
    if (added.length) await board.follow()
    for (const page of again.pages) for (const path of Object.values(baseOf(page.base))) await board.readAside(path)
    await board.readAside(ABOUT)
    const draft = board.draft()
    draft.assets.push(...added)
    const result = await merged(board, draft, capture, again, { theirs, words, ending })
    draft.write(ABOUT, remembered(again.text, result.about, capture.data, { ...again.run, from: undefined, at: undefined, commit: undefined, ...how }))
    const titles = result.pages.filter(({ isSame }) => !isSame).map(({ title }) => title)
    const done = board.commit(draft, { title: titles.length === 1 ? `Bring in ${titles[0]} again` : `Bring in ${titles.length || result.pages.length} screens again`, by })
    await done?.saved
    // The pictures of the app are no part of the board: they say how it is by now, whatever is taken back.
    for (const [path, data] of pictures) await board.bridge.files.put({ ...at(board.name, path), data })
    return { ...result, step: done?.step ?? null }
  } catch (error) {
    for (const path of added) await board.bridge.files.remove(at(board.name, path)).catch(() => {})
    throw error
  }
}

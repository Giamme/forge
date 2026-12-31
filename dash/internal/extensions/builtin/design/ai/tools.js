// tools.js: what an AI can do with the project's boards. Each tool is in forge-extension.json under its name,
// with what it takes; here is what it does. A tool that changes something makes one step of it, in the AI's
// name, which the person sees at once and can take back.
import { inCss, inHtml, led } from '../doc/addresses.js'
import { alike } from '../doc/alike.js'
import { contentHeight } from '../doc/box.js'
import { looksOf, newBoard } from '../doc/begin.js'
import { boardsOf, isShared, placeOf, slug } from '../doc/board.js'
import { pack, unpack } from '../doc/carry.js'
import { listed } from '../doc/called.js'
import { isTold } from '../doc/contract.js'
import { copiesOf, dropComponent, fits, markupOf, nameIn, renameComponent } from '../doc/components.js'
import { addFrame, copyFrame, copyOf, GAP, inOrder, lockIn, locksOf, nameOf, outerOf, refOf, removeAll, ROW, setHeight, spotFor, unlockIn } from '../doc/edit.js'
import { addFonts, FONT, looseFonts } from '../doc/fonts.js'
import { isHome, ownSize } from '../doc/framing.js'
import { gridFor, gridOf, setGrid } from '../doc/grid.js'
import { guidesOf, setGuides } from '../doc/guides.js'
import { asked, calledGuise, each, guiseOf, isPlain, isWorn, sameGuise } from '../doc/guise.js'
import { componentOf, markIn, rootOf } from '../doc/home.js'
import { asksIcons, drawIcons, shortIcons } from '../doc/icons.js'
import { libraryOf } from '../doc/library.js'
import { SHEET, sheetsFor, tokensFile } from '../doc/links.js'
import { moveIn } from '../doc/looks.js'
import { makeComponent } from '../doc/making.js'
import { elements, inside, texts, walk } from '../doc/markup.js'
import { notesOf, pin, reply, update } from '../doc/notes.js'
import { addPage, addSection, dropSection, framesIn, on, pageOf, pagesOf, ROOM, roomAround, sectionsOf, setSection, toPage } from '../doc/leaves.js'
import { saysReach } from '../doc/reach.js'
import { replaceWords } from '../doc/replace.js'
import { named, sheetOf } from '../doc/sizes.js'
import { addCss, settle } from '../doc/style.js'
import { tellComponent } from '../doc/telling.js'
import { dropToken, nameColor, renameToken, setToken, tokensOf } from '../doc/tokens.js'
import { canRename, dropVariant, guisesOf, renameVariant } from '../doc/variants.js'
import { checkFrame } from '../view/check.js'
import { bytesIn } from '../view/files.js'
import { findIcons, icons } from '../~kit/lucide.js'
import { change, idleRules, leftOut, linkTokens, mindRules, partsOf, place, strayRules, unknownTokens, valuesOf } from './change.js'
import { boardShot, frameShot, lightBlob, sheetShot } from './look.js'
import { besides, inTags, mended, ofSystem, reviewed, reviewSay, tidied, tidiedTokens } from './review.js'
import { become, guiseSay, ruleFor, variantsSay, wanted, wantedComponent, wantedGuise } from './variants.js'
import { pageSay, reaching, waysSay, widthsSay } from './widths.js'
import { boxOf, called, clip, count, dressOf, goneSay, guidesSay, lineOf, lostSay, outline, overview, problemsSay, quoted, tokensSay } from './words.js'

const MOST = 60_000 // characters of one answer
const NEW = 'frames/new.html' // a page that has no file yet stands with the others
const MANY = 23 // variants of a component in one picture

const cut = (text, how) => (text.length > MOST ? `${text.slice(0, MOST)}\n… cut here, ${text.length - MOST} characters more. ${how}` : text)

// pageCalled is the page of a board that goes by a title, by its id: a draft gets it where there is none. pageSaid is the title of
// the one that a frame is on.
const pageCalled = (draft, title) => pagesOf(draft).find((one) => one.id === title || one.title.toLowerCase() === title.trim().toLowerCase())?.id ?? addPage(draft, title)
const pageSaid = (board, frame) => pagesOf(board).find(({ id }) => id === pageOf(board, frame))?.title ?? ''

// sectionsFollow has the sections of a page go with their frames once those were put elsewhere. Where others are asked for, by a name
// for each row, they make room for those.
function sectionsFollow(draft, board, { page, named, sections, moved }) {
  const now = (list) => draft.data.frames.filter((frame) => list.includes(frame.id))
  const asked = sections ? named.flat().map(({ id }) => id) : []
  for (const one of on(board, sectionsOf(board), page)) {
    const had = framesIn(board, one).map(({ id }) => id)
    if (!had.some(moved)) continue
    const left = had.filter((id) => !asked.includes(id))
    if (left.length) setSection(draft, one.id, roomAround(now(left)))
    else dropSection(draft, one.id)
  }
  for (const [i, name] of (sections ?? []).entries()) if (name.trim() && named[i]?.length) addSection(draft, { title: name, page, ...roomAround(now(named[i].map(({ id }) => id))) })
}

// toolsOf gives the handlers, by the tools' names. desk is where the boards lie (desk.js), picture makes a file a part
// of an answer (forge.picture), and shown has an open page bring something before the person (~kit/show.js).
export function toolsOf(desk, { picture, shown }) {
  // tell answers a change: what is there now, and what the check says of it. done is what commit answered, each has what stands in
  // another one told as well, and beside says what the change does on other frames (review.js).
  async function tell(sheet, frame, keys, done, { more = [], each = false, beside = null } = {}) {
    const view = await sheet.draw(frame)
    const nodes = each ? keys.map((key) => view.page.node(key)).filter(Boolean).sort((a, b) => a.start - b.start) : inOrder(view.page, keys)
    const lines = nodes.slice(0, 12).map((node) => lineOf(view, node, { board: sheet.board }))
    if (nodes.length > 12) lines.push(`… and ${nodes.length - 12} more`)
    const isMine = (key) => nodes.some((node) => view.page.node(key) && inside(view.page.node(key), node))
    const mine = checkFrame(sheet.board, frame, view).flatMap((one) => {
      const own = one.keys.filter(isMine)
      return own.length || one.under?.some(isMine) ? [{ ...one, keys: own.length ? own : one.keys }] : []
    })
    if (mine.length) lines.push('The check says:', problemsSay(mine, new Map([[frame.id, view.page]]), { most: 12, more: 'check lists them all' }))
    return [...lines, sizeSay(sheet, view, frame, done), goneSay(sheet.board, done ?? {}), beside ? await beside(new Set(mine.map(({ id }) => id))) : '', ...more].filter(Boolean).join('\n')
  }

  // sizeSay says that a frame grew with its page, or shows only a part of it.
  function sizeSay({ board }, view, { id }, done = null) {
    const frame = board.frame(id)
    if (!frame) return '' // a component's own page
    if (done?.grown.includes(id)) return `The frame is ${frame.height} px high now, to show all of its page.`
    const height = isHome(frame) ? (ownSize(frame, view)?.height ?? 0) : contentHeight(view)
    // Of a slide the check says so.
    return height > frame.height && !sheetOf(frame) ? `The page is ${height} px high and the frame shows ${frame.height} of it: set_frame with height "fit" shows it all.` : ''
  }

  // framesOf is what the frames that show a page are called.
  const framesOf = ({ board }, file) => (nameIn(file) ? `component:${nameIn(file)}` : board.frames.filter((one) => one.file === file).map(({ id }) => id).join(' and ') || file)

  // before is what a change of a page is told against: the variants that a component had, and what the board's sheets said.
  const before = ({ board }, { file }) => ({ guises: nameIn(file) ? guisesOf(board, nameIn(file)) : [], sheets: [...board.texts.keys()].filter((path) => path.endsWith('.css')).map((path) => [path, board.text(path)]) })
  // reachSay says how far a change goes beyond its frame: to the other pages that a sheet dresses, or to the copies of a
  // component, and which variants that has since.
  function reachSay({ board }, { file }, { guises, sheets }) {
    const own = nameIn(file)
    const changed = sheets.filter(([path, text]) => board.text(path) !== text).map(([path]) => path)
    if (!own || !componentOf(board, own)) {
      return changed.map((path) => {
        if (path === SHEET) return `This is said in ${SHEET}, so it holds for every copy on the board.`
        if (isShared(path)) return `This is said in the design system (${placeOf(board.name, path)}), so it holds on every board that uses it.`
        const others = board.frames.filter((one) => one.file !== file && sheetsFor(board, one.file).some((sheet) => sheet.path === path)).map(({ id }) => id)
        return others.length ? `This is said in ${path}, so it holds on ${listed(others.length > 6 ? [...others.slice(0, 5), `${others.length - 5} more`] : others)} too.` : ''
      })
    }
    const at = [...Map.groupBy(copiesOf(board, own), (copy) => copy.file)]
    const n = at.reduce((sum, [, all]) => sum + all.length, 0)
    const fresh = guisesOf(board, own).filter((guise) => !guises.some((one) => sameGuise(one, guise)))
    return [
      n ? `Its ${count(n, 'copy', 'copies')} ${n > 1 ? 'follow' : 'follows'}: ${at.map(([path, all]) => `${all.length} in ${framesOf({ board }, path)}`).join(', ')}.` : `It has no copy yet: write, with component "${own}", puts one.`,
      fresh.length ? `New ${fresh.length > 1 ? 'variants' : 'variant'}: ${fresh.map(guiseSay).join('; ')}. write takes component "${own}" with variant "${guiseSay(fresh[0])}" for a copy that is one, and change takes variant for a copy that is there.` : '',
    ]
  }

  // variantIn is the variant of a component that an AI names to delete it or to call it something else, and how many copies
  // are it.
  function variantIn({ board }, own, variant) {
    if (!own) throw new Error('A variant is of a component: say component:<name> in frame.')
    const guise = wantedGuise(board, own, variant)
    if (isPlain(guise)) throw new Error(`Say which variant of ${own}: ${variantsSay(board, own) || 'it has none'}.`)
    return { guise, worn: copiesOf(board, own).filter(({ file, key }) => isWorn(board.page(file).node(key), guise)).length }
  }

  // warnings say what of an AI's HTML and CSS came to nothing. text is all that it wrote, html what the page may not have
  // taken whole, and lost the icons there are none of.
  async function warnings(sheet, frame, { text, html = '', css = '', lost = [] }) {
    const names = unknownTokens(sheet.board, text)
    const left = leftOut(html)
    const own = nameIn(frame.file)
    const stray = css && !own ? strayRules(sheet.board, css) : []
    const idle = css ? idleRules(await sheet.draw(frame), css, own && componentOf(sheet.board, own)).filter((part) => !stray.some((one) => one.part === part)) : []
    const near = lost.length ? await icons() : null
    return [
      names.length ? `No token is called ${names.join(', ')}: set_tokens makes it.` : '',
      idle.length ? `Nothing on the page fits ${idle.slice(0, 8).join(', ')}${idle.length > 8 ? ` and ${idle.length - 8} more` : ''}: a slip, or for later?` : '',
      stray.length ? `${stray.slice(0, 4).map(({ part }) => part).join(', ')} ${stray.length > 1 ? 'speak' : 'speaks'} of the component ${stray[0].name}, on ${frame.id} alone. Say it to component:${stray[0].name}, and every copy follows.` : '',
      ...lost.map((name) => `No icon is called ${name}, so its place is empty. ${findIcons(near, name).length ? `Near it are ${findIcons(near, name).slice(0, 5).join(', ')}` : 'The tool icons finds one'}: change takes attributes {"data-icon": "<name>"}.`),
      left.length ? `Left out: ${left.join(' and ')}. A frame runs nothing and links only the board's own files.` : '',
    ]
  }

  // brought is what an AI wrote for a page, taken apart, with the project's pictures and typefaces that it names copied into the
  // board, and without what is no CSS in it. says has what is to be told of that.
  async function brought(sheet, file, html, sheetText) {
    const parts = partsOf(html, sheetText)
    mindRules(parts.css)
    const { css, says: slips } = tidied(parts.css, { isLined: !/<style\b/i.test(html) })
    const { said, says } = await sheet.bring(file, (lead) => ({ html: inHtml(parts.html, lead), css: inCss(css, lead) }))
    return { parts: { ...parts, ...said }, says: [...slips, ...inTags(parts.html), ...says] }
  }

  // drawn is HTML with the icons that it only names.
  const drawn = async (html = '') => (asksIcons(html) ? drawIcons(html, await icons()) : { html, lost: [] })
  // sourceOf is an element's HTML for an AI, without the lines of icons that have a name.
  const sourceOf = async (html) => (asksIcons(html) ? shortIcons(html, await icons()) : html)

  // variantsShown is a component as it is and as each of its variants, side by side in one picture.
  async function variantsShown(sheet, one, all, { scheme, state, scale }) {
    const shots = []
    const hidden = []
    for (const guise of [null, ...all.slice(0, MANY)]) {
      const view = await sheet.draw(one, { scheme, guise })
      const { key } = rootOf(view.page)
      const box = view.box(key)
      const name = guise ? guiseSay(guise) : 'as it is'
      if (!box?.width || !box.height) hidden.push(name)
      else {
        if (state) view.pretend(key, state)
        try {
          shots.push({ name: `${name}, ${Math.round(box.width)}×${Math.round(box.height)}`, canvas: await frameShot(view, { key, scale }) })
        } finally {
          if (state) view.pretend(key, null)
        }
      }
    }
    if (!shots.length) throw new Error('It cannot be seen: it is hidden, or has no size.')
    const canvas = sheetShot(shots, { dark: scheme === 'dark' })
    const says = [
      `${one.id} as it is and as ${all.length > 1 ? 'each of its variants' : 'its variant'}, ${scheme}${state ? `, ${state}` : ''}: ${shots.map(({ name }) => name).join('; ')}.`,
      hidden.length ? `Not to be seen: ${hidden.join('; ')}.` : '',
      all.length > MANY ? `${all.length - MANY} more are not shown: say one in variant.` : '',
      `The picture is ${canvas.width}×${canvas.height}; variant shows one alone.`,
    ]
    return { content: [says.filter(Boolean).join(' '), await picture(await lightBlob(canvas))] }
  }

  return {
    async boards(_input, call) {
      const all = await boardsOf(call)
      if (!all.length) return 'This project has no design board yet: new_board makes one.'
      const last = (await desk.picked(call))?.board
      return all.map((one) => `- ${one.name} ${quoted(one.title)}: ${one.broken ? `it does not read (${one.broken})` : one.system ? `the project's design system, with ${count(one.components, 'component')}` : `${count(one.frames, 'frame')}${one.uses ? ', uses the design system' : ''}`}${one.name === last ? ', the one the user has open' : ''}${one.about ? `. ${clip(one.about.replace(/\s+/g, ' '), 160)}` : ''}`).join('\n')
    },

    async new_board({ title, about, tokens_from: from }, call) {
      const looks = from ? await desk.on(call, from, ({ board }) => looksOf(board, bytesIn(board))) : {}
      const name = await newBoard(call, { title, about, ...looks, frame: null })
      return desk.on(call, name, (sheet) => {
        sheet.tell(`New board: ${clip(title, 60)}`, [], { fresh: true })
        return `The board ${name} is made, with no frame yet. Set its tokens to the look you want, then add_frame.\n\n${overview(sheet.board)}`
      })
    },

    read({ board, frame, element, as = 'outline', depth }, call) {
      return desk.on(call, board, async (sheet) => {
        if (!frame) return overview(sheet.board, { open: (await desk.picked(call))?.board === sheet.board.name, library: await libraryOf(call) })
        const one = sheet.frame(frame)
        const view = await sheet.draw(one)
        const { page } = view
        const keys = element ? sheet.keys(view, one, element) : [page.body.key]
        const nodes = inOrder(page, keys)
        if (as === 'html') return cut(await sourceOf(element ? nodes.map((node) => outerOf(page, node)).join('\n') : page.text), 'Read one element, by element.')
        if (as === 'styles') return cut(nodes.slice(0, 6).map((node) => dressOf(view, node, { board: sheet.board })).join('\n\n'), 'Read fewer elements.')
        const own = nameIn(one.file) && variantsSay(sheet.board, nameIn(one.file))
        const told = nameIn(one.file) && isTold(sheet.board, nameIn(one.file)) ? `${tellComponent(sheet.board, nameIn(one.file), { icons: asksIcons(page.text) ? await icons() : null })}\n\n` : ''
        const head = element ? '' : `${told}${[`${one.id} ${quoted(one.title ?? one.id)}: ${one.width}×${one.height}`, one.file, guidesSay(one), pageSay(sheet.board, one)].filter(Boolean).join(', ')}\n${own ? `Its variants: ${own}. read as styles gives their rules, and look shows them side by side.\n` : ''}`
        return cut(head + nodes.map((node) => outline(view, node, { board: sheet.board, depth })).join('\n'), 'Read one element, by element.')
      })
    },

    async selection(_input, call) {
      const picked = await desk.picked(call)
      if (!picked) return 'The user has no board open.'
      if (!picked.items.length) return `The user has the board ${picked.board} open, and nothing picked on it.`
      return desk.on(call, picked.board, async (sheet) => {
        const lines = [`Picked on the board ${picked.board}:`]
        for (const item of picked.items) {
          if (!sheet.board.frame(item.frame)) continue
          const frame = sheet.frame(item.frame)
          const own = nameIn(frame.file)
          const seen = own && item.variant && !isPlain(item.variant) ? `, seen as its variant ${guiseSay(item.variant)}, .${markIn(sheet.board, own) ?? own}${asked(item.variant)}` : ''
          if (!item.element) {
            lines.push(`the frame ${frame.id} ${quoted(frame.title ?? frame.id)}, ${frame.width}×${frame.height}${seen}`)
            continue
          }
          const view = await sheet.draw(frame)
          const [key] = view.find(item.element)
          if (key) lines.push(`in ${frame.id}${seen}: ${lineOf(view, view.page.node(key), { board: sheet.board })}`, await sourceOf(outerOf(view.page, view.page.node(key))))
        }
        return cut(lines.join('\n'), 'Read one of them, by element.')
      })
    },

    find({ board, words, selector, frame }, call) {
      return desk.on(call, board, async (sheet) => {
        if (!words && !selector) throw new Error('Say what to find: words, or a selector.')
        const lines = []
        const asked = words?.toLowerCase()
        for (const one of frame ? [sheet.frame(frame)] : sheet.board.frames) {
          if (!sheet.board.page(one.file)) continue
          const view = await sheet.draw(one)
          const { page } = view
          let nodes = [...walk(page.body)].filter((n) => n.type === 'element' && !n.svg)
          if (selector) {
            const found = new Set(view.find(selector))
            nodes = nodes.filter((n) => found.has(n.key))
          }
          if (asked) {
            const says = (node) => [nameOf(page, node), texts(page.text, node), ...node.attrs.map((a) => a.value)].some((text) => text.toLowerCase().includes(asked))
            // The innermost that says it is the one meant.
            nodes = nodes.filter((n) => says(n) && !elements(n).some((kid) => !kid.svg && says(kid)))
          }
          lines.push(...nodes.map((node) => `${one.id}: ${lineOf(view, node, { board: sheet.board })}`))
        }
        if (!lines.length) return `Nothing on ${sheet.board.name} ${selector ? `fits ${selector}` : `says ${quoted(words)}`}.`
        return lines.length > 60 ? `${lines.slice(0, 60).join('\n')}\n… and ${lines.length - 60} more.` : lines.join('\n')
      })
    },

    replace_words({ board, words, instead, frames, title }, call) {
      return desk.on(call, board, async (sheet) => {
        const only = frames?.map((one) => sheet.frame(one).file) ?? null
        const draft = sheet.board.draft()
        const { n, locked, files } = replaceWords(draft, words, instead, { only })
        const kept = locked ? ` ${locked === 1 ? 'One place is locked by the user and stays' : `${locked} places are locked by the user and stay`}.` : ''
        if (!n) return `Nothing ${only ? 'there' : `on ${sheet.board.name}`} says ${quoted(words)}.${kept}`
        await sheet.commit(draft, title ?? `Say “${clip(instead, 24)}” instead of “${clip(words, 24)}”`, [])
        const where = files.map(({ file, n: times }) => `${framesOf(sheet, file)} ${times}`)
        return `${count(n, 'place')} ${n === 1 ? 'says' : 'say'} ${quoted(instead)} now: ${where.join(', ')}.${kept} Longer words may stick out: check tells.`
      })
    },

    add_frame({ board, title, html = '', css, size = 'laptop', width, height, below, beside, page, note, start }, call) {
      return desk.on(call, board, async (sheet) => {
        const { html: whole, lost } = await drawn(html)
        const { parts, says } = await brought(sheet, NEW, whole, css)
        const draft = sheet.board.draft()
        const box = { width: width ?? named(size).width, height: height ?? named(size).height }
        const next = below ?? beside ? sheet.frame(below ?? beside, { placed: true }) : null
        const there = page === undefined ? pageOf(sheet.board, next ?? {}) : pageCalled(draft, page)
        const id = addFrame(draft, { title, ...box, x: 0, y: 0, note, page: there, html: parts.whole ? parts.html : undefined })
        const file = draft.data.frames.find((f) => f.id === id).file
        if (!parts.whole && parts.html) place(draft, file, null, 'inside', parts.html)
        if (parts.css) addCss(draft, file, parts.css)
        linkTokens(draft, file)
        // Without a height it is as high as what it holds, and as its size at least; a slide is as high as a slide.
        if (height === undefined && !sheetOf(box)) box.height = Math.max(box.height, await sheet.heightIn(draft, id))
        const isThere = page === undefined || pagesOf(sheet.board).some((one) => one.id === there)
        draft.set(id, { ...(isThere ? spotFor(sheet.board.draft(), box, next && pageOf(sheet.board, next) === there ? next : null, { under: !!below, page: there }) : { x: 0, y: 0 }), height: box.height })
        if (start || sheet.board.frames.length === 0) draft.set(null, { start: id })
        await sheet.commit(draft, `New frame ${title}`, [{ frame: { id, file } }])
        const made = sheet.frame(id)
        const view = await sheet.draw(made)
        const found = checkFrame(sheet.board, made, view)
        return [`The frame ${id} is on the board, ${made.width}×${made.height} at ${made.x},${made.y}: ${made.file}`, outline(view, view.page.body, { board: sheet.board, depth: 3, most: 40 }), found.length ? `The check says:\n${problemsSay(found, new Map([[id, view.page]]), { most: 12, more: 'check lists them all' })}` : '', ...(await ofSystem(sheet, parts)), ...(await warnings(sheet, made, { text: `${html} ${css ?? ''}`, html: parts.whole ? '' : html, css: parts.css, lost })), ...says].filter(Boolean).join('\n')
      })
    },

    write({ board, frame, element, where = 'inside', html, component, variant, css, title }, call) {
      return desk.on(call, board, async (sheet) => {
        if ((html === undefined) === (component === undefined)) throw new Error('Give html, or component: one of the two.')
        if (variant !== undefined && component === undefined) throw new Error('variant is of a component: say which one in component.')
        const one = sheet.frame(frame)
        const { board: now } = sheet
        const draft = now.draft()
        if (component !== undefined) {
          const made = wantedComponent(now, component)
          component = made.name
          if (!fits(now, component, one.file)) throw new Error('A component cannot stand in itself.')
          html = markupOf(made, one.file, now)
        }
        const as = variant === undefined ? [] : wanted(now, component, variant)
        const { html: whole, lost } = await drawn(html)
        const { parts, says } = await brought(sheet, one.file, whole, css)
        const was = before(sheet, one)
        const beside = await besides(sheet, one)
        const words = title ?? (component ? ['Add', component, variant === undefined ? '' : calledGuise(wantedGuise(now, component, variant)).toLowerCase()].filter(Boolean).join(' ') : `${where === 'replace' ? 'Write' : 'Add to'} ${one.title || one.id}`)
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
          const beside = key && (where === 'before' || where === 'after')
          sheet.mind(page, [beside ? page.node(key).parent.key : (key ?? page.body.key)], { whole: where === 'replace' })
          if (!parts.html && where !== 'replace') throw new Error('There is no HTML in html.')
          keys = parts.html ? place(draft, one.file, key, where, parts.html) : (key ? removeAll(draft, one.file, [key]) : place(draft, one.file, null, 'replace', ''), [])
          if (parts.css) addCss(draft, one.file, parts.css)
        }
        if (component !== undefined) {
          become(draft, one.file, keys[0], as)
        }
        linkTokens(draft, one.file)
        const done = await sheet.commit(draft, words, [{ frame: one, keys }])
        if (!done) return 'Nothing changed: the frame said this already.'
        const held = await ofSystem(sheet, component === undefined ? parts : { css: parts.css })
        return tell(sheet, one, keys, done, { beside, more: [...held, ...reachSay(sheet, one, was), ...says, ...(await warnings(sheet, one, { text: `${parts.html} ${parts.css}`, html: parts.whole ? '' : html, css: parts.css, lost }))] })
      })
    },

    change({ board, frame, changes = [], css, title }, call) {
      return desk.on(call, board, async (sheet) => {
        if (!changes.length && !css) throw new Error('Say what to change: changes, or css.')
        mindRules(css)
        const library = changes.some((item) => item.attributes?.['data-icon']) ? await icons() : null
        const one = sheet.frame(frame)
        const { css: clean, says: slips } = tidied(css)
        const { said, says } = await sheet.bring(one.file, (lead) => ({ changes: changes.map((item) => led(item, lead)), css: clean && inCss(clean, lead) }))
        const was = before(sheet, one)
        const beside = await besides(sheet, one)
        const view = await sheet.draw(one)
        const draft = sheet.board.draft()
        const [touched, styled] = [[], []]
        const lost = new Map()
        for (const item of said.changes) {
          if (item.leads_to) sheet.frame(item.leads_to)
          const keys = sheet.keys(view, one, item.element)
          sheet.mind(view.page, keys, { whole: item.text !== undefined })
          const at = item.style ? reaching(sheet.board, view, one, item.sizes) : view
          if (item.style) styled.push({ keys, names: Object.keys(valuesOf(item.style)) })
          change(draft, at, one, keys, item.leads_to ? { ...item, leads_to: sheet.frame(item.leads_to).id } : item, sheet.board, library, (name, things) => lost.set(name, [...(lost.get(name) ?? []), ...things]))
          touched.push(...keys)
        }
        if (clean) addCss(draft, one.file, said.css)
        linkTokens(draft, one.file)
        const keys = [...new Set(touched)]
        const words = title ?? `${keys.length ? `Change ${called(view.page, keys)}` : `Style ${one.title || one.id}`}${draft.reach ? `, ${saysReach(draft.reach).toLowerCase()}` : ''}`
        const done = await sheet.commit(draft, words, [{ frame: one, keys }])
        if (!done) return [...slips, 'Nothing changed: it was so already.'].join('\n')
        const widths = widthsSay(sheet.board, one, await sheet.draw(one), { styled, reach: draft.reach, text: clean })
        const held = await ofSystem(sheet, { css: clean, styles: changes.filter((item) => item.style) })
        return (await tell(sheet, one, keys, done, { each: true, beside, more: [...[...lost].map(([name, things]) => lostSay(name, things)), ...slips, ...held, ...widths, ...reachSay(sheet, one, was), ...says, ...(await warnings(sheet, one, { text: JSON.stringify(changes) + (clean ?? ''), css: clean }))] })) || 'Done.'
      })
    },

    move({ board, frame, elements: selectors, to_frame: other, to, where = 'inside', title }, call) {
      return desk.on(call, board, async (sheet) => {
        const from = sheet.frame(frame)
        const into = other ? sheet.frame(other) : from
        const view = await sheet.draw(from)
        const keys = [...new Set(selectors.flatMap((selector) => sheet.keys(view, from, selector)))]
        const target = into === from ? view : await sheet.draw(into)
        const at = to ? target.page.node(sheet.key(target, into, to)) : target.page.body
        const beside = where === 'before' || where === 'after'
        const parent = beside ? at.parent : at
        sheet.mind(view.page, keys)
        sheet.mind(target.page, [parent.key])
        const index = beside ? elements(parent).indexOf(at) + (where === 'after' ? 1 : 0) : where === 'first' ? 0 : elements(parent).length
        const draft = sheet.board.draft()
        let made = keys
        if (into.file === from.file) {
          if (keys.some((key) => inside(parent, view.page.node(key)))) throw new Error('A thing cannot go into itself.')
          moveIn(draft, { file: from.file, view }, keys, parent.key, index)
        } else {
          made = unpack(draft, into.file, parent.key, index, pack(view, keys))
          removeAll(draft, from.file, keys)
        }
        const done = await sheet.commit(draft, title ?? `Move ${called(view.page, keys)}`, [{ frame: into, keys: made }])
        return done ? tell(sheet, into, made, done) : 'Nothing changed: it stands there already.'
      })
    },

    copy({ board, frame, element, times = 1, title, size, width, height, same_page: same = false }, call) {
      return desk.on(call, board, async (sheet) => {
        const one = sheet.frame(frame, { placed: !element })
        const draft = sheet.board.draft()
        if (element) {
          const view = await sheet.draw(one)
          const key = sheet.key(view, one, element)
          sheet.mind(view.page, [view.page.node(key).parent?.key])
          const made = []
          for (let i = 0; i < times; i++) made.push(...copyOf(draft, one.file, [made.at(-1) ?? key]))
          for (const copy of made) unlockIn(draft, one.file, copy)
          const done = await sheet.commit(draft, `Copy ${called(view.page, [key])}`, [{ frame: one, keys: made }])
          return tell(sheet, one, made, done)
        }
        const like = size ? named(size) : one
        const box = { width: width ?? like.width, height: height ?? like.height }
        const id = copyFrame(draft, one.id, { same, title: title ?? `${one.title || one.id}${size ? `, ${like.title.toLowerCase()}` : ' copy'}`, ...box, x: 0, y: 0 })
        if (!same) unlockIn(draft, draft.data.frames.find((f) => f.id === id).file, null)
        const ways = same && box.width < one.width && !sheetOf(box) && !isHome(one) ? await sheet.giveWay(draft, id, one) : []
        if (height === undefined && !sheetOf(box)) box.height = Math.max(box.height, await sheet.heightIn(draft, id))
        draft.set(id, { ...spotFor(sheet.board.draft(), box, one), height: box.height })
        await sheet.commit(draft, `Copy ${one.title || one.id}`, [{ frame: { id } }])
        const made = sheet.frame(id)
        // At another size other things stick out, are cut off or too small.
        const view = await sheet.draw(made)
        const found = made.width === one.width ? [] : checkFrame(sheet.board, made, view)
        return [`The frame ${id} is on the board, ${made.width}×${made.height} at ${made.x},${made.y}, ${same ? pageSay(sheet.board, made) || `the same page as ${one.id}` : made.file}.${same ? ' Words, and what you put in, show in both.' : ''}`, waysSay(ways), found.length ? `The check says of it at this size:\n${problemsSay(found, new Map([[id, view.page]]), { most: 12, more: 'check lists them all' })}` : ''].filter(Boolean).join('\n')
      })
    },

    remove({ board, frame, elements: selectors, variant }, call) {
      return desk.on(call, board, async (sheet) => {
        const draft = sheet.board.draft()
        const own = selectors?.length ? null : sheet.component(frame)
        if (variant !== undefined) {
          const { guise, worn } = variantIn(sheet, own, variant)
          dropVariant(draft, own, guise)
          await sheet.commit(draft, `Delete the variant ${calledGuise(guise)}`, [], true)
          return `${own} has no variant ${guiseSay(guise)} any more.${worn ? ` Its ${count(worn, 'copy', 'copies')} that ${worn > 1 ? 'were it are' : 'was it is'} as the component is.` : ''} undo brings it back.`
        }
        if (own) {
          const n = copiesOf(sheet.board, own).length
          dropComponent(draft, own)
          await sheet.commit(draft, `Delete the component ${own}`, [], true)
          return `The component ${own} is gone.${n ? ` Its ${count(n, 'copy', 'copies')} ${n > 1 ? 'stay' : 'stays'} on the frames as ${n > 1 ? 'they look' : 'it looks'}, and ${n > 1 ? 'follow' : 'follows'} nothing any more.` : ''} undo brings it back.`
        }
        const one = sheet.frame(frame, { placed: !selectors?.length })
        if (!selectors?.length) {
          // Another frame that shows the same page keeps it.
          const shown = nameIn(one.file)
          const page = shown || sheet.board.frames.some((other) => other !== one && other.file === one.file) ? null : sheet.board.page(one.file)
          if (page) sheet.mind(page, [page.body.key], { whole: true })
          draft.dropFrame(one.id)
          await sheet.commit(draft, `Delete ${one.title || one.id}`)
          return `The frame ${one.id} is gone. undo brings it back.${shown ? ` It only showed the component ${shown}, which stays: remove with frame "component:${shown}" takes that away.` : ''}`
        }
        const view = await sheet.draw(one)
        const keys = [...new Set(selectors.flatMap((selector) => sheet.keys(view, one, selector)))]
        if (keys.includes(view.page.body.key)) throw new Error('That is the page itself, with all that is on it. To draw it anew use write with where "replace"; to take the frame off the board leave elements out.')
        sheet.mind(view.page, keys, { whole: true })
        removeAll(draft, one.file, keys)
        await sheet.commit(draft, `Delete ${called(view.page, keys)}`, [{ frame: one }])
        return `${count(keys.length, 'element')} gone from ${one.id}.`
      })
    },

    set_frame({ board, frame, title, note, x, y, width, height, page, guides, grid, start, variant }, call) {
      return desk.on(call, board, async (sheet) => {
        const draft = sheet.board.draft()
        const own = frame === undefined ? null : sheet.component(frame)
        if (variant !== undefined) {
          const { guise, worn } = variantIn(sheet, own, variant)
          if (title === undefined) throw new Error('Say in title what the variant is to be called.')
          if (!canRename(guise)) throw new Error(`${guiseSay(guise)} has no name of its own to change${each(guise).length > 1 ? ': name one of them' : ''}.`)
          const to = guiseOf(renameVariant(draft, own, each(guise)[0], title))
          await sheet.commit(draft, `Rename the variant ${calledGuise(guise)} to ${calledGuise(to)}`, [], true)
          return `The variant ${guiseSay(guise)} of ${own} is ${guiseSay(to)} now${worn ? `, in its ${count(worn, 'copy', 'copies')} too` : ''}.`
        }
        const placed = [x, y, width, height, page, guides, grid, start].some((one) => one !== undefined)
        if (frame === undefined) {
          if (placed) throw new Error('Say which frame: without one, only the title and the note are set, of the board.')
          if (title !== undefined) draft.set(null, { name: title })
          if (note !== undefined) draft.set(null, { about: note.trim() || undefined })
          if (!(await sheet.commit(draft, 'Set the board', [], true))) return 'Nothing changed: the board says this already.'
          return `The board ${sheet.board.name} is called ${quoted(sheet.board.title)}${sheet.board.data.about ? `. ${clip(String(sheet.board.data.about), 200)}` : ''}`
        }
        if (own && title !== undefined && !placed && note === undefined) {
          const to = renameComponent(draft, own, title)
          await sheet.commit(draft, `Rename ${own} to ${to}`, [], true)
          return `The component ${own} is called ${to} now, in its ${count(copiesOf(sheet.board, to).length, 'copy', 'copies')} too.`
        }
        const one = sheet.frame(frame, { placed: true })
        if (page !== undefined) toPage(draft, pageCalled(draft, page), { frames: [one.id] })
        draft.set(one.id, Object.fromEntries(Object.entries({ title, x, y, width }).filter(([, to]) => to !== undefined)))
        if (note !== undefined) draft.set(one.id, { note: note.trim() || undefined })
        if (height !== undefined) setHeight(draft, one.id, height === 'fit' ? await sheet.heightIn(draft, one.id) : height)
        if (guides) setGuides(draft, one.id, { ...guidesOf(one), ...guides })
        if (grid) setGrid(draft, one.id, grid.columns === 0 ? null : { ...(gridOf(one) ?? gridFor({ width: width ?? one.width })), ...grid })
        if (start) draft.set(null, { start: one.id })
        await sheet.commit(draft, `Set ${one.title || one.id}`)
        const now = sheet.frame(one.id)
        return `${[`${now.id} ${quoted(now.title ?? now.id)}: ${now.width}×${now.height} at ${now.x},${now.y}`, page === undefined ? '' : `on the page ${quoted(pageSaid(sheet.board, now))}`, guidesSay(now), sheet.board.start === now ? 'where the prototype starts' : ''].filter(Boolean).join(', ')}.`
      })
    },

    arrange({ board, rows, rest: last = false, sections }, call) {
      return desk.on(call, board, async (sheet) => {
        const named = rows.map((row) => row.map((id) => sheet.frame(id, { placed: true }))).filter((row) => row.length)
        const { frames } = sheet.board
        const ids = named.flat().map((frame) => frame.id)
        if (new Set(ids).size < ids.length) throw new Error('A frame is in the rows twice.')
        const page = pageOf(sheet.board, named.flat()[0])
        const other = named.flat().find((frame) => pageOf(sheet.board, frame) !== page)
        if (other) throw new Error(`${other.id} is on another page of the board than ${ids[0]}: arrange one page at a time, or move it with set_frame.`)
        const others = on(sheet.board, frames, page).filter((frame) => !ids.includes(frame.id))
        const draft = sheet.board.draft()
        const { placed, away } = inRows(last && others.length ? [...named, others] : named, last ? [] : others, sections ?? [])
        for (const [id, spot] of [...placed, ...away]) draft.set(id, spot)
        sectionsFollow(draft, sheet.board, { page, named, sections, moved: (id) => placed.has(id) || away.has(id) })
        // Those that were not named keep their turn, and the others take the places among them in the order of the rows.
        const order = last ? [...ids, ...others.map(({ id }) => id)] : [...ids]
        const theirs = last ? [...order] : ids
        draft.order(frames.map(({ id }) => (theirs.includes(id) ? order.shift() : id)))
        if (!(await sheet.commit(draft, 'Arrange the frames', [], true))) return 'Nothing changed: they stand so already.'
        const areas = on(sheet.board, sectionsOf(sheet.board), page).map((one) => `the section ${quoted(one.title)} round ${framesIn(sheet.board, one).map(({ id }) => id).join(', ') || 'nothing'}`)
        return [placesSay(sheet.board, last && !others.some((one) => !placed.has(one.id)) && placed.size === frames.length ? null : [...placed.keys(), ...away.keys()], away), ...areas].join('\n')
      })
    },

    tokens: ({ board }, call) => desk.on(call, board, (sheet) => tokensSay(sheet.board)),

    set_tokens({ board, set: wanting = {}, rename = {}, remove = [], name_colors: colors = {}, fonts: asked = [], own = false, title }, call) {
      return desk.on(call, board, async (sheet) => {
        const draft = sheet.board.draft()
        const { list } = tokensOf(sheet.board)
        const name = (word) => (word.startsWith('--') ? word : `--${word}`)
        const has = (word) => list.some((token) => token.name === name(word))
        for (const word of [...Object.keys(rename), ...remove]) if (!has(word)) throw new Error(`There is no token ${name(word)}.`)
        // One that gets another name in the same call goes by either of them in the rest of it.
        const newly = new Map(Object.entries(rename).map(([from, to]) => [name(from), name(to)]))
        const now = (word) => newly.get(name(word)) ?? name(word)
        const { set, says: wrong } = tidiedTokens(wanting, (word) => list.find((token) => token.name === name(word) || newly.get(token.name) === name(word)), name)
        const told = Object.keys(set).map(now)
        const twice = told.find((word, i) => told.indexOf(word) < i)
        if (twice) throw new Error(`set says ${twice} twice, once by its old name: say it once.`)
        const gone = new Set(remove.map(name))
        const torn = [...newly.keys(), ...told.filter((word) => ![...newly.values()].includes(word))].find((word) => gone.has(word))
        if (torn) throw new Error(`${torn} is in remove and in ${newly.has(torn) ? 'rename' : 'set'}: say one of them.`)
        const n = [set, rename, colors].reduce((sum, one) => sum + Object.keys(one).length, 0) + remove.length
        if (!n && !asked.length) throw new Error(wrong ? `${wrong}\nNothing was changed.` : 'Say what to do: set, rename, remove, name_colors or fonts.')
        const here = (file) => sheet.board.assets.some((asset) => asset.path === file)
        // One of the project is copied into the board first.
        const { paths, says } = await sheet.take(asked.filter((file) => FONT.test(file) && !here(file)))
        const fonts = asked.map((file) => paths.get(file) ?? file)
        const lost = fonts.find((file) => !FONT.test(file) || !here(file))
        if (lost) throw new Error(says.length ? says.join(' ') : `There is no font file ${lost}, neither in ${sheet.board.place} nor elsewhere in the project: a woff2, woff, ttf or otf file has to be there first.`)
        // One that a stylesheet speaks of already stays as it is said there.
        const loose = looseFonts(sheet.board).flatMap(({ faces }) => faces.map((face) => face.path)).filter((file) => fonts.includes(file))
        if (!n && !loose.length) return 'Nothing changed: every page can use these already.'
        const path = tokensFile(draft)
        const families = addFonts(draft, loose)
        for (const word of remove) dropToken(draft, path, name(word))
        for (const [from, to] of newly) renameToken(draft, path, from, to)
        // In all of its spellings: #fff is white, too.
        for (const [color, to] of Object.entries(colors)) nameColor(draft, color, now(to))
        for (const [word, to] of Object.entries(set)) {
          const { value, dark } = typeof to === 'object' && to ? to : { value: to }
          // One of the design system is changed there, for every board, unless this board is to have its own.
          if (value !== undefined) setToken(draft, null, now(word), String(value), 'base', { own })
          if (dark !== undefined) setToken(draft, null, now(word), String(dark), 'dark', { own })
        }
        const what = [n && `set ${count(n, 'token')}`, families.length && `add the font${families.length > 1 ? 's' : ''} ${families.join(', ')}`].filter(Boolean).join(' and ')
        if (!(await sheet.commit(draft, title ?? what.replace(/^./, (first) => first.toUpperCase()), []))) return [wrong, 'Nothing changed: the tokens said this already.'].filter(Boolean).join('\n')
        return [wrong, tokensSay(sheet.board, [...told, ...newly.values(), ...Object.values(colors).map(now)])].filter(Boolean).join('\n')
      })
    },

    make_component({ board, frame, element, name, alike: all = false }, call) {
      return desk.on(call, board, async (sheet) => {
        const one = sheet.frame(frame)
        const view = await sheet.draw(one)
        const key = sheet.key(view, one, element)
        const node = view.page.node(key)
        if (node === view.page.body) throw new Error('The page itself is no component: say an element of it.')
        sheet.mind(view.page, [key], { whole: true })
        const draft = sheet.board.draft()
        const like = nameIn(one.file) ? [] : alike(view.page, node).filter((other) => !locksOf(other).length && !lockIn(other)).map((other) => other.key)
        const made = makeComponent(draft, view, key, name, all ? like : [])
        await sheet.commit(draft, `Make ${slug(name) || 'a component'} a component`, [{ frame: one, keys: [key, ...(all ? like : [])] }])
        const page = sheet.board.page(one.file)
        const now = refOf(page, page.node(key) ?? node)
        return [
          all && like.length ? `${made} is a component, and ${now} in ${one.id} with the ${like.length} built like it its first copies.` : `${made} is a component, and ${now} in ${one.id} its first copy.`,
          `Put more with write, component "${made}". To change it, change the frame "component:${made}": every copy follows, and keeps its own words, icons, pictures and links. A rule there makes a variant, such as ${ruleFor(sheet.board, made)} { … }.`,
          !all && like.length ? `${like.length} more on the page ${like.length > 1 ? 'are' : 'is'} built like it. To have ${like.length > 1 ? 'them' : 'it'} follow too: undo, and make it again with alike true.` : '',
        ].filter(Boolean).join('\n')
      })
    },

    async icons({ find, each = 5 }) {
      const all = await icons()
      return find.map((words) => `${words}: ${findIcons(all, words).slice(0, each).join(', ') || 'no icon is called that'}`).join('\n')
    },

    look({ board, frame, page, element, scheme = 'light', state, scale, variant }, call) {
      return desk.on(call, board, async (sheet) => {
        const pages = pagesOf(sheet.board)
        const there = page === undefined ? pages[0] : pages.find(({ id, title }) => id === page || title.toLowerCase() === page.toLowerCase())
        if (page !== undefined && !there) throw new Error(`The board has no page ${quoted(page)}. ${pages.length ? `Its pages are ${pages.map(({ title }) => quoted(title)).join(', ')}.` : 'It is one page.'}`)
        const frames = on(sheet.board, sheet.board.frames, there?.id)
        if (!frame) {
          if (!sheet.board.frames.length) return 'The board has no frames yet: add_frame makes one.'
          if (!frames.length) return `The page ${quoted(there.title)} has no frames yet.`
          const canvas = await boardShot(frames, (one) => sheet.draw(one, { scheme }), { dark: scheme === 'dark' })
          return { content: [`The board ${sheet.board.name}${there ? `, its page ${quoted(there.title)}` : ''}, ${count(frames.length, 'frame')}, ${scheme}.${pages.length > 1 ? ` Its pages are ${pages.map(({ title }) => quoted(title)).join(', ')}: look at another with page.` : ''}`, await picture(await lightBlob(canvas))] }
        }
        const one = sheet.frame(frame)
        const own = nameIn(one.file)
        if (variant !== undefined && !own) throw new Error('A variant is of a component: look at component:<name>, or at a copy that is one.')
        const all = own && variant === undefined && !element ? guisesOf(sheet.board, own) : []
        if (all.length) return variantsShown(sheet, one, all, { scheme, state, scale })
        const guise = variant === undefined ? null : wantedGuise(sheet.board, own, variant)
        const view = await sheet.draw(one, { scheme, guise })
        // A component is shown, and not the page it stands on.
        const key = element ? sheet.key(view, one, element) : own ? (rootOf(view.page)?.key ?? null) : null
        if (state && !key) throw new Error('A state is of an element: say which.')
        if (state) view.pretend(key, state)
        try {
          const canvas = await frameShot(view, { key, scale })
          const what = `${key ? `${element ? `${element} in ` : ''}${one.id}, ${boxOf(view, key)}` : `${one.id}, ${one.width}×${one.height}`}${isPlain(guise) ? '' : `, as ${guiseSay(guise)}`}`
          const more = key ? '' : ` ${sizeSay(sheet, view, one)}`
          return { content: [`${what}, ${scheme}${state ? `, ${state}` : ''}. The picture is ${canvas.width}×${canvas.height}.${more}`.trim(), await picture(await lightBlob(canvas))] }
        } finally {
          if (state) view.pretend(key, null)
        }
      })
    },

    check({ board, frame }, call) {
      return desk.on(call, board, async (sheet) => reviewSay(sheet, frame, await reviewed(sheet, frame)))
    },

    mend({ board, frame, ids, title }, call) {
      return desk.on(call, board, (sheet) => mended(sheet, { frame, ids, title }))
    },

    notes({ board, done = false }, call) {
      return desk.on(call, board, async (sheet) => {
        const mine = notesOf(sheet.board).filter((note) => done || !note.done)
        if (!mine.length) return done ? 'No notes on this board.' : 'No open notes on this board.'
        const lines = []
        for (const note of mine) {
          const frame = sheet.board.frame(note.frame)
          const view = frame && sheet.board.page(frame.file) ? await sheet.draw(frame) : null
          const node = view && under(view, note)
          lines.push(`- ${note.id}, on ${note.frame} at ${Math.round(note.x)},${Math.round(note.y)}${node ? `, over ${refOf(view.page, node)}` : ''}${note.name ? `, from ${note.name}` : ''}${note.done ? ', done' : ''}: ${note.text}`)
          if (note.answer) lines.push(`  You: ${note.answer}`)
          for (const one of note.replies ?? []) lines.push(`  ${one.by === 'person' ? (one.name ?? 'The user') : 'You'}: ${one.text}`)
        }
        return cut(lines.join('\n'), '')
      })
    },

    answer_note({ board, note, text, done = true }, call) {
      return desk.on(call, board, async (sheet) => {
        const one = notesOf(sheet.board).find((n) => n.id === note)
        if (!one) throw new Error(`There is no note ${note}: notes lists them.`)
        const draft = sheet.board.draft()
        if (one.answer || one.replies?.length) {
          reply(draft, note, { by: 'ai', text })
          update(draft, note, { done })
        } else update(draft, note, { answer: text, done })
        await sheet.commit(draft, `Answer a note on ${one.frame}`, [])
        return done ? 'Answered, and marked done.' : 'Answered; the note stays open.'
      })
    },

    pin_note({ board, frame, element, text }, call) {
      return desk.on(call, board, async (sheet) => {
        const one = sheet.frame(frame, { placed: true })
        const view = await sheet.draw(one)
        const box = element ? view.box(sheet.key(view, one, element)) : null
        const draft = sheet.board.draft()
        const id = pin(draft, { frame: one.id, x: box ? box.x + Math.min(24, box.width / 2) : 24, y: box ? box.y + Math.min(24, box.height / 2) : 24, text, by: 'ai' })
        await sheet.commit(draft, `Pin a note on ${one.title || one.id}`, [{ frame: one }])
        return `The note ${id} is on ${one.id}. The user answers it there.`
      })
    },

    undo({ board, steps = 1 }, call) {
      return desk.on(call, board, async (sheet) => {
        const done = []
        while (done.length < steps) {
          const last = sheet.board.undoes
          if (!last || last.by !== sheet.by) {
            if (done.length) break
            throw new Error(last ? `The last step, ${quoted(last.title)}, is ${last.by === 'You' ? 'the user\'s' : `${last.by}'s`}, not yours: only they take it back.` : 'There is nothing to undo.')
          }
          await sheet.board.undo()
          done.push(last.title)
        }
        sheet.tell(`Undo ${done.length > 1 ? count(done.length, 'step') : done[0]}`)
        return `Undone: ${done.map((title) => quoted(title)).join(', ')}.`
      })
    },

    show({ board, frame, element }, call) {
      return desk.on(call, board, async (sheet) => {
        if (element && !frame) throw new Error('Say which frame the element is in.')
        const one = frame ? sheet.frame(frame, { placed: true }) : null
        let what = one ? one.title || one.id : sheet.board.title
        if (element) {
          const view = await sheet.draw(one)
          what = `${called(view.page, sheet.keys(view, one, element))} in ${what}`
        }
        const { name } = sheet.board
        const context = { board: name, ...(one && { frame: one.id }), ...(element && { element }) }
        if (await shown(call, { project: sheet.project.id, by: sheet.by, title: `shows ${what}`, ...context })) return `The user has ${what} before them now.`
        await call.ui.open({ panel: 'design', document: name, tab: false, context })
        return 'The user has a key in the app that brings it before them.'
      })
    },
  }
}

// placesSay says where some frames of a board stand now, all of them without ids, and that the others were left alone.
function placesSay(board, ids, away) {
  const said = board.frames.filter(({ id }) => !ids || ids.includes(id)).map((frame) => `${frame.id} at ${frame.x},${frame.y}${away.has(frame.id) ? ', out of the way of the rows' : ''}`)
  const stay = board.frames.length - said.length
  return [...said, ...(stay ? [`${count(stay, 'other')} ${stay > 1 ? 'stand' : 'stands'} where ${stay > 1 ? 'they' : 'it'} did.`] : [])].join('\n')
}

// inRows says where the frames of some rows go, from where the first of them stands now, and where others go that stood in that
// room: {placed, away}, each a Map(id -> {x, y}). named are the titles of the sections that go round the rows.
function inRows(rows, others, named) {
  const all = rows.flat()
  const [left, top] = [Math.min(...all.map(({ x }) => x)), Math.min(...all.map(({ y }) => y))]
  const placed = new Map()
  let y = top
  for (const [i, row] of rows.entries()) {
    let x = left
    for (const { id, width } of row) {
      placed.set(id, { x, y })
      x += width + GAP
    }
    y += Math.max(...row.map(({ height }) => height)) + ROW + (named[i]?.trim() || named[i + 1]?.trim() ? ROOM : 0)
  }
  const there = (list) => list.map((frame) => ({ ...frame, ...placed.get(frame.id) }))
  const taken = [...there(all), ...rows.flatMap((row, i) => (named[i]?.trim() ? [{ page: all[0].page, ...roomAround(there(row)) }] : []))]
  const isOver = (a, b) => (a.page ?? null) === (b.page ?? null) && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
  const [stay, go] = [others.filter((one) => !taken.some((other) => isOver(one, other))), others.filter((one) => taken.some((other) => isOver(one, other)))]
  const away = new Map()
  // They go below the rows, together, and then on until nothing is there.
  const by = go.length ? y - Math.min(...go.map((one) => one.y)) : 0
  for (const one of go) {
    const next = { ...one, y: one.y + by }
    for (let hit; (hit = [...stay, ...taken].find((other) => isOver(next, other))); ) next.y = hit.y + hit.height + ROW
    taken.push(next)
    away.set(one.id, { x: next.x, y: next.y })
  }
  return { placed, away }
}

// under is the innermost element at a spot of a frame.
function under(view, { x, y }) {
  let found = null
  for (const node of walk(view.page.body)) {
    if (node.type !== 'element' || (node.svg && node.tag !== 'svg')) continue
    const box = view.box(node.key)
    if (box && x >= box.x && y >= box.y && x <= box.x + box.width && y <= box.y + box.height) found = node
  }
  return found
}

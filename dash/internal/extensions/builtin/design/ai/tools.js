// tools.js: what an AI can do with the project's boards. Each tool is in forge-extension.json under its name,
// with what it takes; here is what it does. A tool that changes something makes one step of it, in the AI's
// name, which the person sees at once and can take back.
import { inCss, inHtml, led } from '../doc/addresses.js'
import { alike } from '../doc/alike.js'
import { contentHeight } from '../doc/box.js'
import { looksOf, newBoard } from '../doc/begin.js'
import { boardsOf, FOLDER, slug } from '../doc/board.js'
import { pack, unpack } from '../doc/carry.js'
import { componentsOf, copiesOf, dropComponent, fits, markupOf, nameIn, renameComponent } from '../doc/components.js'
import { addFrame, copyFrame, copyOf, GAP, inOrder, lockIn, locksOf, moveTo, nameOf, outerOf, refOf, removeAll, ROW, setHeight, spotFor, unlockIn } from '../doc/edit.js'
import { addFonts, FONT, looseFonts } from '../doc/fonts.js'
import { guidesOf, setGuides } from '../doc/guides.js'
import { asksIcons, drawIcons, shortIcons } from '../doc/icons.js'
import { libraryOf } from '../doc/library.js'
import { linkSheet, SHEET, tokensFile } from '../doc/links.js'
import { makeComponent } from '../doc/making.js'
import { elements, inside, texts, walk } from '../doc/markup.js'
import { notesOf, pin, reply, update } from '../doc/notes.js'
import { replaceWords } from '../doc/replace.js'
import { addCss } from '../doc/style.js'
import { dropToken, nameColor, renameToken, setToken, tokensOf } from '../doc/tokens.js'
import { checkBoard, checkFrame, checkOther, hasDark } from '../view/check.js'
import { bytesIn } from '../view/files.js'
import { findIcons, icons } from '../~kit/lucide.js'
import { change, idleRules, leftOut, linkTokens, mindRules, partsOf, place, unknownTokens } from './change.js'
import { boardShot, frameShot, lightBlob } from './look.js'
import { boxOf, called, clip, count, dressOf, guidesSay, lineOf, outline, overview, problemsSay, quoted, tokensSay } from './words.js'

const MOST = 60_000 // characters of one answer
const NEW = 'frames/new.html' // a page that has no file yet stands with the others
const SIZES = { phone: [390, 844], tablet: [834, 1194], laptop: [1280, 800], desktop: [1440, 1024] }

const cut = (text, how) => (text.length > MOST ? `${text.slice(0, MOST)}\n… cut here, ${text.length - MOST} characters more. ${how}` : text)

// toolsOf gives the handlers, by the tools' names. desk is where the boards lie (desk.js), and picture makes a
// file a part of an answer (forge.picture).
export function toolsOf(desk, { picture }) {
  // tell answers a change: what is there now, and what the check says of it. done is what commit answered, and each
  // has what stands in another one told as well.
  async function tell(sheet, frame, keys, done, { more = [], each = false } = {}) {
    const view = await sheet.draw(frame)
    const nodes = each ? keys.map((key) => view.page.node(key)).filter(Boolean).sort((a, b) => a.start - b.start) : inOrder(view.page, keys)
    const lines = nodes.slice(0, 12).map((node) => lineOf(view, node, { board: sheet.board }))
    if (nodes.length > 12) lines.push(`… and ${nodes.length - 12} more`)
    const mine = checkFrame(sheet.board, frame, view).flatMap((one) => {
      const own = one.keys.filter((key) => nodes.some((node) => view.page.node(key) && inside(view.page.node(key), node)))
      return own.length ? [{ ...one, keys: own }] : []
    })
    if (mine.length) lines.push('The check says:', problemsSay(mine, new Map([[frame.id, view]]), { most: 12 }))
    return [...lines, sizeSay(sheet, view, frame, done), ...more].filter(Boolean).join('\n')
  }

  // sizeSay says that a frame grew with its page, or shows only a part of it.
  function sizeSay({ board }, view, { id }, done = null) {
    const frame = board.frame(id)
    if (!frame) return '' // a component's own page
    if (done?.grown.includes(id)) return `The frame is ${frame.height} px high now, to show all of its page.`
    const height = contentHeight(view)
    return height > frame.height ? `The page is ${height} px high and the frame shows ${frame.height} of it: set_frame with height "fit" shows it all.` : ''
  }

  // warnings say what of an AI's HTML and CSS came to nothing. text is all that it wrote, html what the page may not have
  // taken whole, and lost the icons there are none of.
  async function warnings(sheet, frame, { text, html = '', css = '', lost = [] }) {
    const names = unknownTokens(sheet.board, text)
    const left = leftOut(html)
    const idle = css ? idleRules(await sheet.draw(frame), css) : []
    const near = lost.length ? await icons() : null
    return [
      names.length ? `No token is called ${names.join(', ')}: set_tokens makes it.` : '',
      idle.length ? `Nothing on the page fits ${idle.slice(0, 8).join(', ')}${idle.length > 8 ? ` and ${idle.length - 8} more` : ''}: a slip, or for later?` : '',
      ...lost.map((name) => `No icon is called ${name}, so its place is empty. ${findIcons(near, name).length ? `Near it are ${findIcons(near, name).slice(0, 5).join(', ')}` : 'The tool icons finds one'}: change takes attributes {"data-icon": "<name>"}.`),
      left.length ? `Left out: ${left.join(' and ')}. A frame runs nothing and links only the board's own files.` : '',
    ]
  }

  // brought is what an AI wrote for a page, with the project's pictures and typefaces that it names copied into the board.
  async function brought(sheet, file, parts) {
    const { said, says } = await sheet.bring(file, (lead) => ({ html: inHtml(parts.html, lead), css: inCss(parts.css, lead) }))
    return { parts: { ...parts, ...said }, says }
  }

  // drawn is HTML with the icons that it only names.
  const drawn = async (html = '') => (asksIcons(html) ? drawIcons(html, await icons()) : { html, lost: [] })
  // sourceOf is an element's HTML for an AI, without the lines of icons that have a name.
  const sourceOf = async (html) => (asksIcons(html) ? shortIcons(html, await icons()) : html)

  return {
    async boards(_input, call) {
      const all = await boardsOf(call)
      if (!all.length) return 'This project has no design board yet: new_board makes one.'
      const last = (await desk.picked(call))?.board
      return all.map((one) => `- ${one.name} ${quoted(one.title)}: ${one.broken ? `it does not read (${one.broken})` : count(one.frames, 'frame')}${one.name === last ? ', the one the user has open' : ''}${one.about ? `. ${clip(one.about.replace(/\s+/g, ' '), 160)}` : ''}`).join('\n')
    },

    async new_board({ title, about, tokens_from: from }, call) {
      const looks = from ? await desk.on(call, from, ({ board }) => looksOf(board, bytesIn(board))) : {}
      const name = await newBoard(call, { title, about, ...looks, frame: null })
      return desk.on(call, name, (sheet) => `The board ${name} is made, with no frame yet. Set its tokens to the look you want, then add_frame.\n\n${overview(sheet.board)}`)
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
        const head = element ? '' : `${[`${one.id} ${quoted(one.title ?? one.id)}: ${one.width}×${one.height}`, one.file, guidesSay(one)].filter(Boolean).join(', ')}\n`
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
          if (!item.element) {
            lines.push(`the frame ${frame.id} ${quoted(frame.title ?? frame.id)}, ${frame.width}×${frame.height}`)
            continue
          }
          const view = await sheet.draw(frame)
          const [key] = view.find(item.element)
          if (key) lines.push(`in ${frame.id}: ${lineOf(view, view.page.node(key), { board: sheet.board })}`, await sourceOf(outerOf(view.page, view.page.node(key))))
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
        const where = files.map(({ file, n: times }) => `${nameIn(file) ? `component:${nameIn(file)}` : sheet.board.frames.filter((one) => one.file === file).map(({ id }) => id).join(' and ') || file} ${times}`)
        return `${count(n, 'place')} ${n === 1 ? 'says' : 'say'} ${quoted(instead)} now: ${where.join(', ')}.${kept} Longer words may stick out: check tells.`
      })
    },

    add_frame({ board, title, html = '', css, size = 'laptop', width, height, below, beside, note, start }, call) {
      return desk.on(call, board, async (sheet) => {
        const { html: whole, lost } = await drawn(html)
        const { parts, says } = await brought(sheet, NEW, partsOf(whole, css))
        mindRules(parts.css)
        const [wide, high] = SIZES[size]
        const draft = sheet.board.draft()
        const box = { width: width ?? wide, height: height ?? high }
        const next = below ?? beside ? sheet.frame(below ?? beside, { placed: true }) : null
        const id = addFrame(draft, { title, ...box, x: 0, y: 0, note, html: parts.whole ? parts.html : undefined })
        const file = draft.data.frames.find((f) => f.id === id).file
        if (!parts.whole && parts.html) place(draft, file, null, 'inside', parts.html)
        if (parts.css) addCss(draft, file, parts.css)
        linkTokens(draft, file)
        // Without a height it is as high as what it holds, and as its size at least.
        if (height === undefined) box.height = Math.max(box.height, await sheet.heightIn(draft, id))
        draft.set(id, { ...spotFor(sheet.board.draft(), box, next, { under: !!below }), height: box.height })
        if (start || sheet.board.frames.length === 0) draft.set(null, { start: id })
        await sheet.commit(draft, `New frame ${title}`, [{ frame: { id, file } }])
        const made = sheet.frame(id)
        const view = await sheet.draw(made)
        const found = checkFrame(sheet.board, made, view)
        return [`The frame ${id} is on the board, ${made.width}×${made.height} at ${made.x},${made.y}: ${made.file}`, outline(view, view.page.body, { board: sheet.board, depth: 3, most: 40 }), found.length ? `The check says:\n${problemsSay(found, new Map([[id, view]]), { most: 12 })}` : '', ...(await warnings(sheet, made, { text: `${html} ${css ?? ''}`, html: parts.whole ? '' : html, css: parts.css, lost })), ...says].filter(Boolean).join('\n')
      })
    },

    write({ board, frame, element, where = 'inside', html, component, css, title }, call) {
      return desk.on(call, board, async (sheet) => {
        if ((html === undefined) === (component === undefined)) throw new Error('Give html, or component: one of the two.')
        const one = sheet.frame(frame)
        const { board: now } = sheet
        const draft = now.draft()
        if (component !== undefined) {
          const made = componentsOf(now).find((c) => c.name === component)
          if (!made) throw new Error(`There is no component ${component}. ${componentsOf(now).length ? `The components are ${componentsOf(now).map((c) => c.name).join(', ')}.` : 'make_component makes one.'}`)
          if (!fits(now, component, one.file)) throw new Error('A component cannot stand in itself.')
          html = markupOf(made)
        }
        const { html: whole, lost } = await drawn(html)
        const { parts, says } = await brought(sheet, one.file, partsOf(whole, css))
        mindRules(parts.css)
        const words = title ?? (component ? `Add ${component}` : `${where === 'replace' ? 'Write' : 'Add to'} ${one.title || one.id}`)
        let keys
        if (parts.whole) {
          if (where !== 'replace' || element) throw new Error('A whole page takes the place of the frame\'s: where "replace", and no element.')
          const page = now.page(one.file)
          if (page) sheet.mind(page, [page.body.key], { whole: true })
          draft.write(one.file, parts.html)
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
        if (component !== undefined) linkSheet(draft, one.file, SHEET)
        linkTokens(draft, one.file)
        const done = await sheet.commit(draft, words, [{ frame: one, keys }])
        if (!done) return 'Nothing changed: the frame said this already.'
        return tell(sheet, one, keys, done, { more: [...says, ...(await warnings(sheet, one, { text: `${parts.html} ${parts.css}`, html: parts.whole ? '' : html, css: parts.css, lost }))] })
      })
    },

    change({ board, frame, changes = [], css, title }, call) {
      return desk.on(call, board, async (sheet) => {
        if (!changes.length && !css) throw new Error('Say what to change: changes, or css.')
        mindRules(css)
        const library = changes.some((item) => item.attributes?.['data-icon']) ? await icons() : null
        const one = sheet.frame(frame)
        const { said, says } = await sheet.bring(one.file, (lead) => ({ changes: changes.map((item) => led(item, lead)), css: css && inCss(css, lead) }))
        const view = await sheet.draw(one)
        const draft = sheet.board.draft()
        const touched = []
        for (const item of said.changes) {
          if (item.leads_to) sheet.frame(item.leads_to)
          const keys = sheet.keys(view, one, item.element)
          sheet.mind(view.page, keys, { whole: item.text !== undefined })
          change(draft, view, one, keys, item.leads_to ? { ...item, leads_to: sheet.frame(item.leads_to).id } : item, sheet.board, library)
          touched.push(...keys)
        }
        if (css) addCss(draft, one.file, said.css)
        linkTokens(draft, one.file)
        const keys = [...new Set(touched)]
        const words = title ?? (keys.length ? `Change ${called(view.page, keys)}` : `Style ${one.title || one.id}`)
        const done = await sheet.commit(draft, words, [{ frame: one, keys }])
        if (!done) return 'Nothing changed: it was so already.'
        return (await tell(sheet, one, keys, done, { each: true, more: [...says, ...(await warnings(sheet, one, { text: JSON.stringify(changes) + (css ?? ''), css }))] })) || 'Done.'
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
          moveTo(draft, from.file, keys, parent.key, index)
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
        const [wide, high] = size ? SIZES[size] : [one.width, one.height]
        const box = { width: width ?? wide, height: height ?? high }
        const id = copyFrame(draft, one.id, { same, title: title ?? `${one.title || one.id}${size ? `, ${size}` : ' copy'}`, ...box, x: 0, y: 0 })
        if (!same) unlockIn(draft, draft.data.frames.find((f) => f.id === id).file, null)
        if (height === undefined) box.height = Math.max(box.height, await sheet.heightIn(draft, id))
        draft.set(id, { ...spotFor(sheet.board.draft(), box, one), height: box.height })
        await sheet.commit(draft, `Copy ${one.title || one.id}`, [{ frame: { id } }])
        const made = sheet.frame(id)
        // At another size other things stick out, are cut off or too small.
        const view = await sheet.draw(made)
        const found = made.width === one.width ? [] : checkFrame(sheet.board, made, view)
        return [`The frame ${id} is on the board, ${made.width}×${made.height} at ${made.x},${made.y}, ${same ? `the same page as ${one.id}: a change of one is a change of both` : made.file}.`, found.length ? `The check says of it at this size:\n${problemsSay(found, new Map([[id, view]]), { most: 12 })}` : ''].filter(Boolean).join('\n')
      })
    },

    remove({ board, frame, elements: selectors }, call) {
      return desk.on(call, board, async (sheet) => {
        const draft = sheet.board.draft()
        const own = selectors?.length ? null : sheet.component(frame)
        if (own) {
          const n = copiesOf(sheet.board, own).length
          dropComponent(draft, own)
          await sheet.commit(draft, `Delete the component ${own}`, [], true)
          return `The component ${own} is gone.${n ? ` Its ${count(n, 'copy', 'copies')} ${n > 1 ? 'stay' : 'stays'} on the frames as ${n > 1 ? 'they look' : 'it looks'}, and ${n > 1 ? 'follow' : 'follows'} nothing any more.` : ''} undo brings it back.`
        }
        const one = sheet.frame(frame, { placed: !selectors?.length })
        if (!selectors?.length) {
          // Another frame that shows the same page keeps it.
          const page = sheet.board.frames.some((other) => other !== one && other.file === one.file) ? null : sheet.board.page(one.file)
          if (page) sheet.mind(page, [page.body.key], { whole: true })
          draft.dropFrame(one.id)
          await sheet.commit(draft, `Delete ${one.title || one.id}`)
          return `The frame ${one.id} is gone. undo brings it back.`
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

    set_frame({ board, frame, title, note, x, y, width, height, guides, start }, call) {
      return desk.on(call, board, async (sheet) => {
        const draft = sheet.board.draft()
        const own = frame === undefined ? null : sheet.component(frame)
        const placed = [x, y, width, height, guides, start].some((one) => one !== undefined)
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
        draft.set(one.id, Object.fromEntries(Object.entries({ title, x, y, width }).filter(([, to]) => to !== undefined)))
        if (note !== undefined) draft.set(one.id, { note: note.trim() || undefined })
        if (height !== undefined) setHeight(draft, one.id, height === 'fit' ? await sheet.heightIn(draft, one.id) : height)
        if (guides) setGuides(draft, one.id, { ...guidesOf(one), ...guides })
        if (start) draft.set(null, { start: one.id })
        await sheet.commit(draft, `Set ${one.title || one.id}`)
        const now = sheet.frame(one.id)
        return `${[`${now.id} ${quoted(now.title ?? now.id)}: ${now.width}×${now.height} at ${now.x},${now.y}`, guidesSay(now), sheet.board.start === now ? 'where the prototype starts' : ''].filter(Boolean).join(', ')}.`
      })
    },

    arrange({ board, rows }, call) {
      return desk.on(call, board, async (sheet) => {
        const named = rows.map((row) => row.map((id) => sheet.frame(id, { placed: true })))
        const ids = named.flat().map((frame) => frame.id)
        if (new Set(ids).size < ids.length) throw new Error('A frame is in the rows twice.')
        const rest = sheet.board.frames.filter((frame) => !ids.includes(frame.id))
        const draft = sheet.board.draft()
        let y = 0
        for (const row of [...named, rest].filter((one) => one.length)) {
          let x = 0
          for (const frame of row) {
            draft.set(frame.id, { x, y })
            x += frame.width + GAP
          }
          y += Math.max(...row.map((frame) => frame.height)) + ROW
        }
        draft.order([...ids, ...rest.map((frame) => frame.id)])
        await sheet.commit(draft, 'Arrange the frames', [], true)
        return sheet.board.frames.map((frame) => `${frame.id} at ${frame.x},${frame.y}`).join('\n')
      })
    },

    tokens: ({ board }, call) => desk.on(call, board, (sheet) => tokensSay(sheet.board)),

    set_tokens({ board, set = {}, rename = {}, remove = [], name_colors: colors = {}, fonts: asked = [], title }, call) {
      return desk.on(call, board, async (sheet) => {
        const draft = sheet.board.draft()
        const { list } = tokensOf(sheet.board)
        const name = (word) => (word.startsWith('--') ? word : `--${word}`)
        const has = (word) => list.some((token) => token.name === name(word))
        for (const word of [...Object.keys(rename), ...remove]) if (!has(word)) throw new Error(`There is no token ${name(word)}.`)
        const n = [set, rename, colors].reduce((sum, one) => sum + Object.keys(one).length, 0) + remove.length
        if (!n && !asked.length) throw new Error('Say what to do: set, rename, remove, name_colors or fonts.')
        const here = (file) => sheet.board.assets.some((asset) => asset.path === file)
        // One of the project is copied into the board first.
        const { paths, says } = await sheet.take(asked.filter((file) => FONT.test(file) && !here(file)))
        const fonts = asked.map((file) => paths.get(file) ?? file)
        const lost = fonts.find((file) => !FONT.test(file) || !here(file))
        if (lost) throw new Error(says.length ? says.join(' ') : `There is no font file ${lost}, neither in ${FOLDER}/${sheet.board.name} nor elsewhere in the project: a woff2, woff, ttf or otf file has to be there first.`)
        // One that a stylesheet speaks of already stays as it is said there.
        const loose = looseFonts(sheet.board).flatMap(({ faces }) => faces.map((face) => face.path)).filter((file) => fonts.includes(file))
        if (!n && !loose.length) return 'Nothing changed: every page can use these already.'
        const path = tokensFile(draft)
        const families = addFonts(draft, loose)
        for (const [color, to] of Object.entries(colors)) nameColor(draft, color, name(to))
        for (const [word, to] of Object.entries(set)) {
          const { value, dark } = typeof to === 'object' && to ? to : { value: to }
          if (value !== undefined) setToken(draft, path, name(word), String(value))
          if (dark !== undefined) setToken(draft, path, name(word), String(dark), 'dark')
        }
        for (const [from, to] of Object.entries(rename)) renameToken(draft, path, name(from), name(to))
        for (const word of remove) dropToken(draft, path, name(word))
        const what = [n && `set ${count(n, 'token')}`, families.length && `add the font${families.length > 1 ? 's' : ''} ${families.join(', ')}`].filter(Boolean).join(' and ')
        if (!(await sheet.commit(draft, title ?? what.replace(/^./, (first) => first.toUpperCase()), []))) return 'Nothing changed: the tokens said this already.'
        return tokensSay(sheet.board, [...Object.keys(set).map(name), ...Object.values(rename).map(name), ...Object.values(colors).map(name)])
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
          `Put more with write, component "${made}". To change it, change the frame "component:${made}": every copy follows, and keeps its own words, icons, pictures and links.`,
          !all && like.length ? `${like.length} more on the page ${like.length > 1 ? 'are' : 'is'} built like it. To have ${like.length > 1 ? 'them' : 'it'} follow too: undo, and make it again with alike true.` : '',
        ].filter(Boolean).join('\n')
      })
    },

    async icons({ find, each = 5 }) {
      const all = await icons()
      return find.map((words) => `${words}: ${findIcons(all, words).slice(0, each).join(', ') || 'no icon is called that'}`).join('\n')
    },

    look({ board, frame, element, scheme = 'light', state, scale }, call) {
      return desk.on(call, board, async (sheet) => {
        const { frames } = sheet.board
        if (!frame) {
          if (!frames.length) return 'The board has no frames yet: add_frame makes one.'
          const canvas = await boardShot(frames, (one) => sheet.draw(one, { scheme }), { dark: scheme === 'dark' })
          return { content: [`The board ${sheet.board.name}, ${count(frames.length, 'frame')}, ${scheme}.`, await picture(await lightBlob(canvas))] }
        }
        const one = sheet.frame(frame)
        const view = await sheet.draw(one, { scheme })
        const key = element ? sheet.key(view, one, element) : null
        if (state && !key) throw new Error('A state is of an element: say which.')
        if (state) view.pretend(key, state)
        try {
          const canvas = await frameShot(view, { key, scale })
          const what = key ? `${element} in ${one.id}, ${boxOf(view, key)}` : `${one.id}, ${one.width}×${one.height}`
          const more = key ? '' : ` ${sizeSay(sheet, view, one)}`
          return { content: [`${what}, ${scheme}${state ? `, ${state}` : ''}. The picture is ${canvas.width}×${canvas.height}.${more}`.trim(), await picture(await lightBlob(canvas))] }
        } finally {
          if (state) view.pretend(key, null)
        }
      })
    },

    check({ board, frame }, call) {
      return desk.on(call, board, async (sheet) => {
        const found = frame ? [] : checkBoard(sheet.board)
        const dark = hasDark(sheet.board)
        const views = new Map()
        const seen = new Set()
        for (const one of frame ? [sheet.frame(frame)] : sheet.board.frames) {
          // Two frames of one page and size say the same.
          const same = `${one.file} ${one.width} ${one.height}`
          if (seen.has(same)) continue
          seen.add(same)
          if (sheet.board.page(one.file)) views.set(one.id, await sheet.draw(one))
          found.push(...checkFrame(sheet.board, one, views.get(one.id) ?? { page: null }))
          if (dark && views.has(one.id)) found.push(...checkOther(sheet.board, one, await sheet.draw(one, { scheme: 'dark' })))
        }
        return found.length ? `${count(found.length, 'thing')} to see to:\n${problemsSay(found, views)}` : `Nothing to see to: the contrast${dark ? ', in the dark as well' : ''}, the sizes, fields, links and pictures are right.`
      })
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
          lines.push(`- ${note.id}, on ${note.frame} at ${Math.round(note.x)},${Math.round(note.y)}${node ? `, over ${refOf(view.page, node)}` : ''}${note.done ? ', done' : ''}: ${note.text}`)
          if (note.answer) lines.push(`  You: ${note.answer}`)
          for (const one of note.replies ?? []) lines.push(`  ${one.by === 'person' ? 'The user' : 'You'}: ${one.text}`)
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
        const context = { board: sheet.board.name, ...(one && { frame: one.id }), ...(element && { element }) }
        if (element) sheet.keys(await sheet.draw(one), one, element)
        await call.ui.open({ panel: 'design', context })
        return 'The user has a key in the app that opens it there.'
      })
    },
  }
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

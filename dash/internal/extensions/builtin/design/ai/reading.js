// reading.js: what an AI reads of the project's boards, in one tool: a frame or what is in it, the board as a whole, its tokens,
// its components and what would make more of them, its flow, its notes, what the person has picked, and which boards there are;
// and a search for words, elements and icons.
import { findIcons, icons } from '../~kit/lucide.js'
import { boardsOf } from '../doc/board.js'
import { nameIn } from '../doc/components.js'
import { contractOf, isTold } from '../doc/contract.js'
import { nameOf, outerOf, inOrder, refOf } from '../doc/edit.js'
import { asked, isPlain } from '../doc/guise.js'
import { componentsOf, copiesOf, markIn } from '../doc/home.js'
import { asksIcons } from '../doc/icons.js'
import { libraryOf } from '../doc/library.js'
import { elements, texts, walk } from '../doc/markup.js'
import { notesOf } from '../doc/notes.js'
import { propertiesOf } from '../doc/properties.js'
import { ofPart } from '../doc/style.js'
import { suggestions } from '../doc/suggest.js'
import { tellComponent } from '../doc/telling.js'
import { writtenAs } from '../doc/written.js'
import { partIn } from './change.js'
import { flowSay } from './flow.js'
import { movedIn, projectSay } from './own.js'
import { givesSay } from './tokening.js'
import { cut, said, sourceOf } from './told.js'
import { guiseSay, variantsSay } from './variants.js'
import { pageSay } from './widths.js'
import { clip, count, dressOf, guidesSay, lineOf, outline, overview, quoted, tokensSay } from './words.js'

export function reading(desk) {
  async function boards(call) {
    const all = await boardsOf(call)
    if (!all.length) return 'This project has no design board yet: board with do "new" makes one.'
    const last = (await desk.picked(call))?.board
    return all.map((one) => `- ${one.name} ${quoted(one.title)}: ${one.broken ? `it does not read (${one.broken})` : one.system ? `the project's design system, with ${count(one.components, 'component')}` : `${count(one.frames, 'frame')}${one.uses ? ', uses the design system' : ''}`}${one.name === last ? ', the one the user has open' : ''}${one.about ? `. ${clip(one.about.replace(/\s+/g, ' '), 160)}` : ''}`).join('\n')
  }

  async function picked(call) {
    const there = await desk.picked(call)
    if (!there) return 'The user has no board open.'
    if (!there.items.length) return `The user has the board ${there.board} open, and nothing picked on it.`
    return desk.on(call, there.board, async (sheet) => {
      const lines = [`Picked on the board ${there.board}:`]
      for (const item of there.items) {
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
  }

  // components tells each in a line or two: what it is for, and what a copy of it can say, as write and change take it.
  function components({ board }) {
    const all = componentsOf(board)
    if (!all.length) return 'No components yet: component with do "make" makes one, and read with of "suggestions" says of what.'
    return all.map(({ name, system }) => {
      const { about, status, instead } = contractOf(board, name)
      const variants = variantsSay(board, name)
      const sets = propertiesOf(board, name).filter((one) => !one.isGone && !one.isVariant)
      return said(
        `- ${name} (${[system && !board.isSystem ? 'design system' : '', count(copiesOf(board, name).length, 'copy', 'copies'), status ?? ''].filter(Boolean).join('; ')})${about ? `: ${clip(about.replace(/\s+/g, ' '), 200)}` : ''}${status === 'outdated' && instead ? ` Use ${instead} instead.` : ''}`,
        variants ? `  variants: ${variants}` : '',
        sets.length ? `  a copy says: ${sets.map(({ label, kind }) => (kind === 'text' ? label : `${label} (${kind})`)).join(', ')}` : '',
      )
    }).join('\n')
  }

  function suggested({ board }) {
    const list = suggestions(board)
    if (!list.length) return 'Nothing is drawn often enough by hand to make a good component of.'
    const lines = list.map(({ name, count: n, frames, items: [{ file, key }], differs }) => {
      const page = board.page(file)
      return `- ${name}: ${n} built alike, on ${frames.slice(0, 5).join(', ')}${frames.length > 5 ? ` and ${frames.length - 5} more` : ''}, such as ${refOf(page, page.node(key))}${differs.length ? `. They differ in ${differs.map(({ kind, n: many, values }) => (values ? `${kind} ${values.map(({ classes }) => `.${[classes].flat().join('.')}`).join(' or ')}` : `${many} ${kind}`)).join(', ')}` : ''}`
    })
    return said(lines, 'component with do "take" and the name makes one of all of them, each a copy with its own words; with names, of several at once.')
  }

  async function notes(sheet, all) {
    const mine = notesOf(sheet.board).filter((note) => all || !note.done)
    if (!mine.length) return all ? 'No notes on this board.' : 'No open notes on this board.'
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
  }

  const WHOLE = {
    tokens: (sheet, { form, was }) => (form ? cut(givesSay(sheet, form, was), '') : tokensSay(sheet.board)),
    components,
    suggestions: suggested,
    flow: ({ board }) => flowSay(board),
    notes: (sheet, { all }) => notes(sheet, all),
  }

  async function frameSay(sheet, { frame, element, as = 'outline', depth }) {
    const one = sheet.frame(frame)
    const view = await sheet.draw(one)
    const { page } = view
    const { selector, part } = partIn(element ?? '')
    const nodes = inOrder(page, element ? sheet.keys(view, one, selector) : [page.body.key])
    if (as === 'html') return cut(await sourceOf(element ? nodes.map((node) => outerOf(page, node)).join('\n') : page.text), 'Read one element, by element.')
    if (as === 'react' || as === 'vue') return cut(writtenAs(view, element ? nodes.map((node) => node.key) : null, as).text, 'Read one element, by element.')
    if (as === 'styles') return cut(nodes.slice(0, 6).map((node) => dressOf(part ? ofPart(view, [node.key], part) : view, node, { board: sheet.board })).join('\n\n'), 'Read fewer elements.')
    const own = nameIn(one.file)
    const variants = own && variantsSay(sheet.board, own)
    const told = own && isTold(sheet.board, own) ? `${tellComponent(sheet.board, own, { icons: asksIcons(page.text) ? await icons() : null })}\n\n` : ''
    const head = element ? '' : `${told}${[`${one.id} ${quoted(one.title ?? one.id)}: ${one.width}×${one.height}`, one.file, guidesSay(one), pageSay(sheet.board, one)].filter(Boolean).join(', ')}\n${variants ? `Its variants: ${variants}. read as styles gives their rules, and look shows them side by side.\n` : ''}`
    return cut(head + nodes.map((node) => outline(view, node, { board: sheet.board, depth })).join('\n'), 'Read one element, by element.')
  }

  return {
    async read(input, call) {
      const { board, frame, element, of } = input
      if (of === 'boards') return boards(call)
      if (of === 'picked') return picked(call)
      if (of === 'project') return projectSay(call)
      // Where there is no board yet, that is what there is to read.
      if (!board && !frame && !(await boardsOf(call)).length) return boards(call)
      return desk.on(call, board, async (sheet) => {
        if (element && !frame) throw new Error('Say which frame the element is in.')
        if (frame) return frameSay(sheet, input)
        if (WHOLE[of]) return WHOLE[of](sheet, input)
        const open = (await desk.picked(call))?.board === sheet.board.name
        return said(overview(sheet.board, { open, library: await libraryOf(call) }), await movedIn(call, sheet.board))
      })
    },

    async find({ board, words, selector, frame, icons: wanted, each = 5 }, call) {
      const drawings = wanted?.length ? await icons() : null
      const named = drawings ? wanted.map((one) => `${one}: ${findIcons(drawings, one).slice(0, each).join(', ') || 'no icon is called that'}`).join('\n') : ''
      if (!words && !selector) {
        if (named) return named
        throw new Error('Say what to find: words, a selector, or icons.')
      }
      return desk.on(call, board, async (sheet) => {
        const lines = []
        const wantedWords = words?.toLowerCase()
        for (const one of frame ? [sheet.frame(frame)] : sheet.board.frames) {
          if (!sheet.board.page(one.file)) continue
          const view = await sheet.draw(one)
          const { page } = view
          let nodes = [...walk(page.body)].filter((n) => n.type === 'element' && !n.svg)
          if (selector) {
            const found = new Set(view.find(selector))
            nodes = nodes.filter((n) => found.has(n.key))
          }
          if (wantedWords) {
            const says = (node) => [nameOf(page, node), texts(page.text, node), ...node.attrs.map((a) => a.value)].some((text) => text.toLowerCase().includes(wantedWords))
            // The innermost that says it is the one meant.
            nodes = nodes.filter((n) => says(n) && !elements(n).some((kid) => !kid.svg && says(kid)))
          }
          lines.push(...nodes.map((node) => `${one.id}: ${lineOf(view, node, { board: sheet.board })}`))
        }
        if (!lines.length) return said(`Nothing on ${sheet.board.name} ${selector ? `fits ${selector}` : `says ${quoted(words)}`}.`, named)
        return said(lines.slice(0, 60), lines.length > 60 ? `… and ${lines.length - 60} more.` : '', named)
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

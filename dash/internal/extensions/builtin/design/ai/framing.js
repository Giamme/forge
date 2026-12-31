// framing.js: the frames on the canvas, for an AI: what one is called, its size, what it stands for and where, and all of them in rows
// and sections.
import { copiesOf, renameComponent } from '../doc/components.js'
import { GAP, ROW, setHeight } from '../doc/edit.js'
import { gridFor, gridOf, setGrid } from '../doc/grid.js'
import { guidesOf, setGuides } from '../doc/guides.js'
import { calledGuise, each, guiseOf } from '../doc/guise.js'
import { addSection, dropSection, framesIn, on, pageOf, ROOM, roomAround, sectionsOf, setSection, toPage } from '../doc/leaves.js'
import { setMode } from '../doc/modes.js'
import { setSource, sourceOf } from '../doc/source.js'
import { canRename, renameVariant } from '../doc/variants.js'
import { pageCalled, pageSaid } from './areas.js'
import { said, variantIn } from './told.js'
import { guiseSay } from './variants.js'
import { count, guidesSay, quoted } from './words.js'

export function framing(desk) {
  return {
    set_frame({ board, frame, frames, title, note, x, y, width, height, guides, grid, start, modes, variant, source, page }, call) {
      return desk.on(call, board, async (sheet) => {
        const draft = sheet.board.draft()
        const names = frames ?? [frame]
        const own = names.length === 1 && names[0] !== undefined ? sheet.component(names[0]) : null
        if (variant !== undefined) {
          const { guise, worn } = variantIn(sheet, own, variant)
          if (title === undefined) throw new Error('Say in title what the variant is to be called.')
          if (!canRename(guise)) throw new Error(`${guiseSay(guise)} has no name of its own to change${each(guise).length > 1 ? ': name one of them' : ''}.`)
          const to = guiseOf(renameVariant(draft, own, each(guise)[0], title))
          await sheet.commit(draft, `Rename the variant ${calledGuise(guise)} to ${calledGuise(to)}`, [], true)
          return `The variant ${guiseSay(guise)} of ${own} is ${guiseSay(to)} now${worn ? `, in its ${count(worn, 'copy', 'copies')} too` : ''}.`
        }
        const isPlaced = [x, y, width, height, guides, grid, start, modes, source, page].some((one) => one !== undefined)
        if (names[0] === undefined) throw new Error('Say which frame. What the board itself is called is set by board, with do "set".')
        if (own && title !== undefined && !isPlaced && note === undefined) {
          const to = renameComponent(draft, own, title)
          await sheet.commit(draft, `Rename ${own} to ${to}`, [], true)
          return `The component ${own} is called ${to} now, in its ${count(copiesOf(sheet.board, to).length, 'copy', 'copies')} too.`
        }
        if (names.length > 1 && [title, x, y].some((one) => one !== undefined)) throw new Error('A title and a place are of one frame. Several can take note, width, height, guides, grid and modes.')
        const ids = []
        if (page !== undefined) toPage(draft, pageCalled(draft, page), { frames: names.map((name) => sheet.placed(draft, name).id) })
        for (const name of names) {
          const one = sheet.placed(draft, name)
          ids.push(one.id)
          draft.set(one.id, Object.fromEntries(Object.entries({ title, x, y, width }).filter(([, to]) => to !== undefined)))
          if (note !== undefined) draft.set(one.id, { note: note.trim() || undefined })
          if (height !== undefined) setHeight(draft, one.id, height === 'fit' ? await sheet.heightIn(draft, one.id) : height)
          if (guides) setGuides(draft, one.id, { ...guidesOf(one), ...guides })
          if (grid) setGrid(draft, one.id, grid.columns === 0 ? null : { ...(gridOf(one) ?? gridFor({ width: width ?? one.width })), ...grid })
          if (start) draft.set(null, { start: one.id })
          if (source) setSource(draft, one.id, source)
          for (const [group, to] of Object.entries(modes ?? {})) setMode(draft, [one.id], group, to || null)
        }
        const [first] = ids
        await sheet.commit(draft, ids.length > 1 ? `Set ${count(ids.length, 'frame')}` : `Set ${draft.data.frames.find(({ id }) => id === first).title || first}`, ids.map((id) => ({ frame: { id } })))
        return ids.map((id) => {
          const now = sheet.frame(id)
          return `${[`${now.id} ${quoted(now.title ?? now.id)}: ${now.width}×${now.height} at ${now.x},${now.y}`, page === undefined ? '' : `on the page ${quoted(pageSaid(sheet.board, now))}`, guidesSay(now), sheet.board.start === now ? 'where the prototype starts' : '', now.modes ? `shown in ${Object.entries(now.modes).map(([group, to]) => `${group} ${to}`).join(', ')}` : '', source ? `made by ${sourceOf(sheet.board, id)?.files.join(', ') || 'no file that is known'}` : ''].filter(Boolean).join(', ')}.`
        }).join('\n')
      })
    },

    arrange({ board, rows, rest: last = false, sections }, call) {
      return desk.on(call, board, async (sheet) => {
        const list = rows.map((row) => row.map((id) => sheet.frame(id, { placed: true }))).filter((row) => row.length)
        const { frames } = sheet.board
        const ids = list.flat().map((frame) => frame.id)
        if (!ids.length) throw new Error('Say in rows which frames stand in each.')
        if (new Set(ids).size < ids.length) throw new Error('A frame is in the rows twice.')
        const page = pageOf(sheet.board, list.flat()[0])
        const other = list.flat().find((frame) => pageOf(sheet.board, frame) !== page)
        if (other) throw new Error(`${other.id} is on another page of the board than ${ids[0]}: arrange one page at a time, or move it with set_frame.`)
        const others = on(sheet.board, frames, page).filter((frame) => !ids.includes(frame.id))
        const draft = sheet.board.draft()
        // Those there are go with their frames, or make room for the ones that are asked for.
        const had = on(sheet.board, sectionsOf(sheet.board), page).map((one) => ({ id: one.id, frames: framesIn(sheet.board, one).map(({ id }) => id) }))
        const { placed, away } = inRows(last && others.length ? [...list, others] : list, last ? [] : others, sections ?? [])
        for (const [id, spot] of [...placed, ...away]) draft.set(id, spot)
        const now = (names) => draft.data.frames.filter(({ id }) => names.includes(id))
        for (const one of had.filter((area) => area.frames.some((id) => placed.has(id) || away.has(id)))) {
          const left = sections ? one.frames.filter((id) => !ids.includes(id)) : one.frames
          if (left.length) setSection(draft, one.id, roomAround(now(left)))
          else dropSection(draft, one.id)
        }
        for (const [i, name] of (sections ?? []).entries()) if (name.trim() && list[i]?.length) addSection(draft, { title: name, page, ...roomAround(now(list[i].map(({ id }) => id))) })
        // Those that were not named keep their turn, and the others take the places among them in the order of the rows.
        const order = last ? [...ids, ...others.map(({ id }) => id)] : [...ids]
        const theirs = [...order]
        draft.order(frames.map(({ id }) => (theirs.includes(id) ? order.shift() : id)))
        if (!(await sheet.commit(draft, 'Arrange the frames', [], true))) return 'Nothing changed: they stand so already.'
        const areas = on(sheet.board, sectionsOf(sheet.board), page).map((one) => `The section ${quoted(one.title)} is round ${framesIn(sheet.board, one).map(({ id }) => id).join(', ') || 'nothing'}.`)
        return said(placesSay(sheet.board, placed.size === frames.length ? null : [...placed.keys(), ...away.keys()], away), areas)
      })
    },
  }
}


// placesSay says where some frames of a board stand now, all of them without ids, and that the others were left alone.
export function placesSay(board, ids, away, { rest = true } = {}) {
  const lines = board.frames.filter(({ id }) => !ids || ids.includes(id)).map((frame) => `${frame.id} at ${frame.x},${frame.y}${away.has(frame.id) ? ', out of the way of the rows' : ''}`)
  const stay = board.frames.length - lines.length
  return [...lines, ...(rest && stay ? [`${count(stay, 'other')} ${stay > 1 ? 'stand' : 'stands'} where ${stay > 1 ? 'they' : 'it'} did.`] : [])].join('\n')
}

// inRows says where the frames of some rows go, from where the first of them stands now, and where others go that stood in that
// room: {placed, away}, each a Map(id -> {x, y}). named are the titles of the sections that go round the rows.
function inRows(rows, others, named = []) {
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

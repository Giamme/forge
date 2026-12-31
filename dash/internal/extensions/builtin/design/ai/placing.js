// placing.js: where things stand: elements moved, laid out, grouped and lined up as a person does it by hand, copies of elements
// and frames, also from another board, and what is taken away. How the frames stand on the canvas is framing.js.
import { filesOf, packPage, sent, unpackPage } from '../doc/abroad.js'
import { isFree } from '../doc/box.js'
import { pack, unpack } from '../doc/carry.js'
import { copiesOf, dropComponent, nameIn } from '../doc/components.js'
import { duplicateComponent } from '../doc/apart.js'
import { addFrame, copyFrame, copyOf, isUsed, relink, removeAll, ROW, spotFor, unlockIn } from '../doc/edit.js'
import { isHome } from '../doc/framing.js'
import { calledGuise } from '../doc/guise.js'
import { moveIn } from '../doc/looks.js'
import { elements, inside } from '../doc/markup.js'
import { drop as dropNote, notesOf } from '../doc/notes.js'
import { sheetOf, wantedSize } from '../doc/sizes.js'
import { dropVariant } from '../doc/variants.js'
import { checkFrame } from '../view/check.js'
import { copyFiles } from '../view/files.js'
import { placesSay } from './framing.js'
import { foundSay, said, tell, variantIn } from './told.js'
import { guiseSay } from './variants.js'
import { pageSay, waysSay } from './widths.js'
import { called, count } from './words.js'

// WAYS are what a hand does with things on the canvas, by the names that an AI calls it, each with the command it is
// (view/commands.js).
const WAYS = {
  lay_out: 'layout', group: 'group', ungroup: 'ungroup', lift: 'free', put_back: 'free',
  align_left: 'left', align_center: 'center', align_right: 'right', align_top: 'top', align_middle: 'middle', align_bottom: 'low',
  space_evenly: 'tidy', to_front: 'front', to_back: 'bottom', forward: 'forward', backward: 'back',
  flip_x: 'flip-x', flip_y: 'flip-y', hide: 'hide', show: 'hide', fit: 'fit-height',
}

export function placing(desk) {
  // spotOf reads where things are to go: {key, index, parent}, of the page of a drawn frame.
  function spotOf(sheet, view, one, to, where) {
    const at = to ? view.page.node(sheet.key(view, one, to)) : view.page.body
    const isBeside = where === 'before' || where === 'after'
    const parent = isBeside ? at.parent : at
    sheet.mind(view.page, [parent.key])
    return { parent, index: isBeside ? elements(parent).indexOf(at) + (where === 'after' ? 1 : 0) : where === 'first' ? 0 : elements(parent).length }
  }

  // fromAnother copies frames, or elements of one, from another board of the project, with the pictures, tokens and typefaces that
  // they need.
  async function fromAnother({ board, from_board: from, frame, frames, elements: selectors, to_frame: other, to, where = 'inside', match = false, title }, call) {
    const names = frames ?? [frame]
    const packs = await desk.on(call, from, async (sheet) => {
      const list = names.map((name) => sheet.frame(name, { placed: !selectors }))
      if (!selectors) return list.map((one) => ({ ...one, packed: packPage(sheet.board, one.file) }))
      const [one] = list
      const view = await sheet.draw(one)
      return [{ packed: pack(view, [...new Set(selectors.flatMap((selector) => sheet.keys(view, one, selector)))]) }]
    })
    return desk.on(call, board, async (sheet) => {
      if (sheet.board.name === from) throw new Error('That is the same board: leave from_board out.')
      const { names: files, added } = await copyFiles({ board: sheet.board, own: call, follow: () => sheet.board.follow() }, from, [...new Set(packs.flatMap(({ packed }) => filesOf(packed)))])
      sheet.come.push(...added)
      const come = packs.map((one) => ({ ...one, packed: { ...sent(one.packed, one.packed.file, files), board: null } }))
      if (selectors) {
        if (!other) throw new Error('Say in to_frame which frame of this board they go to.')
        const into = sheet.frame(other)
        const view = await sheet.draw(into)
        const { parent, index } = spotOf(sheet, view, into, to, where)
        const draft = sheet.board.draft()
        const made = unpack(draft, into.file, parent.key, index, come[0].packed, { match })
        const done = await sheet.commit(draft, title ?? `Bring ${count(made.length, 'thing')} from ${from}`, [{ frame: into, keys: made }])
        return tell(sheet, into, made, done)
      }
      const draft = sheet.board.draft()
      const pages = new Map() // the page a frame had there -> the one it gets
      const ids = come.map(({ title: words, width, height, note, guides, grid, file, packed }) => {
        const there = pages.get(file)
        const id = addFrame(draft, { title: words, width, height, note, guides, grid, ...(there && { file: there }) })
        const made = draft.data.frames.find((one) => one.id === id).file
        if (!there) unpackPage(draft, made, packed, { match })
        pages.set(file, made)
        return id
      })
      relink(draft, pages)
      await sheet.commit(draft, title ?? `Bring ${count(ids.length, 'frame')} from ${from}`, ids.map((id) => ({ frame: { id } })))
      return said(ids.map((id) => sheet.frame(id)).map(({ id, width, height, x, y, file }) => `The frame ${id} is on the board, ${width}×${height} at ${x},${y}: ${file}`), match ? '' : 'They look as they did there: tokens that this board says otherwise are written into their pages.')
    })
  }

  // copyFrames copies one frame, or several times, or several of them.
  async function copyOne(sheet, { frame, times = 1, title, size, width, height, same_page: same = false }) {
    const one = sheet.frame(frame, { placed: true })
    const draft = sheet.board.draft()
    const like = size ? wantedSize(size) : one
    const ids = []
    const allWays = []
    const words = title ?? `${one.title || one.id}${size ? `, ${like.title.toLowerCase()}` : times > 1 ? '' : ' copy'}`
    for (let i = 0; i < times; i++) {
      const box = { width: width ?? like.width, height: height ?? like.height }
      const { frames } = draft.data
      const id = copyFrame(draft, one.id, { same, title: times > 1 ? `${words} ${String.fromCharCode(65 + i)}` : words, ...box, x: 0, y: 0 })
      if (!same) unlockIn(draft, draft.data.frames.find((f) => f.id === id).file, null)
      if (same && box.width < one.width && !sheetOf(box) && !isHome(one)) allWays.push(...(await sheet.giveWay(draft, id, one)))
      if (height === undefined && !sheetOf(box)) box.height = Math.max(box.height, await sheet.heightIn(draft, id))
      draft.set(id, { ...spotFor({ data: { frames } }, box, one), height: box.height })
      ids.push(id)
    }
    await sheet.commit(draft, `Copy ${one.title || one.id}`, ids.map((id) => ({ frame: { id } })))
    const lines = []
    for (const id of ids) {
      const made = sheet.frame(id)
      // At another size other things stick out, are cut off or too small.
      const view = await sheet.draw(made)
      const found = made.width === one.width ? [] : checkFrame(sheet.board, made, view)
      lines.push(`The frame ${id} is on the board, ${made.width}×${made.height} at ${made.x},${made.y}, ${same ? pageSay(sheet.board, made) || `the same page as ${one.id}` : made.file}.${same ? ' Words, and what you put in, show in both.' : ''}`, foundSay(found, new Map([[id, view.page]]), 'The check says of it at this size:'))
    }
    return said(lines.slice(0, 1), waysSay(allWays), lines.slice(1))
  }

  return {
    move({ board, frame, elements: selectors, to_frame: other, to, where = 'inside', title }, call) {
      return desk.on(call, board, async (sheet) => {
        const from = sheet.frame(frame)
        const into = other ? sheet.frame(other) : from
        const view = await sheet.draw(from)
        const keys = [...new Set(selectors.flatMap((selector) => sheet.keys(view, from, selector)))]
        sheet.mind(view.page, keys)
        const target = into === from ? view : await sheet.draw(into)
        const { parent, index } = spotOf(sheet, target, into, to, where)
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

    layout({ board, frame, frames, elements: selectors, do: how, title }, call) {
      return desk.on(call, board, async (sheet) => {
        const names = frames ?? [frame]
        if (!names.every(Boolean)) throw new Error('Say in frame where the elements are, or in frames which frames.')
        if (names.length > 1 && selectors) throw new Error('Elements are of one frame: say it in frame.')
        const list = names.map((name) => sheet.frame(name, { placed: !selectors }))
        const views = new Map()
        for (const one of list) views.set(one.id, await sheet.draw(one))
        const [one] = list
        const view = views.get(one.id)
        const keys = selectors ? [...new Set(selectors.flatMap((selector) => sheet.keys(view, one, selector)))] : null
        sheet.mind(view.page, keys ?? (/^(lay_out|ungroup)$/.test(how) ? [view.page.body.key] : []), { whole: /^(lay_out|ungroup)$/.test(how) })
        const [{ Hand }, { command }] = await Promise.all([import('./hand.js'), import('../view/commands.js')])
        const hand = new Hand(sheet, views)
        hand.pick(keys ? keys.map((key) => ({ frame: one.id, key })) : list.map(({ id }) => ({ frame: id })))
        // These two go either way, by how the things are: here it is said which.
        const isOut = (key) => (how === 'lift' || how === 'put_back' ? isFree(view, key) : view.style(key)?.display === 'none')
        const wants = { lift: false, put_back: true, hide: false, show: true }[how]
        if (wants !== undefined) {
          if (!keys) throw new Error('Say which elements.')
          hand.pick(keys.filter((key) => isOut(key) === wants).map((key) => ({ frame: one.id, key })))
          if (!hand.picked.length) return 'Nothing changed: it is so already.'
        }
        const work = command(WAYS[how])
        if (!work.when(hand)) throw new Error(REFUSES[how] ?? `That cannot be done with ${selectors ? selectors.join(', ') : names.join(', ')}.`)
        work.run(hand)
        if (!hand.made) return 'Nothing changed: it is so already.'
        const { draft, title: step, picks } = hand.made
        const touched = list.map((at) => ({ frame: at, keys: picks.filter((pick) => pick.frame === at.id && pick.key).map(({ key }) => key) }))
        const done = await sheet.commit(draft, title ?? step, touched)
        if (!done) return 'Nothing changed: it is so already.'
        if (!keys && how !== 'lay_out') return said(placesSay(sheet.board, list.map(({ id }) => id), new Map()), hand.said)
        const [{ keys: made }] = touched
        return said(await tell(sheet, one, made.length ? made : [sheet.board.page(one.file).body.key], done), hand.said)
      })
    },

    copy(input, call) {
      const { board, frame, frames, element, times = 1, title } = input
      if (input.from_board) return fromAnother({ ...input, elements: input.elements ?? (element ? [element] : null) }, call)
      return desk.on(call, board, async (sheet) => {
        const own = !element && frame && sheet.component(frame)
        if (own) {
          const draft = sheet.board.draft()
          const made = duplicateComponent(draft, own, title ?? `${own}-2`)
          await sheet.commit(draft, `Duplicate ${own}`, [], true)
          return `The component ${made} is as ${own} is, with its variants, and goes its own way from here.`
        }
        if (frames) {
          const { copyFrames } = await import('../doc/edit.js')
          const draft = sheet.board.draft()
          const list = frames.map((name) => sheet.frame(name, { placed: true }))
          const ids = copyFrames(draft, list.map(({ id }) => id))
          const low = Math.max(...sheet.board.frames.map(({ y, height }) => y + height)) + ROW - Math.min(...list.map(({ y }) => y))
          ids.forEach((id, i) => {
            draft.set(id, { x: list[i].x, y: list[i].y + low })
            unlockIn(draft, draft.data.frames.find((f) => f.id === id).file, null)
          })
          await sheet.commit(draft, title ?? `Copy ${count(ids.length, 'frame')}`, ids.map((id) => ({ frame: { id } })))
          return said(`Copied, below all the others; links between them lead from copy to copy:`, placesSay(sheet.board, ids, new Map(), { rest: false }))
        }
        const one = sheet.frame(frame)
        if (!element) return copyOne(sheet, input)
        const view = await sheet.draw(one)
        const key = sheet.key(view, one, element)
        sheet.mind(view.page, [view.page.node(key).parent?.key])
        const draft = sheet.board.draft()
        const made = []
        for (let i = 0; i < times; i++) made.push(...copyOf(draft, one.file, [made.at(-1) ?? key]))
        for (const copy of made) unlockIn(draft, one.file, copy)
        const done = await sheet.commit(draft, title ?? `Copy ${called(view.page, [key])}`, [{ frame: one, keys: made }])
        return tell(sheet, one, made, done)
      })
    },

    remove({ board, frame, frames, elements: selectors, variant, notes, pictures, title }, call) {
      return desk.on(call, board, async (sheet) => {
        const draft = sheet.board.draft()
        if (notes || pictures) {
          for (const id of notes ?? []) {
            if (!notesOf(sheet.board).some((note) => note.id === id)) throw new Error(`There is no note ${id}: read with of "notes" lists them.`)
            dropNote(draft, id)
          }
          for (const path of pictures ?? []) {
            if (!sheet.board.assets.some((asset) => asset.path === path)) throw new Error(`There is no ${path} in the board's folder.`)
            if (isUsed(sheet.board, path)) throw new Error(`The board shows ${path}. Take it off its pages first.`)
            draft.gone.push(path)
          }
          await sheet.commit(draft, title ?? `Delete ${[notes?.length && count(notes.length, 'note'), pictures?.length && count(pictures.length, 'picture')].filter(Boolean).join(' and ')}`, [], true)
          return 'Gone. history with do "undo" brings it back.'
        }
        if (frames) {
          const list = frames.map((name) => sheet.frame(name, { placed: true }))
          for (const one of list) mindPage(sheet, one, list)
          for (const { id } of list) draft.dropFrame(id)
          await sheet.commit(draft, title ?? `Delete ${count(list.length, 'frame')}`, [], true)
          return `The frames ${list.map(({ id }) => id).join(', ')} are gone. history with do "undo" brings them back.`
        }
        if (!frame) throw new Error('Say what to take away: a frame, elements of one, frames, notes or pictures.')
        const own = selectors?.length ? null : sheet.component(frame)
        if (variant !== undefined) {
          const { guise, worn } = variantIn(sheet, own, variant)
          dropVariant(draft, own, guise)
          await sheet.commit(draft, `Delete the variant ${calledGuise(guise)}`, [], true)
          return `${own} has no variant ${guiseSay(guise)} any more.${worn ? ` Its ${count(worn, 'copy', 'copies')} that ${worn > 1 ? 'were it are' : 'was it is'} as the component is.` : ''} history with do "undo" brings it back.`
        }
        if (own) {
          const n = copiesOf(sheet.board, own).length
          dropComponent(draft, own)
          await sheet.commit(draft, `Delete the component ${own}`, [], true)
          return `The component ${own} is gone.${n ? ` Its ${count(n, 'copy', 'copies')} ${n > 1 ? 'stay' : 'stays'} on the frames as ${n > 1 ? 'they look' : 'it looks'}, and ${n > 1 ? 'follow' : 'follows'} nothing any more.` : ''} history with do "undo" brings it back.`
        }
        const one = sheet.frame(frame, { placed: !selectors?.length })
        if (!selectors?.length) {
          const shown = nameIn(one.file)
          if (!shown) mindPage(sheet, one, [one])
          draft.dropFrame(one.id)
          await sheet.commit(draft, `Delete ${one.title || one.id}`)
          return `The frame ${one.id} is gone. history with do "undo" brings it back.${shown ? ` It only showed the component ${shown}, which stays: remove with frame "component:${shown}" takes that away.` : ''}`
        }
        const view = await sheet.draw(one)
        const keys = [...new Set(selectors.flatMap((selector) => sheet.keys(view, one, selector)))]
        if (keys.includes(view.page.body.key)) throw new Error('That is the page itself, with all that is on it. To draw it anew use write with where "replace"; to take the frame off the board leave elements out.')
        sheet.mind(view.page, keys, { whole: true })
        removeAll(draft, one.file, keys)
        const done = await sheet.commit(draft, title ?? `Delete ${called(view.page, keys)}`, [{ frame: one }])
        return said(`${count(keys.length, 'element')} gone from ${one.id}.`, foundSay(checkFrame(sheet.board, sheet.frame(frame), await sheet.draw(sheet.frame(frame))).filter(({ grave }) => grave), new Map([[one.id, sheet.board.page(one.file)]]), 'The check says:', 5), done?.grown.includes(one.id) ? `The frame is ${sheet.board.frame(one.id).height} px high now.` : '')
      })
    },
  }
}

const REFUSES = {
  space_evenly: 'That takes three frames, or three things that stand free: in a row or a column the gap of the box keeps them apart (change, gap).',
  ungroup: 'Only a box with other things in it can be ungrouped, and no table or list.',
  lay_out: 'There is nothing that only stands free there, and one thing by itself makes no row.',
}

// mindPage refuses to take a frame away whose page holds something locked, unless another frame, not of those that go, keeps it.
function mindPage(sheet, one, going) {
  const { board } = sheet
  if (nameIn(one.file) || board.frames.some((other) => !going.includes(other) && other.file === one.file)) return
  const page = board.page(one.file)
  if (page) sheet.mind(page, [page.body.key], { whole: true })
}

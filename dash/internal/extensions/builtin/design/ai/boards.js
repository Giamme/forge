// boards.js: the boards of a project and its design system, for an AI: made, copied, called something else, taken away and
// brought back, and a board that uses the design system, or is what it is made of.
import { beginAt, copyBoard, looksOf, newBoard, sheets } from '../doc/begin.js'
import { at, boardsOf, placeOf, slug, SYSTEM, unique } from '../doc/board.js'
import { clean } from '../doc/edit.js'
import { PICTURE } from '../doc/library.js'
import { doneOf } from '../doc/past.js'
import { pointOf } from '../doc/starters.js'
import { makeSystem, NAME, needsOf, newSystem, share, useSystem } from '../doc/system.js'
import { bytesIn } from '../view/files.js'
import { setAreas } from './areas.js'
import { tokensBrief } from './brief.js'
import { beginsWith } from './own.js'
import { said } from './told.js'
import { clip, count, overview, quoted } from './words.js'

const MADE = { key: 'made', scope: 'project' } // a board's name -> who made it, for those that an AI did
const GONE = { key: 'gone', scope: 'project' } // the boards that were taken away: [{name, title, trash, by}], the last one at the end
const KEPT = 20 // of those
const PLAIN = 'plain' // in place of a board to take tokens from: the set that every new board has

// inSystem makes one step of a change that the project's design system is a part of (view/system.js does so for a person): files are
// those of the board that go there first, and work gets a draft and what is new there.
export async function inSystem(sheet, title, files, work) {
  const { board } = sheet
  return board.meetSystem(async () => {
    const added = await share(board, files(board), bytesIn(board))
    const drop = async () => {
      for (const path of added) await sheet.call.files.remove(at(board.name, path)).catch(() => {}) // it stays among the pictures
    }
    try {
      const draft = board.draft()
      const got = work(draft, added)
      const done = await sheet.commit(draft, title, [], true)
      if (sheet.tried) await drop()
      return { got, done }
    } catch (error) {
      await drop()
      throw error
    }
  })
}

const list = (names, most = 12) => `${names.slice(0, most).join(', ')}${names.length > most ? ` and ${names.length - most} more` : ''}`

// remember keeps which AI made a board: that one may take it away again, as long as nobody else has touched it.
export const remember = (call, name) => call.store.update(MADE, (value) => ({ ...value, [name]: call.by || 'An AI' }))

export function boarding(desk, { ask }) {
  const noTry = (call) => {
    if (call.tries) throw new Error('A board as a whole is not tried: do it, and take it away again.')
  }

  async function one(call, name) {
    if (!name) throw new Error('Say which board.')
    const found = (await boardsOf(call)).find((board) => board.name === name)
    if (!found) throw new Error(`There is no board ${name}: read with of "boards" lists them.`)
    return found
  }

  const DO = {
    async new({ title, about, tokens_from: from, starts_with: start }, call) {
      noTry(call)
      if (!title) throw new Error('Say in title what the board is called.')
      const point = start ? await pointOf(start) : null // it fails here where there is none, before anything is made
      const looks = from && from !== PLAIN ? await desk.on(call, from, ({ board }) => looksOf(board, bytesIn(board))) : {}
      const name = await newBoard(call, { title, about, ...looks, frame: null })
      await remember(call, name)
      // Without a design system it looks as the product does, unless it is to look like another board, or like none.
      const hasOne = !from && (await boardsOf(call)).some((board) => board.system)
      const begins = from || hasOne ? '' : await beginsWith(call, name, call.by)
      if (point) await beginAt(call, name, point, call.by) // they take that look on
      return desk.on(call, name, (sheet) => {
        sheet.tell(`New board: ${clip(title, 60)}`, [], { fresh: true })
        return said(`The board ${name} is made, ${point ? `with the frames of ${quoted(point.title)}: make their words and pictures this product's` : 'with no frame yet'}. ${sheet.board.system ? 'It uses the design system: draw with its tokens and components.' : begins ? 'Next: add_frame.' : 'Set its tokens to the look you want, then add_frame.'}`, begins, `\n${overview(sheet.board)}`)
      })
    },

    async copy({ board, title }, call) {
      noTry(call)
      const from = await one(call, board)
      if (from.system) throw new Error('The design system is one for the whole project: it is not copied. component with do "duplicate" copies one of it.')
      const name = await desk.on(call, from.name, (sheet) => copyBoard(call, from.name, title ?? `${from.title} copy`, bytesIn(sheet.board)))
      await remember(call, name)
      return desk.on(call, name, (sheet) => {
        sheet.tell(`Copy of ${clip(from.title, 60)}`, [], { fresh: true })
        return `The board ${name} is as ${from.name} is now, with ${count(sheet.board.frames.length, 'frame')}: change it as you like, ${from.name} stays.`
      })
    },

    set: ({ board, title, about, pages, sections }, call) =>
      desk.on(call, board, async (sheet) => {
        if ([title, about, pages, sections].every((one) => one === undefined)) throw new Error('Say title, about, pages or sections.')
        const draft = sheet.board.draft()
        if (title !== undefined) draft.set(null, { name: title })
        if (about !== undefined) draft.set(null, { about: about.trim() || undefined })
        const says = setAreas(draft, { pages, sections })
        if (!(await sheet.commit(draft, 'Set the board', [], true))) return 'Nothing changed: the board says this already.'
        return said(says, title === undefined && about === undefined ? '' : `The board ${sheet.board.name} is called ${quoted(sheet.board.title)}${sheet.board.data.about ? `. ${clip(String(sheet.board.data.about), 200)}` : ''}`)
      }),

    // pictures come from the project, by their paths, or are drawings that the AI gives as SVG.
    pictures: ({ board, pictures, title }, call) =>
      desk.on(call, board, async (sheet) => {
        if (!pictures) throw new Error('Say in pictures which: paths of the project, or drawings, {"wave.svg": "<svg …>"}.')
        const draft = sheet.board.draft()
        const [made, says] = [[], []]
        if (Array.isArray(pictures)) {
          const wrong = pictures.find((path) => !PICTURE.test(path))
          if (wrong) throw new Error(`${wrong} is no picture.`)
          const { paths, says: more } = await sheet.take(pictures)
          const lost = pictures.filter((path) => !paths.has(path) && !sheet.board.assets.some((one) => one.path === path))
          if (lost.length) throw new Error(said(more, `There is no picture ${lost.join(', ')} in the project.`))
          made.push(...paths.values())
          says.push(more)
        } else {
          for (const [name, svg] of Object.entries(pictures)) {
            const text = clean(String(svg))
            if (!/^\s*(<\?xml[^>]*>\s*)?<svg[\s>]/i.test(text)) throw new Error(`${name} is no SVG: a drawing begins with <svg.`)
            const path = `assets/${unique(slug(name.replace(/\.svg$/i, ''), 40) || 'drawing', (one) => sheet.board.assets.some((asset) => asset.path === `assets/${one}.svg`) || made.includes(`assets/${one}.svg`))}.svg`
            sheet.come.push(path) // it goes again where the step comes to nothing
            await call.files.write({ ...at(sheet.board.name, path), text })
            made.push(path)
          }
        }
        if (!made.length) return 'Nothing changed: they are in the board already.'
        if (!(await sheet.commit(draft, title ?? `Add ${count(made.length, 'picture')}`, [], true))) return 'Nothing changed.'
        await sheet.board.follow()
        return said(says, Array.isArray(pictures) ? '' : `In the board now: ${made.join(', ')}.`, `On a page: <img src="../${made[0]}" alt="">.`)
      }),

    // A board that this AI made, and that nobody else has touched, goes at once; of any other the person is asked.
    async delete({ board }, call) {
      noTry(call)
      const found = await one(call, board)
      if (found.system) throw new Error('The design system is a folder that boards link: only the user takes it away.')
      const by = call.by || 'An AI'
      const { value: made } = await call.store.get(MADE)
      const isOwn = made?.[found.name] === by && !found.broken && (await desk.on(call, found.name, (sheet) => doneOf(sheet.board).every((step) => step.by === by)))
      if (!isOwn) {
        const project = await call.project.get()
        const yes = await ask(call, { project: project.id, title: `Delete the board ${found.title}?`, text: `${by} asks. Its ${count(found.frames, 'frame')} in ${placeOf(found.name)} go to the trash, and can be put back.`, confirm: 'Delete it', danger: true })
        if (!yes) return 'The user said no: the board stays. Do not ask again unless they want it.'
      }
      const { trash } = await call.files.remove(at(found.name))
      await call.store.update(GONE, (value) => [...(value ?? []).filter(({ name }) => name !== found.name), { name: found.name, title: found.title, trash, by }].slice(-KEPT))
      return `The board ${found.name} is gone. board with do "restore" brings it back.`
    },

    async restore({ board, title }, call) {
      noTry(call)
      const { value } = await call.store.get(GONE)
      const gone = value ?? []
      const word = board ?? title
      const found = word ? gone.findLast((other) => other.name === word || other.title === word) : gone.at(-1)
      if (!found) throw new Error(gone.length ? `No board ${word} was deleted here lately. These were: ${gone.map(({ name }) => name).join(', ')}.` : 'No board was deleted here lately with this tool.')
      await call.files.restore({ ...at(found.name), trash: found.trash })
      await call.store.update(GONE, (all) => (all ?? []).filter(({ trash }) => trash !== found.trash))
      return `The board ${found.name} is back, with its history.`
    },

    async new_system({ title = NAME, about, tokens_from: from }, call) {
      noTry(call)
      if ((await boardsOf(call)).some((board) => board.system)) throw new Error(`The project has a design system: it is the board ${SYSTEM}.`)
      if (from && from !== PLAIN) throw new Error('A design system begins with the look of the project, or with a plain set. make_system makes one of a board.')
      await newSystem(call, { title, about, sheets: await sheets() })
      const begins = from ? '' : await beginsWith(call, SYSTEM, call.by)
      return desk.on(call, SYSTEM, (sheet) => {
        sheet.tell(`New design system: ${clip(title, 60)}`, [], { fresh: true })
        return `The project has a design system now, in ${placeOf(SYSTEM)}: a board like others, called ${SYSTEM} in these tools. Boards made from now on use it; board with do "use_system" has one from before use it.\n${begins}\n\n${tokensBrief(sheet.board, null, 2000).join('\n')}`
      })
    },

    make_system: ({ board, title = NAME }, call) =>
      desk.on(call, board, async (sheet) => {
        if ((await boardsOf(call)).some((other) => other.system)) throw new Error('The project has a design system: board with do "use_system" has this board use it, and component with do "to_system" takes a component there.')
        const { own, components } = await sheets()
        const { got: names } = await inSystem(sheet, 'Make its look the design system', (from) => needsOf(from), (draft, added) => makeSystem(draft, { title, added, sheets: { own, components } }))
        return `The tokens of ${sheet.board.name}${names?.length ? ` and its components ${list(names)}` : ''} are in ${placeOf(SYSTEM)} now, for every board. This one uses it, and looks as it did.`
      }),

    use_system: ({ board }, call) =>
      desk.on(call, board, async (sheet) => {
        if (sheet.board.system) return `${sheet.board.name} uses the design system already.`
        if (!(await boardsOf(call)).some((other) => other.system)) throw new Error('The project has no design system yet: board with do "make_system" makes one of this board, "new_system" a fresh one.')
        const { got: { dropped, kept } } = await inSystem(sheet, 'Use the design system', () => [], (draft) => useSystem(draft))
        return said(
          `${sheet.board.name} uses the design system now.`,
          dropped.length ? `These said the same and come from there now: ${list(dropped)}.` : '',
          kept.length ? `These say something else here and stay the board's own: ${list(kept)}. set_tokens with remove has one follow the system.` : '',
        )
      }),
  }

  return {
    board: (input, call) => DO[input.do](input, call),
  }
}

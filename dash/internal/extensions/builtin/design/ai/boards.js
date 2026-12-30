// boards.js: the boards of a project and its design system, for an AI: made, copied, called something else, taken away and
// brought back, and a board that uses the design system, or is what it is made of. And the tokens that a board shows itself in.
import { rgba } from '../~kit/controls.js'
import { copyBoard, looksOf, newBoard, sheets } from '../doc/begin.js'
import { at, boardsOf, placeOf, slug, SYSTEM, unique } from '../doc/board.js'
import { clean } from '../doc/edit.js'
import { addFonts, FONT, looseFonts } from '../doc/fonts.js'
import { PICTURE } from '../doc/library.js'
import { tokensFile } from '../doc/links.js'
import { doneOf } from '../doc/past.js'
import { makeSystem, NAME, needsOf, newSystem, share, useSystem } from '../doc/system.js'
import { dropToken, nameColor, renameToken, setToken, tokensOf } from '../doc/tokens.js'
import { sayAll, spelled } from '../doc/values.js'
import { bytesIn } from '../view/files.js'
import { tidiedTokens } from './review.js'
import { said } from './told.js'
import { clip, count, overview, quoted, tokensSay } from './words.js'

const MADE = { key: 'made', scope: 'project' } // a board's name -> who made it, for those that an AI did
const GONE = { key: 'gone', scope: 'project' } // the boards that were taken away: [{name, title, trash, by}], the last one at the end
const KEPT = 20 // of those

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

export function boarding(desk, { ask }) {
  const remember = (call, name) => call.store.update(MADE, (value) => ({ ...value, [name]: call.by || 'An AI' }))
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
    async new({ title, about, tokens_from: from }, call) {
      noTry(call)
      if (!title) throw new Error('Say in title what the board is called.')
      const looks = from ? await desk.on(call, from, ({ board }) => looksOf(board, bytesIn(board))) : {}
      const name = await newBoard(call, { title, about, ...looks, frame: null })
      await remember(call, name)
      return desk.on(call, name, (sheet) => {
        sheet.tell(`New board: ${clip(title, 60)}`, [], { fresh: true })
        return `The board ${name} is made, with no frame yet. ${sheet.board.system ? 'It uses the design system: draw with its tokens and components.' : 'Set its tokens to the look you want, then add_frame.'}\n\n${overview(sheet.board)}`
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

    set: ({ board, title, about }, call) =>
      desk.on(call, board, async (sheet) => {
        if (title === undefined && about === undefined) throw new Error('Say title, about, or both.')
        const draft = sheet.board.draft()
        if (title !== undefined) draft.set(null, { name: title })
        if (about !== undefined) draft.set(null, { about: about.trim() || undefined })
        if (!(await sheet.commit(draft, 'Set the board', [], true))) return 'Nothing changed: the board says this already.'
        return `The board ${sheet.board.name} is called ${quoted(sheet.board.title)}${sheet.board.data.about ? `. ${clip(String(sheet.board.data.about), 200)}` : ''}`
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

    async new_system({ title = NAME, about }, call) {
      noTry(call)
      if ((await boardsOf(call)).some((board) => board.system)) throw new Error(`The project has a design system: it is the board ${SYSTEM}.`)
      await newSystem(call, { title, about, sheets: await sheets() })
      return desk.on(call, SYSTEM, (sheet) => {
        sheet.tell(`New design system: ${clip(title, 60)}`, [], { fresh: true })
        return `The project has a design system now, in ${placeOf(SYSTEM)}: a board like others, called ${SYSTEM} in these tools. Boards made from now on use it; board with do "use_system" has one from before use it.\n\n${tokensSay(sheet.board)}`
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

    set_tokens({ board, set: wanting = {}, rename = {}, remove = [], name_colors: colors = {}, fonts: asked = [], title }, call) {
      return desk.on(call, board, async (sheet) => {
        const draft = sheet.board.draft()
        const { list: tokens } = tokensOf(sheet.board)
        const name = (word) => (word.startsWith('--') ? word : `--${word}`)
        const has = (word) => tokens.some((token) => token.name === name(word))
        for (const word of [...Object.keys(rename), ...remove]) if (!has(word)) throw new Error(`There is no token ${name(word)}.`)
        // One that gets another name in the same call goes by either of them in the rest of it.
        const newly = new Map(Object.entries(rename).map(([from, to]) => [name(from), name(to)]))
        const now = (word) => newly.get(name(word)) ?? name(word)
        const { set, says: wrong } = tidiedTokens(wanting, (word) => tokens.find((token) => token.name === name(word) || newly.get(token.name) === name(word)), name)
        const told = Object.keys(set).map(now)
        const twice = told.find((word, i) => told.indexOf(word) < i)
        if (twice) throw new Error(`set says ${twice} twice, once by its old name: say it once.`)
        const gone = new Set(remove.map(name))
        const torn = [...newly.keys(), ...told.filter((word) => ![...newly.values()].includes(word))].find((word) => gone.has(word))
        if (torn) throw new Error(`${torn} is in remove and in ${newly.has(torn) ? 'rename' : 'set'}: say one of them.`)
        const n = [set, rename, colors].reduce((sum, group) => sum + Object.keys(group).length, 0) + remove.length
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
        // A colour is named in all of its spellings: #fff is white, too.
        const raw = spelled(sheet.board, rgba)
        for (const [color, to] of Object.entries(colors)) {
          nameColor(draft, color, now(to))
          sayAll(draft, raw.filter((one) => one.said.includes(color.toLowerCase())).flatMap((one) => one.said), now(to), rgba)
        }
        for (const [word, to] of Object.entries(set)) {
          const { value, dark } = typeof to === 'object' && to ? to : { value: to }
          if (value !== undefined) setToken(draft, path, now(word), String(value))
          if (dark !== undefined) setToken(draft, path, now(word), String(dark), 'dark')
        }
        const what = [n && `set ${count(n, 'token')}`, families.length && `add the font${families.length > 1 ? 's' : ''} ${families.join(', ')}`].filter(Boolean).join(' and ')
        if (!(await sheet.commit(draft, title ?? what.replace(/^./, (first) => first.toUpperCase()), []))) return said(wrong, 'Nothing changed: the tokens said this already.')
        return said(wrong, tokensSay(sheet.board, [...told, ...newly.values(), ...Object.values(colors).map(now)]))
      })
    },
  }
}

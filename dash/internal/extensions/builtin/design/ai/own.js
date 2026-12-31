// own.js: what the project has of its own that a board can begin with, for an AI that finds it by itself: the look in its
// stylesheets, token files and config (doc/project.js), its typefaces, its logo and pictures, and the screens that were taken of
// its app. What stands in other code, such as a theme in .ts and the props of a component, Design may not read: the AI does.
import { compare } from '../doc/bringing.js'
import { libraryOf } from '../doc/library.js'
import { begin, beginWith, fromProject, lookAgain, lookIn, lookOf } from '../doc/project.js'
import { changedIn, movedOn } from '../doc/source.js'
import { tokensOf } from '../doc/tokens.js'
import { capturesOf } from '../view/captures.js'
import { bytesThere } from '../view/files.js'
import { said } from './told.js'
import { count, few, librarySay } from './words.js'

const NONE = 'No stylesheet, token file or config of the project says a token that Design can read.'
const CODE = 'If its look stands in code, such as a theme in .ts or a CSS-in-JS object, read that yourself and give it to set_tokens, with bring or set. The user need not be asked where it is.'

// projectSay tells what there is, before any of it is taken.
export async function projectSay(call) {
  const [found, library, captures] = await Promise.all([lookIn(call), libraryOf(call), capturesOf(call)])
  const [takes, others] = [found.filter(({ take }) => take), found.filter(({ take }) => !take)]
  const line = ({ path, count: n, why }) => `- ${path}: ${count(n, 'token')}${why ? `; ${why}` : ''}`
  return said(
    takes.length ? ['The project\'s own look stands in:', ...takes.map(line), 'set_tokens with project: "found" takes it all, with its typefaces.'] : `${NONE} ${CODE}`,
    others.length ? ['Other files that say tokens, and seem not to be that:', ...others.slice(0, 8).map(line)] : '',
    librarySay(library),
    captures.length ? `Screens taken of its app: ${captures.slice(0, 6).map(({ name, about }) => `${name} (${count(about.screens.length, 'screen')} of ${about.from})`).join(', ')}. bring_in makes frames of them.` : '',
    'Its components stand in code that Design cannot read: look for their folder yourself, and read each one\'s props and comments there.',
  )
}

// beginsWith has a board, or the design system, that was just made look as the project does, and says so. Where it does not come the
// board is there all the same, with the set that every new one has.
export async function beginsWith(call, name, by) {
  try {
    const found = (await lookIn(call)).filter(({ take }) => take)
    if (!found.length) return ''
    const begun = await beginWith(call, found, bytesThere)
    await begin(call, name, begun, by)
    const { look: { files, tokens, problems }, left } = begun
    return said(
      `It begins with the look that the project's code has: ${count(tokens.length, 'token')} from ${few(files, 6)}${begun.files.size ? `, with ${count(begun.files.size, 'font file')}` : ''}.`,
      left.length || problems.length ? `Not taken: ${[...left.map((one) => `${one.name} (${one.why})`), ...problems.map(({ where, text }) => `${where} ${text}`)].slice(0, 6).join('; ')}.` : '',
    )
  } catch (error) {
    return `The project's look did not come: ${error.message}. set_tokens with project tries again.`
  }
}

// takeLook has a board take it: project is "found", "again" for what changed there since, or the paths of files. It answers what to say,
// and the names of the tokens that came.
export async function takeLook(sheet, project, { own = false, title } = {}) {
  const { board, call } = sheet
  // The words come in a list too, as paths do.
  const word = Array.isArray(project) && project.length === 1 && ['found', 'again'].includes(project[0]) ? project[0] : project
  const again = word === 'again'
  const paths = Array.isArray(word) ? word : null
  // What is only tried is not remembered as taken.
  const bridge = call.tries ? Object.create(call, { store: { value: { get: (what) => call.store.get(what), set: async () => {} } } }) : call
  let done = null
  const got = await fromProject(bridge, board, {
    paths, again, by: sheet.by,
    into: again ? null : own ? 'board' : board.system ? 'system' : null,
    take: (files, into) => sheet.copied(files, into),
    commit: async (called, work) => {
      const draft = board.draft()
      work(draft)
      done = await sheet.commit(draft, title ?? called, [], true)
    },
  })
  const { files, missing, new: fresh, changed, gone, same, left, problems, fonts } = got
  if (!files.length) return { says: [missing.length ? `Not there: ${few(missing)}.` : `${NONE} ${CODE}`], names: [], done }
  const where = own || !(board.system || board.isSystem) ? 'on this board' : 'in the design system, for every board'
  return {
    names: [...fresh, ...changed],
    done,
    says: [
      `From ${few(files, 6)}, ${where}: ${fresh.length} new, ${changed.length} changed, ${same} the same.`,
      changed.length ? `Changed: ${few(changed)}.` : '',
      gone.length ? `The project does not say these any more, and they are gone here: ${few(gone)}.` : '',
      fonts.length ? `Typefaces with their files: ${few(fonts)}.` : '',
      left.length ? `Left as they are here, since they were changed on both sides: ${left.slice(0, 8).map(({ name, why }) => `${name}${why ? ` (${why})` : ''}`).join(', ')}. Ask the user about these alone.` : '',
      missing.length ? `Not there: ${few(missing)}.` : '',
      problems.length ? `Not taken: ${problems.slice(0, 6).map((one) => (typeof one === 'string' ? one : `${one.where ?? one.name ?? ''} ${one.text ?? one.why ?? ''}`.trim())).join('; ')}${problems.length > 6 ? ` and ${problems.length - 6} more` : ''}.` : '',
    ],
  }
}

// movedSay says which screens stand for code that has changed since they came, as the page's own mark over a frame does. moved is a
// Map(frame id -> its files), of movedOn (doc/source.js).
export function movedSay(moved) {
  if (!moved?.size) return ''
  const files = [...new Set([...moved.values()].flat())]
  return `The code has moved on since these came from it: ${few([...moved.keys()], 8)} (${few(files, 6)}). bring_in with again: true brings what the app shows by now, and keeps what was changed here.`
}

// movedIn asks that of git. Where the project has none, or it may not be asked, nobody can say.
export const movedIn = (call, board) => movedOn(board, changedIn(call)).then(movedSay, () => '')

// unusedLook says in a line what the project has that a board does not use yet, or uses as it was before, for a chat to begin with.
// It is empty where the board has it all.
export async function unusedLook(bridge, board) {
  const past = await lookAgain(bridge, board)
  if (past) {
    const n = past.rows.filter(({ state }) => /^(new|changed|gone)$/.test(state)).length
    return n ? `The project's own files say ${count(n, 'token')} otherwise than when the ${past.into ? 'design system' : 'board'} took them: set_tokens with project: "again" brings that.` : ''
  }
  const found = (await lookIn(bridge)).filter(({ take }) => take)
  if (!found.length) return ''
  const { tokens } = await lookOf(bridge, found.map(({ path }) => path), { now: tokensOf(board) })
  const n = compare(tokensOf(board), tokens).filter(({ state }) => state === 'new').length
  // One that has most of them has them from there, by whatever way they came.
  if (n < 3 || n < tokens.length / 2) return ''
  return `The project has a look of its own that this board does not use: ${count(tokens.length, 'token')} in ${few(found.map(({ path }) => path), 3)}. set_tokens with project: "found" takes it, with its typefaces. Do that before you draw for the product, without asking where it is.`
}

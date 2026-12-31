// bringing.js: the screens of an app that runs, as frames, for an AI: those that take_screens took, or a person before (doc/landing.js),
// and the same screens once more when the app has moved on (doc/resync.js). What it answers is what a clean board needs next.
import { unique } from '../doc/board.js'
import { idOf } from '../doc/found.js'
import { bringNew, bringOn } from '../doc/landing.js'
import { againOf, bringAgain, compareAgain } from '../doc/resync.js'
import { suggestions } from '../doc/suggest.js'
import { captureAt, capturesOf, dropCapture, fieldsOf } from '../view/captures.js'
import { signs } from './boards.js'
import { said } from './told.js'
import { clip, count, quoted } from './words.js'

const list = (all, most = 12) => `${all.slice(0, most).join(', ')}${all.length > most ? ` and ${all.length - most} more` : ''}`
const FIRST = 'take_screens takes them of the running app, once the user confirms it.'

const tellOne = ({ name, about }) => `- ${name}, of ${about.from}, ${String(about.at ?? '').slice(0, 16).replace('T', ' ')}: ${about.screens.map(({ id, title, route }) => `${id} ${quoted(clip(title || route || id, 40))}`).join(', ')}`
const leftSay = (left) => (left.length ? `Left out: ${left.slice(0, 8).map(({ title, why }) => `${title} (${why})`).join('; ')}.` : '')

// howOf is what is remembered of a capture, for the next time that its screens are taken. start is what take_screens was told of it: how
// it was started is no matter of what it took.
function howOf({ from: url, screens }, start) {
  const views = screens.flatMap((screen) => screen.views)
  const all = (field) => [...new Set(views.map((view) => view[field]).filter(Boolean))]
  const starts = { start: 'copy', here: 'here' }[start]
  const schemes = all('scheme').join(',')
  return { url, widths: all('width').sort((a, b) => b - a), ...(schemes && { schemes }), ...(screens.some((screen) => screen.keep_data) && { replaces: false }), ...(starts && { starts }) }
}

// askAgain is how take_screens takes the same screens as the last time.
function askAgain({ pages, run }, there) {
  const routes = [...new Set(pages.filter(({ state }) => !state).map(({ route }) => route).filter(Boolean))]
  const widths = [...new Set(pages.flatMap((page) => page.widths))].sort((a, b) => b - a).slice(0, 8)
  const name = unique('again', (one) => there.includes(one))
  const fields = fieldsOf({ name, url: run.starts ? 'http://localhost' : (run.url ?? pages[0].from), routes, widths, schemes: (run.schemes ?? 'light').split(','), keeps: run.replaces === false, starts: run.starts, look: run.look })
  return `Its screens as they are by now are not taken yet: take_screens with ${JSON.stringify(fields)} takes the same ones as the last time. Then call this again.`
}

// sumOf says what is to be made of a board that came from an app, by what is on it.
function sumOf(board) {
  const often = suggestions(board).slice(0, 6).map(({ name, count: n }) => `${name} ×${n}`)
  return said(
    board.frames.slice(0, 40).filter(({ source }) => source?.url).map(({ id, title, width, height, source }) => `- ${id} ${quoted(clip(title ?? id, 40))}, ${width}×${height}, from ${source.route ?? source.url}${source.state ? ` (${source.state})` : ''}${source.files?.length ? `, made by ${list(source.files, 2)}` : ''}`),
    often.length ? `Drawn alike and no component yet: ${often.join(', ')}. read with of "suggestions" tells more, and component with do "take" and names takes several at once.` : '',
    'look at them now. The names, near-equal colours, components and source files are yours to put in order.',
  )
}

export function bringing(desk) {
  // sourceOf is a capture to read from, the newest where none is named.
  async function sourceOf(call, name) {
    const all = await capturesOf(call)
    const found = name ? all.find((one) => one.name === name) : all[0]
    if (!found) throw new Error(`${all.length ? `There is no capture ${name}. These are there:\n${all.map(tellOne).join('\n')}` : `No screens were taken yet: ${FIRST}`}`)
    return { ...found, source: await captureAt(call, found.name) }
  }

  // done takes away what was taken, once it is on a board: it may show what people are called and owe.
  const done = async (call, { name, about }, only, keep) => {
    const isAll = !only || about.screens.every(({ id }) => only.includes(id))
    if (keep || !isAll) return `What was taken stays in design/captures/${name}.`
    await dropCapture({ files: call.files, ui: { toast: async () => {} } }, name)
    return ''
  }

  const wanted = (about, screens) => {
    if (!screens?.length) return null
    const lost = screens.find((one) => !about.screens.some(({ id }) => id === one))
    if (lost) throw new Error(`The capture has no screen ${lost}. It has ${about.screens.map(({ id }) => id).join(', ')}.`)
    return screens
  }

  async function again(sheet, { capture, frames, theirs, keep, start }) {
    const { board, call } = sheet
    const ids = frames?.length ? frames.map((name) => sheet.frame(name, { placed: true }).id) : null
    const came = await againOf(board, ids)
    if (!came.pages.length) throw new Error(`Nothing ${ids ? 'of these frames' : `on ${board.name}`} came from an app: bring_in without again makes frames of a capture.`)
    // One that was taken before the last bringing in has nothing new to say, unless it is meant by its name.
    const all = await capturesOf(call)
    if (!capture && !all.some(({ about }) => !(about.at <= came.run.at))) throw new Error(askAgain(came, all.map(({ name }) => name)))
    const one = await sourceOf(call, capture)
    const { widths: _widths, ...how } = howOf(one.about, start ?? { copy: 'start', here: 'here' }[came.run.starts])
    const would = await compareAgain(board, one.source, { frames: ids, how })
    const clashes = would.conflicts.map((clash) => ({ ...clash, sign: idOf(clash.id) }))
    const strange = theirs?.find((sign) => !clashes.some((clash) => clash.sign === sign))
    if (strange) throw new Error(`Both changed nothing that is called ${strange}. ${clashes.length ? `There are ${clashes.map(({ sign }) => sign).join(', ')}.` : 'Leave theirs out.'}`)
    const clashSay = clashes.slice(0, 20).map(({ sign, title, called, name, kind, mine, theirs: its }) => `- [${sign}] ${title}, ${called}, ${name || kind}: here ${quoted(clip(mine ?? 'gone', 60))}, there ${quoted(clip(its ?? 'gone', 60))}`)
    // What is brought in once is not asked about again, so what both changed is told before anything is written.
    if (clashes.length && !theirs) return said(`Nothing is written yet, for the board and the app both changed ${count(clashes.length, 'thing')}:`, clashSay, 'Call this again with theirs: the names in brackets of those where the app is right, [] for none. Ask the user where you cannot tell.')
    const choices = { frames: ids, how, theirs: new Set(clashes.filter(({ sign }) => theirs?.includes(sign)).map(({ id }) => id)) }
    const { n, lost, missing, step } = call.tries ? await compareAgain(board, one.source, choices) : await bringAgain(board, one.source, { ...choices, by: sheet.by })
    sheet.brought(step, ids ?? [])
    return said(
      n ? `${call.tries ? 'It would bring' : 'Brought'} ${count(n, 'change')} of the app. What was changed on the board stays${clashes.length > choices.theirs.size ? `, also where the app changed it, too: ${count(clashes.length - choices.theirs.size, 'thing')}` : ''}.` : 'Nothing changed in the app since.',
      lost?.length ? `What was changed on the board has no place any more: ${list(lost.map((what) => (typeof what === 'string' ? what : (what.called ?? what.title ?? what.name ?? ''))).filter(Boolean))}.` : '',
      missing?.length ? `Not in this capture, and left as they are: ${list(missing.map((what) => (typeof what === 'string' ? what : (what.title ?? what.route ?? what.url ?? ''))).filter(Boolean))}.` : '',
      call.tries ? '' : await done(call, one, null, keep),
    )
  }

  return {
    async bring_in(input, call) {
      const { board, capture, screens, into = 'board', title, about, keep = false } = input
      if (input.again) return desk.on(call, board, (sheet) => again(sheet, input))
      if (call.tries) throw new Error('try is for again. To see what a capture has, call without a board, title or capture.')
      if (!board && !title && !capture) {
        const all = await capturesOf(call)
        return all.length ? said(all.map(tellOne), 'bring_in with capture makes frames of one: a new board with title, or board for one that is there.') : `No screens were taken yet: ${FIRST}`
      }
      const one = await sourceOf(call, capture)
      const only = wanted(one.about, screens)
      const how = howOf(one.about, input.start)
      if (board) {
        return desk.on(call, board, async (sheet) => {
          if (into === 'system' && !sheet.board.system) throw new Error('This board does not use the design system: board with do "use_system" has it do so first.')
          const { step, frames, notes, left } = await bringOn(sheet.board, one.source, { into, only, how, by: sheet.by })
          sheet.brought(step, frames)
          return said(`${count(frames.length, 'frame')} of the app ${frames.length === 1 ? 'is' : 'are'} on ${sheet.board.name}.`, notes, leftSay(left), sumOf(sheet.board), await done(call, one, only, keep))
        })
      }
      const project = await call.project.get()
      const { name, notes, left } = await bringNew(call, one.source, { title: title ?? project?.name ?? 'The app', about, into, only, how })
      await signs(call, name)
      return desk.on(call, name, async (sheet) => {
        sheet.tell(`Bring in the app: ${clip(sheet.board.title, 50)}`, [], { fresh: true })
        return said(`The board ${name} has ${count(sheet.board.frames.length, 'frame')} of the app.`, notes, leftSay(left), sumOf(sheet.board), await done(call, one, only, keep))
      })
    },
  }
}

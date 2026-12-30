// lost.js: a notice of what copies said of their own that their component has no place for any more.
import { caps } from '../~kit/controls.js'
import { nameIn } from '../doc/components.js'
import { calledLost } from '../doc/says.js'

const MOST = 4 // things named of one page
const listed = (all) => (all.length > 1 ? `${all.slice(0, -1).join(', ')} and ${all.at(-1)}` : all[0])
const some = (names) => (names.length > MOST ? [...names.slice(0, MOST - 1), `${names.length - MOST + 1} more`] : names)

// placesOf says where such things were: [{where, names}], a place for each page.
export function placesOf(board, lost) {
  const called = (file) => nameIn(file) ?? board.frames.find((frame) => frame.file === file)?.title ?? file
  return [...Map.groupBy(lost, ({ file }) => file)].map(([file, all]) => ({ where: called(file), names: some([...new Set(all.map(calledLost))]) }))
}

// noticeOf is the notice of it: {title, description}.
export function noticeOf(board, lost) {
  const places = placesOf(board, lost)
  const names = [...new Set(lost.map(({ component }) => component).filter(Boolean))]
  const [{ where, names: said }] = places
  const back = `${caps('Ctrl Z').join(' ')} takes the change back.`
  if (places.length === 1) return { title: `${listed(said)} had no place on ${where}`, description: `${names.length ? `${listed(names)} has nothing there any more that says so. ` : ''}${back}` }
  return { title: `Copies on ${places.length} pages said things that have no place any more`, description: `${places.map((one) => `${one.where}: ${one.names.join(', ')}`).join('. ')}. ${back}` }
}

// sayAway tells of what was lost on other boards of the project, by a change of the design system: told is as spread.js has it.
export function sayAway({ bridge }, told) {
  if (!told?.length) return
  const names = some([...new Set(told.flatMap(({ lost }) => lost.map(calledLost)))])
  const where = told.length === 1 ? `the board ${told[0].title}` : `${told.length} other boards`
  bridge.ui.toast({ title: `${listed(names)} had no place on ${where}`, description: `${told.length === 1 ? '' : `${listed(some(told.map(({ title }) => title)))}. `}Taking the change back does not bring them back there: git has the files as they were.`, lamp: 'amber' }).catch(() => {})
}

// sayLost tells a person of it. Of copies that became some of another component, component is the name of that.
export function sayLost({ board, bridge }, lost, component = null) {
  if (!lost.length) return
  const notice = component ? { title: `${listed(some([...new Set(lost.map(calledLost))]))} had no place in ${component}`, description: `${caps('Ctrl Z').join(' ')} takes the change back.` } : noticeOf(board, lost)
  bridge.ui.toast({ ...notice, lamp: 'amber' }).catch(() => {})
}

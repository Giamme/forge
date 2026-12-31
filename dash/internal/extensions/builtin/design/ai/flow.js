// flow.js: how the frames of a board lead from one to another, and where one gets stuck or never comes.
import { nameIn } from '../doc/components.js'
import { linksOf } from '../doc/edit.js'
import { leadsTo } from '../view/frame.js'
import { isSheet } from './states.js'

// flowOf reads it: {start, leads, ends, unreached}, with leads a Map(frame id -> the ids that it leads to), ends the frames that
// lead nowhere and unreached those that nobody comes to from the start. Frames of one page are one stop of the way, called by the
// first of them; components are none, nor sheets of their states.
export function flowOf(board) {
  const stops = [...Map.groupBy(board.frames.filter(({ file }) => !nameIn(file) && board.page(file) && !isSheet(board.page(file))), ({ file }) => file).values()]
  const stopOf = new Map(stops.flatMap((all) => all.map(({ id }) => [id, all[0].id])))
  const leads = new Map(stops.map(([first, ...others]) => {
    const to = [first, ...others].flatMap((frame) => linksOf(board.page(frame.file)).map(({ address }) => leadsTo(board, frame, address)?.id))
    return [first.id, [...new Set(to.map((id) => stopOf.get(id)).filter((id) => id && id !== first.id))]]
  }))
  const start = stopOf.get(board.start?.id) ?? stops[0]?.[0].id ?? null
  const met = new Set()
  const go = (id) => {
    if (!id || met.has(id)) return
    met.add(id)
    leads.get(id).forEach(go)
  }
  go(start)
  const isFlow = [...leads.values()].some((to) => to.length)
  return {
    start,
    leads,
    ends: isFlow ? [...leads].filter(([, to]) => !to.length).map(([id]) => id) : [],
    unreached: isFlow ? [...leads.keys()].filter((id) => !met.has(id)) : [],
  }
}

// flowSay tells it: each frame with where it leads, and then what is worth a look.
export function flowSay(board) {
  const { start, leads, ends, unreached } = flowOf(board)
  if (!start) return 'The board has no frames that could lead anywhere yet.'
  const lines = [...leads].map(([id, to]) => `- ${id}${id === start ? ', where the prototype starts,' : ''} leads to ${to.length ? to.join(', ') : 'nothing'}`)
  if ([...leads.values()].every((to) => !to.length)) return `No frame leads to another yet. change, with leads_to on what is pressed, makes a flow of them.\n${lines.join('\n')}`
  return [
    ...lines,
    ends.length ? `Dead ends, with no way on or back: ${ends.join(', ')}.` : '',
    unreached.length ? `Nobody comes there from ${start}: ${unreached.join(', ')}. Another flow, or a link that is missing.` : 'Every frame can be reached from the start.',
  ].filter(Boolean).join('\n')
}

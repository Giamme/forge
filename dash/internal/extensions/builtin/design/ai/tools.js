// tools.js: what an AI can do to the boards ("tools" in forge-extension.json declares each and tells the AI about it). The boards
// are files that it could also write. What it cannot do with files is see: which fonts there are, how wide a text comes out, what
// is cut off. So a tool finds things by a CSS selector in a frame, makes a change as one step in the AI's name, and answers with
// what is there now, and what the check says of it.
//
// One tool does what belongs together, with do for which part of it, for an AI reads the list of them with every message:
//   reading.js   read, find          drawing.js   add_frame, write, change
//   seeing.js    look, matrix, compare    placing.js   move, layout, copy, remove
//   framing.js   set_frame, arrange
//   parts.js     component           boards.js    board
//   tokening.js  set_tokens               bringing.js  bring_in
//   history.js   history             handing.js   note, show, hand_off
//   review.js    check, mend
import { asking } from './asks.js'
import { boarding } from './boards.js'
import { bringing } from './bringing.js'
import { drawing } from './drawing.js'
import { framing } from './framing.js'
import { handing } from './handing.js'
import { pasting } from './history.js'
import { parting } from './parts.js'
import { placing } from './placing.js'
import { reading } from './reading.js'
import { mended, reviewed, reviewSay } from './review.js'
import { seeing } from './seeing.js'
import { tokening } from './tokening.js'

// toolsOf has a handler per tool, for the forge.tools.handle of a page. picture makes the part of an answer that is one, shown
// brings something before the person (kit/show.js), and bridge is the page's own, which hears what a person answers (asks.js).
export function toolsOf(desk, { picture, shown, bridge }) {
  const ask = asking(bridge)
  const all = {
    ...reading(desk),
    ...drawing(desk),
    ...placing(desk),
    ...framing(desk),
    ...parting(desk),
    ...boarding(desk, { ask }),
    ...tokening(desk),
    ...bringing(desk),
    ...seeing(desk, { picture }),
    ...pasting(desk, { ask }),
    ...handing(desk, { shown }),
    check: ({ board, frame }, call) => desk.on(call, board, async (sheet) => reviewSay(sheet, frame, await reviewed(sheet, frame))),
    mend: ({ board, frame, ids, title }, call) => desk.on(call, board, (sheet) => mended(sheet, { frame, ids, title })),
  }
  // A change with try is shown and not written (Sheet.commit).
  return Object.fromEntries(Object.entries(all).map(([name, work]) => [name, ({ try: tries, ...input }, call) => work(input, tries ? Object.create(call, { tries: { value: true } }) : call)]))
}

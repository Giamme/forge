// hand.js: a person's hand, for an AI: what the canvas does with what is picked (view/commands.js), done to elements and frames
// that a tool names, on a board out of sight. It is the studio of such a page (view/studio.js) without one: what is picked is
// what was named, and a change is not written but kept (made), for the tool to write in the AI's name.
import { reachOf } from '../doc/reach.js'
import { Studio } from '../view/studio.js'

export class Hand extends Studio {
  // sheet has the board (desk.js), whose frames are drawn already: views is a Map(frame id -> its view).
  constructor(sheet, views) {
    super({ for: () => sheet.call, ui: { toast: async ({ title, description }) => void this.said.push([title, description].filter(Boolean).join('. ')) } })
    this.said = [] // what a person would have been told beside it
    this.made = null // the change: {draft, title, picks}
    this.board = sheet.board
    this.views = views
    this.canvas = { viewOf: (id, guise = null) => this.viewOf(id, guise), usesOf: (id) => views.get(id)?.uses?.map(([path]) => path) ?? null, show() {}, look() {} }
  }

  // viewOf is a frame as the board, or a draft of it that shows, has it now.
  viewOf(id, guise = null) {
    const [view, frame] = [this.views.get(id), this.board.frame(id)]
    if (!view || !frame) return null
    view.draw(this.board, frame.file, { width: frame.width, height: frame.height, scheme: 'light', guise })
    return Object.create(view, { reach: { get: () => this.reachOf(id) } })
  }

  reachOf(id) {
    const reach = this.board.frame(id) ? reachOf(this.board, this.board.frame(id)) : null
    return reach && { ...reach, wide: !!this.whole }
  }

  draw() {}
  now() {}
  sayPicked() {}
  tellPicked = () => {}

  pick(list) {
    this.picked = list.filter(Boolean).map(({ frame, key = null }) => ({ frame, key }))
  }

  commit(draft, title, { picks = null } = {}) {
    this.board.show(null)
    this.made = { draft, title, picks: picks ?? this.picked }
    return { saved: Promise.resolve() }
  }
}

// guides.js: the guides of a frame, which things on it line up with: places in px, counted from its top left
// corner and kept with it in board.json. x are those of guides that run down the frame, y of those across it.

const MOST = 50 // of each way
const places = (list) => [...new Set((Array.isArray(list) ? list : []).filter(Number.isFinite).map(Math.round))].sort((a, b) => a - b).slice(0, MOST)

export const guidesOf = (frame) => ({ x: places(frame?.guides?.x), y: places(frame?.guides?.y) })

// setGuides gives a frame of a draft its guides, {x, y}; without any, board.json says nothing of them.
export function setGuides(draft, id, guides) {
  const said = Object.entries(guidesOf({ guides })).filter(([, list]) => list.length)
  draft.set(id, { guides: said.length ? Object.fromEntries(said) : undefined })
}

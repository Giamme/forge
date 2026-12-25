// How the marks on a row share its width with what the row is about. The title comes first: a mark has its
// words only while the row is wide enough for them beside the title, and is its lamp or its icon alone
// otherwise, with the words in its tip. The shortest words come first, so that as many marks as can have theirs.
import type { Shown } from './use-pieces'

// The parts of a mark as Pieces.tsx draws it, in px.
const EDGES = 14 // its border and the room at both ends
const LAMP = 7
const ICON = 11
const GAP = 4 // before its words, and between two marks
const LETTER = 6.6 // of the 11 px mono
const WIDEST = 200

// BELOW_PIECES is for the second line of a cell with RowPieces at the end of its first, a grid of two columns with the
// name `cell`: it runs on below the marks, and ends before the keys, which are as high as both lines.
export const BELOW_PIECES = 'col-span-2 group-has-data-[slot=row-keys]/cell:col-span-1'

// faceOf is how wide a mark's lamp or icon is: 0 for one that is words alone, which never gives them up.
export const faceOf = ({ piece, state }: Shown): number => (state.lamp ? LAMP : piece.icon ? ICON : 0)

// roomFor is how wide the row must be for each mark to have its words, when beside px of it are for the rest.
export function roomFor(marks: readonly Shown[], beside: number): number[] {
  const words = ({ state }: Shown) => (state.text ? state.text.length * LETTER : 0)
  const bare = marks.map((one) => EDGES + (faceOf(one) || Math.min(WIDEST - EDGES, words(one))))
  const more = marks.map((one, i) => (faceOf(one) && words(one) ? Math.min(WIDEST - bare[i], GAP + words(one)) : 0))
  const room = marks.map(() => 0)
  let width = beside + GAP * (marks.length - 1) + bare.reduce((all, n) => all + n, 0)
  for (const [i, extra] of [...more.entries()].sort(([, a], [, b]) => a - b)) {
    if (extra) room[i] = Math.ceil((width += extra))
  }
  return room
}

// sculpt.js: brushes: strokes over a body that push, smooth, pinch and crease it. What a brush does is in ../brush.js.
import { STROKE, begin, bodyOf, stroke } from '../brush.js'
import { isLost } from '../picture.js'
import { say } from '../told.js'

const KEPT = 3 // surfaces that wait for the next stroke,
const ROOM = 400_000_000 // and how many bytes they take together: one of a million faces has some 200 million

// A surface that a stroke has just left is the body that came of it: the next stroke goes on with it, and need not find
// out again how it all hangs together. It is known by the lists of its points and faces, which stay what they are when
// something is written beside them, such as another tag.
const left = []

function surfaceOf(of) {
  const at = left.findIndex(({ body }) => body.points === of.points && body.faces === of.faces && body.uvs === of.uvs && body.marks === of.marks && body.colours === of.colours && body.crease === of.crease)
  if (at < 0) return begin(of)
  const [{ state }] = left.splice(at, 1)
  return state.again(of)
}

export const SCULPT = {
  sculpt: {
    label: 'Sculpt',
    about: 'works on it with brushes, one stroke after the other',
    group: 'sculpt',
    heavy: true,
    fields: { strokes: { kind: 'list', of: null, needed: true, most: 2000, item: STROKE, about: 'the strokes in their order. The shortest is a brush, a place and a radius' } },
    steps: ({ kind, strokes, ...rest }) => (strokes ?? []).map((one) => ({ kind, ...rest, strokes: [one] })),
    make: (of, { strokes }, { form = false, pictures } = {}) => {
      if (!strokes?.length) return of
      const state = surfaceOf(of)
      let worst = null // what of a picture does not come through, of the stroke that shows the least of its own
      strokes.forEach((said, n) => {
        if (isLost(pictures, said)) return
        try {
          const { lacks } = stroke(state, said, { form, pictures })
          if (lacks && !(lacks.shows >= worst?.shows)) worst = lacks
        } catch (error) {
          if (error.blank) return // another picture is in its file now, with nothing on it
          throw new Error(`${said.brush}${strokes.length > 1 ? `, its ${n + 1}. stroke` : ''}: ${error.message}`, { cause: error })
        }
      })
      if (worst) say({ lacks: worst })
      const body = bodyOf(state)
      left.push({ body, state })
      while (left.length > 1 && (left.length > KEPT || left.reduce((sum, one) => sum + one.state.bytes, 0) > ROOM)) left.shift()
      return body
    },
  },
}

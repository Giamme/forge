// lacks.js: pictures that are pressed into a body and that nobody can read any more, since the file was renamed or is gone. The body
// stays without what was made with them; this says so, and has another picture take the place of such a one.
import { change, need } from './edit.js'
import { named, saidIn } from './refs.js'

// lacksOf are they, for an object and what was made of it (geo/build.js): { file, say } each, say telling what is left out.
export const lacksOf = (object, made) => (made?.lacks ?? []).map(({ file, why }) => {
  const [strokes, all] = [(object.modifiers ?? []).flatMap((one) => (one.kind === 'sculpt' ? one.strokes : [])).filter((one) => one.file === file).length, timesIn(object, file)]
  const parts = [[strokes, 'stroke'], [all - strokes, 'change']].filter(([many]) => many).map(([many, one]) => `${many} ${one}${many === 1 ? '' : 's'}`)
  return { file, say: `${why}, so ${parts.join(' and ')} with it ${all === 1 ? 'is' : 'are'} left out` }
})

function timesIn(object, file) {
  let times = 0
  named(object, (what, one) => ((times += what === 'picture' && one === file), one))
  return times
}

// repictured has an object take one picture where it took another one.
export function repictured(scene, name, from, to) {
  const { object } = need(scene, name)
  if (!saidIn(object, 'picture').has(from)) return scene
  const { modifiers, forms } = named(object, (what, one) => (what === 'picture' && one === from ? to : one))
  return change(scene, name, { ...(modifiers ? { modifiers } : {}), ...(forms ? { forms } : {}) })
}

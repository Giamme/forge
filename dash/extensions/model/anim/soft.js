// soft.js: many moments of a movement as the few keys of a track that runs softly through them: what a file has as a film,
// and what the movements of a skeleton are worked out as, comes to keys that a person can go on with.
import { valueAt } from './clip.js'

export const widthOf = (list) => Math.max(...list) - Math.min(...list)

// softer tells moments by a few keys of a track that runs softly through them, never further off than `close`. It is null
// where that takes more than `most`, or more than budget.left moments to look at.
export function softer(moments, close, most, budget = { left: Infinity }) {
  const end = moments.length - 1
  // off is how far a track through some of the moments goes by those between two of them, as far as that matters.
  const off = (places, from, to, enough = Infinity) => {
    const keys = places.map((i) => [moments[i].time, moments[i].value])
    let far = 0
    for (let i = places[Math.max(0, from)]; i <= places[Math.min(places.length - 1, to)] && far < enough; i++) {
      const value = valueAt(keys, moments[i].time, true)
      moments[i].value.forEach((n, k) => (far = Math.max(far, Math.abs(n - value[k]))))
      budget.left--
    }
    return far
  }
  // better puts one more key between two of them, where it does the most: { places, far }.
  const better = (places, gap) => {
    let best = { far: Infinity }
    const attempt = (i) => {
      const tried = places.toSpliced(gap + 1, 0, i)
      const far = off(tried, gap - 1, gap + 3, best.far)
      if (far < best.far) best = { places: tried, far, i }
    }
    const [from, to] = [places[gap] + 1, places[gap + 1]]
    const step = Math.ceil((to - from) / 40)
    for (let i = from; i < to; i += step) attempt(i)
    if (step > 1) for (let i = Math.max(from, best.i - step + 1), last = Math.min(to, best.i + step); i < last; i++) attempt(i)
    return best
  }

  // It begins with keys where the numbers turn round, come to rest and go on.
  const lines = moments[0].value.map((_, k) => moments.map(({ value }) => value[k])).filter((line) => widthOf(line) > close)
  let places = [...new Set([0, end, ...lines.flatMap((line) => [...turns(line, close), ...rests(line, close)])])].sort((a, b) => a - b)
  // It gets one more for as long as it goes astray somewhere, and then those around that may stand better.
  const far = places.slice(1).map((_, gap) => off(places, gap, gap + 1))
  for (;;) {
    const gap = far.indexOf(Math.max(...far))
    if (far[gap] <= close) break
    if (places.length >= most || budget.left < 0) return null
    places = better(places, gap).places
    for (let round = 0, moved = true; moved && round < 4; round++) {
      moved = false
      for (let i = Math.max(1, gap - 1); i <= Math.min(places.length - 2, gap + 3); i++) {
        const now = off(places, i - 2, i + 2)
        if (now <= close) continue
        const other = better(places.toSpliced(i, 1), i - 1)
        if (other.far < now * 0.95) [places, moved] = [other.places, true]
      }
    }
    far.splice(gap, 0, 0)
    for (let i = Math.max(0, gap - 3); i < Math.min(far.length, gap + 6); i++) far[i] = off(places, i, i + 1)
  }
  // Now that they are all there, one may do for two of them, or none for one.
  for (let i = 1; i < places.length - 1 && budget.left > 0; ) {
    const without = places.toSpliced(i, 1)
    const less = off(without, i - 2, i + 1) <= close ? { places: without, far: 0 } : i < without.length - 1 ? better(without.toSpliced(i, 1), i - 1) : { far: Infinity }
    if (less.far <= close) [places, i] = [less.places, Math.max(1, i - 2)]
    else i++
  }
  return places.length > most ? null : places.map((i) => moments[i])
}

// turns are the places where a number turns round, and goes back by more than `close`.
function turns(line, close) {
  const out = []
  let [way, far] = [0, 0] // where it goes, and the furthest it came that way
  line.forEach((n, i) => {
    const on = n - line[far]
    if (way && on * way >= 0) far = i
    else if (Math.abs(on) > close) {
      if (way) out.push(far)
      ;[way, far] = [Math.sign(on), i]
    }
  })
  return out
}

// rests are the places where it comes to rest, and where it goes on.
function rests(line, close) {
  const out = []
  let since = 0
  for (let i = 1; i <= line.length; i++) {
    if (Math.abs(line[i] - line[since]) < close / 50) continue
    if (i - since > 3) out.push(since, i - 1)
    since = i
  }
  return out
}

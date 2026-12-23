// patch.js: what a change did to a text, small enough to keep, and how to do it again or take it back on a
// text that has changed since in other places.

const AROUND = 60 // characters around a part that are kept, to find it again
const NEAR = 8 // characters between two parts that make one of them, and the fewest that say where a part is

// lines cuts a text after each line's end.
const lines = (text) => text.match(/[^\n]*\n|[^\n]+$/g) ?? []
const startsOf = (all) => all.reduce((starts, line) => (starts.push(starts.at(-1) + line.length), starts), [0])

// between finds the parts of two lists of lines that differ: [from, to, from2, to2] each.
function between(a, b) {
  let top = 0
  while (top < a.length && top < b.length && a[top] === b[top]) top++
  let foot = 0
  while (foot < a.length - top && foot < b.length - top && a[a.length - 1 - foot] === b[b.length - 1 - foot]) foot++
  const n = a.length - top - foot
  const m = b.length - top - foot
  if (!n && !m) return []
  if (!n || !m || n * m > 2_000_000) return [[top, top + n, top, top + m]]
  // The longest run of lines both have, in order.
  const most = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) most[i][j] = a[top + i] === b[top + j] ? most[i + 1][j + 1] + 1 : Math.max(most[i + 1][j], most[i][j + 1])
  const parts = []
  let [i, j, from, from2] = [0, 0, 0, 0]
  const part = () => {
    if (i > from || j > from2) parts.push([top + from, top + i, top + from2, top + j])
  }
  while (i < n && j < m) {
    if (a[top + i] === b[top + j]) {
      part()
      from = ++i
      from2 = ++j
    } else if (most[i + 1][j] >= most[i][j + 1]) i++
    else j++
  }
  i = n
  j = m
  part()
  return parts
}

// trimmed cuts what two texts start and end with alike.
function trimmed(old, now) {
  let a = 0
  while (a < old.length && a < now.length && old[a] === now[a]) a++
  let b = 0
  while (b < old.length - a && b < now.length - a && old[old.length - 1 - b] === now[now.length - 1 - b]) b++
  return [a, old.slice(a, old.length - b), now.slice(a, now.length - b)]
}

// diff is what turned before into after: a list of {at, old, now, pre, post}, at counted in before.
export function diff(before, after) {
  if (before === after) return []
  const [a, b] = [lines(before), lines(after)]
  const [starts, starts2] = [startsOf(a), startsOf(b)]
  const parts = []
  for (const [from, to, from2, to2] of between(a, b)) {
    const [skip, old, now] = trimmed(a.slice(from, to).join(''), b.slice(from2, to2).join(''))
    const [at, at2] = [starts[from] + skip, starts2[from2] + skip]
    const [end, end2] = [at + old.length, at2 + now.length]
    const last = parts.at(-1)
    if (last && at - last.end < NEAR) Object.assign(last, { end, end2 })
    else parts.push({ at, end, at2, end2 })
  }
  // What is around a part, by which it is found again, is what both texts have there: up to the part before and after it.
  return parts.map(({ at, end, at2, end2 }, i) => ({
    at,
    old: before.slice(at, end),
    now: after.slice(at2, end2),
    pre: before.slice(Math.max(parts[i - 1]?.end ?? 0, at - AROUND), at),
    post: before.slice(end, Math.min(parts[i + 1]?.at ?? before.length, end + AROUND)),
  }))
}

// place finds where a piece of text is, nearest to where it was: by what is around it when it moved.
function place(text, piece, pre, post, near) {
  for (const around of [AROUND, 16, 0]) {
    const before = around ? pre.slice(-around) : ''
    const after = around ? post.slice(0, around) : ''
    const whole = before + piece + after
    // A few letters could be anywhere: they count only where they were, with what was around them.
    if (whole.length < NEAR) return around && text.startsWith(whole, near - before.length) ? near : -1
    let best = -1
    for (let i = text.indexOf(whole); i >= 0; i = text.indexOf(whole, i + 1)) {
      const at = i + before.length
      if (best < 0 || Math.abs(at - near) < Math.abs(best - near)) best = at
      else break
    }
    if (best >= 0) return best
  }
  return -1
}

// patch does a diff on a text, or takes it back; null when the text is not there any more to do it on.
export function patch(text, hunks, back = false) {
  let out = text
  let shift = 0
  for (const hunk of hunks) {
    const [from, to] = back ? [hunk.now, hunk.old] : [hunk.old, hunk.now]
    // A diff counts in the text before it: going back, the parts before this one are done already.
    const near = hunk.at + shift
    const at = place(out, from, hunk.pre, hunk.post, near)
    if (at < 0) return null
    out = out.slice(0, at) + to + out.slice(at + from.length)
    // What moved this part moved the ones after it as well.
    shift += at - near + (back ? 0 : to.length - from.length)
  }
  return out
}

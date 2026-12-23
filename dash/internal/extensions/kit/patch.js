// patch.js: what a change did to a text, small enough to keep, and how to do it again or take it back on a
// text that has changed since in other places.

const AROUND = 60

// lines cuts a text after each line's end.
const lines = (text) => text.match(/[^\n]*\n|[^\n]+$/g) ?? []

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
  const starts = [0]
  for (const l of a) starts.push(starts.at(-1) + l.length)
  return between(a, b).map(([from, to, from2, to2]) => {
    const [skip, old, now] = trimmed(a.slice(from, to).join(''), b.slice(from2, to2).join(''))
    const at = starts[from] + skip
    return { at, old, now, pre: before.slice(Math.max(0, at - AROUND), at), post: before.slice(at + old.length, at + old.length + AROUND) }
  })
}

// place finds where a piece of text is, nearest to where it was: by what is around it when it moved. Where one of its
// neighbours is another by now, the other one says it.
function place(text, piece, pre, post, near) {
  for (const [ahead, behind] of [[AROUND, AROUND], [0, AROUND], [AROUND, 0], [16, 16], [0, 0]]) {
    const before = ahead ? pre.slice(-ahead) : ''
    const whole = before + piece + post.slice(0, behind)
    let best = -1
    for (let i = text.indexOf(whole); i >= 0; i = text.indexOf(whole, i + 1)) {
      const at = i + before.length
      if (best < 0 || Math.abs(at - near) < Math.abs(best - near)) best = at
      else break
    }
    // With little around it a short piece could be anywhere, unless it is where it was.
    if (best >= 0 && (whole.length >= 8 || (best === near && ahead && behind))) return best
  }
  return -1
}

// patch does a diff on a text, or takes it back; null when the text is not there any more to do it on.
export function patch(text, hunks, back = false) {
  let out = text
  let shift = 0
  for (const [i, hunk] of hunks.entries()) {
    const [from, to] = back ? [hunk.now, hunk.old] : [hunk.old, hunk.now]
    // What a diff says is around a part is the text before it. Where the next part is near, that is not there: going on,
    // the part before this one is done already, and going back, the one after it is still to do.
    const [last, next] = [hunks[i - 1], hunks[i + 1]]
    const pre = back || !last ? hunk.pre : hunk.pre.slice(Math.max(0, hunk.pre.length - (hunk.at - last.at - last.old.length)))
    const post = back && next ? hunk.post.slice(0, next.at - hunk.at - hunk.old.length) : hunk.post
    // A diff counts in the text before it: going back, the parts before this one are done already. What somebody else
    // wrote above moves them all alike.
    const at = place(out, from, pre, post, hunk.at + shift)
    if (at < 0) return null
    out = out.slice(0, at) + to + out.slice(at + from.length)
    shift = at - hunk.at + (back ? 0 : to.length - from.length)
  }
  return out
}

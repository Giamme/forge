// patch.js: what a change did to a text, small enough to keep, and how to do it again or take it back on a text that
// has changed since in other places; what comes of two changes of the same text; and the changes of a text that its file
// does not have yet.

const AROUND = 60 // characters around a part that are kept, to find it again
const NEAR = 8 // characters between two parts that make one of them, and the fewest that say where a part is
const MOST = 2_000_000 // pairs of pieces that are looked at, to find what two texts have in common
const LONG = 40 // characters of a word: a longer one is data

// lines cuts a text after each line's end, and pieces a line where the languages that are often written on a single one
// end something: a tag, a rule, a declaration.
const lines = (text) => text.match(/[^\n]*\n|[^\n]+$/g) ?? []
const pieces = (text) => text.match(/[^>;{}\n]*[>;{}\n]|[^>;{}\n]+$/g) ?? []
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
  if (!n || !m || n * m > MOST) return [[top, top + n, top, top + m]]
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

// apart finds the parts of two texts that differ, as cut takes them to pieces: {at, end, at2, end2} each, in characters.
function apart(before, after, cut) {
  const [a, b] = [cut(before), cut(after)]
  const [starts, starts2] = [startsOf(a), startsOf(b)]
  return between(a, b).map(([from, to, from2, to2]) => ({ at: starts[from], end: starts[to], at2: starts2[from2], end2: starts2[to2] }))
}

// whole is such a part without what both texts start and end with alike there. It has whole words of them: where one
// number took the place of another, it is not some digits.
const isWord = (letter) => letter !== undefined && /[\p{L}\p{N}_.#%-]/u.test(letter)
function whole(before, after, { at, end, at2, end2 }) {
  while (at < end && at2 < end2 && before[at] === after[at2]) [at, at2] = [at + 1, at2 + 1]
  while (at < end && at2 < end2 && before[end - 1] === after[end2 - 1]) [end, end2] = [end - 1, end2 - 1]
  const starts = (at < end && isWord(before[at])) || (at2 < end2 && isWord(after[at2]))
  const ends = (at < end && isWord(before[end - 1])) || (at2 < end2 && isWord(after[end2 - 1]))
  for (let n = 0; starts && n < LONG && isWord(before[at - 1]); n++) [at, at2] = [at - 1, at2 - 1]
  for (let n = 0; ends && n < LONG && isWord(before[end]); n++) [end, end2] = [end + 1, end2 + 1]
  return { at, end, at2, end2 }
}

// partsOf are the parts of a text that another one says in another way: line by line, and in a line piece by piece.
function partsOf(before, after) {
  return apart(before, after, lines).flatMap(({ at, end, at2, end2 }) =>
    apart(before.slice(at, end), after.slice(at2, end2), pieces).map((one) => whole(before, after, { at: at + one.at, end: at + one.end, at2: at2 + one.at2, end2: at2 + one.end2 })),
  )
}

// diff is what turned before into after: a list of {at, old, now, pre, post}, at counted in before.
export function diff(before, after) {
  if (before === after) return []
  const parts = []
  for (const part of partsOf(before, after)) {
    const last = parts.at(-1)
    if (last && part.at - last.end < NEAR) Object.assign(last, { end: part.end, end2: part.end2 })
    else parts.push(part)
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

// merge is what comes of two changes of the same text, undefined where both are at the same place. null is a file that is
// not there. What both put in between two tags, rules or lines stands there one after the other, theirs first. With wins,
// mine stays where theirs is at the same place.
export function merge(base, mine, theirs, { wins = false } = {}) {
  if (mine === base || mine === theirs) return theirs
  if (theirs === base) return mine
  if (base === null || mine === null || theirs === null) return undefined
  const [own, others] = [mine, theirs].map((text) => partsOf(base, text).map(({ at, end, at2, end2 }) => ({ at, end, now: text.slice(at2, end2) })))
  const edge = (at) => at === 0 || /[>;{}\n]/.test(base[at - 1])
  const adds = (part) => part.at === part.end
  const first = (a, b) => a.end < b.at || (a.end === b.at && edge(b.at) && !(adds(a) && adds(b)))
  let [out, from] = ['', 0]
  const put = ({ at, end, now }) => {
    out += base.slice(from, at) + now
    from = end
  }
  while (own.length || others.length) {
    const [a, b] = [own[0], others[0]]
    if (!b || (a && first(a, b))) put(own.shift())
    else if (!a || first(b, a)) put(others.shift())
    else if (a.at === b.at && a.end === b.end && (a.now === b.now || (adds(a) && edge(a.at)))) {
      put(others.shift())
      if (a.now === b.now) own.shift()
    } else if (wins) others.shift()
    else return undefined
  }
  return out + base.slice(from)
}

// Changes are those of a text that its file does not have yet, one on top of the other. Each is
//   from    the text it was made of
//   now     what it made of it
//   before  the text its step began with: an older one where the step goes on with the one before it
//   lost    whether somebody else changed the same place meanwhile
// What a step did is diff(before, now): these go on with what others write, so that it is only what the step did.
export class Changes {
  list = []
  last = null // the last one, also once the file has it, for the next to go on with

  add(change) {
    this.last = { before: change.from, lost: false, ...change }
    this.list.push(this.last)
    return this.last
  }

  // onto answers what a text says once somebody else made there of its file, which said was before. Theirs stays where both
  // changed the same place: the change there is lost, and the others are not.
  onto(was, mine, there) {
    const whole = merge(was, mine, there)
    let text = whole === undefined ? there : whole
    // In their order, for each is made on top of those before it. The last one may be in the file already.
    for (const one of new Set(this.list.includes(this.last) ? this.list : [this.last, ...this.list])) {
      if (!one) continue
      const { from, before, now } = one
      if (whole === undefined && this.list.includes(one)) {
        const [then, next] = [before, now].map((said) => merge(from, said, text))
        Object.assign(one, { from: text, before: then === undefined ? text : then, now: next === undefined ? text : next, lost: one.lost || next === undefined })
        text = one.now
        continue
      }
      const all = [from, before, now].map((said) => merge(was, said, there))
      // They changed what it did: it stays as it was, and nothing goes on with it.
      if (!all.includes(undefined)) Object.assign(one, { from: all[0], before: all[1], now: all[2] })
      else if (one === this.last) this.last = null
    }
    return text
  }

  // written takes out one that the file has by now, and those before it, which it had not got: they went there with it. from
  // is the text that all of this began with, and lost says whether one of those before it was lost.
  written(change) {
    const before = this.list.splice(0, this.list.indexOf(change) + 1).slice(0, -1)
    return { from: before.length ? before[0].from : change.before, lost: before.some((one) => one.lost) }
  }

  // undone takes out the last one, and those that it goes on with (joined), and answers what the text says without them.
  undone() {
    let one = this.list.pop()
    while (one.joined && one.joined === this.list.at(-1)) one = this.list.pop()
    this.last = null
    return one.from
  }

  // dropped takes out one that the file does not get, and answers what the text says without it. One that was made on top of
  // it at the same place is lost with it, and the others are not.
  dropped(change, mine) {
    this.list = this.list.filter((one) => one !== change)
    if (this.last === change) this.last = null
    return this.onto(change.now, mine, change.from)
  }
}

// place finds where a piece of text is, nearest to where it was: by what is around it when it moved. Where one of its
// neighbours is another by now, the other one says it.
function place(text, piece, pre, post, near) {
  for (const ways of [[[AROUND, AROUND]], [[0, AROUND], [AROUND, 0]], [[16, 16]], [[0, 0]]]) {
    let best = -1
    for (const [ahead, behind] of ways) {
      const before = ahead ? pre.slice(-ahead) : ''
      const whole = before + piece + post.slice(0, behind)
      // A few letters could be anywhere: they count only where they were, with what was around them.
      if (whole.length < NEAR) {
        if (ahead && behind && text.startsWith(whole, near - before.length)) return near
        continue
      }
      for (let i = text.indexOf(whole); i >= 0; i = text.indexOf(whole, i + 1)) {
        const at = i + before.length
        if (best < 0 || Math.abs(at - near) < Math.abs(best - near)) best = at
        else if (at > near) break
      }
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

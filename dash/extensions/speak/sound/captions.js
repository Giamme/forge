// captions.js: the words of a sound with their times, as the captions that a video or a player shows: .vtt for the web,
// .srt for everything else.
const ROW = 42 // characters in a row, two rows at a time: what a reader takes in without losing the picture
const LONG = 6 // seconds that one stands at most
const SHORT = 1 // and at least, where there is room for it

// cues cuts words, [{text, from, to, line}], into what is shown at once. Where it can it cuts where a sentence ends, or a
// part of one; a line said by somebody else begins anew.
export function cues(words) {
  const out = []
  let some = []
  const put = (many) => {
    const [first, last] = [many[0], many.at(-1)]
    out.push({ from: first.from, to: last.to, text: rows(many.map(({ text }) => text)), who: first.who })
  }
  const length = (many) => many.reduce((n, { text }) => n + text.length + 1, -1)
  const flush = () => {
    if (some.length) put(some)
    some = []
  }
  for (const word of words) {
    if (some.length && (word.line !== some[0].line || length([...some, word]) > ROW * 2 || word.to - some[0].from > LONG)) {
      const cut = word.line === some[0].line ? some.findLastIndex(({ text }, i) => i < some.length - 1 && length(some.slice(0, i + 1)) >= ROW / 2 && /[,;:–—]$/.test(text)) : -1
      if (cut >= 0) {
        const rest = some.slice(cut + 1)
        some = some.slice(0, cut + 1)
        flush()
        some = rest
      } else flush()
    }
    some.push(word)
    if (/[.!?…]["”’)]?$/.test(word.text) && length(some) >= ROW / 2) flush()
  }
  flush()
  // One that would be gone too soon stays until the next begins.
  out.forEach((cue, i) => (cue.to = Math.max(cue.to, Math.min(cue.from + SHORT, out[i + 1]?.from ?? Infinity))))
  return out
}

// rows breaks words into two rows of about the same length where one does not hold them.
function rows(words) {
  const all = words.join(' ')
  if (all.length <= ROW) return all
  let best = null
  for (let i = 1; i < words.length; i++) {
    const [a, b] = [words.slice(0, i).join(' '), words.slice(i).join(' ')]
    const worst = Math.max(a.length, b.length)
    if (!best || worst < best.worst) best = { worst, text: `${a}\n${b}` }
  }
  return best?.text ?? all
}

const time = (seconds, point) => {
  const ms = Math.round(seconds * 1000)
  const two = (n) => String(Math.floor(n)).padStart(2, '0')
  return `${two(ms / 3_600_000)}:${two((ms / 60_000) % 60)}:${two((ms / 1000) % 60)}${point}${String(ms % 1000).padStart(3, '0')}`
}

export function vtt(words) {
  const several = new Set(words.map(({ who }) => who)).size > 1
  const said = ({ text, who }) => (several && who ? `<v ${who}>${safe(text)}` : safe(text))
  return `WEBVTT\n\n${cues(words).map((cue) => `${time(cue.from, '.')} --> ${time(cue.to, '.')}\n${said(cue)}\n`).join('\n')}`
}

export const srt = (words) => cues(words).map((cue, i) => `${i + 1}\n${time(cue.from, ',')} --> ${time(cue.to, ',')}\n${cue.text}\n`).join('\n')

const safe = (text) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

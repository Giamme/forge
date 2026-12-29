// diff.js: a unified diff, as gh writes it, as files with their hunks and lines; which words of a changed line are new,
// and what the lines do not show of themselves.
import { oddIn } from './hidden.js'
import { listed, plural } from './words.js'

const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/

// parseDiff answers the files of a diff:
//   {path, from, kind: changed|added|deleted|renamed|copied, is: null|link|submodule|program, binary, mode, plus, minus, hunks}
// A hunk is {old, new, about, lines}; a line {kind: ' '|'+'|'-', text, old, new, end, cr}. old and new are its
// numbers on either side, null where it is not there; end is true where the file has no last new line, and cr where the
// line ends as on Windows.
const IS = { 120000: 'link', 160000: 'submodule', 100755: 'program' }
export function parseDiff(text) {
  const files = []
  let file = null
  let hunk = null
  let left = [0, 0] // the lines a hunk still has on either side: a line of it may look like a header
  let [before, after] = [0, 0]
  const begin = (path, from) => {
    file = { path, from: from === path ? null : from, kind: 'changed', is: null, binary: false, mode: null, plus: 0, minus: 0, hunks: [] }
    files.push(file)
    hunk = null
  }
  for (const line of text.split('\n')) {
    if (hunk && (left[0] > 0 || left[1] > 0)) {
      const kind = line[0] === '+' || line[0] === '-' ? line[0] : line[0] === '\\' ? '\\' : ' '
      if (kind === '\\') {
        if (hunk.lines.length) hunk.lines.at(-1).end = true
        continue
      }
      hunk.lines.push({ kind, text: line.slice(1).replace(/\r$/, ''), old: kind === '+' ? null : before++, new: kind === '-' ? null : after++, end: false, cr: line.endsWith('\r') })
      if (kind !== '+') left[0]--
      if (kind !== '-') left[1]--
      if (kind === '+') file.plus++
      if (kind === '-') file.minus++
      continue
    }
    const at = HUNK.exec(line)
    if (at && file) {
      ;[before, after] = [Number(at[1]), Number(at[3])]
      left = [Number(at[2] ?? 1), Number(at[4] ?? 1)]
      hunk = { old: before, new: after, about: at[5], lines: [] }
      file.hunks.push(hunk)
    } else if (line[0] === '\\') {
      if (hunk?.lines.length) hunk.lines.at(-1).end = true
    } else if (line.startsWith('diff --git ')) begin(...headed(line.slice(11)))
    else if (!file) continue
    else if (/^(new|deleted) file mode \d+$/.test(line)) Object.assign(file, { kind: line.startsWith('new') ? 'added' : 'deleted', is: IS[line.slice(-6)] ?? null })
    else if (/^index \S+ \d{6}$/.test(line)) file.is = IS[line.slice(-6)] ?? null
    else if (line.startsWith('rename from ')) Object.assign(file, { kind: 'renamed', from: unquoted(line.slice(12)) })
    else if (line.startsWith('copy from ')) Object.assign(file, { kind: 'copied', from: unquoted(line.slice(10)) })
    else if (/^(rename|copy) to /.test(line)) file.path = unquoted(line.replace(/^(rename|copy) to /, ''))
    else if (line.startsWith('old mode ')) file.mode = [line.slice(9), '']
    else if (line.startsWith('new mode ') && file.mode) file.mode[1] = line.slice(9)
    else if (/^(Binary files .* differ|GIT binary patch)$/.test(line)) file.binary = true
    else if (line.startsWith('+++ ') && !line.startsWith('+++ /dev/null')) file.path = unquoted(line.slice(4).replace(/\t$/, '')).replace(/^b\//, '')
  }
  return files
}

// headed reads the two names of `diff --git a/x b/x`. A name may hold a space, so where they are the same they
// are cut in the middle.
function headed(text) {
  const quoted = /^("(?:[^"\\]|\\.)*"|\S+) ("(?:[^"\\]|\\.)*"|\S+)$/.exec(text)
  const half = (text.length - 1) / 2
  const same = Number.isInteger(half) && text.slice(2, half) === text.slice(half + 3)
  const [from, to] = same ? [text.slice(0, half), text.slice(half + 1)] : quoted ? quoted.slice(1).map(unquoted) : [text, text.split(' b/').at(-1)]
  return [to.replace(/^b\//, ''), from.replace(/^a\//, '')]
}

// unquoted is a name as git writes it when it holds more than plain letters: "caf\303\251.txt".
function unquoted(name) {
  if (name[0] !== '"') return name
  const bytes = []
  for (const [, octal, sign, plain] of name.slice(1, -1).matchAll(/\\([0-7]{3})|\\(.)|([^\\]+)/g)) {
    if (octal) bytes.push(parseInt(octal, 8))
    else bytes.push(...new TextEncoder().encode(sign ? ({ n: '\n', t: '\t' }[sign] ?? sign) : plain))
  }
  return new TextDecoder().decode(new Uint8Array(bytes))
}

// BINARY are files that hold no text, by their name: the list does not say it of them.
const BINARY = /\.(png|jpe?g|gif|webp|avif|bmp|ico|icns|tiff?|psd|pdf|zip|gz|tgz|bz2|xz|zst|7z|rar|jar|war|exe|dll|so|dylib|a|o|class|wasm|woff2?|ttf|otf|eot|mp[34]|m4a|wav|ogg|flac|mov|avi|webm|mkv|glb|bin|dat|db|sqlite3?|parquet|onnx|gguf|safetensors|docx?|xlsx?|pptx?)$/i

// patchOf is one file of GitHub's list of files, whose patch has no header: for a pull request too large for
// one diff.
export function patchOf({ filename, previous_filename: from, status, additions, deletions, patch }) {
  const kind = { added: 'added', removed: 'deleted', renamed: 'renamed', copied: 'copied' }[status] ?? 'changed'
  // The one of a file without lines says nothing of why.
  const [file] = patch ? parseDiff(`diff --git a/${filename} b/${filename}\n${patch}`) : [{ path: filename, hunks: [], binary: additions + deletions === 0 && BINARY.test(filename) && !/^(renamed|copied)$/.test(status), mode: null }]
  return { ...file, from: from ?? null, kind, plus: additions, minus: deletions, cut: !patch && additions + deletions > 0 }
}

// WRITTEN are the files that programs write: nobody reads them line by line.
export const WRITTEN = /(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|go\.sum|Cargo\.lock|poetry\.lock|uv\.lock|composer\.lock|Gemfile\.lock)$|\.(min\.(js|css)|snap|map)$/

// linesOn are the lines of a file a comment can be on, as ranges: side new counts as after the change.
export function linesOn(file, side) {
  const all = file.hunks.flatMap(({ lines }) => lines.filter((line) => (side === 'old' ? line.kind === '-' : line.kind !== '-')).map((line) => line[side]))
  const ranges = []
  for (const n of all) {
    if (ranges.at(-1)?.[1] === n - 1) ranges.at(-1)[1] = n
    else ranges.push([n, n])
  }
  return ranges
}

// toldOf says what the lines of a file do not show of themselves: {facts, warns}, in words. warns is what makes a line
// read other than it runs, in what stays of the file or is new.
const TOLD = new WeakMap()
export function toldOf(file) {
  if (!TOLD.has(file)) TOLD.set(file, told(file))
  return TOLD.get(file)
}

const LINK = 'It is a link: its line is where it leads.'
const SUBMODULE = 'It is another repository, kept in this one at the commit that its line names.'
const RIGHTS = { 100755: 'It can be run as a program now.', 100644: 'It can no longer be run as a program.' }

function told({ kind, is, mode, binary, cut, hunks }) {
  const lines = hunks.flatMap((hunk) => hunk.lines)
  const odd = lines.filter((line) => line.kind !== '-').flatMap((line) => oddIn(line.text).filter(({ from, name }) => name !== 'U+FEFF' || from || line.new !== 1)) // that one begins many a file
  const hidden = [...new Set(odd.filter(({ alike }) => !alike).map(({ name }) => name))]
  return {
    facts: [
      is === 'link' && LINK,
      is === 'submodule' && SUBMODULE,
      is === 'program' && kind === 'added' && 'It can be run as a program.',
      mode && (RIGHTS[mode[1]] ?? `Its rights changed from ${mode[0]} to ${mode[1]}.`),
      endsOf(lines),
      !lines.length && !binary && !cut && (kind === 'added' || kind === 'deleted' ? 'It has no lines: it is empty, or not a text.' : !mode && 'Only its name changed.'),
    ].filter(Boolean),
    warns: [
      hidden.length && `Some letters in it do not show, or turn the words around them: ${listed(hidden.length > 3 ? [...hidden.slice(0, 3), plural(hidden.length - 3, 'other')] : hidden)}. They stand here by their numbers, since a line can do other than it says with them.`,
      odd.some(({ alike }) => alike) && 'Some letters in it are of another alphabet and only look like Latin ones. They are underlined here: a name with one of them is not the name it looks like.',
    ].filter(Boolean),
  }
}

// endsOf says that the ends of the lines changed, which is all that happened to many a file with every line changed.
function endsOf(lines) {
  const [gone, added] = ['-', '+'].map((kind) => lines.filter((line) => line.kind === kind))
  const [was, now] = [gone, added].map((all) => all.filter(({ end }) => !end)) // the last line of a file may have none
  if (!was.length || !now.length || was[0].cr === now[0].cr || [was, now].some((all) => all.some(({ cr }) => cr !== all[0].cr))) return null
  const alone = gone.length === added.length && gone.every(({ text }, i) => text === added[i].text)
  return `${now[0].cr ? 'Its lines end as on Windows now (CR LF)' : 'Its lines no longer end as on Windows (CR LF)'}${alone ? ', and nothing else of them changed' : ''}.`
}

// digest is a short print of some texts, to tell later whether they still say the same.
export function digest(texts) {
  let sum = 2166136261
  for (const text of texts) for (const c of text) sum = Math.imul(sum ^ c.codePointAt(0), 16777619)
  return (sum >>> 0).toString(36)
}

// ---- the words that changed

const WORD = /[\p{L}\p{N}_]+|\s+|[^\p{L}\p{N}_\s]/gu
const MOST = 400 // words of a line that are compared one by one
const LONG = 2000 // letters of a line, from which on nothing in it is marked

// pairsOf says which line taken away stands for which one added, as the numbers of a hunk's lines: a block of
// one kind is followed by a block of the other, and the two are gone through side by side.
export function pairsOf(lines) {
  const pairs = new Map()
  for (let i = 0; i < lines.length; ) {
    if (lines[i].kind !== '-') {
      i++
      continue
    }
    let j = i
    while (lines[j]?.kind === '-') j++
    let k = j
    while (lines[k]?.kind === '+') k++
    for (let n = 0; n < Math.min(j - i, k - j); n++) {
      pairs.set(i + n, j + n)
      pairs.set(j + n, i + n)
    }
    i = Math.max(k, i + 1)
  }
  return pairs
}

// marksOf are the words that changed in a hunk's lines: the parts of each such line, by its number in the hunk.
export function marksOf(lines) {
  const marks = new Map()
  for (const [a, b] of pairsOf(lines)) {
    if (lines[a].kind !== '-' || lines[a].text.length > LONG || lines[b].text.length > LONG) continue
    const [left, right] = changedWords(lines[a].text, lines[b].text)
    marks.set(a, left).set(b, right)
  }
  return marks
}

// changedWords answers the parts of two lines that are not in the other, as [from, to] in each. Nothing, when
// the lines have so little in common that marking them would mark it all.
export function changedWords(a, b) {
  const [left, right] = [a.match(WORD) ?? [], b.match(WORD) ?? []]
  let start = 0
  while (start < left.length && start < right.length && left[start] === right[start]) start++
  let end = 0
  while (end < left.length - start && end < right.length - start && left.at(-1 - end) === right.at(-1 - end)) end++
  const middle = [left.slice(start, left.length - end), right.slice(start, right.length - end)]
  const kept = middle[0].length * middle[1].length > MOST * MOST ? [new Set(), new Set()] : inBoth(...middle)
  const parts = [left, right].map((words, side) => {
    const spans = []
    let at = 0
    words.forEach((word, n) => {
      const inner = n - start
      const isNew = inner >= 0 && inner < middle[side].length && !kept[side].has(inner)
      if (isNew && spans.at(-1)?.[1] === at) spans.at(-1)[1] = at + word.length
      else if (isNew) spans.push([at, at + word.length])
      at += word.length
    })
    return spans
  })
  const marked = (spans) => spans.reduce((sum, [from, to]) => sum + to - from, 0)
  const alike = 1 - (marked(parts[0]) + marked(parts[1])) / Math.max(1, a.trim().length + b.trim().length)
  if (alike < 0.35) return [[], []]
  // That a line moved in or out shows by itself. Only where nothing else changed, the spaces it moved by are marked.
  const [was, is] = [indent(a), indent(b)]
  const words = parts.map((spans, side) => spans.map(([from, to]) => [Math.max(from, side ? is : was), to]).filter(([from, to]) => from < to))
  return words.some((spans) => spans.length) ? words : [was > is ? [[is, was]] : [], is > was ? [[was, is]] : words[1]]
}
const indent = (text) => text.length - text.trimStart().length

// inBoth is the longest run of words two lines share, in order: the numbers of those words on either side.
function inBoth(a, b) {
  const table = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1))
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) table[i][j] = a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1])
  const same = [[], []]
  for (let i = 0, j = 0; i < a.length && j < b.length; ) {
    if (a[i] === b[j]) {
      same[0].push(i++)
      same[1].push(j++)
    } else if (table[i + 1][j] >= table[i][j + 1]) i++
    else j++
  }
  // Spaces and signs between two changes are part of them.
  const kept = same.map((all) => new Set(all))
  const isWord = (n) => /[\p{L}\p{N}_]/u.test(a[same[0][n]])
  for (let n = 0; n < same[0].length; n++) {
    if (isWord(n)) continue
    let to = n
    while (to + 1 < same[0].length && !isWord(to + 1) && same.every((all) => all[to + 1] === all[to] + 1)) to++
    const between = same.some((all, side) => [all[n] - 1, all[to] + 1].every((at) => at >= 0 && at < [a, b][side].length && !kept[side].has(at)))
    if (between) for (let k = n; k <= to; k++) same.forEach((all, side) => kept[side].delete(all[k]))
    n = to
  }
  return kept
}

// besides is a hunk in two columns: rows of [left, right], each the number of a line or null.
export function besides(lines) {
  const pairs = pairsOf(lines)
  const rows = []
  lines.forEach((line, i) => {
    if (line.kind === ' ') rows.push([i, i])
    else if (line.kind === '-') rows.push([i, pairs.get(i) ?? null])
    else if (!pairs.has(i)) rows.push([null, i])
  })
  return rows
}

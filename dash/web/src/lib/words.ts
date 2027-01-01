// upper begins a sentence with a word that comes in small letters.
export const upper = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)
export const lower = (text: string): string => text.charAt(0).toLowerCase() + text.slice(1)

// ended is a title as a sentence among others: with its full stop, unless it ends with a mark of its own.
export const ended = (text: string): string => (/[.?!…:]$/.test(text) ? text : `${text}.`)

// listed is a list in a sentence: "a", "a and b", "a, b and c", or with another word than "and".
export function listed(items: readonly string[], word = 'and'): string {
  return items.length < 2 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} ${word} ${items[items.length - 1]}`
}

// shared is the one name that all of these have, null where they differ or one has none.
export const shared = (names: readonly (string | null | undefined)[]): string | null => (names.length && names.every((name) => name === names[0]) && names[0]) || null

// counted is a number of things: "1 file", "1,200 files".
export const counted = (n: number, one: string): string => `${n.toLocaleString('en')} ${n === 1 ? one : `${one}s`}`

// joined puts those of some sentences together that there are.
export const joined = (...parts: (string | number | null | undefined | false)[]): string | undefined => parts.filter(Boolean).join(' ') || undefined

// shortened is a title cut where it would run on.
export const shortened = (title: string, most = 72): string => (title.length > most ? `${title.slice(0, most - 2).trimEnd()}…` : title)

// quoted is a title in a sentence.
export const quoted = (title: string, most?: number): string => `“${shortened(title, most)}”`

// saysMore is a title where it says more than the name it stands beside, else nothing: beside csv-reader, "CSV reader" is
// the same words again.
export function saysMore(name: string, title: string | null | undefined): string {
  const words = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  return title && words(title) !== words(name) ? title : ''
}

// Programs are written as they are typed, at the start of a sentence too.
const TYPED = new Set(['brew', 'claude', 'codex', 'forge', 'gh', 'git', 'node', 'npm', 'npx', 'pip', 'uv'])

// begun is a phrase that stands by itself, such as a state at the end of a row: it begins with a capital, but for a
// program, a file or a name of code, which are written as they are typed.
export function begun(text: string): string {
  const first = /^[a-z][a-z'’]*(?=[\s,;]|$)/.exec(text)?.[0]
  return first && !TYPED.has(first.replace(/['’]s$/, '')) ? upper(text) : text
}

// sentence sets what a program said as a sentence: a capital first, a full stop last. What has its stop was written as
// one and stays as it is, and no stop follows a path or an address at the end, which are there to be copied.
export function sentence(text: string): string {
  const said = text.trim()
  if (/\.["'”’)]*$/.test(said)) return said
  const line = begun(said)
  return !line || /([!?…]|[\\/]\S*)$/.test(line) ? line : `${line}.`
}

// whyOf is what an error says, as a sentence: under the line of a notice that says what did not happen.
export const whyOf = (error: unknown): string => sentence(error instanceof Error ? error.message : String(error))

// closeTo says whether one word is another with at most so many letters wrong, missing or too many.
export function closeTo(a: string, b: string, most: number): boolean {
  if (Math.abs(a.length - b.length) > most) return false
  let row = Array.from({ length: b.length + 1 }, (_, n) => n)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    row = next
  }
  return row[b.length] <= most
}

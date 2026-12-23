// upper begins a sentence with a word that comes in small letters.
export const upper = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)

// listed is a list in a sentence: "a", "a and b", "a, b and c", or with another word than "and".
export function listed(items: readonly string[], word = 'and'): string {
  return items.length < 2 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} ${word} ${items[items.length - 1]}`
}

// Programs are written as they are typed, at the start of a sentence too.
const TYPED = new Set(['brew', 'claude', 'codex', 'forge', 'gh', 'git', 'node', 'npm', 'npx', 'pip', 'uv'])

// sentence sets what a program said as a sentence: a capital first, a full stop last. What has its stop was written as
// one and stays as it is. A program, a file or a name of code at the start is written as it is typed, and no stop follows
// a path or an address at the end, which are there to be copied.
export function sentence(text: string): string {
  const said = text.trim()
  if (/\.["'”’)]*$/.test(said)) return said
  const first = /^[a-z][a-z'’]*(?=[\s,;]|$)/.exec(said)?.[0]
  const line = first && !TYPED.has(first.replace(/['’]s$/, '')) ? upper(said) : said
  return !line || /([!?…]|[\\/]\S*)$/.test(line) ? line : `${line}.`
}

// whyOf is what an error says, as a sentence: under the line of a notice that says what did not happen.
export const whyOf = (error: unknown): string => sentence(error instanceof Error ? error.message : String(error))

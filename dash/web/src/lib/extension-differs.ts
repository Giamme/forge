// What is different of a thing on an extension's card since you allowed it: its command, the words that its tools have for
// your AI, what a tool takes, a chat's first words. An extension asks again when any of it changes, for the digest covers
// all of it, so the card has to say what.
import type { CardKind, CardLine } from './extension-card'

export interface Difference {
  what: string // the part that changed, in words, or by its name in the extension's file
  was?: string // missing when it is new
  now?: string // missing when it is gone
  command?: true // the two are command lines
}

interface Leaf {
  path: string[]
  was: unknown
  now: unknown
}

// The parts that have words of their own, by the kind of line and by their names in the extension's file.
const PARTS: Partial<Record<CardKind, Record<string, string>>> = {
  action: { timeout: 'Seconds it may take' },
  secret: { prefix: 'What stands before it in the header' },
  trigger: { fields: 'What it is given' },
  tool: { description: 'What your AI is told about it', timeout: 'Seconds it may take', input: 'What it takes', action: 'What it runs' },
  app: { icon: 'Its icon', open: 'What its page opens on', detail: 'Its detail pane', drawer: 'Its drawer' },
  agent: { about: 'What it says of itself', file: 'Its instructions', skills: 'Its skills' },
  chat: { agent: 'Who answers', icon: 'Its icon', hello: 'What it says first', start: 'What it is picked for on Home', hint: 'What its composer asks for', starters: 'What it offers to ask', tools: 'The tools it may use' },
  piece: { icon: 'Its icon', when: 'When it shows', height: 'Its height', act: 'What it runs', open: 'What it opens', page: 'What it shows', fields: 'What it is given' },
  model: { about: 'What it says of itself', license: 'Its license', home: 'Its home page', memory: 'The memory it needs, in MB', files: 'Its files' },
  local: { about: 'What it is for', probe: 'How the app knows the program', optional: 'Whether the extension works without it' },
}

// differences are the parts in which two lines of one thing differ: its command as one line, then the others in the order the
// extension's file has them.
export function differences(was: CardLine, now: CardLine): Difference[] {
  const command = now.kind === 'action' && was.code !== now.code
  const parts = leaves(was.of, now.of).filter(({ path }) => !(command && (path[0] === 'run' || path[0] === 'stdin')))
  const found = parts.map((leaf): Difference => ({ what: named(now.kind, leaf), ...sides(words(leaf.was), words(leaf.now)) }))
  if (command) found.unshift({ what: 'Its command', command, ...sides(was.code, now.code, 1) }) // the line has all of it above
  // A line also says what stands elsewhere in the file: how many tools a chat may use.
  return found.length || was.text === now.text ? found : [{ what: 'What this line says', ...sides(was.text, now.text) }]
}

function sides(was: string | undefined, now: string | undefined, around = AROUND): Pick<Difference, 'was' | 'now'> {
  const [before, after] = apart(was, now, around)
  return { ...(before !== undefined && { was: before }), ...(after !== undefined && { now: after }) }
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const isList = (value: unknown): value is (string | number | boolean)[] => Array.isArray(value) && value.every((one) => !isRecord(one))

// leaves walks both side by side to the smallest parts that differ. Of a list only what came and went counts.
function leaves(was: unknown, now: unknown, path: string[] = []): Leaf[] {
  if (was === now || (!isRecord(was) && !isRecord(now) && String(was) === String(now))) return []
  if (isList(was) && isList(now)) {
    const gone = was.filter((one) => !now.includes(one))
    const come = now.filter((one) => !was.includes(one))
    if (gone.length || come.length) return [{ path, was: gone.length ? gone : undefined, now: come.length ? come : undefined }]
    return was.join('\n') === now.join('\n') ? [] : [{ path, was, now }]
  }
  if (isRecord(was) && isRecord(now)) return [...new Set([...Object.keys(was), ...Object.keys(now)])].flatMap((name) => leaves(was[name], now[name], [...path, name]))
  return [{ path, was, now }]
}

function named(kind: CardKind, { path, was, now }: Leaf): string {
  const [part, second] = path
  if (part === 'title' && !second) return 'What it is called'
  if (kind === 'action' && part === 'fields' && second) return `What may stand for {${second}}`
  if (kind === 'tool' && part === 'fields' && second) return `What your AI is told about “${second}”`
  if (kind === 'tool' && part === 'input') {
    if (path.at(-1) === 'required') return 'What a call has to give'
    // A field by its name, one inside another as “frame.width”.
    const field = path.filter((_, i) => path[i - 1] === 'properties').join('.')
    if (field && path.at(-1) === 'description') return `What your AI is told about “${field}”`
    if (field && path.at(-2) === 'properties' && was === undefined) return `It takes “${field}” now`
    if (field && path.at(-2) === 'properties' && now === undefined) return `It no longer takes “${field}”`
    if (field) return `What it takes as “${field}”`
  }
  return PARTS[kind]?.[part] ?? path.join('.')
}

// words is a part as it is read: a list with commas, a tool's field by what is said of it.
function words(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined
  if (isList(value)) return value.join(', ')
  if (!isRecord(value)) return String(value)
  return typeof value.description === 'string' ? value.description : JSON.stringify(value)
}

const AROUND = 4 // the words that stay on either side of a difference

// apart leaves out what both begin and end with, but for a few words, so that the eye finds what is different.
function apart(was: string | undefined, now: string | undefined, around: number): [string | undefined, string | undefined] {
  if (was === undefined || now === undefined) return [was, now]
  const a = was.match(/\S+\s*/g) ?? []
  const b = now.match(/\S+\s*/g) ?? []
  const shorter = Math.min(a.length, b.length)
  let head = 0
  while (head < shorter && a[head].trim() === b[head].trim()) head++
  let tail = 0
  while (tail < shorter - head && a[a.length - 1 - tail].trim() === b[b.length - 1 - tail].trim()) tail++
  const from = head > 2 * around ? head - around : 0
  const upTo = tail > 2 * around ? tail - around : 0
  const cut = (all: string[]) => `${from ? '… ' : ''}${all.slice(from, all.length - upTo).join('').trim()}${upTo ? ' …' : ''}`
  return [cut(a), cut(b)]
}

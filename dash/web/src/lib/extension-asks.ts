// What an extension asks for, sorted for a person to read: the lines of its card (extension-card.ts) under a
// few headings, the commands of each program split into the ones that ask first and the ones that only read.
// Every line of the card is in exactly one place, so sorting leaves nothing out.
import type { CardKind, CardLine } from './extension-card'

export type AskGroupId = 'forge' | 'programs' | 'local' | 'outside' | 'events' | 'tools' | 'adds'

export interface AskGroup {
  id: AskGroupId
  title: string
  lines: CardLine[]
}

const GROUP_OF: Record<CardKind, AskGroupId> = {
  runs: 'forge',
  control: 'forge',
  projects: 'forge',
  notify: 'forge',
  terminal: 'forge',
  capability: 'forge',
  program: 'programs',
  action: 'programs',
  local: 'local',
  call: 'local',
  host: 'outside',
  folder: 'outside',
  secret: 'outside',
  model: 'outside',
  trigger: 'events',
  agent: 'tools',
  chat: 'tools',
  tool: 'tools',
  app: 'adds',
  piece: 'adds',
  place: 'adds',
}

// The headings, in the order they are read: what it sees, what it can run and reach, then what it adds.
const GROUPS: { id: AskGroupId; title: string }[] = [
  { id: 'forge', title: 'Sees and does in Forge' },
  { id: 'programs', title: 'Runs programs' },
  { id: 'local', title: 'Talks to programs on this computer' },
  { id: 'outside', title: 'Network and files' },
  { id: 'events', title: 'Does on its own' },
  { id: 'tools', title: 'With your AI' },
  { id: 'adds', title: 'Adds to the app' },
]

export function askGroups(lines: readonly CardLine[]): AskGroup[] {
  const programs = lines.filter((line) => line.kind === 'program')
  // A trigger names the action it runs by its id: a person reads the action's command line.
  const command = (act: string | undefined) => lines.find((line) => line.kind === 'action' && line.key.startsWith(`action:${act}:`))?.code
  const read = (line: CardLine) => (line.kind === 'trigger' ? { ...line, code: shortLine(command(line.code) ?? line.code ?? '', programs) } : line)
  return GROUPS.map((group) => ({ ...group, lines: lines.filter((line) => GROUP_OF[line.kind] === group.id).map(read) })).filter((group) => group.lines.length > 0)
}

// Talk is what an extension says to one local program: what the card says of the program, and its calls by whether they ask.
export interface Talk {
  program: CardLine
  changes: CardLine[]
  others: CardLine[]
}

export function talksOf(lines: readonly CardLine[]): Talk[] {
  return lines.filter((line) => line.kind === 'local').map((program) => {
    const calls = lines.filter((line) => line.kind === 'call' && line.key.startsWith(`call:${program.key.split(':')[1]}:`))
    return { program, changes: calls.filter((line) => line.tone !== 'reads'), others: calls.filter((line) => line.tone === 'reads') }
  })
}

// Commands are a program's lines: what the card says of the program, and its commands by whether they ask.
export interface Commands {
  programs: CardLine[]
  changes: CardLine[] // each asks first, every time
  reads: CardLine[] // each runs at once
}

export function commandsOf(lines: readonly CardLine[]): Commands {
  const actions = lines.filter((line) => line.kind === 'action')
  return {
    programs: lines.filter((line) => line.kind === 'program'),
    changes: actions.filter((line) => line.tone !== 'reads'),
    reads: actions.filter((line) => line.tone === 'reads'),
  }
}

// toolsOf are the tools it gives an AI, by what a call of one does.
export function toolsOf(lines: readonly CardLine[]): Record<NonNullable<CardLine['tool']>, CardLine[]> {
  const by = (how: CardLine['tool']) => lines.filter((line) => line.tool === how)
  return { asks: by('asks'), own: by('own'), reads: by('reads') }
}

// shortLine is a command line with its program named as the user knows it, for a list whose heading gives
// the program's full path once. A line of another program, or one whose path needs quotes, stays as it is.
export function shortLine(line: string, programs: readonly CardLine[]): string {
  for (const { code } of programs) {
    if (!code || !line.startsWith(`${code} `)) continue
    return `${code.split(/[/\\]/).pop()}${line.slice(code.length)}`
  }
  return line
}

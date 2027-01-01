// How the reviews of a project see its pages, as `forge screens --json` prints it, and commands of it that have ended.
import type { CommandState } from '@/lib/commands'
import type { ProjectScreens } from '@/lib/project-screens'

export const seen = (over: Partial<ProjectScreens> = {}): ProjectScreens => ({
  by: 'files',
  start: null,
  pages: true,
  off: false,
  why: null,
  offer: null,
  browser: '/usr/bin/google-chrome',
  setting: 'auto',
  ...over,
})

export const WHY = "its pages need the project's own server (`npm run dev`), which nobody has allowed forge to start"

// unseen is a project whose pages need its own server, which forge may not start yet; served is the same once it may.
export const unseen = (over: Partial<ProjectScreens> = {}): ProjectScreens => seen({ by: null, why: WHY, offer: 'npm run dev', ...over })
export const served = (start = 'npm run dev'): ProjectScreens => seen({ by: 'server', start, setting: start })

export const prepared = (kind: string, over: Partial<CommandState> = {}): CommandState => ({
  id: 'c1',
  kind,
  line: `forge ${kind}`,
  copy: `forge ${kind}`,
  state: 'prepared',
  output: [],
  prepared: 1,
  timeout: 300,
  ...over,
})

export const ended = (kind: string, exit: number, printed?: unknown): CommandState =>
  prepared(kind, { state: exit ? 'failed' : 'done', exit, output: printed === undefined ? [] : [{ stream: 'out', text: JSON.stringify(printed) }] })

// looked is what `forge screens try --json` prints: nothing but these keys.
export const looked = (...notes: string[][]) => ({
  status: 'ok',
  reason: null,
  images: notes.map((notes, i) => ({ file: i ? `index-390-${i}.png` : 'index-1280.png', commit: 'ebf785f8', route: '/', width: i ? 390 : 1280, notes })),
  loaded: ['index.html'],
  dir: '/state/looks/p1',
})

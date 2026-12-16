// Every panel the app has. The rail lists them (in this order), the layouts place them, and each
// panel's body is its own component (Workbench.tsx keeps the table).
import type { IconName } from '@/components/icons'

export type PanelId =
  | 'needs-you'
  | 'start-run'
  | 'runs'
  | 'projects'
  | 'terminals'
  | 'models'
  | 'harnesses'
  | 'skills'
  | 'agents'
  | 'worktrees'
  | 'disk'

// Where a panel goes when the rail opens it and the layout has no place for it: a dock, or the centre.
export type Home = 'left' | 'right' | 'bottom' | 'center'

export interface PanelDef {
  id: PanelId
  title: string
  icon: IconName
  home: Home
  rail: boolean // listed on the rail
  closable: boolean // a close key in its header (terminals); every panel can be closed from its menu
  summary: string // what it will show, for its empty state
}

export const PANELS: PanelDef[] = [
  { id: 'needs-you', title: 'Needs you', icon: 'inbox', home: 'left', rail: true, closable: false, summary: 'Questions, decisions and plans that wait for you, from every run.' },
  { id: 'runs', title: 'Runs', icon: 'pulse', home: 'center', rail: true, closable: false, summary: 'Every run forge knows about, newest first, with its tasks at a glance.' },
  { id: 'projects', title: 'Projects', icon: 'folder', home: 'right', rail: true, closable: false, summary: 'The repositories your runs worked in.' },
  { id: 'terminals', title: 'Terminals', icon: 'term', home: 'bottom', rail: true, closable: true, summary: 'Shells and harness sessions, inside the app.' },
  { id: 'models', title: 'Models', icon: 'chipset', home: 'right', rail: true, closable: false, summary: 'The models forge routes to, and how each has done.' },
  { id: 'harnesses', title: 'Harnesses', icon: 'blocks', home: 'right', rail: true, closable: false, summary: 'The agent CLIs on this machine, their versions and updates.' },
  { id: 'skills', title: 'Skills', icon: 'book', home: 'right', rail: true, closable: false, summary: 'The skills each harness loads.' },
  { id: 'agents', title: 'Agents', icon: 'person', home: 'right', rail: true, closable: false, summary: 'The agents each harness can run.' },
  { id: 'worktrees', title: 'Worktrees', icon: 'branch', home: 'right', rail: true, closable: false, summary: 'The worktrees runs left behind, and what each holds.' },
  { id: 'disk', title: 'Disk', icon: 'disk', home: 'right', rail: true, closable: false, summary: 'What forge keeps on disk, and what can go.' },
  { id: 'start-run', title: 'Start a run', icon: 'plus', home: 'center', rail: false, closable: false, summary: 'A goal, a repository and a profile: forge plans it from there.' },
]

export const PANEL_BY_ID = Object.fromEntries(PANELS.map((p) => [p.id, p])) as Record<PanelId, PanelDef>

export function isPanelId(value: string): value is PanelId {
  return value in PANEL_BY_ID
}

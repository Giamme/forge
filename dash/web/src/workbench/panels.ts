// Every panel the app has, each declared once. The rail lists those marked rail (in this order), the
// layouts menu lists them all, the layouts place them, and the workbench loads a panel's code (its
// file in src/panels) the first time it opens. Adding a panel is one file there and one entry here.
import type { ComponentType } from 'react'
import type { IconName } from '@/components/icons'

// Where a panel goes when the rail opens it and the layout has no place for it: a dock, or the centre.
export type Home = 'left' | 'right' | 'bottom' | 'center'

export interface PanelProps {
  def: PanelDef
}

export interface PanelDef {
  id: string
  title: string
  icon: IconName
  home: Home
  rail: boolean // listed on the rail
  closable: boolean // a close key in its header (terminals); every panel can be closed from its menu
  needsRun: boolean // shows the selected run: without one it says how to pick one
  summary: string // what it shows, for its empty state and the layouts menu
  load?: () => Promise<{ default: ComponentType<PanelProps> }> // its body; none yet: a placeholder
}

function panel<const Id extends string>(def: Omit<PanelDef, 'id' | 'closable' | 'needsRun'> & Partial<PanelDef> & { id: Id }) {
  return { closable: false, needsRun: false, ...def }
}

export const PANELS = [
  panel({
    id: 'needs-you',
    title: 'Needs you',
    icon: 'inbox',
    home: 'left',
    rail: true,
    summary: 'Questions, decisions and plans that wait for you, from every run.',
    load: () => import('@/panels/needs-you'),
  }),
  panel({
    id: 'runs',
    title: 'Runs',
    icon: 'pulse',
    home: 'center',
    rail: true,
    summary: 'The runs at work first, then the recent ones, each with its tasks at a glance.',
    load: () => import('@/panels/runs'),
  }),
  panel({ id: 'projects', title: 'Projects', icon: 'folder', home: 'right', rail: true, summary: 'The repositories your runs worked in.' }),
  panel({
    id: 'terminals',
    title: 'Terminals',
    icon: 'term',
    home: 'bottom',
    rail: true,
    closable: true,
    summary: 'Shells and harness sessions, inside the app.',
    load: () => import('@/panels/terminals'),
  }),
  panel({ id: 'models', title: 'Models', icon: 'chipset', home: 'right', rail: true, summary: 'The models forge routes to, and how each has done.' }),
  panel({
    id: 'harnesses',
    title: 'Harnesses',
    icon: 'blocks',
    home: 'right',
    rail: true,
    summary: 'The agent CLIs on this machine, their versions and updates.',
    load: () => import('@/panels/harnesses'),
  }),
  panel({ id: 'skills', title: 'Skills', icon: 'book', home: 'right', rail: true, summary: 'The skills each harness loads.' }),
  panel({ id: 'agents', title: 'Agents', icon: 'person', home: 'right', rail: true, summary: 'The agents each harness can run.' }),
  panel({ id: 'worktrees', title: 'Worktrees', icon: 'branch', home: 'right', rail: true, summary: 'The worktrees runs left behind, and what each holds.' }),
  panel({ id: 'disk', title: 'Disk', icon: 'disk', home: 'right', rail: true, summary: 'What forge keeps on disk, and what can go.' }),
  panel({
    id: 'harness',
    title: 'This harness',
    icon: 'inspect',
    home: 'right',
    rail: false,
    summary: 'The harness you picked: where it is, how it was installed, and its update or install, line by line.',
    load: () => import('@/panels/harness'),
  }),
  panel({
    id: 'marketplace',
    title: 'Marketplace',
    icon: 'blocks',
    home: 'center',
    rail: false,
    summary: 'The six harnesses forge works with, installed or not: what each offers with forge, and its sources.',
    load: () => import('@/panels/marketplace'),
  }),
  panel({
    id: 'harness-use',
    title: 'In use',
    icon: 'pulse',
    home: 'bottom',
    rail: false,
    summary: "The terminal sessions and forge's agents that use a harness now: an update waits for them.",
    load: () => import('@/panels/harness-use'),
  }),
  panel({
    id: 'harness-history',
    title: 'History',
    icon: 'list',
    home: 'bottom',
    rail: false,
    summary: 'What the app did to the harnesses: each update and install, from which version to which, and how it ended.',
    load: () => import('@/panels/harness-history'),
  }),
  panel({
    id: 'harness-settings',
    title: 'Update settings',
    icon: 'sliders',
    home: 'bottom',
    rail: false,
    summary: 'Whether the app looks for harness updates once a day, and whether an update waits for your key.',
    load: () => import('@/panels/harness-settings'),
  }),
  panel({
    id: 'start-run',
    title: 'Start a run',
    icon: 'plus',
    home: 'center',
    rail: false,
    summary: 'A goal, a repository and a profile: forge plans it from there.',
    load: () => import('@/panels/start-run'),
  }),
  panel({
    id: 'plan-settings',
    title: 'Plan settings',
    icon: 'sliders',
    home: 'left',
    rail: false,
    summary: "A new run's goal, its repository and the plan's settings: the profile, the planner, how far to decompose.",
    load: () => import('@/panels/plan-settings'),
  }),
  panel({
    id: 'approval',
    title: 'Approval',
    icon: 'check',
    home: 'center',
    rail: false,
    summary: 'The plan forge made for a new run, task by task, to approve and run or to throw away.',
    load: () => import('@/panels/approval'),
  }),
  panel({
    id: 'planner',
    title: 'Planner',
    icon: 'term',
    home: 'bottom',
    rail: false,
    summary: 'What the planner says and does while it plans a new run.',
    load: () => import('@/panels/planner'),
  }),
  panel({
    id: 'every-run',
    title: 'Every run',
    icon: 'map',
    home: 'center',
    rail: false,
    summary: 'Every run forge knows, one block per run, grouped by repository.',
    load: () => import('@/panels/every-run'),
  }),
  panel({
    id: 'run-filters',
    title: 'Filters',
    icon: 'filter',
    home: 'left',
    rail: false,
    summary: 'Which runs Every run brings forward: by state, repository, age, model and review.',
    load: () => import('@/panels/run-filters'),
  }),
  panel({
    id: 'selected-run',
    title: 'Selected run',
    icon: 'target',
    home: 'right',
    rail: false,
    needsRun: true,
    summary: 'The run you picked: its tasks, attempts, findings and time.',
    load: () => import('@/panels/selected-run'),
  }),
  panel({
    id: 'run-map',
    title: 'Run map',
    icon: 'map',
    home: 'center',
    rail: false,
    needsRun: true,
    summary: "The selected run's plan, execution and files, as forge-ui draws them.",
    load: () => import('@/panels/run-map'),
  }),
  panel({
    id: 'tasks',
    title: 'Tasks',
    icon: 'list',
    home: 'center',
    rail: false,
    needsRun: true,
    summary: "The selected run's tasks: where each is, why it waits, and its subtasks.",
    load: () => import('@/panels/tasks'),
  }),
  panel({
    id: 'finish-line',
    title: 'Finish line',
    icon: 'check',
    home: 'center',
    rail: false,
    needsRun: true,
    summary: 'How the selected run ended, and what to do with it now: retro, handoff, export or delete.',
    load: () => import('@/panels/finish-line'),
  }),
  panel({
    id: 'controls',
    title: 'Controls',
    icon: 'sliders',
    home: 'center',
    rail: false,
    needsRun: true,
    summary: "The selected run's controls: its scheduler, its values, and the models of the tasks not started.",
    load: () => import('@/panels/controls'),
  }),
  panel({
    id: 'task-controls',
    title: 'This task',
    icon: 'sliders',
    home: 'right',
    rail: false,
    needsRun: true,
    summary: "The picked task's own controls: its threshold, budget, pin, agents and skills.",
    load: () => import('@/panels/task-controls'),
  }),
  panel({
    id: 'change-log',
    title: 'Change log',
    icon: 'list',
    home: 'right',
    rail: false,
    needsRun: true,
    summary: "The selected run's last changes, from its control.log, with who made each.",
    load: () => import('@/panels/change-log'),
  }),
  panel({
    id: 'session',
    title: 'Session',
    icon: 'term',
    home: 'bottom',
    rail: false,
    needsRun: true,
    summary: "What the picked task's dwarf or reviewer says and does, live, with a line to steer it.",
    load: () => import('@/panels/session'),
  }),
  panel({
    id: 'inspector',
    title: 'Inspector',
    icon: 'inspect',
    home: 'right',
    rail: false,
    needsRun: true,
    summary: 'The selected task or run: every attempt, model, timing, finding and prompt.',
    load: () => import('@/panels/inspector'),
  }),
]

export type PanelId = (typeof PANELS)[number]['id']

export const PANEL_BY_ID = Object.fromEntries(PANELS.map((p) => [p.id, p])) as Record<PanelId, PanelDef>

export function isPanelId(value: string): value is PanelId {
  return Object.hasOwn(PANEL_BY_ID, value)
}

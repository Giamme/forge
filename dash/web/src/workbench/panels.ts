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
  panel({
    id: 'projects',
    title: 'Projects',
    icon: 'folder',
    home: 'left',
    rail: true,
    summary: 'The repositories your runs worked in: their runs, open findings and memory.',
    load: () => import('@/panels/projects'),
  }),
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
  panel({
    id: 'models',
    title: 'Models',
    icon: 'chipset',
    home: 'center',
    rail: true,
    summary: 'How each model did as an implementer: first tries passed, retries, moves up, accepts, time and tokens.',
    load: () => import('@/panels/models'),
  }),
  panel({
    id: 'harnesses',
    title: 'Harnesses',
    icon: 'blocks',
    home: 'right',
    rail: true,
    summary: 'The agent CLIs on this machine, their versions and updates.',
    load: () => import('@/panels/harnesses'),
  }),
  panel({
    id: 'skills',
    title: 'Skills',
    icon: 'book',
    home: 'center',
    rail: true,
    summary: 'The skills on this machine against the harnesses that load each, with updates, removal and the doctor’s result.',
    load: () => import('@/panels/skills'),
  }),
  panel({
    id: 'agents',
    title: 'Agents',
    icon: 'person',
    home: 'left',
    rail: true,
    summary: "Your agents and a repository's: named sets of skills, with instructions, for a task's implementer or reviewer.",
    load: () => import('@/panels/agents'),
  }),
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
    id: 'findings',
    title: 'Findings',
    icon: 'list',
    home: 'center',
    rail: false,
    summary: "Every review finding of the picked project and what happened to it: fix, dismiss, reopen or file them.",
    load: () => import('@/panels/findings'),
  }),
  panel({
    id: 'memories',
    title: 'Memories',
    icon: 'book',
    home: 'right',
    rail: false,
    summary: 'What forge learned in the picked project and gives its dwarves: checks to run, known traps, findings that recur.',
    load: () => import('@/panels/memories'),
  }),
  panel({
    id: 'triage',
    title: 'Triage',
    icon: 'filter',
    home: 'right',
    rail: false,
    summary: "A read-only model's proposals for the picked project's open findings, each to approve or reject.",
    load: () => import('@/panels/triage'),
  }),
  panel({
    id: 'reviewers',
    title: 'Reviewers',
    icon: 'check',
    home: 'center',
    rail: false,
    summary: 'How each model did as a reviewer: its reviews, verdicts, findings, agreement, and how the work it passed held up.',
    load: () => import('@/panels/reviewers'),
  }),
  panel({
    id: 'model',
    title: 'Model',
    icon: 'chipset',
    home: 'right',
    rail: false,
    summary: 'The model picked in Models or Reviewers: by difficulty, what came after its misses, and its runs.',
    load: () => import('@/panels/model'),
  }),
  panel({
    id: 'skill-market',
    title: 'Skill marketplace',
    icon: 'blocks',
    home: 'center',
    rail: false,
    summary: 'What the forge-skills index offers, and what of it is installed here.',
    load: () => import('@/panels/skill-market'),
  }),
  panel({
    id: 'skill-install',
    title: 'Install',
    icon: 'plus',
    home: 'right',
    rail: false,
    summary: 'The marketplace skill you picked: for which harnesses, its dry run, then the install.',
    load: () => import('@/panels/skill-install'),
  }),
  panel({
    id: 'agent-editor',
    title: 'Agent',
    icon: 'person',
    home: 'center',
    rail: false,
    summary: 'The agent picked in Agents, or a new one: its skills, mode, roles, instructions and where it is kept.',
    load: () => import('@/panels/agent-editor'),
  }),
  panel({
    id: 'agent-check',
    title: 'Check',
    icon: 'check',
    home: 'right',
    rail: false,
    summary: "What the picked agent does on each harness, and forge's check of it.",
    load: () => import('@/panels/agent-check'),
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

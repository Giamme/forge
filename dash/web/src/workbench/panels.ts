// Every panel the app has, each declared once. A panel says what it is (its role); the page it is
// opened on decides where that goes (pages.ts): the main area, the detail pane, the drawer. The
// workbench loads a panel's code (its file in src/panels) the first time it opens. Adding a panel is one
// file there and one entry here.
import type { DockviewPanelApi } from 'dockview-react'
import type { ComponentType } from 'react'
import type { IconName } from '@/components/icons'

// Role is what a panel is, which decides the region it lands in when it is opened for the first time
// on a page (contract 2): main, the main area, as a page tab; detail, the detail pane on the right, which
// follows the selection; stream, the drawer at the bottom; tool, the detail pane, as a tab, when asked
// for; nav, the sidebar (an extension's own sidebar view, milestone W).
export type Role = 'main' | 'detail' | 'stream' | 'tool' | 'nav'

export const ROLES: readonly Role[] = ['main', 'detail', 'stream', 'tool', 'nav']

// Scope is what a panel is about, for a panel that shows one project or one run.
export type Scope = 'project' | 'run'

// Home is where an extension's manifest put a panel before roles (panels[].home), still read: center is
// main, right is detail, bottom is stream, left is tool.
export type Home = 'left' | 'right' | 'bottom' | 'center'

export const ROLE_OF_HOME: Record<Home, Role> = { center: 'main', right: 'detail', bottom: 'stream', left: 'tool' }

export interface PanelProps {
  def: PanelDef
  // instance is the panel's own key and parameters, for a panel of a kind with instances (Z19).
  instance?: PanelInstance
  // api is the panel's own in the dock, for a panel that follows where it is (a terminal tile).
  api?: DockviewPanelApi
}

// A panel instance (Z19): one of many panels of one kind, with an id of its own, <kind>:<key>, and its
// own parameters, title and lamp, which an arrangement keeps with it.
export interface PanelInstance {
  id: string
  key: string
  params: Record<string, unknown>
}

export interface PanelDef {
  id: string
  title: string
  icon: IconName
  role: Role
  scope?: Scope
  closable: boolean // a close key in its header (terminals); every panel can be closed from its menu
  needsRun: boolean // shows the selected run: without one it says how to pick one
  summary: string // what it shows, for its empty state and the layouts menu
  load?: () => Promise<{ default: ComponentType<PanelProps> }> // its body; none yet: a placeholder
  minHeight?: number // its group's least height, tab bar included: the window shrinks the others first
  // instances: a kind of panel opened many times over, each <id>:<key> (a terminal tile). The kind
  // itself is never a panel of its own: Add panel and the palette offer its instances' own ways in.
  instances?: true
}

function panel<const Id extends string>(def: Omit<PanelDef, 'id' | 'closable' | 'needsRun'> & Partial<PanelDef> & { id: Id }) {
  return { closable: false, needsRun: false, ...def }
}

export const PANELS = [
  panel({
    id: 'home',
    title: 'Home',
    icon: 'home',
    role: 'main',
    summary: 'One feed: a goal for the next run, what waits for you, the runs at work and the recent results.',
    load: () => import('@/panels/home'),
  }),
  panel({
    id: 'needs-you',
    title: 'Needs you',
    icon: 'inbox',
    role: 'main',
    summary: 'Questions, decisions and plans that wait for you, from every run.',
    load: () => import('@/panels/needs-you'),
  }),
  panel({
    id: 'runs',
    title: 'Runs',
    icon: 'pulse',
    role: 'main',
    summary: 'The runs at work first, then the recent ones, each with its tasks at a glance.',
    load: () => import('@/panels/runs'),
  }),
  panel({
    id: 'projects',
    title: 'Projects',
    icon: 'folder',
    role: 'main',
    summary: 'The repositories your runs worked in: what each does now, how its last runs ended, its open findings and memory.',
    load: () => import('@/panels/projects'),
  }),
  panel({
    id: 'terminals',
    title: 'Terminals',
    icon: 'term',
    role: 'stream',
    closable: true,
    summary: 'Shells and harness sessions, inside the app.',
    load: () => import('@/panels/terminals'),
  }),
  panel({
    // A terminal tile of a Terminals view (Z20): terminal:<id>, one per terminal.
    id: 'terminal',
    title: 'Terminal',
    icon: 'term',
    role: 'main',
    closable: true,
    instances: true,
    summary: 'One terminal, as a tile of a Terminals view.',
    load: () => import('@/panels/terminal-tile'),
  }),
  panel({
    // A task's session as a tile of a view that follows a run (Z22): task-session:<run>.<task>.
    id: 'task-session',
    title: 'Task session',
    icon: 'term',
    role: 'main',
    closable: true,
    instances: true,
    summary: "One task's session, as a tile of a view that follows its run.",
    load: () => import('@/panels/task-session-tile'),
  }),
  panel({
    // Where a panel the app no longer has was (Z26): gone:<its id>, named after it, with a key to remove
    // it. Updates never move things: the place stays until the user takes it away.
    id: 'gone',
    title: 'Gone panel',
    icon: 'close',
    role: 'main',
    closable: true,
    instances: true,
    summary: 'A panel this app no longer has: where it was, until you remove it.',
    load: () => import('@/panels/gone-panel'),
  }),
  panel({
    id: 'models',
    title: 'Models',
    icon: 'chipset',
    role: 'main',
    summary: 'How each model did as an implementer: first tries passed, retries, moves up, accepts, time and tokens.',
    load: () => import('@/panels/models'),
  }),
  panel({
    id: 'harnesses',
    title: 'Harnesses',
    icon: 'blocks',
    role: 'main',
    summary: 'The agent CLIs on this machine, their versions and updates.',
    load: () => import('@/panels/harnesses'),
  }),
  panel({
    id: 'skills',
    title: 'Skills',
    icon: 'book',
    role: 'main',
    summary: 'The skills on this machine against the harnesses that load each, with updates, removal and the doctor’s result.',
    load: () => import('@/panels/skills'),
  }),
  panel({
    id: 'agents',
    title: 'Agents',
    icon: 'person',
    role: 'main',
    summary: "Your agents and a repository's: named sets of skills, with instructions, for a task's implementer or reviewer.",
    load: () => import('@/panels/agents'),
  }),
  panel({
    id: 'extensions',
    title: 'Extensions',
    icon: 'puzzle',
    role: 'main',
    summary: 'The extensions the app found, each with what it adds, its state and the key to turn it on or off; and the ways to get more.',
    load: () => import('@/panels/extensions'),
  }),
  panel({
    id: 'extension-overview',
    title: 'Extension',
    icon: 'puzzle',
    role: 'main',
    summary: 'One extension: what it asks for, where each of its pieces shows, its models, settings, secrets and triggers.',
    load: () => import('@/panels/extension-overview'),
  }),
  panel({
    id: 'extension-problems',
    title: 'Extension problems',
    icon: 'flag',
    role: 'main',
    summary: "What is wrong in an extension's files, and the calls the app refused it.",
    load: () => import('@/panels/extension-problems'),
  }),
  panel({
    id: 'extension-activity',
    title: 'Extension activity',
    icon: 'pulse',
    role: 'main',
    summary: 'What an extension did: the commands it ran, the tools your AI called and what its triggers did, newest first.',
    load: () => import('@/panels/extension-activity'),
  }),
  panel({
    id: 'extension-permissions',
    title: 'Permissions',
    icon: 'lock',
    role: 'detail',
    summary: 'What an extension may see, run and reach, as you allowed it.',
    load: () => import('@/panels/extension-permissions'),
  }),
  panel({
    id: 'worktrees',
    title: 'Worktrees',
    icon: 'branch',
    role: 'main',
    summary: 'The worktrees runs left behind, and what each holds; remove the ones forge says can go.',
    load: () => import('@/panels/worktrees'),
  }),
  panel({
    id: 'disk',
    title: 'Storage',
    icon: 'disk',
    role: 'main',
    summary: 'What forge and the extensions keep on disk, by kind, by project and by run, and what can go.',
    load: () => import('@/panels/disk'),
  }),
  panel({
    id: 'harness',
    title: 'This harness',
    icon: 'inspect',
    role: 'detail',
    summary: 'The harness you picked: where it is, how it was installed, and its update or install, line by line.',
    load: () => import('@/panels/harness'),
  }),
  panel({
    id: 'marketplace',
    title: 'Marketplace',
    icon: 'blocks',
    role: 'main',
    summary: 'The eleven harnesses forge works with, installed or not: what each offers with forge, and its sources.',
    load: () => import('@/panels/marketplace'),
  }),
  panel({
    id: 'harness-use',
    title: 'In use',
    icon: 'pulse',
    role: 'main',
    summary: "The terminal sessions and forge's agents that use a harness now: an update waits for them.",
    load: () => import('@/panels/harness-use'),
  }),
  panel({
    id: 'harness-history',
    title: 'History',
    icon: 'list',
    role: 'main',
    summary: 'What the app did to the harnesses: each update and install, from which version to which, and how it ended.',
    load: () => import('@/panels/harness-history'),
  }),
  panel({
    id: 'harness-settings',
    title: 'Harness defaults',
    icon: 'sliders',
    role: 'main',
    summary: 'What a session you open in each harness starts with, and whether the harnesses are updated by themselves or when you say so.',
    load: () => import('@/panels/harness-settings'),
  }),
  panel({
    id: 'start-run',
    title: 'A new goal',
    icon: 'plus',
    role: 'main',
    summary: 'What the next run should do: a goal to plan or to talk over first, what happens after, and earlier goals to start from.',
    minHeight: 164, // the goal and its settings row: a short window shrinks the Runs below first
    load: () => import('@/panels/start-run'),
  }),
  panel({
    id: 'chat',
    title: 'Chat',
    icon: 'sparkle',
    role: 'main',
    summary: 'A talk with a model you pick, or with an extension. Forge drafts a goal from it when you are ready, and plans it.',
    load: () => import('@/panels/chat'),
  }),
  panel({
    id: 'chats',
    title: 'Chats',
    icon: 'list',
    role: 'main',
    summary: 'Every chat forge keeps, newest first, those with extensions too: open one to go on with it.',
    load: () => import('@/panels/chats'),
  }),
  panel({
    id: 'plan-settings',
    title: 'Plan settings',
    icon: 'sliders',
    role: 'detail',
    summary: "The settings of a new run's plan: the profile, the planner, how far to split the work, and the models of a plan that waits.",
    load: () => import('@/panels/plan-settings'),
  }),
  panel({
    id: 'approval',
    title: 'Approval',
    icon: 'check',
    role: 'main',
    summary: 'The plan forge made for a new run, wave by wave with what each task is told, to approve and run or to throw away.',
    load: () => import('@/panels/approval'),
  }),
  panel({
    id: 'planner',
    title: 'Planner',
    icon: 'term',
    role: 'stream',
    summary: 'What the planner says and does while it plans a new run.',
    load: () => import('@/panels/planner'),
  }),
  panel({
    id: 'findings',
    title: 'Findings',
    icon: 'list',
    role: 'main',
    summary: 'Every review finding of the picked project and what happened to it: fix, dismiss, reopen or file them.',
    load: () => import('@/panels/findings'),
  }),
  panel({
    id: 'memories',
    title: 'Memories',
    icon: 'book',
    role: 'main',
    summary: 'What forge learned in the picked project and tells its agents: checks to run, known traps, findings that recur.',
    load: () => import('@/panels/memories'),
  }),
  panel({
    id: 'triage',
    title: 'Triage',
    icon: 'filter',
    role: 'detail',
    summary: "A read-only model's proposals for the picked project's open findings, each to approve or reject.",
    load: () => import('@/panels/triage'),
  }),
  panel({
    id: 'reviewers',
    title: 'Reviewers',
    icon: 'check',
    role: 'main',
    summary: 'How each model did as a reviewer: its reviews, verdicts, findings, agreement, and how the work it passed held up.',
    load: () => import('@/panels/reviewers'),
  }),
  panel({
    id: 'profiles',
    title: 'Profiles',
    icon: 'list',
    role: 'main',
    summary: 'The model profiles, the one every run uses, and New profile to make your own.',
    load: () => import('@/panels/profiles'),
  }),
  panel({
    id: 'machine-models',
    title: 'Available models',
    icon: 'chipset',
    role: 'main',
    summary: 'Every model this machine can run, as its harnesses list them, with the newest of each family.',
    load: () => import('@/panels/machine-models'),
  }),
  panel({
    id: 'model',
    title: 'Model',
    icon: 'chipset',
    role: 'detail',
    summary: 'The model picked in Models or Reviewers: by difficulty, what came after its misses, and its runs.',
    load: () => import('@/panels/model'),
  }),
  panel({
    id: 'skill-market',
    title: 'Skill marketplace',
    icon: 'blocks',
    role: 'main',
    summary: 'What the forge-skills index offers, and what of it is installed here.',
    load: () => import('@/panels/skill-market'),
  }),
  panel({
    id: 'skill-install',
    title: 'Skill',
    icon: 'book',
    role: 'detail',
    summary: 'The skill you picked: what loads it and where it came from, or how one from the marketplace would install.',
    load: () => import('@/panels/skill-install'),
  }),
  panel({
    id: 'agent-editor',
    title: 'Agent editor',
    icon: 'sliders',
    role: 'main',
    summary: 'The agent picked in Agents, or a new one, to change: its skills, roles, instructions and where it is kept.',
    load: () => import('@/panels/agent-editor'),
  }),
  panel({
    id: 'agent-check',
    title: 'Agent',
    icon: 'person',
    role: 'detail',
    summary: "The agent picked in Agents: its skills and instructions, what it does on each harness, and forge's check.",
    load: () => import('@/panels/agent-check'),
  }),
  panel({
    id: 'settings',
    title: 'Settings',
    icon: 'sliders',
    role: 'tool',
    summary: "The app's settings and forge's, one section at a time.",
    load: () => import('@/panels/settings'),
  }),
  panel({
    id: 'app-settings',
    title: 'The app',
    icon: 'sliders',
    role: 'main',
    summary: "The app's own settings: appearance, permissions, terminals, notifications, layouts and keys, each with where it is kept.",
    load: () => import('@/panels/app-settings'),
  }),
  panel({
    id: 'forge-config',
    title: 'forge configuration',
    icon: 'sliders',
    role: 'main',
    summary: 'Every key of forge’s configuration: what it does, where it comes from, and the command that changes it; the default profile.',
    load: () => import('@/panels/forge-config'),
  }),
  panel({
    id: 'every-run',
    title: 'Every run',
    icon: 'map',
    role: 'main',
    summary: 'Every run forge knows, as one table: what needs you first, with totals, groups and columns you choose.',
    load: () => import('@/panels/every-run'),
  }),
  panel({
    id: 'run-cloud',
    title: 'Cloud',
    icon: 'blocks',
    role: 'main',
    summary: 'Every run floating in 3D, by project, in five layouts: the runs Every run’s filters keep, each one where you drag it.',
    load: () => import('@/panels/run-cloud'),
  }),
  panel({
    id: 'run-filters',
    title: 'Filters',
    icon: 'filter',
    role: 'tool',
    summary: 'Which runs Every run brings forward: by state, repository, age, model and review.',
    load: () => import('@/panels/run-filters'),
  }),
  panel({
    id: 'selected-run',
    title: 'Selected run',
    icon: 'target',
    role: 'detail',
    needsRun: true,
    summary: 'The run you picked: its tasks, tries, findings and time.',
    load: () => import('@/panels/selected-run'),
  }),
  panel({
    id: 'run-map',
    title: 'Run map',
    icon: 'map',
    role: 'main',
    needsRun: true,
    summary: "The selected run drawn, in 3D or flat: its plan wave by wave, and what ran when.",
    load: () => import('@/panels/run-map'),
  }),
  panel({
    id: 'tasks',
    title: 'Tasks',
    icon: 'list',
    role: 'main',
    needsRun: true,
    summary: "The selected run's tasks: the state of each, why it waits, its models, findings and time.",
    load: () => import('@/panels/tasks'),
  }),
  panel({
    id: 'finish-line',
    title: 'Finish line',
    icon: 'check',
    role: 'main',
    needsRun: true,
    summary: 'How the selected run ended, and what to do with it now: its retro, notes, a copy to share, its end.',
    load: () => import('@/panels/finish-line'),
  }),
  panel({
    id: 'controls',
    title: 'Controls',
    icon: 'sliders',
    role: 'main',
    needsRun: true,
    summary: 'What can still change on the selected run: pause or stop it, its rules, and the models of the tasks not started.',
    load: () => import('@/panels/controls'),
  }),
  panel({
    id: 'task-controls',
    title: 'Task',
    icon: 'target',
    role: 'detail',
    needsRun: true,
    summary: 'What happened to the picked task and what to do with it: its review, its tries and how forge runs it.',
    load: () => import('@/panels/task-controls'),
  }),
  panel({
    id: 'change-log',
    title: 'Change log',
    icon: 'list',
    role: 'detail',
    needsRun: true,
    summary: "The selected run's last changes, from its control.log, with who made each.",
    load: () => import('@/panels/change-log'),
  }),
  panel({
    id: 'session',
    title: 'Session',
    icon: 'term',
    role: 'stream',
    needsRun: true,
    summary: "What the picked task's dwarf or reviewer says and does, live, with a line to steer it.",
    load: () => import('@/panels/session'),
  }),
  panel({
    id: 'inspector',
    title: 'Inspector',
    icon: 'inspect',
    role: 'detail',
    needsRun: true,
    summary: 'The selected task or run: every try, model, time, finding and prompt.',
    load: () => import('@/panels/inspector'),
  }),
  panel({
    id: 'project-runs',
    title: 'Runs in this project',
    icon: 'pulse',
    role: 'main',
    scope: 'project',
    summary: 'How the runs of the picked project ended over the last weeks, and the runs themselves, the ones at work first.',
    load: () => import('@/panels/project-runs'),
  }),
  panel({
    // What the tab in front of a project's page has picked: a run, a finding, a worktree.
    id: 'project-detail',
    title: 'Details',
    icon: 'target',
    role: 'detail',
    scope: 'project',
    summary: 'What you picked in the project, in full: a run, a finding or a worktree; beside its memory, who is told what.',
    load: () => import('@/panels/project-detail'),
  }),
  panel({
    id: 'run-changes',
    title: 'Changes',
    icon: 'split',
    role: 'main',
    needsRun: true,
    summary: 'What the selected run changed, the whole of it or one task, with each review finding under its line.',
    load: () => import('@/panels/run-changes'),
  }),
  panel({
    id: 'run-controls',
    title: 'Controls and record',
    icon: 'sliders',
    role: 'main',
    needsRun: true,
    summary: 'What can still change on the selected run, then what stays of it: notes, a copy to share, its end.',
    load: () => import('@/panels/run-controls'),
  }),
  panel({
    id: 'diff',
    title: 'Diff',
    icon: 'split',
    role: 'main',
    needsRun: true,
    summary: "The selected run's changes, the final result's or a task's, with each review finding under the line it names.",
    load: () => import('@/panels/diff'),
  }),
  panel({
    id: 'files',
    title: 'Files',
    icon: 'folder',
    role: 'detail',
    needsRun: true,
    summary: 'The files the selected run touched: by how many tasks, in how many tries, and the findings that name them.',
    load: () => import('@/panels/files'),
  }),
  panel({
    id: 'verification',
    title: 'Verification',
    icon: 'check',
    role: 'main',
    needsRun: true,
    summary: "How the selected run's verification went: the failing tests first, each lane's state and output, and the reruns.",
    load: () => import('@/panels/verification'),
  }),
  panel({
    id: 'conversation',
    title: 'Conversation',
    icon: 'chat',
    role: 'main',
    needsRun: true,
    summary: "What the picked task's dwarf or reviewer said and did, event by event: filter it, search it, go from error to error.",
    load: () => import('@/panels/conversation'),
  }),
  panel({
    id: 'run-chat',
    title: 'Chat of the run',
    icon: 'chat',
    role: 'main',
    needsRun: true,
    summary: 'The chat that started the selected run, a planning chat or an agent in a terminal: read it, open it, go on with it.',
    load: () => import('@/panels/run-chat'),
  }),
]

export type PanelId = (typeof PANELS)[number]['id']

export const PANEL_BY_ID = Object.fromEntries(PANELS.map((p) => [p.id, p])) as Record<PanelId, PanelDef>

export function isPanelId(value: string): value is PanelId {
  return Object.hasOwn(PANEL_BY_ID, value)
}

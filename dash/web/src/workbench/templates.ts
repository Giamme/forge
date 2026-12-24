// The templates a new workspace can start from (Z24). The first are each for a job, and stand panels side by side that
// the app's pages keep apart; then come the earlier app's layouts (Home, Run, Terminals, Review and the rest), so no
// arrangement a user knows is lost. A workspace made from one is kept with a mark naming it, and the first time it is
// shown the template is laid out and kept as its arrangement.
import { add, LAYOUTS, type LayoutDef } from './layouts'

const MARK = 'forge_template'

export const BLANK = 'blank'

export interface Template extends LayoutDef {
  about?: string // what it is for, on its card
  run?: true // its panels show a run: a new one starts with the run at work
}

export const JOB_TEMPLATES: Template[] = [
  {
    id: 'watch',
    name: 'Watch the runs',
    about: 'Every run beside the tasks of the one you pick, what waits for you, and what the picked agent says.',
    run: true,
    docks: { right: ['needs-you', 'inspector'], bottom: ['session', 'terminals'] },
    build(api) {
      add(api, 'runs')
      add(api, 'tasks', { referencePanel: 'runs', direction: 'right' })
      add(api, 'run-map', { referencePanel: 'tasks', direction: 'within' }, { inactive: true })
    },
    size(api) {
      api.getPanel('runs')?.group.api.setSize({ width: api.width * 0.38 })
    },
  },
  {
    id: 'review-desk',
    name: 'Review desk',
    about: 'The changes large, with the checks and the findings beside them and a terminal under them.',
    run: true,
    docks: { bottom: ['terminals', 'conversation'] },
    build(api) {
      add(api, 'diff')
      add(api, 'verification', { referencePanel: 'diff', direction: 'right' })
      add(api, 'files', { referencePanel: 'verification', direction: 'below' })
      add(api, 'findings', { referencePanel: 'files', direction: 'within' }, { inactive: true })
    },
    size(api) {
      api.getPanel('verification')?.group.api.setSize({ width: api.width * 0.3 })
    },
  },
  {
    id: 'session-and-run',
    name: 'Session and run',
    about: 'A harness session of yours beside the tasks, the changes and the map of the run it is about.',
    run: true,
    docks: {},
    build(api) {
      add(api, 'terminals')
      add(api, 'tasks', { referencePanel: 'terminals', direction: 'right' })
      add(api, 'run-changes', { referencePanel: 'tasks', direction: 'within' }, { inactive: true })
      add(api, 'run-map', { referencePanel: 'tasks', direction: 'within' }, { inactive: true })
    },
  },
  {
    id: 'plan-desk',
    name: 'Plan with the project',
    about: 'A goal talked over with a model, with the project’s findings and what forge learned in it beside the chat.',
    docks: { left: ['chats'] },
    build(api) {
      add(api, 'chat')
      add(api, 'findings', { referencePanel: 'chat', direction: 'right' })
      add(api, 'memories', { referencePanel: 'findings', direction: 'below' })
    },
  },
  {
    id: 'second-screen',
    name: 'Second screen',
    about: 'The cloud of every run, what waits for you and the runs at work, to leave open on another monitor.',
    docks: {},
    build(api) {
      add(api, 'run-cloud')
      add(api, 'needs-you', { referencePanel: 'run-cloud', direction: 'right' })
      add(api, 'runs', { referencePanel: 'needs-you', direction: 'below' })
    },
    size(api) {
      api.getPanel('needs-you')?.group.api.setSize({ width: api.width * 0.32 })
    },
  },
  {
    id: 'machine',
    name: 'This machine',
    about: 'The harnesses and what uses each, the worktrees that runs left behind, and the disk.',
    docks: { right: ['harness'] },
    build(api) {
      add(api, 'harnesses')
      add(api, 'harness-use', { referencePanel: 'harnesses', direction: 'right' })
      add(api, 'worktrees', { referencePanel: 'harnesses', direction: 'below' })
      add(api, 'disk', { referencePanel: 'harness-use', direction: 'below' })
    },
  },
]

export const EARLIER_TEMPLATES: Template[] = LAYOUTS

export const TEMPLATE_BY_ID = Object.fromEntries([...EARLIER_TEMPLATES, ...JOB_TEMPLATES].map((t) => [t.id, t])) as Record<string, Template | undefined>

// templateMark is what a workspace made from a template is kept as until it is first shown.
export function templateMark(template: string): Record<string, unknown> {
  return { [MARK]: template }
}

// templateOf is the template a kept workspace still waits for: a template's id, BLANK, or null.
export function templateOf(value: unknown): string | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const id = (value as Record<string, unknown>)[MARK]
  if (typeof id !== 'string') return null
  return id === BLANK || Object.hasOwn(TEMPLATE_BY_ID, id) ? id : null
}

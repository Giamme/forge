// The built-in layouts: what each screen of the boards puts where. A layout is a centre grid of panels
// and up to three docks (left, right, bottom; dockview's edge groups), each a group of tabs. The user
// reshapes any of them; the app keeps each layout's last shape in the settings (Workbench.save) and
// builds it from here only the first time, or after Reset.
import type { DockviewApi } from 'dockview-react'
import { PANEL_BY_ID, type PanelId } from './panels'

export type DockSide = 'left' | 'right' | 'bottom'

export const DOCK_SIDES: DockSide[] = ['left', 'bottom', 'right']

export const DOCK_SIZE: Record<DockSide, number> = { left: 320, right: 300, bottom: 210 }

export const DOCK_ID: Record<DockSide, string> = { left: 'dock-left', right: 'dock-right', bottom: 'dock-bottom' }

export interface LayoutDef {
  id: string
  name: string
  bank?: false // not in the layout bank and its keys: a screen a key opens (New run)
  docks: Partial<Record<DockSide, PanelId[]>> // the first panel of each dock is its active tab
  build: (api: DockviewApi) => void // the centre grid
  // size sets the grid's sizes once the docks are in: a dock added after the grid takes its room from
  // every group of the grid alike.
  size?: (api: DockviewApi) => void
}

function add(api: DockviewApi, id: PanelId, position?: Parameters<DockviewApi['addPanel']>[0]['position'], extra: object = {}) {
  return api.addPanel({ id, component: id, title: PANEL_BY_ID[id].title, position, ...extra })
}

export const LAYOUTS: LayoutDef[] = [
  {
    id: 'home',
    name: 'Home',
    docks: { left: ['needs-you'], right: ['harnesses', 'projects'], bottom: ['terminals'] },
    build(api) {
      add(api, 'start-run')
      add(api, 'runs', { referencePanel: 'start-run', direction: 'below' })
    },
    size(api) {
      api.getPanel('start-run')?.group.api.setSize({ height: 164 }) // the goal and its settings row
    },
  },
  {
    id: 'run',
    name: 'Run',
    docks: { left: ['runs', 'needs-you'], right: ['inspector', 'task-controls', 'change-log'], bottom: ['terminals', 'session', 'conversation'] },
    build(api) {
      add(api, 'tasks')
      add(api, 'run-map', { referencePanel: 'tasks', direction: 'within' }, { inactive: true })
      add(api, 'controls', { referencePanel: 'tasks', direction: 'within' }, { inactive: true })
      add(api, 'finish-line', { referencePanel: 'tasks', direction: 'within' }, { inactive: true })
    },
  },
  {
    id: 'terminals',
    name: 'Terminals',
    docks: { left: ['runs'] },
    build(api) {
      add(api, 'terminals')
    },
  },
  {
    // Start a run's planning chat: the talk in the centre, the past chats on the left. Sending a message
    // from Start a run opens it, and the drafted goal goes from here to New run.
    id: 'chat',
    name: 'Chat',
    bank: false,
    docks: { left: ['chats'] },
    build(api) {
      add(api, 'chat')
    },
  },
  {
    // Board 4: the goal and its settings on the left, the plan to approve in the centre, the planner
    // below. New run opens it, and so does a plan that waits for approval.
    id: 'new-run',
    name: 'New run',
    bank: false,
    docks: { left: ['plan-settings'], bottom: ['planner'] },
    build(api) {
      add(api, 'approval')
    },
  },
  {
    // Board 11: a run to review: its finish line (the run map and the tasks behind it) above its diff
    // and its conversations, its verification and the files it touched on the right.
    id: 'review',
    name: 'Review',
    bank: false,
    docks: { right: ['verification', 'files'] },
    build(api) {
      add(api, 'finish-line')
      add(api, 'run-map', { referencePanel: 'finish-line', direction: 'within' }, { inactive: true })
      add(api, 'tasks', { referencePanel: 'finish-line', direction: 'within' }, { inactive: true })
      add(api, 'diff', { referencePanel: 'finish-line', direction: 'below' })
      add(api, 'conversation', { referencePanel: 'diff', direction: 'within' }, { inactive: true })
    },
    size(api) {
      api.getPanel('finish-line')?.group.api.setSize({ height: 190 })
    },
  },
  {
    // Board 14: the projects on the left, the picked one's findings in the centre, its memory and the
    // triage of its findings on the right.
    id: 'projects',
    name: 'Projects',
    bank: false,
    docks: { left: ['projects'], right: ['memories', 'triage'] },
    build(api) {
      add(api, 'findings')
    },
  },
  {
    // Board 15: implementers above reviewers, the picked model on the right; beside the implementers, the
    // profiles and the models this machine can run.
    id: 'models',
    name: 'Models',
    bank: false,
    docks: { right: ['model'] },
    build(api) {
      add(api, 'models')
      add(api, 'profiles', { referencePanel: 'models', direction: 'within' }, { inactive: true })
      add(api, 'machine-models', { referencePanel: 'models', direction: 'within' }, { inactive: true })
      add(api, 'reviewers', { referencePanel: 'models', direction: 'below' })
    },
    size(api) {
      api.getPanel('reviewers')?.group.api.setSize({ height: 240 })
    },
  },
  {
    // Board 16: the installed skills above the marketplace (which gets less room), the install of the picked one on the right.
    id: 'skills',
    name: 'Skills',
    bank: false,
    docks: { right: ['skill-install'] },
    build(api) {
      add(api, 'skills')
      add(api, 'skill-market', { referencePanel: 'skills', direction: 'below' })
    },
    size(api) {
      // The installed skills can run to hundreds; the marketplace's cards need far less room.
      api.getPanel('skill-market')?.group.api.setSize({ height: 250 })
    },
  },
  {
    // Board 17: the agents on the left, the editor in the centre, the check on the right.
    id: 'agents',
    name: 'Agents',
    bank: false,
    docks: { left: ['agents'], right: ['agent-check'] },
    build(api) {
      add(api, 'agent-editor')
    },
  },
  {
    // Board 18: the worktrees in the centre, the disk on the right.
    id: 'housekeeping',
    name: 'Housekeeping',
    bank: false,
    docks: { right: ['disk'] },
    build(api) {
      add(api, 'worktrees')
    },
  },
  {
    // Board 20: the sections on the left, the app's settings in the centre, forge's configuration on the
    // right.
    id: 'settings',
    name: 'Settings',
    bank: false,
    docks: { left: ['settings'], right: ['forge-config'] },
    build(api) {
      add(api, 'app-settings')
    },
  },
  {
    id: 'harnesses',
    name: 'Harnesses',
    docks: { right: ['harness'] },
    build(api) {
      add(api, 'harnesses')
      add(api, 'marketplace', { referencePanel: 'harnesses', direction: 'within' }, { inactive: true })
      add(api, 'harness-use', { referencePanel: 'harnesses', direction: 'below' })
      add(api, 'harness-history', { referencePanel: 'harness-use', direction: 'right' })
      add(api, 'harness-settings', { referencePanel: 'harness-history', direction: 'within' }, { inactive: true })
    },
  },
]

export const LAYOUT_BY_ID = Object.fromEntries(LAYOUTS.map((l) => [l.id, l])) as Record<string, LayoutDef>

// ensureDock is the dock on side, made (empty, and shown) when the layout has none.
export function ensureDock(api: DockviewApi, side: DockSide) {
  const existing = api.getEdgeGroup(side)
  if (existing) return existing
  const dock = api.addEdgeGroup(side, { id: DOCK_ID[side], initialSize: DOCK_SIZE[side], minimumSize: side === 'bottom' ? 120 : 200 })
  dock.setHeaderPosition('top')
  return dock
}

// topHeaders puts every dock's tabs on top, like a panel's. A dock's tabs face its edge in dockview,
// and a saved layout does not keep "top" (it is the default it leaves out), so a restored layout needs
// this too.
export function topHeaders(api: DockviewApi) {
  for (const side of DOCK_SIDES) {
    const dock = api.getEdgeGroup(side)
    if (dock && dock.getHeaderPosition() !== 'top') dock.setHeaderPosition('top')
  }
}

// clearAll empties the workbench: the grid, floating groups and the docks.
export function clearAll(api: DockviewApi) {
  api.clear()
  for (const side of [...DOCK_SIDES, 'top'] as const) {
    if (api.getEdgeGroup(side)) api.removeEdgeGroup(side)
  }
}

// build lays out layout from scratch.
export function build(api: DockviewApi, layout: LayoutDef) {
  clearAll(api)
  layout.build(api)
  for (const side of DOCK_SIDES) {
    const panels = layout.docks[side]
    if (!panels?.length) continue
    ensureDock(api, side)
    panels.forEach((id, index) => add(api, id, { referenceGroup: DOCK_ID[side] }, { inactive: index > 0 }))
  }
  layout.size?.(api)
  const first = api.getPanel(layout.docks.left?.[0] ?? '') ?? api.panels.find((p) => p.api.location.type === 'grid')
  first?.api.setActive()
}

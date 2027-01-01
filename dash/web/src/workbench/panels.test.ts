// The panel registry (C2): each panel declared once, with the role that decides its region (Z2) and
// what the workbench needs of it.
import { describe, expect, it } from 'vitest'
import { ICON_NAMES } from '@/components/icon-paths'
import { LAYOUTS } from './layouts'
import { isPanelId, PANEL_BY_ID, PANELS, ROLES } from './panels'

describe('the panel registry', () => {
  it('names each panel once, with a title, an icon, a role and what it shows', () => {
    const ids = PANELS.map((p) => p.id)
    expect(new Set(ids).size).toBe(ids.length)
    const titles = PANELS.map((p) => p.title)
    expect(new Set(titles).size).toBe(titles.length)
    for (const panel of PANELS) {
      expect(panel.id).toMatch(/^[a-z][a-z-]*$/)
      expect(panel.title.trim()).toBe(panel.title)
      expect(ICON_NAMES).toContain(panel.icon)
      expect(ROLES).toContain(panel.role)
      expect(panel.summary).toMatch(/^[A-Z].*\.$/)
      expect(PANEL_BY_ID[panel.id]).toBe(panel)
    }
  })

  it('tells a panel id from any other string', () => {
    expect(isPanelId('tasks')).toBe(true)
    expect(isPanelId('toString')).toBe(false)
    expect(isPanelId('nope')).toBe(false)
  })

  it('places only panels it knows in the built-in layouts', () => {
    for (const layout of LAYOUTS) {
      for (const list of Object.values(layout.docks)) for (const id of list ?? []) expect(isPanelId(id), `${layout.id}: ${id}`).toBe(true)
    }
  })

  it("loads each written panel's body from its own file", async () => {
    const written = PANELS.filter((p) => p.load)
    expect(written.map((p) => p.id)).toEqual([
      'home',
      'needs-you',
      'runs',
      'projects',
      'terminals',
      'terminal',
      'task-session',
      'gone',
      'models',
      'harnesses',
      'skills',
      'agents',
      'extensions',
      'extension-overview',
      'extension-problems',
      'extension-activity',
      'extension-permissions',
      'worktrees',
      'disk',
      'harness',
      'marketplace',
      'harness-use',
      'harness-history',
      'harness-settings',
      'start-run',
      'chat',
      'chats',
      'plan-settings',
      'approval',
      'planner',
      'findings',
      'memories',
      'triage',
      'reviewers',
      'profiles',
      'machine-models',
      'model',
      'skill-market',
      'skill-install',
      'agent-editor',
      'agent-check',
      'settings',
      'app-settings',
      'forge-config',
      'every-run',
      'run-cloud',
      'run-filters',
      'selected-run',
      'run-map',
      'tasks',
      'finish-line',
      'controls',
      'task-controls',
      'change-log',
      'session',
      'inspector',
      'project-runs',
      'project-detail',
      'run-changes',
      'run-controls',
      'diff',
      'files',
      'verification',
      'conversation',
      'run-chat',
    ])
    for (const panel of written) {
      const module = await panel.load!()
      expect(typeof module.default, panel.id).toBe('function')
    }
  })
})

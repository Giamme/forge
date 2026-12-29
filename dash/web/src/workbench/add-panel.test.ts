// What Add panel lists: each panel under the part of the app it belongs to, the page's own part first, and the best
// match first once something is typed.
import { describe, expect, it } from 'vitest'
import { lands, panelGroups, partShown } from './add-panel'
import { AREAS, resolve } from './pages'
import { parse } from './address'
import { PANELS } from './panels'
import type { ExtensionPanelDef } from './registry'

const own = PANELS.filter((def) => !def.instances)
const deploys = {
  id: 'ext.harbor.deploys',
  title: 'Deploys',
  icon: 'puzzle',
  role: 'main',
  closable: false,
  needsRun: false,
  summary: 'Where each branch is live.',
  extension: 'harbor',
  extensionName: 'Harbor',
  panel: 'deploys',
} as ExtensionPanelDef

const headings = (groups: { value: string }[]) => groups.map((group) => group.value)
const names = (groups: { items: { title: string }[] }[]) => groups.flatMap((group) => group.items.map((def) => def.title))

describe('the panels Add panel offers', () => {
  it('knows the part of every panel', () => {
    const groups = panelGroups(own, 'home')
    expect(names(groups).sort()).toEqual(own.map((def) => def.title).sort())
    expect(headings(groups)).not.toContain('Others')
    for (const heading of headings(groups)) expect(AREAS.map((area) => area.title)).toContain(heading)
  })

  it('puts the part of the page first, then what the extensions bring, then the others as on the bar', () => {
    const all = [...own, deploys]
    expect(headings(panelGroups(all, 'projects')).slice(0, 4)).toEqual(['Projects', 'From extensions', 'New run', 'Home'])
    expect(headings(panelGroups(all, 'workspaces')).slice(0, 2)).toEqual(['Runs', 'From extensions'])
    const at = (address: string) => partShown(resolve(parse(address)!))
    expect(at('#/projects/p1/findings')).toBe('projects')
    expect(headings(panelGroups(all, at('#/extensions/harbor/deploys')))[0]).toBe('From extensions')
    expect(headings(panelGroups(all, at('#/extensions/manage')))[0]).toBe('Extensions')
  })

  it('finds a panel by its name, by what it shows, by its part and by its extension', () => {
    const all = [...own, deploys]
    expect(names(panelGroups(all, 'home', 'diff'))[0]).toBe('Diff')
    expect(names(panelGroups(all, 'home', 'steer'))).toContain('Session') // "with a line to steer it"
    expect(names(panelGroups(all, 'home', 'library agents'))).toContain('Agents')
    expect(names(panelGroups(all, 'home', 'harbor'))).toEqual(['Deploys'])
    expect(panelGroups(all, 'home', 'zzz')).toEqual([])
  })

  it('says where a panel lands when that is not the main area', () => {
    const by = Object.fromEntries(PANELS.map((def) => [def.id, def]))
    expect(lands(by.tasks)).toBeNull()
    expect(lands(by.inspector)?.words).toBe('detail pane')
    expect(lands(by.session)?.words).toBe('drawer')
  })
})

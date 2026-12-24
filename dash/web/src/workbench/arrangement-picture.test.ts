// The picture of an arrangement: where each group of panels stands, in shares of the page.
import type { SerializedDockview } from 'dockview-react'
import { describe, expect, it } from 'vitest'
import { groupsOf, panelCount, shapeOf, templateArrangement } from './arrangement-picture'
import { EARLIER_TEMPLATES, JOB_TEMPLATES, TEMPLATE_BY_ID, templateMark } from './templates'

const leaf = (id: string, views: string[], size: number, over: object = {}) => ({ type: 'leaf', data: { id, views, activeView: views[0] }, size, ...over })
const panels = (...ids: string[]) => Object.fromEntries(ids.map((id) => [id, { id, contentComponent: id.split(':')[0], title: id }]))
const shape = (over: object, ...ids: string[]) =>
  ({ grid: { root: { type: 'branch', data: [], size: 800 }, width: 1000, height: 800, orientation: 'HORIZONTAL' }, panels: panels(...ids), ...over }) as unknown as SerializedDockview

const round = (n: number) => Math.round(n * 100) / 100
const boxes = (arrangement: SerializedDockview) => groupsOf(arrangement).map(({ x, y, w, h, panels: [front] }) => [front.id, round(x), round(y), round(w), round(h)])

describe('groupsOf', () => {
  it('shares the page out as the grid does: each branch across the one it is in', () => {
    const root = {
      type: 'branch',
      size: 800,
      data: [leaf('a', ['tasks'], 600), { type: 'branch', size: 400, data: [leaf('b', ['diff'], 200), leaf('c', ['files'], 600)] }],
    }
    expect(boxes(shape({ grid: { root, width: 1000, height: 800, orientation: 'HORIZONTAL' } }, 'tasks', 'diff', 'files'))).toEqual([
      ['tasks', 0, 0, 0.6, 1],
      ['diff', 0.6, 0, 0.4, 0.25],
      ['files', 0.6, 0.25, 0.4, 0.75],
    ])
    expect(boxes(shape({ grid: { root: { ...root, data: [leaf('a', ['tasks'], 400), leaf('b', ['diff'], 400)] }, width: 1000, height: 800, orientation: 'VERTICAL' } }, 'tasks', 'diff'))).toEqual([
      ['tasks', 0, 0, 1, 0.5],
      ['diff', 0, 0.5, 1, 0.5],
    ])
  })

  it('stands the docks around the grid, the side ones the whole height, and leaves out what is hidden or empty', () => {
    const grid = { root: { type: 'branch', size: 600, data: [leaf('a', ['tasks'], 700)] }, width: 700, height: 600, orientation: 'HORIZONTAL' }
    const edge = (id: string, views: string[], size: number, visible = true) => ({ size, visible, group: { id, views, activeView: views[0] } })
    expect(boxes(shape({ grid, edgeGroups: { right: edge('r', ['inspector'], 300), bottom: edge('d', ['session'], 200) } }, 'tasks', 'inspector', 'session'))).toEqual([
      ['tasks', 0, 0, 0.7, 0.75],
      ['session', 0, 0.75, 0.7, 0.25],
      ['inspector', 0.7, 0, 0.3, 1],
    ])
    expect(boxes(shape({ grid, edgeGroups: { right: edge('r', ['inspector'], 300, false), bottom: edge('d', [], 200) } }, 'tasks', 'inspector'))).toEqual([['tasks', 0, 0, 1, 1]])
  })

  it('names the panel in front first, by the title the app has for it, and lays a floating one over the page', () => {
    const grid = { root: { type: 'branch', size: 800, data: [{ ...leaf('a', ['tasks', 'run-map'], 1000), data: { id: 'a', views: ['tasks', 'run-map'], activeView: 'run-map' } }] }, width: 1000, height: 800, orientation: 'HORIZONTAL' }
    const floatingGroups = [{ data: { id: 'f', views: ['terminal:t1'], activeView: 'terminal:t1' }, position: { left: 500, top: 80, width: 300, height: 400 } }]
    const [group, over] = groupsOf(shape({ grid, floatingGroups }, 'tasks', 'run-map', 'terminal:t1'))
    expect(group.panels.map((p) => p.title)).toEqual(['Run map', 'Tasks'])
    expect(group.floating).toBeUndefined()
    // One of many of its kind keeps the title it was given.
    expect(over).toMatchObject({ x: 0.5, y: 0.1, w: 0.3, h: 0.5, floating: true, panels: [{ title: 'terminal:t1' }] })
  })
})

describe('shapeOf', () => {
  it('is the template a workspace was made from, until it has been shown', () => {
    const made = shapeOf(templateMark('review-desk'))
    expect(made).toEqual(templateArrangement('review-desk'))
    expect(panelCount(made)).toBe(6)
    expect(shapeOf(templateMark('blank'))).toBeNull()
    expect(shapeOf(null)).toBeNull()
  })

  it('keeps the place of a panel this app does not have', () => {
    const root = { type: 'branch', size: 800, data: [leaf('a', ['ext.gone.board'], 1000)] }
    const kept = shapeOf(shape({ grid: { root, width: 1000, height: 800, orientation: 'HORIZONTAL' } }, 'ext.gone.board'))!
    expect(groupsOf(kept)[0].panels[0].title).toBe('ext.gone.board')
  })
})

describe('the templates', () => {
  it.each([...JOB_TEMPLATES, ...EARLIER_TEMPLATES].map((t) => [t.name, t.id]))('%s fills its page, without a group over another', (_, id) => {
    const groups = groupsOf(templateArrangement(id)!)
    expect(groups.length).toBeGreaterThan(0)
    expect(round(groups.reduce((sum, { w, h }) => sum + w * h, 0))).toBe(1)
    // The middle of each is in no other.
    for (const [i, a] of groups.entries()) {
      const [x, y] = [a.x + a.w / 2, a.y + a.h / 2]
      expect(groups.filter((b, j) => j !== i && x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h)).toEqual([])
    }
  })

  it('have an id each, and the ready ones say what they are for', () => {
    expect(Object.keys(TEMPLATE_BY_ID)).toHaveLength(JOB_TEMPLATES.length + EARLIER_TEMPLATES.length)
    for (const { about } of JOB_TEMPLATES) expect(about).toMatch(/^[A-Z].*\.$/)
  })
})

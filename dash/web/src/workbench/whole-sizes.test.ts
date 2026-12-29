// The sizes a page's layout is kept with: the tiles' whole parts of it, so that laying it out again changes none.
import type { SerializedDockview } from 'dockview-react'
import { afterEach, describe, expect, it } from 'vitest'
import type { TerminalInfo } from '@/lib/terminals'
import { mountWorkbench, type Mounted } from '@/test/workbench'
import { gridOrder } from './terminal-views'
import { withWholeSizes } from './whole-sizes'

let mounted: Mounted | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

type Grid = SerializedDockview['grid']
const leaf = (id: string, size: number, more: object = {}) => ({ type: 'leaf', data: { id, views: [id], activeView: id }, size, ...more })
const branch = (size: number, ...data: object[]) => ({ type: 'branch', size, data })
const grid = (root: object, width = 1000, height = 600) => ({ root, width, height, orientation: 'HORIZONTAL' }) as unknown as Grid
const sizes = (node: unknown): unknown => {
  const { data, size } = node as { data: unknown; size?: number }
  return Array.isArray(data) ? [size, data.map(sizes)] : size
}

describe('withWholeSizes', () => {
  it('gives the tiles of a row and of a column their parts of the gaps back', () => {
    // Three columns with gaps of 10 between them, the second one two tiles high.
    const kept = withWholeSizes(grid(branch(600, leaf('a', 490), branch(240, leaf('b', 295), leaf('c', 295)), leaf('d', 250))))
    const [, columns] = sizes(kept.root) as [number, [number, [number, number[]], number]]
    expect(columns[0] + columns[1][0] + columns[2]).toBeCloseTo(1000)
    expect(columns[0]).toBeCloseTo(490 + 20 / 3)
    expect(columns[1][1]).toEqual([300, 300])
  })

  it('leaves a tile that is hidden the whole size it had, and tiles without gaps as they are', () => {
    expect(sizes(withWholeSizes(grid(branch(600, leaf('a', 995), leaf('b', 400, { visible: false })))).root)).toEqual([600, [1000, 400]])
    expect(sizes(withWholeSizes(grid(branch(600, leaf('a', 700), leaf('b', 300)))).root)).toEqual([600, [700, 300]])
  })
})

describe('a page left and come back to', () => {
  const shell = (id: string): TerminalInfo => ({ id, title: id, command: ['/bin/sh'], dir: '/', opener: 'you', cols: 80, rows: 24, pid: 1, started: '2026-12-21T10:00:00Z', running: true, attached: 1 })

  it('has its tiles at their sizes, however often', () => {
    mounted = mountWorkbench({}, [], '#/terminals')
    const m = mounted
    for (const id of ['w1', 'w2', 'w3']) m.store.openTile(shell(id))
    const widths = () => gridOrder(m.api).map(({ width, height }) => [Math.round(width), Math.round(height)])
    gridOrder(m.api)[0].api.setSize({ width: 500 })
    const before = widths()
    for (let i = 0; i < 5; i++) {
      m.store.go('#/home')
      m.store.go('#/terminals')
    }
    expect(widths()).toEqual(before)
  })
})

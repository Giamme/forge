// The data grid (D4): columns that sort, hide, move and resize and are kept in the settings, one
// selected row and the keyboard to move it, subrows, the filter row, the empty states, and long lists
// drawn only where they show.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import { GridColumnsMenu } from './columns-menu'
import { DataGrid, type GridGroups } from './data-grid'
import { narrowed, noRoom, useDataGrid, type GridColumn } from './grid'

interface Item {
  id: string
  name: string
  size: number
  kind: string
  children?: Item[]
}

const columns: GridColumn<Item>[] = [
  { id: 'name', header: 'Name', accessorFn: (row) => row.name, enableHiding: false, meta: { filter: 'text' } },
  { id: 'size', header: 'Size', accessorFn: (row) => row.size, sortFn: 'basic', meta: { align: 'end' } },
  { id: 'kind', header: 'Kind', accessorFn: (row) => row.kind, meta: { filter: 'select' } },
]

const ITEMS: Item[] = [
  { id: 'b', name: 'beta', size: 20, kind: 'file' },
  { id: 'a', name: 'alpha', size: 30, kind: 'dir', children: [{ id: 'a/1', name: 'alpha one', size: 5, kind: 'file' }] },
  { id: 'c', name: 'gamma', size: 10, kind: 'file' },
]

interface GridProps {
  data?: Item[]
  own?: GridColumn<Item>[]
  groups?: GridGroups<Item>
  opened?: (row: Item) => boolean
  onActivate?: (row: Item) => void
  onTick?: (row: Item) => void
  virtualizeOver?: number
}

const rowId = (row: Item) => row.id
const subRows = (row: Item) => row.children

function Grid({ data = ITEMS, own = columns, groups, opened, onActivate, onTick, virtualizeOver }: GridProps) {
  const table = useDataGrid({ id: 'things', columns: own, data, getRowId: rowId, getSubRows: subRows, opened })
  const [selected, setSelected] = useState<string | null>(null)
  return (
    <div style={{ height: 400 }}>
      <GridColumnsMenu table={table} id="things" />
      <DataGrid
        table={table}
        label="Things"
        selected={selected}
        onSelect={setSelected}
        onActivate={onActivate}
        onTick={onTick}
        filters
        groups={groups}
        virtualizeOver={virtualizeOver}
      />
    </div>
  )
}

// A grid that fills its panel: the name takes what the others leave, and Kind, then Size, may go.
const FILLING: GridColumn<Item>[] = [
  { id: 'name', header: 'Name', accessorFn: (row) => row.name, enableHiding: false, minSize: 200, meta: { grow: true } },
  { id: 'size', header: 'Size', accessorFn: (row) => row.size, size: 100, sortFn: 'basic', meta: { drop: 1 } },
  { id: 'kind', header: 'Kind', accessorFn: (row) => row.kind, size: 100, meta: { drop: 2 } },
]

afterEach(() => {
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

const grid = () => screen.getByLabelText('Things', { selector: 'table' })
const names = () =>
  within(grid())
    .getAllByRole('row')
    .filter((row) => row.hasAttribute('data-row'))
    .map((row) => row.getAttribute('data-row'))
const heads = () => within(grid()).getAllByRole('columnheader').map((head) => head.textContent)

describe('DataGrid', () => {
  it('sorts by a column when its head is clicked, and keeps the sort in the settings', async () => {
    const m = await renderPanel(<Grid />)
    expect(names()).toEqual(['b', 'a', 'c'])
    await userEvent.click(screen.getByRole('button', { name: 'Name' }))
    expect(names()).toEqual(['a', 'b', 'c'])
    expect(screen.getByRole('columnheader', { name: /Name/ })).toHaveAttribute('aria-sort', 'ascending')
    expect(m.saved.get('grid.things')).toEqual({ sort: [{ id: 'name', desc: false }] })
    await userEvent.click(screen.getByRole('button', { name: 'Name' }))
    expect(names()).toEqual(['c', 'b', 'a'])
    expect(screen.getByRole('columnheader', { name: /Name/ })).toHaveAttribute('aria-sort', 'descending')
    // From the head's menu too.
    await userEvent.click(screen.getByRole('button', { name: 'Size column' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Sort ascending' }))
    expect(names()).toEqual(['c', 'b', 'a'])
    expect(m.saved.get('grid.things')).toEqual({ sort: [{ id: 'size', desc: false }] })
  })

  it('hides a column from its menu, and shows it again from Columns', async () => {
    const m = await renderPanel(<Grid />)
    await userEvent.click(screen.getByRole('button', { name: 'Kind column' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Hide column' }))
    expect(heads()).toEqual(['Name', 'Size'])
    expect(m.saved.get('grid.things')).toEqual({ hidden: ['kind'] })
    await userEvent.click(screen.getByRole('button', { name: 'Columns' }))
    // Name always shows, so Columns does not offer to hide it.
    expect(screen.queryByRole('menuitemcheckbox', { name: 'Name' })).toBeNull()
    await userEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'Kind' }))
    expect(heads()).toEqual(['Name', 'Size', 'Kind'])
    expect(m.saved.get('grid.things')).toEqual({ hidden: [] })
  })

  it('moves a column left and right, and Reset puts every column back', async () => {
    const m = await renderPanel(<Grid />)
    await userEvent.click(screen.getByRole('button', { name: 'Name column' }))
    expect(await screen.findByRole('menuitem', { name: 'Move left' })).toHaveAttribute('aria-disabled', 'true')
    await userEvent.click(screen.getByRole('menuitem', { name: 'Move right' }))
    expect(heads()).toEqual(['Size', 'Name', 'Kind'])
    expect(m.saved.get('grid.things')).toEqual({ order: ['size', 'name', 'kind'] })
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
    await userEvent.click(screen.getByRole('button', { name: 'Kind column' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Move left' }))
    expect(heads()).toEqual(['Size', 'Kind', 'Name'])
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
    await userEvent.click(screen.getByRole('button', { name: 'Columns' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Reset columns' }))
    expect(heads()).toEqual(['Name', 'Size', 'Kind'])
    expect(m.saved.get('grid.things')).toEqual({})
  })

  it('resizes a column with the keyboard', async () => {
    const m = await renderPanel(<Grid />)
    const edge = screen.getByRole('separator', { name: 'Width of Size' })
    const before = Number(edge.getAttribute('aria-valuenow'))
    fireEvent.keyDown(edge, { key: 'ArrowRight' })
    expect(Number(screen.getByRole('separator', { name: 'Width of Size' }).getAttribute('aria-valuenow'))).toBe(before + 16)
    expect(m.saved.get('grid.things')).toEqual({ sizes: { size: before + 16 } })
  })

  // The desk is zoomed (90% unless set) while the pointer moves in window pixels: a drag of 90 is 100 on
  // the desk. The width is written once, when the drag ends.
  it('drags a column edge as far as the pointer goes, at the interface size', async () => {
    const m = await renderPanel(<Grid />)
    const edge = () => screen.getByRole('separator', { name: 'Width of Size' })
    fireEvent.pointerDown(edge(), { clientX: 500, button: 0, pointerId: 1 })
    fireEvent.pointerMove(edge(), { clientX: 545, pointerId: 1 })
    expect(edge()).toHaveAttribute('aria-valuenow', '200')
    fireEvent.pointerMove(edge(), { clientX: 590, pointerId: 1 })
    expect(edge()).toHaveAttribute('aria-valuenow', '250')
    expect(m.saved.get('grid.things')).toBeUndefined()
    fireEvent.pointerUp(edge(), { clientX: 590, pointerId: 1 })
    expect(edge()).toHaveAttribute('aria-valuenow', '250')
    expect(m.saved.get('grid.things')).toEqual({ sizes: { size: 250 } })
    fireEvent.doubleClick(edge()) // its own width back
    expect(edge()).toHaveAttribute('aria-valuenow', '150')
  })

  it('gives and takes the room of the next column where the grid fills its panel, down to their narrowest', async () => {
    const m = await renderPanel(<Grid own={FILLING} />)
    const edge = (name: string) => screen.getByRole('separator', { name: `Width of ${name}` })
    fireEvent.keyDown(edge('Size'), { key: 'ArrowRight' })
    expect(m.saved.get('grid.things')).toEqual({ sizes: { size: 116, kind: 84 } })
    // The growing column is never given a width of its own: the next one gives it the room.
    fireEvent.keyDown(edge('Name'), { key: 'ArrowRight' })
    expect(m.saved.get('grid.things')).toEqual({ sizes: { size: 100, kind: 84 } })
    fireEvent.pointerDown(edge('Size'), { clientX: 100, button: 0, pointerId: 1 })
    fireEvent.pointerMove(edge('Size'), { clientX: 400, pointerId: 1 })
    fireEvent.pointerUp(edge('Size'), { clientX: 400, pointerId: 1 })
    expect(m.saved.get('grid.things')).toEqual({ sizes: { size: 136, kind: 48 } })
  })

  it('opens with the columns and sorting the settings kept, as after a restart', async () => {
    await renderPanel(<Grid />, { values: { 'grid.things': { order: ['kind', 'name', 'size'], hidden: ['size'], sort: [{ id: 'size', desc: true }] } } })
    expect(heads()).toEqual(['Kind', 'Name'])
    expect(names()).toEqual(['a', 'b', 'c'])
  })

  it('selects a row with a click, moves it with the keyboard, and opens it with Enter', async () => {
    const opened = vi.fn()
    await renderPanel(<Grid onActivate={opened} />)
    expect(grid()).toHaveAttribute('role', 'treegrid') // a row has subrows
    const row = (id: string) => grid().querySelector(`[data-row="${id}"]`)!
    await userEvent.click(within(row('a') as HTMLElement).getByText('alpha'))
    expect(row('a')).toHaveAttribute('aria-selected', 'true')
    expect(grid()).toHaveAttribute('aria-activedescendant', row('a').id)
    fireEvent.keyDown(grid(), { key: 'ArrowDown' })
    expect(row('c')).toHaveAttribute('aria-selected', 'true')
    expect(row('a')).toHaveAttribute('aria-selected', 'false')
    fireEvent.keyDown(grid(), { key: 'Home' })
    expect(row('b')).toHaveAttribute('aria-selected', 'true')
    fireEvent.keyDown(grid(), { key: 'End' })
    expect(row('c')).toHaveAttribute('aria-selected', 'true')
    fireEvent.keyDown(grid(), { key: 'Enter' })
    expect(opened).toHaveBeenCalledWith(ITEMS[2])
    fireEvent.doubleClick(row('b'))
    expect(opened).toHaveBeenLastCalledWith(ITEMS[0])
  })

  it('opens a row into its subrows with the right arrow and closes it with the left', async () => {
    await renderPanel(<Grid />)
    const row = (id: string) => grid().querySelector(`[data-row="${id}"]`)
    await userEvent.click(within(row('a') as HTMLElement).getByText('alpha'))
    expect(row('a')).toHaveAttribute('aria-expanded', 'false')
    expect(row('a/1')).toBeNull()
    fireEvent.keyDown(grid(), { key: 'ArrowRight' })
    expect(row('a')).toHaveAttribute('aria-expanded', 'true')
    expect(row('a/1')).toHaveAttribute('aria-level', '2')
    fireEvent.keyDown(grid(), { key: 'ArrowRight' }) // into the first subrow
    expect(row('a/1')).toHaveAttribute('aria-selected', 'true')
    fireEvent.keyDown(grid(), { key: 'ArrowLeft' }) // back to its parent
    expect(row('a')).toHaveAttribute('aria-selected', 'true')
    fireEvent.keyDown(grid(), { key: 'ArrowLeft' }) // and closed
    expect(row('a/1')).toBeNull()
    // The key next to the name does it with the mouse.
    await userEvent.click(within(row('a') as HTMLElement).getByRole('button', { name: 'Show its parts' }))
    expect(row('a/1')).not.toBeNull()
  })

  it('keeps a row as open as the user left it when its data comes again', async () => {
    const Live = ({ opened }: Pick<GridProps, 'opened'>) => {
      const [data, setData] = useState(ITEMS)
      return (
        <>
          <button onClick={() => setData(ITEMS.map((item) => ({ ...item, children: item.children?.map((child) => ({ ...child })) })))}>next</button>
          <Grid data={data} opened={opened} />
        </>
      )
    }
    const row = (id: string) => grid().querySelector<HTMLElement>(`[data-row="${id}"]`)
    const fold = (name: string) => userEvent.click(within(row('a')!).getByRole('button', { name }))
    const next = () => userEvent.click(screen.getByRole('button', { name: 'next' }))
    await renderPanel(<Live />)
    await fold('Show its parts')
    await next()
    expect(row('a/1')).not.toBeNull()
    cleanup()
    // One that is open by itself stays closed once the user closed it.
    await renderPanel(<Live opened={(item) => item.id === 'a'} />)
    expect(row('a/1')).not.toBeNull()
    await fold('Hide its parts')
    await next()
    expect(row('a/1')).toBeNull()
  })

  it('filters rows by the words in a column, or by one of its values, and says when none match', async () => {
    await renderPanel(<Grid />)
    await userEvent.type(screen.getByRole('searchbox', { name: 'Filter Name' }), 'gam')
    expect(names()).toEqual(['c'])
    await userEvent.clear(screen.getByRole('searchbox', { name: 'Filter Name' }))
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Filter Kind' }), 'dir')
    expect(names()).toEqual(['a'])
    await userEvent.type(screen.getByRole('searchbox', { name: 'Filter Name' }), 'zzz')
    expect(names()).toEqual([])
    expect(screen.getByText('No row matches the filters')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Clear the filters' }))
    expect(names()).toEqual(['b', 'a', 'c'])
  })

  it('calls a column by its header, with the sentence on what it shows as a hint', async () => {
    const told: GridColumn<Item>[] = [
      { id: 'name', header: 'Name', accessorFn: (row) => row.name, enableHiding: false },
      { id: 'size', header: 'Size', accessorFn: (row) => row.size, sortFn: 'basic', meta: { title: 'Bytes on disk, its folders with it' } },
      { id: 'pick', header: '', accessorFn: (row) => row.kind, meta: { title: 'What to do' } },
    ]
    await renderPanel(<Grid own={told} />)
    expect(screen.getByRole('button', { name: 'Size' })).toHaveAttribute('title', 'Bytes on disk, its folders with it. Press to sort.')
    expect(screen.getByRole('separator', { name: 'Width of Size' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Columns' }))
    expect(await screen.findByRole('menuitemcheckbox', { name: 'Size' })).toHaveAttribute('title', 'Bytes on disk, its folders with it')
    // A header with no words leaves the name to the sentence.
    expect(screen.getByRole('menuitemcheckbox', { name: 'What to do' })).not.toHaveAttribute('title')
  })

  it('leaves out the columns that may go while there is no room for them, and says which', async () => {
    const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(380)
    try {
      const m = await renderPanel(<Grid own={FILLING} />)
      expect(heads()).toEqual(['Name', 'Size']) // 400 with Kind, and 368 to give
      expect(within(grid()).queryByText('file')).toBeNull()
      const key = screen.getByRole('button', { name: 'Columns 1 more' })
      expect(key).toHaveAttribute('title', 'No room now for Kind')
      await userEvent.click(key)
      const kind = await screen.findByRole('menuitemcheckbox', { name: /Kind/ })
      expect(kind).toHaveAttribute('aria-checked', 'false')
      expect(kind).toHaveTextContent('No room now')
      // Asked for, it stays, and the one that matters less than it goes.
      await userEvent.click(kind)
      expect(heads()).toEqual(['Name', 'Kind'])
      expect(m.saved.get('grid.things')).toEqual({ keep: ['kind'] })
      await userEvent.click(screen.getByRole('menuitemcheckbox', { name: /Kind/ }))
      expect(heads()).toEqual(['Name', 'Size'])
      expect(m.saved.get('grid.things')).toEqual({ keep: [], hidden: ['kind'] })
    } finally {
      width.mockRestore()
    }
  })

  it('picks what to leave out by how much it matters, and nothing while the width is not known', () => {
    const some = [
      { id: 'a', width: 200 },
      { id: 'b', width: 100, drop: 1 },
      { id: 'c', width: 100, drop: 3 },
      { id: 'd', width: 100, drop: 2 },
    ]
    expect(noRoom(some, 0)).toEqual([])
    expect(noRoom(some, 500)).toEqual([])
    expect(noRoom(some, 499)).toEqual(['c'])
    expect(noRoom(some, 300)).toEqual(['d', 'c'])
    expect(noRoom(some, 100)).toEqual(['b', 'd', 'c']) // never the one that does not say it may go
    // Two that say one thing together go together.
    expect(noRoom([...some, { id: 'e', width: 100, drop: 3 }], 500)).toEqual(['c', 'e'])
  })

  it('fills the room a wide column leaves with the narrow ones after it', () => {
    const some = [
      { id: 'a', width: 200 },
      { id: 'low', width: 100, drop: 1 },
      { id: 'high', width: 100, drop: 1 },
      { id: 'b', width: 80, drop: 2 },
      { id: 'c', width: 90, drop: 3 },
      { id: 'd', width: 40, drop: 4 },
    ]
    expect(noRoom(some, 390)).toEqual(['low', 'high', 'd']) // the two do not fit, b and c do
    expect(noRoom(some, 330)).toEqual(['low', 'high', 'c']) // then c does not, and d does
    expect(noRoom(some, 400)).toEqual(['b', 'c', 'd']) // what matters most comes first, though more would fit without it
  })

  it('narrows what can be narrower where what stays is too wide, and never what says nothing of it', () => {
    const some = [
      { id: 'name', width: 180 },
      { id: 'state', width: 240, least: 120 },
      { id: 'about', width: 160, least: 100 },
      { id: 'time', width: 76 },
    ]
    expect(narrowed(some, 0)).toEqual({}) // its width is not known yet
    expect(narrowed(some, 656)).toEqual({})
    expect(narrowed(some, 566)).toEqual({ state: 180, about: 130 }) // half of what each can spare
    expect(narrowed(some, 300)).toEqual({ state: 120, about: 100 }) // then the grid scrolls sideways
  })

  it('shows its last column whole in a narrow panel, but for a width that was set', async () => {
    const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(420)
    const own: GridColumn<Item>[] = [
      { id: 'name', header: 'Name', accessorFn: (row) => row.name, minSize: 180, meta: { grow: true } },
      { id: 'kind', header: 'Kind', accessorFn: (row) => row.kind, size: 236, minSize: 120 },
      { id: 'size', header: 'Size', accessorFn: (row) => row.size, size: 76 },
    ]
    const cols = () => [...grid().querySelectorAll('col')].map((col) => col.style.width)
    try {
      await renderPanel(<Grid own={own} />)
      expect(cols()).toEqual(['', '152px', '76px'])
      cleanup()
      await renderPanel(<Grid own={own} />, { values: { 'grid.things': { sizes: { kind: 236 } } } })
      expect(cols()).toEqual(['', '236px', '76px'])
    } finally {
      width.mockRestore()
    }
  })

  it('puts the rows in groups that fold, and the keyboard passes a folded one by', async () => {
    const flat = ITEMS.map(({ children: _, ...row }) => row)
    function Grouped() {
      const [closed, setClosed] = useState<string[]>([])
      return (
        <Grid
          data={flat}
          groups={{
            of: (row) => row.kind,
            head: (kind, rows) => `${kind}, ${rows.reduce((n, row) => n + row.size, 0)} kB`,
            order: ['dir'],
            closed,
            onFold: (kind, to) => setClosed(to ? [kind] : []),
          }}
        />
      )
    }
    await renderPanel(<Grouped />)
    const all = () => [...grid().querySelectorAll('[data-group],[data-row]')].map((line) => line.getAttribute('data-group') ?? line.getAttribute('data-row'))
    expect(all()).toEqual(['dir', 'a', 'file', 'b', 'c'])
    expect(grid()).toHaveAttribute('aria-rowcount', '6')
    const head = screen.getByRole('button', { name: 'file, 30 kB 2' })
    expect(head).toHaveAttribute('aria-expanded', 'true')
    fireEvent.keyDown(grid(), { key: 'Home' })
    fireEvent.keyDown(grid(), { key: 'ArrowDown' })
    expect(grid().querySelector('[data-row="b"]')).toHaveAttribute('aria-selected', 'true')
    await userEvent.click(screen.getByRole('button', { name: 'dir, 30 kB 1' }))
    expect(all()).toEqual(['dir', 'file', 'b', 'c'])
    fireEvent.keyDown(grid(), { key: 'Home' })
    expect(grid().querySelector('[data-row="b"]')).toHaveAttribute('aria-selected', 'true')
    // Sorting keeps the groups and sorts within them.
    await userEvent.click(screen.getByRole('button', { name: 'Size' }))
    await userEvent.click(screen.getByRole('button', { name: 'Size' }))
    expect(all()).toEqual(['dir', 'file', 'c', 'b'])
  })

  it('has one head’s keys as stops at a time, and Left and Right go from head to head', async () => {
    await renderPanel(<Grid />)
    grid().focus()
    await userEvent.tab()
    expect(screen.getByRole('button', { name: 'Name' })).toHaveFocus()
    await userEvent.keyboard('{ArrowRight}')
    expect(screen.getByRole('button', { name: 'Size' })).toHaveFocus()
    await userEvent.tab()
    expect(screen.getByRole('button', { name: 'Size column' })).toHaveFocus()
    await userEvent.tab()
    const edge = screen.getByRole('separator', { name: 'Width of Size' })
    expect(edge).toHaveFocus()
    const width = Number(edge.getAttribute('aria-valuenow'))
    await userEvent.keyboard('{ArrowRight}') // on an edge the arrows are its own
    expect(edge).toHaveAttribute('aria-valuenow', String(width + 16))
    await userEvent.tab()
    expect(screen.getByRole('searchbox', { name: 'Filter Name' })).toHaveFocus()
    await userEvent.tab({ shift: true })
    expect(edge).toHaveFocus()
  })

  it('keeps the arrow keys of a head’s menu in the menu', async () => {
    await renderPanel(<Grid />)
    screen.getByRole('button', { name: 'Size column' }).focus()
    await userEvent.keyboard('{Enter}')
    await screen.findByRole('menuitem', { name: 'Sort ascending' })
    await userEvent.keyboard('{End}')
    await waitFor(() => expect(screen.getByRole('menuitem', { name: 'Hide column' })).toHaveFocus())
  })

  it('has one stop for the keys that fold its groups, and the arrow keys go through them', async () => {
    const flat = ITEMS.map(({ children: _, ...row }) => row)
    function Grouped() {
      const [closed, setClosed] = useState<string[]>([])
      return <Grid data={flat} groups={{ of: (row) => row.kind, head: (kind) => kind, order: ['dir'], closed, onFold: (kind, to) => setClosed(to ? [kind] : []) }} />
    }
    await renderPanel(<Grouped />)
    const [dir, file] = ['dir 1', 'file 2'].map((name) => screen.getByRole('button', { name }))
    expect([dir, file].map((key) => key.tabIndex)).toEqual([0, -1])
    dir.focus()
    await userEvent.keyboard('{ArrowDown}')
    expect(file).toHaveFocus()
    expect([dir, file].map((key) => key.tabIndex)).toEqual([-1, 0])
    await userEvent.keyboard('{ArrowDown}')
    expect(file).toHaveFocus() // the last
    await userEvent.keyboard('{ArrowRight}')
    expect(file).toHaveAttribute('aria-expanded', 'true')
    await userEvent.keyboard('{ArrowLeft}')
    expect(file).toHaveAttribute('aria-expanded', 'false')
    expect(file).toHaveFocus()
    await userEvent.keyboard('{ArrowRight}')
    expect(file).toHaveAttribute('aria-expanded', 'true')
    await userEvent.keyboard('{Home}')
    expect(dir).toHaveFocus()
    dir.blur()
    fireEvent.keyDown(grid(), { key: 'End' }) // Tab comes to the group of the picked row
    await waitFor(() => expect([dir, file].map((key) => key.tabIndex)).toEqual([-1, 0]))
    await userEvent.click(file) // folded, it holds that row all the same
    act(() => file.blur())
    expect([dir, file].map((key) => key.tabIndex)).toEqual([-1, 0])
  })

  it('has what the picked row holds as stops, and Up and Down go on through the rows from there', async () => {
    const linked: GridColumn<Item> = { id: 'name', header: 'Name', cell: ({ row: { original } }) => <a href={`#/${original.id}`}>{original.name}</a> }
    await renderPanel(<Grid own={[linked, ...columns.slice(1)]} />)
    const stops = () => within(grid()).getAllByRole('link').filter((link) => link.tabIndex === 0).map((link) => link.textContent)
    const picked = () => grid().querySelector('[aria-selected="true"]')?.getAttribute('data-row')
    expect(stops()).toEqual(['beta']) // the first, while none is picked
    fireEvent.keyDown(grid(), { key: 'End' })
    await waitFor(() => expect(stops()).toEqual(['gamma']))
    screen.getByRole('link', { name: 'gamma' }).focus()
    await userEvent.keyboard('{ArrowUp}')
    expect(grid()).toHaveFocus()
    expect(picked()).toBe('a')
    await userEvent.keyboard('{ArrowUp}')
    expect(picked()).toBe('b')
    await waitFor(() => expect(stops()).toEqual(['beta']))
    expect(within(grid()).getByRole('button', { name: 'Show its parts' })).toHaveAttribute('tabindex', '-1') // Right and Left do that
  })

  it('leaves the room of its heads over the row the keyboard goes to', async () => {
    const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.tagName === 'THEAD' ? 68 : 36
    })
    try {
      await renderPanel(<Grid />)
      expect(grid().querySelector('tbody')!.style.getPropertyValue('--under')).toBe('68px')
    } finally {
      height.mockRestore()
    }
  })

  it('brings the picked row into sight for who comes to it by the keyboard', async () => {
    const shown: (string | null)[] = []
    HTMLElement.prototype.scrollIntoView = function () {
      shown.push(this.getAttribute('data-row'))
    }
    try {
      await renderPanel(<Grid />)
      grid().focus()
      expect(shown).toEqual([]) // none is picked
      await userEvent.click(screen.getByText('gamma'))
      act(() => grid().blur())
      act(() => grid().focus())
      expect(shown).toEqual(['c'])
    } finally {
      delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView
    }
  })

  it('ticks the row in focus with Space, and draws a column of boxes as narrow as it says', async () => {
    const onTick = vi.fn()
    const boxes: GridColumn<Item> = { id: 'pick', header: '', size: 34, enableSorting: false, enableHiding: false, meta: { title: 'Pick', fixed: true } }
    await renderPanel(<Grid own={[boxes, ...columns]} onTick={onTick} />)
    expect(grid().querySelector('col')).toHaveStyle({ width: '34px' })
    fireEvent.keyDown(grid(), { key: ' ' })
    expect(onTick).not.toHaveBeenCalled() // no row has the focus yet
    fireEvent.keyDown(grid(), { key: 'Home' })
    fireEvent.keyDown(grid(), { key: ' ' })
    expect(onTick).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 'b' }))
  })

  it('leaves the keys in a cell where they are when the columns are made again', async () => {
    function Boxes() {
      const [ticked, setTicked] = useState<string[]>([])
      const pick: GridColumn<Item> = {
        id: 'pick',
        header: 'Pick',
        cell: ({ row: { original } }) => (
          <input type="checkbox" aria-label={`Pick ${original.name}`} checked={ticked.includes(original.id)} onChange={() => setTicked([...ticked, original.id])} />
        ),
      }
      return <Grid own={[pick, ...columns]} />
    }
    await renderPanel(<Boxes />)
    const box = screen.getByRole('checkbox', { name: 'Pick beta' })
    box.focus()
    await userEvent.keyboard(' ')
    expect(screen.getByRole('checkbox', { name: 'Pick beta' })).toBeChecked()
    expect(box).toHaveFocus()
  })

  it('says so when it has no rows', async () => {
    await renderPanel(<Grid data={[]} />)
    expect(screen.getByText('Nothing to show.')).toBeInTheDocument()
  })

  it('draws only the rows in view of a long list, and keeps the keyboard on the whole of it', async () => {
    // jsdom has no layout: the grid's scroller says it is 400 px high, and a row 36 (TanStack Virtual
    // reads the scroller's client size and each drawn row's offset height).
    const height = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(400)
    const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800)
    const box = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.tagName === 'TR' ? 36 : 400
    })
    try {
      const many = Array.from({ length: 5000 }, (_, i) => ({ id: `r${i}`, name: `row ${String(i).padStart(4, '0')}`, size: i, kind: i % 2 ? 'odd' : 'even' }))
      const started = performance.now()
      await renderPanel(<Grid data={many} />)
      const drawn = names()
      expect(drawn.length).toBeGreaterThan(5)
      expect(drawn.length).toBeLessThan(60)
      expect(grid()).toHaveAttribute('role', 'grid')
      expect(grid()).toHaveAttribute('aria-rowcount', '5001')
      // The row that stands for the others is as wide as the head: a column more would take the room of the one that grows.
      const wide = [...grid().querySelectorAll('tr')].map((row) => [...row.children].reduce((sum, cell) => sum + (cell as HTMLTableCellElement).colSpan, 0))
      expect(new Set(wide)).toEqual(new Set([columns.length + 1]))
      // Sorting all 5,000 redraws only what shows.
      await userEvent.click(screen.getByRole('button', { name: 'Name' }))
      await userEvent.click(screen.getByRole('button', { name: 'Name' }))
      expect(names()[0]).toBe('r4999')
      expect(names().length).toBeLessThan(60)
      expect(performance.now() - started).toBeLessThan(5000)
      // End selects the last row of the list, drawn or not (jsdom does not scroll to draw it).
      await userEvent.click(within(grid().querySelector('[data-row="r4999"]') as HTMLElement).getByText('row 4999'))
      fireEvent.keyDown(grid(), { key: 'End' })
      expect(grid().getAttribute('aria-activedescendant')).toMatch(/-row-r0$/)
    } finally {
      height.mockRestore()
      width.mockRestore()
      box.mockRestore()
    }
  })
})

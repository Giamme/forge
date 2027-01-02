// What an extension says of its pieces (piece.state): asked together, for the rows on screen, kept for half
// a minute, asked again when the extension says so, and never waited for.
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { backgroundPage, harbor } from '@/test/pieces'
import { piecesOf, type Piece, type SlotContext } from './extension-pieces'
import { usePieceStates } from './piece-states'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

// Each test has an extension of its own: what one said is kept for the rows that come back.
let extensions = 0
function setUp(answers: Parameters<typeof backgroundPage>[1] = {}) {
  const key = `user:harbor${++extensions}`
  const pieces = piecesOf(
    harbor(
      [
        { id: 'out', slot: 'runs.row', kind: 'mark', title: 'Its deploy' },
        { id: 'ship', slot: 'runs.row', kind: 'key', title: 'Ship it', open: 'deploys' },
      ],
      { key },
    ),
  )
  const page = backgroundPage(key, answers)
  onTestFinished(page.leave)
  return { page, out: pieces[0], ship: pieces[1] }
}

const run = (id: string, project = '/src/api', more: SlotContext = {}): SlotContext => ({ project, run: id, ...more })
const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))

function row(pieces: Piece[], context: SlotContext, onScreen = true) {
  return renderHook((props: { context: SlotContext; onScreen: boolean }) => usePieceStates(pieces, props.context, props.onScreen), { initialProps: { context, onScreen } })
}

describe('the state of a piece', () => {
  it('is asked of the background page, and a piece without one shows as its manifest says', async () => {
    const { page, out, ship } = setUp({ out: ({ run }) => ({ lamp: 'green', text: ` ${run}\n live `, title: 'Deployed', other: 1 }) })
    const { result } = row([out, ship], run('k1'))
    // Nothing waits for the answer.
    expect(result.current).toEqual([undefined, {}])
    await pass(40)
    expect(result.current).toEqual([{ lamp: 'green', text: 'k1 live', title: 'Deployed', hidden: false, disabled: false }, {}])
    expect(page.asked).toEqual([{ piece: 'out', rows: [run('k1')], project: '/src/api' }])
  })

  it('is asked for together for the rows that come at once, a project at a time, 50 to a question', async () => {
    const { page, out } = setUp({ out: ({ run }) => ({ text: run }) })
    const rows = Array.from({ length: 60 }, (_, i) => row([out], run(`k${i}`)))
    const other = row([out], run('other', '/src/web'))
    await pass(40)
    expect(page.asked.map((a) => [a.project, a.rows.length])).toEqual([
      ['/src/api', 50],
      ['/src/api', 10],
      ['/src/web', 1],
    ])
    expect(rows.map((r) => r.result.current[0]?.text)).toEqual(rows.map((_, i) => `k${i}`))
    expect(other.result.current[0]?.text).toBe('other')
  })

  it('draws a row only for an answer that says something new of it', async () => {
    const says: Record<string, string> = { k1: 'one', k2: 'two' }
    const { page, out } = setUp({ out: ({ run }) => ({ text: says[run] }) })
    const drawn: Record<string, number> = { k1: 0, k2: 0 }
    for (const id of ['k1', 'k2']) {
      renderHook(() => {
        drawn[id]++
        return usePieceStates([out], run(id))
      })
    }
    await pass(40)
    const was = { ...drawn }
    act(() => page.changed())
    await pass(40)
    expect(page.asked).toHaveLength(2)
    expect(drawn).toEqual(was)
    says.k2 = 'three'
    act(() => page.changed())
    await pass(40)
    expect(drawn).toEqual({ k1: was.k1, k2: was.k2 + 1 })
  })

  it('is asked for once for a row shown twice, and only while a row is on screen', async () => {
    const { page, out } = setUp({ out: () => ({ text: 'live' }) })
    const one = row([out], run('k1'))
    const two = row([out], run('k1'))
    const away = row([out], run('k2'), false)
    await pass(40)
    expect(page.asked.map((a) => a.rows)).toEqual([[run('k1')]])
    expect([one, two, away].map((r) => r.result.current[0]?.text)).toEqual(['live', 'live', undefined])
    away.rerender({ context: run('k2'), onScreen: true })
    await pass(40)
    expect(page.asked.map((a) => a.rows)).toEqual([[run('k1')], [run('k2')]])
    expect(away.result.current[0]?.text).toBe('live')
  })

  it('is asked for again every half minute while it shows, and not for a window nobody sees', async () => {
    let says = 'one'
    const { page, out } = setUp({ out: () => ({ text: says }) })
    const { result, unmount } = row([out], run('k1'))
    await pass(40)
    says = 'two'
    await pass(29_000)
    expect(page.asked).toHaveLength(1)
    await pass(1_100)
    expect(result.current[0]?.text).toBe('two')
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    await pass(90_000)
    expect(page.asked).toHaveLength(2)
    hidden.mockReturnValue(false)
    document.dispatchEvent(new Event('visibilitychange'))
    await pass(40)
    expect(page.asked).toHaveLength(3)
    unmount()
    await pass(90_000)
    expect(page.asked).toHaveLength(3)
  })

  it('follows a change within a moment, for one piece or for all of them', async () => {
    let says = 'one'
    const { page, out } = setUp({ out: () => ({ text: says }) })
    const { result } = row([out], run('k1'))
    await pass(40)
    says = 'two'
    act(() => page.changed('out'))
    await pass(40)
    expect(result.current[0]?.text).toBe('two')
    act(() => page.changed('another'))
    await pass(40)
    expect(page.asked).toHaveLength(2)
    says = 'three'
    act(() => page.changed())
    await pass(40)
    expect(result.current[0]?.text).toBe('three')
  })

  it('is asked for again at once when it changed while the page was asked, whatever other rows wait for', async () => {
    const other = setUp({ out: () => ({ text: 'live' }) })
    row([other.out], run('k1'))
    const { page, out } = setUp({ out: () => ({ text: 'live' }) })
    const letGo = page.hold()
    row([out], run('k1'))
    await pass(40)
    page.changed()
    await pass(40)
    expect(page.asked).toHaveLength(1)
    letGo()
    await pass(40)
    expect(page.asked).toHaveLength(2)
  })

  it('is asked for again when the rows come back: what the extension said meanwhile was not heard', async () => {
    let says = 'one'
    const { page, out } = setUp({ out: () => ({ text: says }) })
    row([out], run('k1')).unmount()
    const first = row([out], run('k1'))
    await pass(40)
    expect(page.asked).toHaveLength(1)
    first.unmount()
    says = 'two'
    act(() => page.changed('out'))
    await pass(1_000)
    const { result } = row([out], run('k1'))
    // It says what it said until the new answer is here.
    expect(result.current[0]?.text).toBe('one')
    await pass(40)
    expect(result.current[0]?.text).toBe('two')
  })

  it('stays as it was while a slow page answers, also when what the row is about moved on', async () => {
    const { page, out } = setUp({ out: ({ status }) => ({ text: status }) })
    const { result, rerender } = row([out], run('k1', '/src/api', { status: 'running' }))
    await pass(40)
    expect(result.current[0]?.text).toBe('running')
    const answer = page.hold()
    rerender({ context: run('k1', '/src/api', { status: 'done' }), onScreen: true })
    await pass(5_000)
    expect(page.asked).toHaveLength(2)
    expect(result.current[0]?.text).toBe('running')
    answer()
    await pass(1)
    expect(result.current[0]?.text).toBe('done')
  })

  it('is asked for again soon when a question failed, and stays as it was meanwhile', async () => {
    const { page, out } = setUp({ out: () => ({ text: 'live' }) })
    const { result } = row([out], run('k1'))
    await pass(40)
    page.says('out', () => {
      throw new Error('it is only starting')
    })
    act(() => page.changed())
    await pass(40)
    expect([page.asked.length, result.current[0]?.text]).toEqual([2, 'live'])
    await pass(400)
    expect([page.asked.length, result.current[0]?.text]).toEqual([3, 'live'])
    page.says('out', () => ({ text: 'gone' }))
    await pass(1_100)
    expect([page.asked.length, result.current[0]?.text]).toEqual([4, 'gone'])
    await pass(29_000) // an answer is kept as long as any
    expect(page.asked).toHaveLength(4)
  })

  it('is not known yet while the page is only starting, which is not the same as nothing to show', async () => {
    const { page, out } = setUp({ out: () => { throw new Error('it is only starting') } })
    const { result } = row([out], run('k1'))
    await pass(40)
    expect([page.asked.length, result.current[0]]).toEqual([1, undefined])
    page.says('out', () => null)
    await pass(400)
    expect([page.asked.length, result.current[0]]).toEqual([2, null])
  })

  it('shows nothing once the page says no each time, and is asked for as often as any then', async () => {
    const { page, out } = setUp({ out: () => ({ text: 'live' }) })
    const { result } = row([out], run('k1'))
    await pass(40)
    page.says('out', () => {
      throw new Error('it is broken')
    })
    act(() => page.changed())
    await pass(4_600) // at once, after a third of a second, one second, and three
    expect([page.asked.length, result.current[0]?.text]).toEqual([5, 'live'])
    await pass(9_100)
    expect([page.asked.length, result.current[0]]).toEqual([6, null])
    await pass(29_000)
    expect(page.asked).toHaveLength(6)
    await pass(1_200)
    expect(page.asked).toHaveLength(7)
  })

  it('shows nothing when the page says null, says no, or says what no mark can show', async () => {
    const { page, out } = setUp({ out: ({ run }) => (run === 'k1' ? null : { lamp: 'pink', text: { a: 1 }, title: 7, hidden: 'yes', disabled: true }) })
    const one = row([out], run('k1'))
    const two = row([out], run('k2'))
    await pass(40)
    expect(one.result.current).toEqual([null])
    expect(two.result.current).toEqual([{ lamp: undefined, text: undefined, title: '7', hidden: false, disabled: true }])
    page.says('out', () => {
      throw new Error('no network')
    })
    act(() => page.changed())
    await pass(40)
    expect(one.result.current).toEqual([null])
    page.says('out', () => ({ text: 'back' }))
    await pass(1_100)
    expect(one.result.current[0]?.text).toBe('back')
  })

  it('keeps a mark’s words short enough for a row', async () => {
    const { out } = setUp({ out: () => ({ text: 'x'.repeat(80), title: 'y'.repeat(900) }) })
    const { result } = row([out], run('k1'))
    await pass(40)
    expect(result.current[0]).toMatchObject({ text: 'x'.repeat(24), title: 'y'.repeat(200) })
  })
})

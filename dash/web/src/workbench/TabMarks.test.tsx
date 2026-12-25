// The room of a tab's badge: an extension's page says how many there are a moment after its tab is there, and the tabs
// after it stay where they are.
import { act, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearFace, setFace } from '@/lib/panel-face'
import { fakeSocket, Providers, stubFetch } from '@/test/fakes'
import { mountWorkbench, type Mounted } from '@/test/workbench'
import { WorkbenchProvider } from './context'
import { keepLast, lastOf } from './section-last'
import { TabMarks } from './TabMarks'

const PANEL = 'ext.harbor.dock'

let mounted: Mounted | undefined
beforeEach(() => {
  localStorage.clear()
  vi.useFakeTimers()
})
afterEach(() => {
  act(() => clearFace(PANEL))
  mounted?.unmount()
  mounted = undefined
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

// says is what the page of the panel tells of its badge.
const says = (badge?: string) =>
  act(() => setFace(PANEL, { extension: 'Harbor', keys: [], commands: [], badge, press: vi.fn(), run: vi.fn(), focus: vi.fn() }))

// tab draws the marks of the panel's tab on a project's page. It answers what stands there: the badge, or in brackets
// the one whose room is kept.
function tab() {
  stubFetch({ '/app/prefs': {} })
  mounted = mountWorkbench({}, [], '#/projects/shop')
  const { container } = render(
    <Providers socket={fakeSocket()} prefs={mounted.prefs}>
      <WorkbenchProvider store={mounted.store}>
        <TabMarks panel={PANEL} />
      </WorkbenchProvider>
    </Providers>,
  )
  return () => {
    const mark = container.querySelector('[data-slot=panel-marks] > span')
    return mark && (mark.classList.contains('invisible') ? `(${mark.textContent})` : mark.textContent)
  }
}
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms))

describe('the badge of an extension’s tab', () => {
  it('has its room from the start where it had one for this project the last time', () => {
    keepLast(PANEL, 'shop', { badge: '3' })
    const shows = tab()
    expect(shows()).toBe('(3)')
    says() // its page is there, and still reads
    expect(shows()).toBe('(3)')
    says('4')
    expect(shows()).toBe('4')
  })

  it('goes by the project that the page is about, and has no room for one without, nor for one that is new', () => {
    keepLast(PANEL, 'kiln', { badge: '3' })
    keepLast(PANEL, 'shop', { badge: '' })
    const shows = tab()
    const visit = (project: string) => act(() => mounted!.store.go(`#/projects/${project}`))
    expect(shows()).toBeNull()
    wait(2000)
    visit('kiln')
    expect(shows()).toBe('(3)')
    visit('new')
    expect(shows()).toBeNull()
    visit('kiln') // left before its page had the time to read
    expect(shows()).toBe('(3)')
  })

  it('gives the room back once its page has had the time to read, and that is what counts the next time', () => {
    keepLast(PANEL, 'shop', { badge: '3' })
    const shows = tab()
    says()
    wait(1999)
    expect([shows(), lastOf(PANEL, 'shop').badge]).toEqual(['(3)', '3'])
    wait(1)
    expect([shows(), lastOf(PANEL, 'shop').badge]).toEqual([null, ''])
    says('12') // a workflow broke since
    expect([shows(), lastOf(PANEL, 'shop').badge]).toEqual(['12', '12'])
    says()
    expect([shows(), lastOf(PANEL, 'shop').badge]).toEqual([null, ''])
  })
})

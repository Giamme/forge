// The bar of the search within the page: it takes the keys and gives them back, says how many places there are and which one
// is seen, and leaves that one free.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useRef, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useOverscan } from '@/lib/finding'
import { fakeSocket, Providers, stubFetch } from '@/test/fakes'
import { mountWorkbench, type Mounted } from '@/test/workbench'
import { WorkbenchProvider } from './context'
import { FindBar } from './FindBar'

let mounted: Mounted | undefined
let match = new DOMRect(10, 200, 30, 10) // where the one that one is at stands

beforeEach(() => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 800, 600))
  Range.prototype.getBoundingClientRect = () => match
})
afterEach(() => {
  cleanup()
  mounted?.unmount()
  mounted = undefined
  Reflect.deleteProperty(Range.prototype, 'getBoundingClientRect')
  match = new DOMRect(10, 200, 30, 10)
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function Page({ children }: { children: ReactNode }) {
  const page = useRef<HTMLDivElement>(null)
  return (
    <div ref={page}>
      <div className="dv-content-container">
        <button>In the page</button>
        {children}
      </div>
      <FindBar page={page} />
    </div>
  )
}

function show(children: ReactNode = [<p key="1">a run</p>, <p key="2">the run</p>]) {
  stubFetch({ '/app/prefs': {} })
  const m = (mounted = mountWorkbench())
  render(
    <Providers socket={fakeSocket()} prefs={m.prefs}>
      <WorkbenchProvider store={m.store}>
        <Page>{children}</Page>
      </WorkbenchProvider>
    </Providers>,
  )
  return m
}

const settled = () => act(() => new Promise((done) => setTimeout(done, 10)))
async function open(m: Mounted) {
  act(() => m.store.run({ kind: 'find' }))
  await settled()
  return screen.getByRole<HTMLInputElement>('textbox', { name: 'Find on this page' })
}
async function type(field: HTMLElement, words: string) {
  fireEvent.change(field, { target: { value: words } })
  await settled()
}
async function key(field: HTMLElement, name: string, more: object = {}) {
  fireEvent.keyDown(field, { key: name, ...more })
  await settled()
}
const says = () => document.querySelector('[data-slot=find-bar] [aria-live]')!.textContent

describe('the bar of the search', () => {
  it('takes the keys, goes from match to match with Enter, and gives the keys back at Escape', async () => {
    const m = show()
    expect(screen.queryByRole('search')).toBeNull()
    screen.getByRole('button', { name: 'In the page' }).focus()
    const field = await open(m)
    expect(field).toHaveFocus()
    expect(says()).toBe('')
    expect(screen.getByRole('button', { name: 'The next one' })).toBeDisabled()
    await type(field, 'run')
    expect(says()).toBe('1 of 2')
    await key(field, 'Enter')
    expect(says()).toBe('2 of 2')
    await key(field, 'Enter')
    expect(says()).toBe('1 of 2')
    await key(field, 'Enter', { shiftKey: true })
    expect(says()).toBe('2 of 2')
    fireEvent.click(screen.getByRole('button', { name: 'The one before' }))
    await settled()
    expect(says()).toBe('1 of 2')
    act(() => m.store.run({ kind: 'find-next' }))
    await settled()
    expect(says()).toBe('2 of 2')
    await key(field, 'Escape')
    expect(screen.queryByRole('search')).toBeNull()
    expect(screen.getByRole('button', { name: 'In the page' })).toHaveFocus()
  })

  it('has its words picked when it is asked for again', async () => {
    const m = show()
    const field = await open(m)
    await type(field, 'run')
    screen.getByRole('button', { name: 'In the page' }).focus()
    await open(m)
    expect(field).toHaveFocus()
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, 3])
  })

  it('does not take Enter for a step while a word is put together', async () => {
    const m = show()
    const field = await open(m)
    await type(field, 'run')
    await key(field, 'Enter', { isComposing: true })
    expect(says()).toBe('1 of 2')
  })

  it('leaves the caret in the field when one of its keys is pressed', async () => {
    const field = await open(show())
    expect(fireEvent.mouseDown(screen.getByRole('button', { name: 'Close the search' }))).toBe(false)
    expect(fireEvent.mouseDown(field)).toBe(true)
  })

  it('leaves Enter to its keys, and closes at once at Escape from any of them', async () => {
    const m = show(<p>run, run, run</p>)
    const user = userEvent.setup()
    await type(await open(m), 'run')
    await user.tab()
    expect(screen.getByRole('button', { name: 'The one before' })).toHaveFocus()
    await user.keyboard('{Enter}')
    await settled()
    expect(says()).toBe('3 of 3')
    act(() => m.store.search.close())

    await open(m)
    await user.tab()
    expect(await screen.findByText('The one before', undefined, { timeout: 2000 })).toBeVisible() // the tip, which closes at Escape too
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('search')).toBeNull()
  })

  it('says when there is none', async () => {
    const field = await open(show())
    await type(field, 'walk')
    expect(says()).toBe('No match')
    expect(screen.getByRole('button', { name: 'The one before' })).toBeDisabled()
  })

  it('goes to words that come only later, as while the page loads, unless the person has gone on in the page', async () => {
    const m = show(<p>Nothing yet</p>)
    const text = screen.getByText('Nothing yet').firstChild as Text
    const comes = async (words: string) => {
      text.data = words
      await act(() => vi.waitFor(() => expect(says()).not.toBe('No match')))
      await settled()
    }
    const field = await open(m)
    await type(field, 'run')
    expect(says()).toBe('No match')
    await comes('one run, two runs')
    expect(says()).toBe('1 of 2')
    await type(field, 'task')
    expect(says()).toBe('No match')
    screen.getByRole('button', { name: 'In the page' }).focus()
    await comes('one task')
    expect(says()).toBe('1')
  })

  it('says that there may be more where a long list draws a part of its rows, all of them while one searches', async () => {
    function List({ rows, name }: { rows: number; name: string }) {
      return <p data-testid={name}>row{useOverscan(rows, 12)}</p>
    }
    const m = show([<List key="1" rows={5000} name="long" />, <List key="2" rows={300} name="short" />])
    expect(screen.getByTestId('long')).toHaveTextContent('row12')
    const field = await open(m)
    await type(field, 'row')
    expect(screen.getByTestId('short')).toHaveTextContent('row2000')
    expect(says()).toBe('1 of 2+')
    await type(field, 'nothing')
    expect(says()).toBe('No match nearby')
    await key(field, 'Escape')
    expect(screen.getByTestId('long')).toHaveTextContent('row12')
  })

  it('says that the page of an extension that does not answer cannot be searched', async () => {
    const m = show()
    vi.spyOn(m.store, 'front').mockReturnValue({ box: document.body, ask: () => Promise.reject(new Error('no answer')) })
    const field = await open(m)
    await type(field, 'theirs')
    expect(says()).toBe('Cannot be searched')
  })

  it('stands aside of the match that it would cover, and nowhere else', async () => {
    for (const [name, value] of Object.entries({ offsetParent: document.body, offsetLeft: 460, offsetTop: 38, offsetWidth: 320, offsetHeight: 40 })) {
      vi.spyOn(HTMLElement.prototype, name as 'offsetLeft', 'get').mockReturnValue(value as number)
    }
    // The page is drawn at 90%: the bar, 40 of the page's pixels high, stands at 414 to 702 and 34 to 70 on the screen.
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return this.matches('[data-slot=find-bar]') ? new DOMRect(414, 34.2, 288, 36) : new DOMRect(0, 0, 800, 600)
    })
    const field = await open(show())
    const aside = () => Math.round(parseFloat(document.querySelector<HTMLElement>('[data-slot=find-bar]')!.style.translate))
    await type(field, 'ru')
    expect(aside()).toBe(0)
    match = new DOMRect(500, 60, 30, 10)
    await key(field, 'Enter')
    expect(aside()).toBe(Math.round(-(702 - 500 + 12) / 0.9))
    match = new DOMRect(20, 60, 600, 10) // as wide as all that: no room beside it
    await key(field, 'Enter')
    expect(aside()).toBe(0)
  })
})

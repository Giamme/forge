// What other programs change too: read again when its page opens, when the person comes back, and after a change.
import { act, fireEvent, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderPanel } from '@/test/panel'
import { lookAgain, RAN, useFresh, YOUNG } from './fresh'
import { obj, str } from './shape'

const Answer = obj('answer', { said: str })

function Shown({ version }: { version?: number }) {
  const [live] = useFresh('/app/file', Answer, version)
  return <p>{live.value?.said ?? 'reading'}</p>
}

// render shows the answer beside a terminal of the app. says is what the file holds, now() how late it is.
async function render(ui = <Shown />) {
  let said = 'old'
  const h = await renderPanel(
    <>
      {ui}
      <div className="xterm">
        <textarea aria-label="Terminal" />
        <button type="button">In the terminal</button>
      </div>
      <button type="button">On the page</button>
    </>,
    { routes: { 'GET /app/file': () => ({ said }) } },
  )
  await screen.findByText('old')
  const start = Date.now()
  const clock = vi.spyOn(Date, 'now').mockReturnValue(start)
  return {
    ...h,
    says: (next: string) => (said = next),
    later: (ms: number) => clock.mockReturnValue(start + ms),
    asked: () => h.fetch.mock.calls.filter(([path]) => path === '/app/file').length,
    settled: () => act(() => new Promise((resolve) => setTimeout(resolve, 80))),
  }
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('what other programs change too', () => {
  it('is read again when its page opens again, and what it said stays until then', async () => {
    const h = await render()
    h.says('new')
    h.later(YOUNG + 1)
    h.comeBack()
    expect(screen.getByText('old')).toBeInTheDocument() // no word of reading in between
    expect(await screen.findByText('new')).toBeInTheDocument()
    expect(h.asked()).toBe(2)
  })

  it('is not read at each step of a person who goes through the pages', async () => {
    const h = await render()
    h.later(YOUNG / 2)
    h.comeBack()
    h.comeBack()
    await h.settled()
    expect(h.asked()).toBe(1)
  })

  it('is read again when the window is in front again, not while nobody can see it', async () => {
    const h = await render()
    h.says('new')
    h.later(YOUNG + 1)
    const seen = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    fireEvent(document, new Event('visibilitychange'))
    await h.settled()
    expect(h.asked()).toBe(1)
    seen.mockReturnValue('visible')
    fireEvent(document, new Event('visibilitychange'))
    fireEvent(window, new Event('focus')) // a browser says both: it is read once
    expect(await screen.findByText('new')).toBeInTheDocument()
    expect(h.asked()).toBe(2)
  })

  it('is read again when the keys leave a terminal of the app for the page', async () => {
    const h = await render()
    h.says('new')
    h.later(YOUNG + 1)
    act(() => screen.getByLabelText('Terminal').focus())
    act(() => screen.getByRole('button', { name: 'In the terminal' }).focus())
    await h.settled()
    expect(h.asked()).toBe(1)
    act(() => screen.getByRole('button', { name: 'On the page' }).focus())
    expect(await screen.findByText('new')).toBeInTheDocument()
  })

  it('is read again a moment after a line was entered in a terminal of the app, which keeps its keys to itself', async () => {
    const h = await render()
    h.says('new')
    h.later(YOUNG + 1)
    const terminal = screen.getByLabelText('Terminal')
    terminal.addEventListener('keydown', (event) => event.stopPropagation())
    fireEvent.keyDown(screen.getByRole('button', { name: 'On the page' }), { key: 'Enter' })
    fireEvent.keyDown(terminal, { key: 'a' })
    fireEvent.keyDown(terminal, { key: 'Enter' })
    expect(await screen.findByText('new', undefined, { timeout: RAN + 1000 })).toBeInTheDocument()
    expect(h.asked()).toBe(2)
  })

  it('is read again after a line in a terminal also where it was read just before that', async () => {
    const h = await render()
    h.says('new')
    h.later(YOUNG / 2)
    fireEvent.keyDown(screen.getByLabelText('Terminal'), { key: 'Enter' })
    expect(await screen.findByText('new', undefined, { timeout: RAN + 1000 })).toBeInTheDocument()
    expect(h.asked()).toBe(2)
  })

  it('is read again after a change of the app, however new it is', async () => {
    const h = await render()
    h.says('new')
    h.later(1)
    lookAgain()
    expect(await screen.findByText('new')).toBeInTheDocument()
    expect(h.asked()).toBe(2)
  })

  it('is read once after a change that the page reads again by itself', async () => {
    function Page() {
      const [version, setVersion] = useState(0)
      return (
        <>
          <Shown version={version} />
          <button
            type="button"
            onClick={() => {
              setVersion((n) => n + 1)
              lookAgain()
            }}
          >
            Change
          </button>
        </>
      )
    }
    const h = await render(<Page />)
    h.says('new')
    h.later(1)
    fireEvent.click(screen.getByRole('button', { name: 'Change' }))
    expect(await screen.findByText('new')).toBeInTheDocument()
    await h.settled()
    expect(h.asked()).toBe(2)
  })
})

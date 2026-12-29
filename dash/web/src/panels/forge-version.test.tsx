// Forge at the top of About: which one it is, what is known of a newer one, and the keys that fetch it, skip it, start it or
// look for it, each only where it does something.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { setAsked, useAsked } from '@/lib/quit'
import { appWindow } from '@/test/app-window'
import { FakeWebSocket } from '@/test/fakes'
import { withForge } from '@/test/harnesses'
import { renderPanel } from '@/test/panel'
import { ForgeVersion } from './forge-version'

afterEach(() => {
  act(() => setAsked(null))
  cleanup()
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

const Asked = () => <output>{useAsked()}</output>

async function show(report?: ReturnType<typeof withForge>, routes: Record<string, unknown> = {}) {
  const m = await renderPanel(
    <>
      <ForgeVersion />
      <Asked />
    </>,
    { routes },
  )
  m.event('status', { version: '0.24', forge: { state: 'found' } })
  if (report) m.event('harnesses', report)
  return { ...m, part: document.querySelector<HTMLElement>('[data-slot=forge-version]')! }
}
const keys = (part: HTMLElement) => within(part).queryAllByRole('button').map((key) => key.textContent)
const whatIsNew = (part: HTMLElement) => within(part).queryByRole('link')?.getAttribute('href')
const release = (version: string) => `https://github.com/Giamme/forge/releases/tag/v${version}`

describe('Forge in About', () => {
  it('offers the version that is out, with what is new in it, and the exact lines of the update first', async () => {
    const asked: unknown[] = []
    const m = await show(withForge(), {
      'POST /app/commands': (body: unknown) => {
        asked.push(body)
        return { id: 'c1', kind: 'harness.update', line: 'npm cache add @giamme/forge@0.25', steps: ['npm cache add @giamme/forge@0.25', 'npm install -g @giamme/forge@0.25', 'forge install', 'forge dash install --yes'], output: [], state: 'prepared' }
      },
    })
    expect(m.part).toHaveTextContent('Forge 0.24')
    expect(m.part).toHaveTextContent('0.25 is out. What is new')
    expect(whatIsNew(m.part)).toBe(release('0.25'))
    expect(keys(m.part)).toEqual(['Update…', 'Skip'])
    fireEvent.click(within(m.part).getByRole('button', { name: 'Update…' }))
    const question = await screen.findByRole('alertdialog', { name: 'Update Forge to 0.25?' })
    await waitFor(() => expect(question).toHaveTextContent('forge dash install --yes'))
    expect(asked).toEqual([{ kind: 'harness.update', harness: 'forge' }])
    expect(m.fetch.mock.calls.some(([path]) => String(path).endsWith('/run'))).toBe(false) // nothing runs before the yes
  })

  it('skips a version, says so, and still brings it when asked', async () => {
    const m = await show(withForge())
    fireEvent.click(within(m.part).getByRole('button', { name: 'Skip' }))
    await waitFor(() => expect(m.saved.get('harness.skip.forge')).toBe('0.25'))
    expect(m.part).toHaveTextContent('0.25 is out. You skipped it.')
    expect(keys(m.part)).toEqual(['Update…'])
    m.event('harnesses', withForge({}, { version: '0.26' }))
    expect(m.part).toHaveTextContent('0.26 is out.')
    expect(keys(m.part)).toEqual(['Update…', 'Skip'])
  })

  it('looks for one when asked, and says as of when there is none', async () => {
    const m = await show(withForge({}, { version: '0.24', state: 'current' }))
    expect(m.part).toHaveTextContent('There is no newer one, as of 9 min ago. What is in it')
    expect(whatIsNew(m.part)).toBe(release('0.24'))
    fireEvent.click(within(m.part).getByRole('button', { name: 'Check for updates' }))
    await waitFor(() => expect(m.fetch.mock.calls.some(([path, init]) => path === '/app/harnesses/check' && init?.method === 'POST')).toBe(true))
    m.event('harnesses', { ...withForge(), checking: true })
    expect(m.part).toHaveTextContent('Looking for a newer one…')
  })

  it('says how old its answer is when nothing answers now', async () => {
    const m = await show(withForge({}, { version: '0.24', state: 'current', checked: Date.now() - 50 * 3_600_000, detail: 'not checked again: npm could not be reached' }))
    expect(m.part).toHaveTextContent('There is no newer one, as of 2 d ago. Not checked again: npm could not be reached. What is in it')
  })

  it('says why nobody knows, and why it could not look', async () => {
    const m = await show(withForge({}, { state: 'offline', detail: 'npm could not be reached' }), {
      'POST /app/harnesses/check': () => new Response('{"error":"busy","detail":"a check is under way"}', { status: 409 }),
    })
    expect(m.part).toHaveTextContent('It is not known whether a newer one is out. npm could not be reached.')
    fireEvent.click(within(m.part).getByRole('button', { name: 'Check for updates' }))
    expect(await within(m.part).findByRole('alert')).toHaveTextContent('It could not look: a check is under way.')
  })

  it('hands the keys of whoever is led to it on to the key there is to press', async () => {
    const m = await show({ ...withForge({}, { version: '0.24', state: 'current' }), checking: true })
    const update = () => within(m.part).getByRole('button', { name: 'Update…' })
    m.part.tabIndex = -1
    m.part.focus() // as a link to a setting does
    expect(m.part).toHaveFocus()
    m.event('harnesses', withForge())
    expect(update()).toHaveFocus()
    act(() => m.part.focus()) // and at once where it is known already
    expect(update()).toHaveFocus()
    act(() => update().blur())
    m.event('harnesses', { ...withForge(), checking: true })
    m.event('harnesses', withForge())
    expect(document.body).toHaveFocus() // nobody else's keys are taken
  })

  it('waits for the first look with its key at rest', async () => {
    const m = await show()
    expect(m.part).toHaveTextContent('It has not looked for a newer one yet.')
    expect(within(m.part).getByRole('button', { name: 'Check for updates' })).toBeDisabled()
  })

  it('has the app follow a forge that was updated in a terminal', async () => {
    const m = await show(withForge({ version: '0.25' }))
    expect(m.part).toHaveTextContent('forge is 0.25, and this app came with 0.24.')
    expect(keys(m.part)).toEqual(['Update…', 'Skip'])
  })

  it('opens a terminal with the line typed where the app cannot bring it', async () => {
    const manual = { copy: 'sudo -H npm install -g @giamme/forge@0.25', runs: true, note: 'npm keeps it where only an administrator may change it' }
    const report = withForge()
    const asked: unknown[] = []
    const m = await show({ ...report, update: { ...report.update, forge: { manual } } }, {
      'POST /app/terminals': (body: unknown) => {
        asked.push(body)
        return { id: 't1', title: 'Update Forge', command: ['zsh'], dir: '/home/me', opener: 'you', cols: 80, rows: 24, pid: 1, started: '', running: true, attached: 0 }
      },
    })
    expect(m.part).toHaveTextContent('npm keeps it where only an administrator may change it.')
    expect(m.part).toHaveTextContent(manual.copy)
    expect(keys(m.part).slice(0, 2)).toEqual(['Open a terminal', 'Skip']) // the first gets the keys of whoever is led here
    fireEvent.click(within(m.part).getByRole('button', { name: 'Open a terminal' }))
    await waitFor(() => expect(asked).toEqual([{ typed: manual.copy, title: 'Update Forge' }]))
    // An app that may change nothing opens no terminal, and one to be copied has no key for that.
    m.event('status', { version: '0.24', forge: { state: 'found' }, read_only: true })
    expect(within(m.part).getByRole('button', { name: 'Open a terminal' })).toBeDisabled()
    m.event('harnesses', { ...report, update: { forge: { manual: { ...manual, runs: false } } } })
    expect(keys(m.part)).toEqual(['Skip', 'Copy'])
  })

  it('starts the one that is here from its own window, and says how to in a browser', async () => {
    const m = await show(withForge({ version: '0.25', next: '0.25' }))
    expect(m.part).toHaveTextContent('Forge 0.25 is here, and comes once you quit the app and open it again.')
    expect(keys(m.part)).toEqual([])
    const own = appWindow('darwin')
    own.tells({ canStart: true })
    expect(m.part).toHaveTextContent('Forge 0.25 is here, and comes once Forge starts again.')
    fireEvent.click(within(m.part).getByRole('button', { name: 'Start again…' }))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('start-again'))
  })
})

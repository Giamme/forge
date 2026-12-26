// Who comes back to something that has waited for them meanwhile is offered the system's notifications: once, and only where
// they can be turned on and nobody has chosen yet.
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { Toaster } from '@/components/ui/toast'
import { SYSTEM_KEY, type Note } from '@/lib/notifications'
import { appWindow, noteWord } from '@/test/app-window'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel, type PanelHarness } from '@/test/panel'
import { Bell } from './Bell'
import { OFFERED_KEY } from './offer-notes'

const MINUTE = 60_000
const OFFER = /waited .* for you\./

let looks: MockInstance<() => boolean>

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-27T00:00:00Z') })
  looks = vi.spyOn(document, 'hasFocus').mockReturnValue(true)
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  FakeWebSocket.all = []
})

const plan = (over: Partial<Note> = {}): Note => ({ id: 'n1', kind: 'plan-ready', title: 'Plan ready: Round every price', meta: '5 tasks · shop', lamp: 'hollow-red', at: Date.now(), run: 'k1', read: false, waiting: true, ...over })

const renderBell = (values: Record<string, unknown> = {}) =>
  renderPanel(
    <Toaster>
      <Bell />
    </Toaster>,
    { values, routes: { 'POST /app/notifications/read': { notes: [], unread: 0, kinds: [] } } },
  )

// elsewhere has the person in another app for so many minutes, in the first of which something comes.
function elsewhere(h: PanelHarness, minutes: number, note = plan) {
  looks.mockReturnValue(false)
  act(() => void window.dispatchEvent(new Event('blur')))
  vi.setSystemTime(Date.now() + MINUTE)
  h.event('notifications', { notes: [note()], unread: 1, kinds: [] })
  vi.setSystemTime(Date.now() + (minutes - 1) * MINUTE)
  looks.mockReturnValue(true)
  act(() => void window.dispatchEvent(new Event('focus')))
}

describe('the offer to notify', () => {
  it('comes to who missed something, and has the system ask', async () => {
    const own = appWindow('darwin', { notes: 'default' })
    const h = await renderBell()
    elsewhere(h, 13)
    expect(await screen.findByText('A plan waited 12 minutes for you.')).toBeInTheDocument()
    expect(screen.getByText('Forge can tell you at once, in any app.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Notify me' }))
    expect(own.said('forge:notes:')).toEqual([noteWord({ ask: true })])
    await waitFor(() => expect(h.prefs.get(SYSTEM_KEY)).toBe(true))
  })

  it('comes once', async () => {
    appWindow('darwin', { notes: 'default' })
    const h = await renderBell()
    elsewhere(h, 130, () => plan({ kind: 'terminal', run: undefined }))
    expect(await screen.findByText('A terminal waited 2 hours for you.')).toBeInTheDocument()
    await waitFor(() => expect(h.saved.get(OFFERED_KEY)).toBe(true))
    fireEvent.click(document.querySelector('[data-slot=toast-close]')!)
    await waitFor(() => expect(screen.queryByText(OFFER)).toBeNull())
    elsewhere(h, 40, () => plan({ id: 'n2' }))
    expect(screen.queryByText(OFFER)).toBeNull()
  })

  it.each([
    ['who was away for a moment', 'default', {}, 2, {}],
    ['who came back once it was settled elsewhere', 'default', {}, 13, { waiting: false }],
    ['who has read it meanwhile, in another window', 'default', {}, 13, { read: true }],
    ['who turned them off', 'default', { [SYSTEM_KEY]: false }, 13, {}],
    ['who has them on', 'granted', { [SYSTEM_KEY]: true }, 13, {}],
    ['who said no to the system', 'denied', {}, 13, {}],
  ] as const)('does not come to %s', async (_who, notes, values, minutes, over) => {
    appWindow('darwin', { notes })
    const h = await renderBell(values)
    elsewhere(h, minutes, () => plan(over))
    await act(async () => void (await Promise.resolve()))
    expect(screen.queryByText(OFFER)).toBeNull()
    expect(h.saved.has(OFFERED_KEY)).toBe(false)
  })
})

// Notifications of the system in the app's own window, which shows them for the page where the webview has none (macOS and
// Linux): the page says each with the key that the window gave it, the system asks the person, and a press on one leads to what
// it is about. How a browser's are chosen and shown is in Bell.test.tsx.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { appWindow, noteWord } from '@/test/app-window'
import { fakeSocket, Providers } from '@/test/fakes'
import { SYSTEM_KEY } from './notifications'
import { PrefsStore } from './prefs'
import { tellSystem, useSystemNotes, useSystemPress } from './system-notes'

const get = vi.hoisted(() => vi.fn(async (): Promise<unknown> => ({}))) // the settings
vi.mock('./api', () => ({ api: { get } }))

const NOTES = 'forge:notes:'

// store has the person's settings: whether they want notifications of the system, if they said so.
function store(wants?: boolean) {
  const prefs = new PrefsStore(() => Promise.resolve())
  if (wants !== undefined) void prefs.set(SYSTEM_KEY, wants)
  return prefs
}

function Choice() {
  const { on, off, says, choose, settings } = useSystemNotes()
  return (
    <>
      <input type="checkbox" checked={on} disabled={off} onChange={(event) => void choose(event.target.checked)} />
      <p>{says}</p>
      {settings && <button onClick={settings}>Open them</button>}
    </>
  )
}

// choice shows the choice to a person with these settings, and answers the line that explains it.
function choice(prefs: PrefsStore) {
  const { container } = render(
    <Providers socket={fakeSocket()} prefs={prefs}>
      <Choice />
    </Providers>,
  )
  return container.querySelector('p')!
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('notifications of the system in the app’s own window', () => {
  it('are asked for by the system, and on once the person allows them there', async () => {
    const own = appWindow('darwin', { notes: 'default' })
    const prefs = store()
    const says = choice(prefs)
    const tick = screen.getByRole('checkbox')
    expect(tick).toBeEnabled()
    expect(says).toHaveTextContent('')
    fireEvent.click(tick)
    await waitFor(() => expect(says).toHaveTextContent('macOS asks you whether Forge may.'))
    expect(own.said(NOTES)).toEqual([noteWord({ ask: true })])
    expect(tick).not.toBeChecked()

    own.tells({ notes: 'granted' })
    expect(tick).toBeChecked()
    expect(says).toHaveTextContent('While the app’s window is not in front. Nothing leaves this computer.')
    expect(prefs.get(SYSTEM_KEY)).toBe(true)

    fireEvent.click(tick)
    await waitFor(() => expect(tick).not.toBeChecked())
    expect(own.said(NOTES)).toEqual([]) // the system need not know: Forge shows none from now on
  })

  it('lead to the system’s settings where the person said no, and are on once those let them', () => {
    const own = appWindow('darwin', { notes: 'denied' })
    const says = choice(store())
    expect(screen.getByRole('checkbox')).toBeDisabled()
    expect(says).toHaveTextContent('macOS does not let Forge notify you.')
    fireEvent.click(screen.getByRole('button', { name: 'Open them' }))
    expect(own.said(NOTES)).toEqual([noteWord({ settings: true })])
    own.tells({ notes: 'granted' })
    expect(screen.getByRole('checkbox')).toBeChecked()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('cannot be had where no program of the desktop shows any', () => {
    appWindow('linux')
    const says = choice(store(true))
    expect(screen.getByRole('checkbox')).toBeDisabled()
    expect(says).toHaveTextContent('Nothing on this desktop shows notifications: the bell keeps them.')
  })

  it('are the webview’s to show on Windows', () => {
    const shown: string[] = []
    vi.stubGlobal(
      'Notification',
      class {
        static permission = 'granted'
        constructor(title: string) {
          shown.push(title)
        }
      },
    )
    const own = appWindow('windows')
    tellSystem(store(true), { id: 'n1', title: 'A question' })
    expect(shown).toEqual(['A question'])
    expect(own.said(NOTES)).toEqual([])
  })

  it('are shown by the window and taken back, with its key', () => {
    const own = appWindow('linux', { notes: 'granted' })
    expect(tellSystem(store(), { id: 'n1', title: 'A question' })).toBeNull()
    expect(tellSystem(store(false), { id: 'n1', title: 'A question' })).toBeNull()
    expect(own.said(NOTES)).toEqual([])
    const back = tellSystem(store(true), { id: 'n1', title: 'A question', body: 'shop' })
    expect(own.said(NOTES)).toEqual([noteWord({ show: { id: 'n1', title: 'A question', body: 'shop' } })])
    back!()
    expect(own.said(NOTES)).toEqual([noteWord({ gone: ['n1'] })])
  })

  it('have the system ask at the first note, and once, when the person wanted them before', async () => {
    vi.resetModules() // a page asks once, and this one is new
    const { watchDesktop } = await import('./desktop')
    const { tellSystem: tell } = await import('./system-notes')
    const own = appWindow('darwin', { notes: 'default' }, watchDesktop)
    expect(tell(store(), { id: 'n1', title: 'A question' })).toBeNull()
    expect(own.said(NOTES)).toEqual([])
    expect(tell(store(true), { id: 'n1', title: 'A question' })).toBeNull()
    expect(tell(store(true), { id: 'n2', title: 'Another' })).toBeNull()
    expect(own.said(NOTES)).toEqual([noteWord({ ask: true })])
    own.tells({ notes: 'granted' })
    expect(tell(store(true), { id: 'n3', title: 'A third' })).not.toBeNull()
    expect(own.said(NOTES)).toEqual([noteWord({ show: { id: 'n3', title: 'A third' } })])
  })

  it('lead to what they are about once pressed, though the press came before the page knew them', () => {
    const own = appWindow('darwin', { notes: 'granted' })
    const opened: string[] = []
    const openNote = (id: string) => void opened.push(id)
    const Hears = ({ ready }: { ready: boolean }) => {
      useSystemPress(ready, openNote)
      return null
    }
    own.asks({ kind: 'note', id: 'n7' })
    const { rerender } = render(<Hears ready={false} />)
    expect(opened).toEqual([])
    rerender(<Hears ready />)
    expect(opened).toEqual(['n7'])
    own.asks({ kind: 'note', id: 'n8' })
    own.asks({ kind: 'note', id: 'n8' }) // shown again, and pressed again
    expect(opened).toEqual(['n7', 'n8', 'n8'])
  })
})

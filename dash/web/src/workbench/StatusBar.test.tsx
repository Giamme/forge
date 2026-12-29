// The status bar's word on forge: its version, or that a newer Forge is out or here; a click leads to what is known of it.
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { AppStatus } from '@/lib/api'
import { FakeWebSocket } from '@/test/fakes'
import { withForge } from '@/test/harnesses'
import { renderPanel } from '@/test/panel'
import { StatusBar } from './StatusBar'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

const status = (forge: Partial<AppStatus['forge']>) => ({ version: '0.24', forge: { state: 'found', root: '/opt/forge', version: '0.24', min_version: '0.24', ...forge }, data_server: { state: 'up' } }) as AppStatus

it('tells of a newer Forge where forge’s version stands, and leads to it', async () => {
  const m = await renderPanel(<StatusBar connection="open" status={status({})} />)
  const go = vi.spyOn(m.store, 'go').mockImplementation(() => {})
  const word = () => document.querySelector('[data-slot=status-forge]')!
  const lamp = () => word().querySelector('[data-state]')
  expect(word()).toHaveTextContent('forge 0.24')
  expect(word()).toHaveAttribute('title', '/opt/forge')
  expect(lamp()).toBeNull()

  m.event('harnesses', withForge())
  expect(word()).toHaveTextContent('Forge 0.25 is out')
  expect(word()).not.toHaveAttribute('title') // a tip of another thing than it says
  expect(lamp()).toHaveAttribute('data-state', 'hollow-green')
  fireEvent.click(screen.getByRole('button', { name: 'Forge 0.25 is out' }))
  expect(go).toHaveBeenLastCalledWith('#/settings/about?setting=updates-of-forge')

  m.event('harnesses', withForge({ version: '0.25', next: '0.25' }))
  expect(word()).toHaveTextContent('Forge 0.25 is here')
  m.event('harnesses', withForge({ version: '0.25' }))
  expect(word()).toHaveTextContent('The app is still 0.24')
  await act(() => m.prefs.set('harness.skip.forge', '0.25')) // the person knows of it
  expect(word()).toHaveTextContent('forge 0.24')
})

it.each([
  [{ state: 'too-old', version: '0.22' }, 'forge 0.22 (too old)'],
  [{ state: 'missing', version: undefined, root: undefined }, 'forge not found'],
] as const)('says what is wrong with forge: %o', async (forge, words) => {
  await renderPanel(<StatusBar connection="open" status={status(forge)} />)
  expect(screen.getByRole('button', { name: words })).toBeInTheDocument()
})

// How a command is typed where the app runs. As Windows comes, its PowerShell refuses the scripts that npm puts there, and knows
// no &&: there each command names its .cmd and has a line of its own.
import { cleanup, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CommandLine } from '@/components/command-line'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import { typed } from './typed'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

const AGAIN = ['forge dash stop', 'forge dash open']

describe('a command to type', () => {
  it('stands as it is where a shell reads it', () => {
    for (const os of ['darwin', 'linux', '']) {
      expect(typed('forge dash open', os)).toBe('forge dash open')
      expect(typed(AGAIN, os)).toBe('forge dash stop && forge dash open')
    }
  })

  it('is what every terminal of Windows takes', () => {
    expect(typed('forge dash open', 'windows')).toBe('forge.cmd dash open')
    expect(typed(['npm install -g @giamme/forge', 'forge install'], 'windows')).toBe('npm.cmd install -g @giamme/forge\nforge.cmd install')
    for (const other of ['git -C C:/shop worktree prune', 'forge-dash stop', 'echo forge']) expect(typed(other, 'windows')).toBe(other)
  })

  it('goes by the computer that the app runs on, and by the browser until the app has said', async () => {
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue('Win32')
    const h = await renderPanel(<CommandLine command={AGAIN} />)
    const line = screen.getByRole('group', { name: 'Command' })
    expect(line.textContent).toBe('forge.cmd dash stop\nforge.cmd dash open')
    h.event('status', { os: 'linux' }) // the app is in WSL
    expect(line.textContent).toBe('forge dash stop && forge dash open')
    expect(screen.getByRole('button', { name: 'Copy: forge dash stop && forge dash open' })).toBeInTheDocument()
  })
})

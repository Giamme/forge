// The gallery's shell (Z30): the bar, the sidebar and the page header draw around a workbench of their
// own, and going somewhere in it leaves the page's own address alone.
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PrefsStore } from '@/lib/prefs'
import { fakeSocket, Providers, stubFetch } from '@/test/fakes'
import { ShellPreview } from './ShellPreview'

afterEach(() => vi.unstubAllGlobals())

describe('the shell in the gallery', () => {
  it('draws the bar, the sidebar and the page header, and keeps its addresses to itself', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/#/gallery')
    stubFetch({ '/app/prefs': {}, '/api/projects': { projects: [] }, '/api/runs': { runs: [] } })
    const prefs = new PrefsStore(async () => {})
    prefs.replace({})
    render(
      <Providers socket={fakeSocket()} prefs={prefs}>
        <ShellPreview />
      </Providers>,
    )
    const bar = await screen.findByRole('navigation', { name: 'Areas' })
    expect(await screen.findByRole('complementary', { name: 'Runs sidebar' })).toBeInTheDocument()
    await user.click(within(bar).getByRole('link', { name: 'Library' }))
    expect(await screen.findByRole('complementary', { name: 'Library sidebar' })).toBeInTheDocument()
    expect(window.location.hash).toBe('#/gallery')
  })
})

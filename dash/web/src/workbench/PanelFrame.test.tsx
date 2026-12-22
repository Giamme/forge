// A panel that fails keeps the failure to itself: it says what happened and starts again; one whose code did not come
// asks for the page to be loaded again, which is all that helps.
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PanelBoundary } from './PanelFrame'
import { PANEL_BY_ID } from './panels'

afterEach(() => vi.restoreAllMocks())

let thrown: Error | null = null

function Body() {
  if (thrown) throw thrown
  return <p>The map</p>
}

const show = () =>
  render(
    <PanelBoundary def={PANEL_BY_ID['run-map']}>
      <Body />
    </PanelBoundary>,
  )

describe('a panel that fails', () => {
  it('says what went wrong, and starts again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    thrown = new Error('no such task')
    show()
    expect(screen.getByText('Run map stopped')).toBeInTheDocument()
    expect(screen.getByText('no such task')).toBeInTheDocument()
    thrown = null
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(screen.getByText('The map')).toBeInTheDocument()
  })

  it.each([
    'Failed to fetch dynamically imported module: http://127.0.0.1:8765/assets/run-map-1.js',
    'error loading dynamically imported module: http://127.0.0.1:8765/assets/run-map-1.js',
    'Importing a module script failed.',
    'Unable to preload CSS for /assets/stage-1.css',
  ])('asks for the page to be loaded again when its code did not come: %s', (message) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    thrown = new Error(message)
    show()
    expect(screen.getByText('Run map did not load')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Load the page again' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
  })
})

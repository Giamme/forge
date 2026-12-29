// A panel that fails keeps the failure to itself: it says what happened and starts again.
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fakeSocket, Providers, stubFetch } from '@/test/fakes'
import { mountWorkbench } from '@/test/workbench'
import { WorkbenchProvider } from './context'
import { panelBody } from './panel-body'
import { PanelBoundary, PanelFrame } from './PanelFrame'
import { PANEL_BY_ID } from './panels'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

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
})

it('a panel that is still opening goes by the name on its tab', () => {
  stubFetch({ '/app/prefs': {} })
  const m = mountWorkbench({}, [], '#/runs/k1/map')
  const Coming = panelBody(() => new Promise<never>(() => {}))
  render(
    <Providers socket={fakeSocket()} prefs={m.prefs}>
      <WorkbenchProvider store={m.store}>
        <PanelFrame def={PANEL_BY_ID['run-map']} Body={Coming} api={m.api.getPanel('run-map')!.api} />
      </WorkbenchProvider>
    </Providers>,
  )
  expect(m.api.getPanel('run-map')!.title).toBe('Run map')
  expect(screen.getByText('Opening Map.')).toBeInTheDocument()
  m.unmount()
})

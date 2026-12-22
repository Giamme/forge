// Triage: a read-only model reads a project's open findings, started with a model forge can dispatch.
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import TriagePanel from './triage'

afterEach(() => {
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

const ID = '1a2b3c4d'

function panel() {
  return renderPanel(<TriagePanel />, {
    values: { 'projects.picked': ID },
    routes: {
      '/api/projects': { projects: [{ id: ID, name: 'payments-api', root: '/work/payments-api', exists: true, runs: 1, live: 0 }] },
      [`/api/projects/${ID}/triage`]: { id: ID, state: null, proposals: null },
      '/api/specs/check?spec=sol%3Ahigh': { ok: true },
    },
  })
}

describe('Triage', () => {
  it('keeps the model and the limit you are writing while another page shows', async () => {
    const h = await panel()
    fireEvent.change(await screen.findByLabelText('Model'), { target: { value: 'sol:high' } })
    fireEvent.change(screen.getByLabelText('At most'), { target: { value: '20' } })
    h.comeBack()
    expect(await screen.findByLabelText('Model')).toHaveValue('sol:high')
    expect(screen.getByLabelText('At most')).toHaveValue('20')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Start a triage' })).toBeEnabled())
  })
})

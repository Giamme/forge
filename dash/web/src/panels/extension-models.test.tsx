// An extension's models under Manage and in the status bar: what each is, getting and pausing it, how far it
// is, a notice once it is here, and the files nobody uses; and what AIs did with its live tools.
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ModelList, ModelState } from '@/lib/extension-models'
import type { Extension } from '@/lib/extensions'
import { endJob, startJob } from '@/lib/jobs'
import { FakeWebSocket, fakeSocket, Providers, stubFetch } from '@/test/fakes'
import { toast } from '@/components/ui/toast'
import { mountWorkbench, type Mounted } from '@/test/workbench'
import { WorkbenchProvider } from '@/workbench/context'
import { StatusBar } from '@/workbench/StatusBar'
import { ExtensionCalls } from './extension-calls'
import { ExtensionModels, UnusedModels } from './extension-models'

let mounted: Mounted | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  FakeWebSocket.all = []
})

const MODEL: ModelState = {
  extension: 'built-in:svg',
  id: 'unlimited',
  title: 'Unlimited-SVG',
  about: 'Turns a picture into a clean SVG.',
  license: 'MIT',
  home: 'https://example.com/model',
  needs: ['gpu'],
  memory: 4000,
  hosts: ['huggingface.co'],
  size: 2_600_000_000,
  have: 0,
  state: 'missing',
  files: ['a.onnx'],
}

const E: Extension = {
  key: 'built-in:svg',
  id: 'svg',
  name: 'SVG studio',
  source: 'built-in',
  trust: 'built-in',
  state: 'on',
  hash: 'h',
  problems: [],
  manifest: { forge_dash_extension: 1, id: 'svg', name: 'SVG studio', tools: { trace: { description: 'x', title: 'Trace a picture', handler: 'page' } } },
}

const list = (over: Partial<ModelState>, unused = { files: 0, bytes: 0 }): ModelList => ({ models: [{ ...MODEL, ...over }], unused, read_only: false })

function show(ui: React.ReactElement, routes: Record<string, unknown> = {}) {
  const fetch = stubFetch({ '/app/prefs': {}, '/app/extensions/models': list({}), 'POST /app/extensions/models': list({ state: 'waiting' }), ...routes })
  mounted = mountWorkbench()
  render(
    <Providers socket={fakeSocket()} prefs={mounted.prefs}>
      <WorkbenchProvider store={mounted.store}>
        {ui}
        <StatusBar connection="open" />
      </WorkbenchProvider>
    </Providers>,
  )
  const ws = FakeWebSocket.last()
  act(() => ws.open())
  return { fetch, told: (data: ModelList) => act(() => ws.deliver({ type: 'event', topic: 'extension-models', data })) }
}

describe('an extension’s models', () => {
  it('say what they are, are fetched on a click, and show how far they are', async () => {
    const notice = vi.spyOn(toast, 'add')
    const h = show(<ExtensionModels extension={E} />)
    const models = await screen.findByRole('region', { name: 'Models' })
    expect(models).toHaveTextContent('MIT · needs a graphics card the browser can use (WebGPU) · takes about 4.0 GB of memory while it works · from huggingface.co')
    await userEvent.click(within(models).getByRole('button', { name: 'Get it, 2.6 GB' }))
    expect(h.fetch.mock.calls.filter(([path, init]) => path === '/app/extensions/models' && init?.method === 'POST').map(([, init]) => JSON.parse(String(init?.body)))).toEqual([
      { key: 'built-in:svg', model: 'unlimited', do: 'get' },
    ])
    h.told(list({ state: 'getting', have: 1_300_000_000, rate: 10_000_000 }))
    expect(within(models).getByRole('progressbar', { name: 'Unlimited-SVG, fetched' })).toHaveAttribute('aria-valuenow', '0.5')
    expect(models).toHaveTextContent('1.3 GB of 2.6 GB · 10 MB a second · 2 min left')
    expect(within(models).getByRole('button', { name: 'Pause' })).toBeInTheDocument()
    expect(document.querySelector('[data-slot=model-coming]')).toHaveTextContent(/Unlimited-SVG.*50%/)
    h.told(list({ state: 'ready', have: MODEL.size }))
    expect(within(models).getByRole('button', { name: 'Delete' })).toBeInTheDocument()
    expect(document.querySelector('[data-slot=model-coming]')).toBeNull()
    expect(notice.mock.lastCall?.[0]).toMatchObject({ title: 'Unlimited-SVG is here', data: { lamp: 'green' } })
  })

  it('leave files nobody uses, which one click deletes', async () => {
    const h = show(<UnusedModels readOnly={false} />, { '/app/extensions/models': list({}, { files: 3, bytes: 790_000_000 }) })
    expect(await screen.findByText(/790 MB of model files that no extension uses any more \(3 files\)/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Delete them' }))
    expect(JSON.parse(String(h.fetch.mock.lastCall?.[1]?.body))).toEqual({ do: 'clean' })
  })
})

describe('the long job of a frame', () => {
  it('is in the status bar with its Stop', async () => {
    show(<></>)
    const stopped = vi.fn()
    let id = ''
    act(() => {
      id = startJob({ extension: 'built-in:svg', name: 'SVG studio', title: 'Drawing the picture' }, stopped)!.id
    })
    const item = document.querySelector('[data-slot=job]')!
    expect(item).toHaveTextContent('Drawing the picture')
    await userEvent.click(screen.getByRole('button', { name: 'Stop: Drawing the picture' }))
    expect(stopped).toHaveBeenCalledOnce()
    expect(item).toHaveTextContent('stopping')
    act(() => void endJob(id))
    expect(document.querySelector('[data-slot=job]')).toBeNull()
  })
})

describe('what AIs did with its tools', () => {
  it('lists the calls, newest first, with who called and what failed', async () => {
    show(<ExtensionCalls extension={E} />, {
      '/app/extensions/activity?key=built-in%3Asvg': {
        calls: [
          { at: Date.now() - 1000, tool: 'trace', title: 'Trace a picture', by: 'Claude Code', millis: 2400 },
          { at: Date.now() - 60_000, tool: 'trace', title: 'Trace a picture', millis: 20, problem: 'there is no picture there' },
        ],
      },
    })
    const calls = await screen.findByRole('list')
    expect(within(calls).getAllByRole('listitem')[0]).toHaveTextContent('Trace a pictureClaude Code2.4 s')
    expect(within(calls).getAllByRole('listitem')[1]).toHaveTextContent('there is no picture there')
  })
})

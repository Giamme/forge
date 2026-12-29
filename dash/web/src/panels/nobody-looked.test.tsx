// What nobody sees of a project's pages, beside a task, a run and a plan, and the key that lets forge look.
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PlanScreens, ProjectScreens } from '@/lib/project-screens'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import { ended, prepared, seen, served, unseen, WHY } from '@/test/project-screens'
import { NobodyLooked, PlanPages } from './nobody-looked'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

const PROJECTS = { projects: [{ id: 'p1', name: 'shop', root: '/src/shop', exists: true, runs: 1, live: 0 }] }

// draw shows ui while the project's pages are seen as now says; after says how once a command has changed it.
async function draw(ui: React.ReactNode, now: ProjectScreens, after = now) {
  const bodies: { kind: string }[] = []
  let done = false
  const h = await renderPanel(ui, {
    routes: {
      '/api/projects': PROJECTS,
      'GET /app/screens?project=p1': () => (done ? after : now),
      'POST /app/commands': (body: { kind: string }) => {
        bodies.push(body)
        return prepared(body.kind)
      },
      'POST /app/commands/c1/run': () => prepared(bodies[0].kind, { state: 'running' }),
    },
  })
  const confirm = async (name: string) => {
    const dialog = within(await screen.findByRole('alertdialog'))
    await waitFor(() => expect(dialog.getByRole('button', { name })).toBeEnabled())
    done = true
    await userEvent.click(dialog.getByRole('button', { name }))
    h.event('command:c1', ended(bodies[0].kind, 0))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  }
  return { h, bodies, confirm }
}

const said = () => [...document.querySelectorAll('[data-slot=nobody-looked]')].map((one) => one.querySelector('p')!.textContent)

describe('the pages that nobody saw', () => {
  it('says why, and lets forge start the project’s server from the next review on', async () => {
    const { bodies, confirm } = await draw(<NobodyLooked folder="/src/shop" tasks={['c', 'd']} reason={WHY} />, unseen(), served())
    expect(said()).toEqual(["Nobody saw the pages that c and d changed: they need the project's own server (npm run dev), which nobody has allowed forge to start."])
    await userEvent.click(await screen.findByRole('button', { name: 'Let forge start it' }))
    expect(await screen.findByText('Let forge start the server of shop?')).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'screens.on', project: 'p1', start: 'npm run dev' }])
    await confirm('Let forge start it')
    await waitFor(() => expect(said()).toEqual(['Nobody saw the pages that c and d changed. From the next review on forge looks at them, and starts npm run dev for it.']))
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('offers what the project needs now, not what it needed then', async () => {
    const off = unseen({ off: true, offer: null, setting: 'off', why: 'it is turned off for this project' })
    const { bodies, confirm } = await draw(<NobodyLooked folder="/src/shop" reason={WHY} />, off, seen())
    expect(said()).toEqual(["Nobody saw the pages it changed: they need the project's own server (npm run dev), which nobody has allowed forge to start."])
    await userEvent.click(await screen.findByRole('button', { name: 'Turn it on again' }))
    await confirm('Turn it on again')
    expect(bodies).toEqual([{ kind: 'screens.auto', project: 'p1' }])
    await waitFor(() => expect(said()).toEqual(['Nobody saw the pages it changed. From the next review on forge looks at them.']))
  })

  it('leads to the settings of the project where nothing says how its server starts', async () => {
    const { h } = await draw(<NobodyLooked folder="/src/shop" reason="nothing says how its server is started" />, unseen({ offer: null }))
    const go = vi.spyOn(h.store, 'go')
    await userEvent.click(await screen.findByRole('button', { name: 'Say what starts it' }))
    expect(h.saved.get('config.project')).toBe('p1')
    expect(go).toHaveBeenCalledWith('#/settings/forge?setting=pages-in-its-reviews')
  })

  it.each([
    ['this computer has no browser', '/src/shop', unseen({ offer: null, browser: null })],
    ['the project is not among those of the app', '/src/other', unseen()],
  ])('has no key where %s', async (_, folder, now) => {
    const { h } = await draw(<NobodyLooked folder={folder} reason="there is no Chrome on this computer" />, now)
    await waitFor(() => expect(h.fetch.mock.calls.some(([path]) => path === '/api/projects')).toBe(true))
    expect(said()).toEqual(['Nobody saw the pages it changed: there is no Chrome on this computer.'])
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('lets nothing be changed in an app that only reads', async () => {
    const { h } = await draw(<NobodyLooked folder="/src/shop" reason={WHY} />, unseen())
    h.event('status', { read_only: true })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Let forge start it' })).toBeDisabled())
  })
})

describe('the pages of a plan', () => {
  const plan = ({ setting: _, ...state }: ProjectScreens, tasks: string[], unasked: string[] = []): PlanScreens => ({ ...state, tasks, unasked })

  it('says that nobody will see them, and that forge will once it may', async () => {
    const { confirm } = await draw(<PlanPages folder="/src/shop" screens={plan(unseen(), ['a', 'c'])} />, unseen(), served())
    expect(said()).toEqual(["Nobody will see the pages that a and c change: they need the project's own server (npm run dev), which nobody has allowed forge to start."])
    await userEvent.click(await screen.findByRole('button', { name: 'Let forge start it' }))
    await confirm('Let forge start it')
    await waitFor(() =>
      expect(said()).toEqual(['forge opens the pages that a and c change and tries their buttons, for the reviews. It starts npm run dev for that, in a throwaway copy of the project.']),
    )
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('says who sees them, and which the project’s own script passes over', async () => {
    await draw(<PlanPages folder="/src/shop" screens={plan(seen({ by: 'hook' }), ['a'], ['b'])} />, seen({ by: 'hook' }))
    expect(said()).toEqual([
      'The project’s own .forge/screenshots takes pictures of the pages that a changes, for their reviews.',
      'The project’s own .forge/screenshots takes no picture of the pages that b changes: its brief has no Screens section.',
    ])
  })

  it('is silent where no task changes one', async () => {
    await draw(<PlanPages folder="/src/shop" screens={plan(unseen(), [])} />, unseen())
    expect(said()).toEqual([])
  })
})

// How the reviews of a repository see its web pages, among its settings: who opens them, the command that starts its server,
// and a look now.
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CommandState } from '@/lib/commands'
import type { ProjectScreens } from '@/lib/project-screens'
import type { ProjectRow } from '@/lib/projects'
import { FakeWebSocket, pngAnswer } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import { ended, looked, prepared, seen, served, unseen } from '@/test/project-screens'
import { PagesRow } from './pages-row'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

const SHOP = { id: 'p1', name: 'shop', root: '/src/my shop', exists: true, runs: 0, live: 0 } as ProjectRow

async function draw(now: ProjectScreens, routes: Record<string, unknown> = {}) {
  const bodies: { kind: string }[] = []
  const changed = vi.fn()
  const h = await renderPanel(<PagesRow project={SHOP} now={now} onChanged={changed} />, {
    routes: {
      'POST /app/commands': (body: { kind: string }) => {
        bodies.push(body)
        return prepared(body.kind, { id: `c${bodies.length}` })
      },
      ...Object.fromEntries([1, 2, 3].map((n) => [`POST /app/commands/c${n}/run`, () => prepared(bodies[n - 1].kind, { id: `c${n}`, state: 'running' })])),
      ...routes,
    },
  })
  // confirm presses the dialog's key and lets its command end like this.
  const confirm = async (name: string, end: CommandState) => {
    const dialog = within(await screen.findByRole('alertdialog'))
    await waitFor(() => expect(dialog.getByRole('button', { name })).toBeEnabled())
    await userEvent.click(dialog.getByRole('button', { name }))
    h.event(`command:c${bodies.length}`, { ...end, id: `c${bodies.length}` })
  }
  return { h, bodies, changed, confirm }
}

const press = async (name: string) => userEvent.click(await screen.findByRole('button', { name }))
const picked = () => within(screen.getByRole('group', { name: 'Pages in its reviews' })).getAllByRole('button').map((one) => (one.getAttribute('aria-pressed') === 'true' ? `[${one.textContent}]` : one.textContent))
const START = 'The command that starts its server'
const KEY = `${START}: npm run dev` // with the words on it

describe('how the reviews of a repository see its pages', () => {
  it.each([
    ['its files', seen(), ['Off', '[Files]', 'Server'], ['Look now']],
    ['its server', served(), ['Off', 'Files', '[Server]'], ['Look now', KEY]],
    ['nobody, for its server', unseen(), ['Off', '[Files]', 'Server'], ['Look now', KEY]],
    ['nobody, for the browser', unseen({ browser: null, offer: null }), ['Off', '[Files]', 'Server'], []],
    ['nobody, as you said', unseen({ off: true, offer: null, setting: 'off' }), ['[Off]', 'Files', 'Server'], []],
    ['a script of its own', seen({ by: 'hook', offer: 'npm run dev' }), ['Off', '[On]'], []],
  ])('has what fits %s', async (_, now, bank, keys) => {
    await draw(now)
    expect(picked()).toEqual(bank)
    const all = screen.getAllByRole('button').map((one) => one.getAttribute('aria-label') ?? one.textContent)
    expect(all.filter((name) => name === 'Look now' || name === KEY)).toEqual(keys)
  })

  it('asks for each change with its command, and goes back to how forge comes', async () => {
    const { bodies, changed, confirm } = await draw(served())
    await press('Off')
    await confirm('Turn it off', ended('screens.off', 0))
    await waitFor(() => expect(changed).toHaveBeenCalledTimes(1))
    await press('Files')
    await confirm('Look at its files', ended('screens.auto', 0))
    await waitFor(() => expect(changed).toHaveBeenCalledTimes(2))
    await press('Unset Pages in its reviews')
    await confirm('Look at its files', ended('screens.auto', 0))
    expect(bodies).toEqual([
      { kind: 'screens.off', project: 'p1' },
      { kind: 'screens.auto', project: 'p1' },
      { kind: 'screens.auto', project: 'p1' },
    ])
  })

  it('starts the server that forge has found in the project at once', async () => {
    const { bodies } = await draw(unseen())
    await press('Server')
    expect(await screen.findByText('Let forge start the server of shop?')).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'screens.on', project: 'p1', start: 'npm run dev' }])
  })

  it('has a field where forge knows no command, and shows the line it will run', async () => {
    const { bodies, changed, confirm } = await draw(seen())
    await press('Server')
    const form = within(screen.getByRole('form', { name: START }))
    const field = form.getByRole('textbox', { name: 'Command' })
    await waitFor(() => expect(field).toHaveFocus())
    expect(form.getByRole('button', { name: 'Let forge start it' })).toBeDisabled()
    await userEvent.type(field, '  make serve ')
    expect(form.getByRole('group', { name: 'Command' })).toHaveTextContent("forge screens on --repo '/src/my shop' --start 'make serve'")
    await userEvent.keyboard('{Enter}')
    await confirm('Let forge start it', ended('screens.on', 0))
    expect(bodies).toEqual([{ kind: 'screens.on', project: 'p1', start: 'make serve' }])
    await waitFor(() => expect(screen.queryByRole('form')).toBeNull())
    expect(changed).toHaveBeenCalledTimes(1)
  })

  it('changes the command that starts it, and keeps no draft of it then', async () => {
    const { bodies, confirm } = await draw(served())
    await press(KEY)
    const field = screen.getByRole('textbox', { name: 'Command' })
    expect(field).toHaveValue('npm run dev')
    expect(screen.getByRole('button', { name: 'Let forge start it' })).toBeDisabled() // that is what it does already
    await userEvent.type(field, ':docs')
    await press('Let forge start it')
    await confirm('Let forge start it', ended('screens.on', 0))
    expect(bodies).toEqual([{ kind: 'screens.on', project: 'p1', start: 'npm run dev:docs' }])
    await waitFor(() => expect(screen.queryByRole('form')).toBeNull())
    await press(KEY)
    expect(screen.getByRole('textbox', { name: 'Command' })).toHaveValue('npm run dev') // what the app is told that it is
  })
})

describe('a look now', () => {
  const page = (n: number) => ({ [`GET /app/screens/p1/look/index-1280.png?of=c${n}`]: pngAnswer(`look ${n}`) })
  const region = () => screen.findByRole('region', { name: 'What a reviewer would get' })
  const shows = (picture: string) =>
    waitFor(async () => {
      const pages = within(await region()).getByRole('list', { name: 'The pages' })
      expect([...pages.querySelectorAll('img')].map(({ src }) => src)).toEqual([`data:image/png;base64,${btoa(picture)}`])
    })

  it('shows what a reviewer would get, and the next look in its place', async () => {
    const { bodies, confirm } = await draw(served(), { ...page(1), ...page(2) })
    await press('Look now')
    await confirm('Look now', ended('screens.try', 0, looked([])))
    await shows('look 1')
    expect(within(await region()).getByText('Nothing stands out: a click reaches every button, link and field that forge tried.')).toBeInTheDocument()
    await press('Look now')
    await confirm('Look now', ended('screens.try', 0, looked(['A click on “Buy” does not reach it.'])))
    await shows('look 2')
    expect(within(await region()).getByRole('list', { name: 'What stands out' })).toHaveTextContent('A click on “Buy” does not reach it.')
    expect(screen.queryByText(/^Nothing stands out/)).toBeNull()
    expect(bodies).toEqual([1, 2].map(() => ({ kind: 'screens.try', project: 'p1', start: 'npm run dev' })))
    await press('Put the pictures away')
    expect(screen.queryByRole('region', { name: 'What a reviewer would get' })).toBeNull()
  })

  it('starts nothing where the files are enough', async () => {
    const { bodies } = await draw(seen({ offer: 'npm run dev' }))
    await press('Look now')
    await waitFor(() => expect(bodies).toEqual([{ kind: 'screens.try', project: 'p1' }]))
  })

  it('says why no page opened, and what the server said', async () => {
    const said = vi.fn(() => new Response('--- npm run dev\nError: Cannot find module\n'))
    const { h, confirm } = await draw(unseen(), { 'GET /app/screens/p1/look/look.log?of=c1': said })
    await press('Look now')
    await confirm('Look now', ended('screens.try', 1, { status: 'failed', reason: '`npm run dev` ended by itself (exit 1)', images: [], dir: '/state' }))
    const one = within(await region())
    expect(await region()).toHaveTextContent('No page opened: npm run dev ended by itself (exit 1).')
    expect(said).not.toHaveBeenCalled()
    await userEvent.click(one.getByRole('button', { name: 'What its server said' }))
    expect(await one.findByLabelText('What its server said')).toHaveTextContent('--- npm run dev Error: Cannot find module')
    const [, asked] = h.fetch.mock.calls.find(([path]) => String(path).includes('look.log'))!
    expect(new Headers(asked?.headers).get('Range')).toBe('bytes=-6000')
  })
})

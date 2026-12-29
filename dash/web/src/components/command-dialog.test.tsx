import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { useEffect } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Toaster } from '@/components/ui/toast'
import { useAsk, type Ask, type AskFunction } from '@/lib/ask'
import type { CommandState } from '@/lib/commands'
import { useLookAgain } from '@/lib/fresh'
import { useRun } from '@/lib/live'
import { inFull } from '@/test/in-full'
import { renderPanel, type PanelHarness } from '@/test/panel'
import { runDetail, whole } from '@/test/runs'

function command(over: Partial<CommandState> = {}): CommandState {
  return {
    id: 'c1',
    kind: 'control.set',
    run: 'k1',
    line: 'forge control set /runs/p1 qa-threshold P1 --actor ui',
    copy: 'forge control set /runs/p1 qa-threshold P1 --actor ui',
    state: 'prepared',
    output: [],
    prepared: 1,
    timeout: 120,
    ...over,
  }
}

function Asker({ ask }: { ask: Ask }) {
  const open = useAsk()
  return (
    <button type="button" onClick={() => open(ask)}>
      Change
    </button>
  )
}

const threshold: Ask = {
  title: 'Block reviews from P1 instead of P2?',
  text: 'P2 and P3 findings will no longer fail a review.',
  action: 'Apply',
  request: { kind: 'control.set', run: 'k1', key: 'qa-threshold', value: 'P1' },
}

function runs(h: PanelHarness): string[] {
  return h.fetch.mock.calls
    .filter(([path, init]) => init?.method === 'POST' && /^\/app\/commands\/[^/]+\/run$/.test(String(path)))
    .map(([path]) => String(path))
}

/** Presses a button of the dialog once it can be pressed: it is there, switched off, while its command is prepared. */
async function press(name: string, wait?: { timeout: number }): Promise<void> {
  await waitFor(() => expect(screen.getByRole('button', { name })).toBeEnabled(), wait)
  fireEvent.click(screen.getByRole('button', { name }))
}

async function open(ask: Ask, routes: Record<string, unknown>, status?: unknown): Promise<PanelHarness> {
  const h = await renderPanel(<Asker ask={ask} />, { routes })
  if (status) h.event('status', status)
  fireEvent.click(screen.getByRole('button', { name: 'Change' }))
  await screen.findByRole('alertdialog')
  return h
}

describe('the confirm dialog', () => {
  afterEach(() => vi.useRealTimers())

  it('stands where the command will be until the server prepared it, and shows no command before', async () => {
    let answer: (prepared: Response) => void = () => {}
    await open(threshold, { 'POST /app/commands': () => new Promise<Response>((resolve) => (answer = resolve)) })
    const dialog = screen.getByRole('alertdialog')
    expect(within(dialog).getByText('Preparing the command.')).toBeInTheDocument()
    expect(dialog.querySelector('[data-slot=command-line]')).toBeNull()
    answer(Response.json(command()))
    expect((await within(dialog).findByText(inFull('forge control set /runs/p1 qa-threshold P1 --actor ui'))).closest('[data-slot=command-line]')).not.toBeNull()
    expect(within(dialog).queryByText('Preparing the command.')).toBeNull()
  })

  it('shows the exact command, runs it once on confirm and follows its output', async () => {
    const onDone = vi.fn()
    const onEnd = vi.fn()
    const h = await open({ ...threshold, onDone, onEnd }, {
      'POST /app/commands': command(),
      'POST /app/commands/c1/run': command({ state: 'running', started: 2 }),
    })
    expect(await screen.findByText(inFull('forge control set /runs/p1 qa-threshold P1 --actor ui'))).toBeInTheDocument()
    expect(screen.getByText('Asks first')).toBeInTheDocument()
    expect(screen.getByText('P2 and P3 findings will no longer fail a review.')).toBeInTheDocument()
    const apply = screen.getByRole('button', { name: 'Apply' })
    fireEvent.click(apply)
    fireEvent.click(apply) // a dialog cannot be confirmed twice
    await waitFor(() => expect(runs(h)).toEqual(['/app/commands/c1/run']))
    h.event('command:c1', command({ state: 'running', started: 2, output: [{ stream: 'out', text: 'set qa-threshold = P1' }] }))
    expect(await screen.findByText('set qa-threshold = P1')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Running')
    expect(screen.getByRole('button', { name: 'Apply' })).toBe(apply) // it keeps its place, off
    expect(apply).toHaveAttribute('aria-disabled', 'true')
    h.event('command:c1', command({ state: 'done', exit: 0, started: 2, ended: 3, output: [{ stream: 'out', text: 'set qa-threshold = P1 (was P2)' }] }))
    expect(await screen.findByText('Done')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Done')
    expect(screen.queryByRole('button', { name: 'Apply' })).toBeNull()
    expect(onDone).toHaveBeenCalledTimes(1)
    expect(onEnd).toHaveBeenCalledTimes(1)
    expect(onEnd.mock.calls[0][0]).toMatchObject({ state: 'done', exit: 0 })
    expect(screen.getByRole('button', { name: 'Close' })).toBeInTheDocument()
    expect(runs(h)).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(onEnd).toHaveBeenCalledTimes(1) // told once
  })

  // Gone at the command's end, it left a page for a moment that still said "The plan waits for your approval".
  it('goes only once the page behind it has the change, or after a second', async () => {
    const onDone = vi.fn()
    const ask: Ask = { ...threshold, closeOnDone: true, onDone }
    const Behind = () => (
      <>
        <p>{useRun('k1').value?.goal}</p>
        <Asker ask={ask} />
      </>
    )
    const routes = { 'POST /app/commands': command(), 'POST /app/commands/c1/run': command({ state: 'running', started: 2 }) }
    const h = await renderPanel(<Behind />, { routes })
    const run = runDetail({ key: 'k1', goal: 'Carts' })
    h.event('run:k1', whole(run, 1, 1000))
    const change = async (ended: number) => {
      fireEvent.click(screen.getByRole('button', { name: 'Change' }))
      await press('Apply')
      await waitFor(() => expect(runs(h)).not.toEqual([]))
      h.event('command:c1', command({ state: 'done', exit: 0, started: 2, ended }))
      await act(() => new Promise((resolve) => setTimeout(resolve, 100)))
      expect(onDone).not.toHaveBeenCalled()
      expect(screen.getByRole('alertdialog')).toHaveTextContent('Running')
    }
    await change(2000)
    h.event('run:k1', { seq: 1, at: 2001 }) // forge was read again: nothing else changed
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(onDone).toHaveBeenCalledTimes(1)
    onDone.mockClear()
    await change(3000) // nothing comes
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull(), { timeout: 2000 })
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it.each([
    [1, 'goes at an end that is an answer for its panel'],
    [3, 'stays at any other end that is not well'],
  ])('with exit %i %s', async (exit) => {
    const onEnd = vi.fn()
    const h = await open({ ...threshold, closeOnDone: true, answered: (state) => state.exit === 1, onEnd }, {
      'POST /app/commands': command(),
      'POST /app/commands/c1/run': command({ state: 'running', started: 2 }),
    })
    await press('Apply')
    h.event('command:c1', command({ state: 'failed', exit, started: 2, ended: 3 }))
    await waitFor(() => expect(onEnd).toHaveBeenCalledTimes(1))
    if (exit === 1) await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    else expect(screen.getByRole('alertdialog')).toHaveTextContent('exit 3')
  })

  // The answer of `forge run start --json` made the box twice as high for the half second before it went.
  it('stands still while a command runs that ends it: what is printed shows once it takes longer', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true })
    const h = await open({ ...threshold, closeOnDone: true }, {
      'POST /app/commands': command({ input: 'the value date' }),
      'POST /app/commands/c1/run': command({ state: 'running', started: 2 }),
    })
    await press('Apply')
    const output: CommandState['output'] = [
      { stream: 'out', text: 'the run took it\n{\n  "key": "k1"\n}\n' },
      { stream: 'err', text: 'note: it is a copy\n' },
    ]
    h.event('command:c1', command({ input: 'the value date', state: 'running', started: 2, output }))
    await screen.findByText('Running')
    act(() => vi.advanceTimersByTime(2000))
    expect(screen.queryByLabelText('Output')).toBeNull()
    expect(screen.getByLabelText('Its input')).toHaveTextContent('the value date')
    act(() => vi.advanceTimersByTime(1000))
    expect(await screen.findByLabelText('Output')).toHaveTextContent(/^the run took it note: it is a copy$/)
    expect(screen.queryByLabelText('Its input')).toBeNull()
  })

  it('folds away an answer in JSON, which is for the app', async () => {
    const h = await open(threshold, { 'POST /app/commands': command(), 'POST /app/commands/c1/run': command({ state: 'running', started: 2 }) })
    await press('Apply')
    const output: CommandState['output'] = [{ stream: 'out', text: '{"set": "P1"}\n' }]
    h.event('command:c1', command({ state: 'running', started: 2, output }))
    await screen.findByText('Running')
    expect(screen.queryByLabelText('Output')).toBeNull()
    h.event('command:c1', command({ state: 'done', exit: 0, started: 2, ended: 3, output }))
    const printed = (await screen.findByText('What it printed')).closest('details')!
    expect(printed).not.toHaveAttribute('open')
    expect(within(printed).getByText(/"set": "P1"/)).toBeInTheDocument()
    expect(screen.getAllByLabelText('Output')).toHaveLength(1)
  })

  it('leaves the second click of a double one alone', async () => {
    const dry = command({ id: 'd1', kind: 'runs.rm', line: 'forge runs rm /runs/p1 --dry-run', copy: 'x', dry_run: true })
    const real = command({ id: 'r1', kind: 'runs.rm', line: 'forge runs rm /runs/p1 --yes', copy: 'y', destructive: true })
    const h = await open(
      { title: 'Delete this run?', action: 'Delete', destructive: true, dryRun: true, request: { kind: 'runs.rm', run: 'k1' } },
      { 'POST /app/commands': (body: { dry_run?: boolean }) => (body.dry_run ? dry : real), 'POST /app/commands/d1/run': { ...dry, state: 'running' }, 'POST /app/commands/r1/run': { ...real, state: 'running' } },
    )
    const key = await screen.findByRole('button', { name: 'Dry run' })
    await waitFor(() => expect(key).toBeEnabled())
    fireEvent.click(key, { detail: 2 }) // of the double click that opened the dialog
    expect(runs(h)).toEqual([])
    fireEvent.click(key, { detail: 1 })
    await waitFor(() => expect(runs(h)).toEqual(['/app/commands/d1/run']))
    h.event('command:d1', { ...dry, state: 'done', exit: 0, output: [] })
    const remove = await screen.findByRole('button', { name: 'Delete' })
    await waitFor(() => expect(remove).toBeEnabled())
    fireEvent.click(remove, { detail: 2 })
    expect(runs(h)).toHaveLength(1)
    fireEvent.click(remove, { detail: 1 })
    await waitFor(() => expect(runs(h)).toHaveLength(2))
  })

  it.each([
    ['what ran', {}, 'forge control set /runs/p1 qa-threshold P1 --actor ui'],
    ['how it stands', { detail: 'P2 is as it was' }, 'P2 is as it was'],
  ])('says in a toast how a command ended when its dialog was closed while it ran, with %s', async (_, said, shown) => {
    const onDone = vi.fn()
    const onEnd = vi.fn()
    const h = await renderPanel(
      <Toaster>
        <Asker ask={{ ...threshold, onDone, onEnd }} />
      </Toaster>,
      { routes: { 'POST /app/commands': command(), 'POST /app/commands/c1/run': command({ state: 'running', started: 2 }) } },
    )
    // Generous waits: the dialog's opening and closing and the toast's arrival each take a few renders,
    // slow when the whole suite runs at once.
    const slow = { timeout: 3000 }
    fireEvent.click(screen.getByRole('button', { name: 'Change' }))
    await screen.findByRole('alertdialog', undefined, slow)
    await press('Apply', slow)
    await waitFor(() => expect(runs(h)).toEqual(['/app/commands/c1/run']), slow)
    h.event('command:c1', command({ state: 'running', started: 2 }))
    fireEvent.click(await screen.findByRole('button', { name: 'Close' }, slow))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull(), { timeout: 3000 })
    expect(document.querySelector('[data-slot=toast]')).toBeNull() // nothing to say yet

    h.event('command:c1', command({ state: 'failed', exit: 2, started: 2, ended: 3, ...said }))
    expect(await screen.findByText('Block reviews from P1 instead of P2: Failed: exit 2', undefined, { timeout: 3000 })).toBeInTheDocument()
    expect(screen.getByText(shown)).toBeInTheDocument()
    expect(onDone).not.toHaveBeenCalled() // a failure changes nothing the panel shows
    expect(onEnd).toHaveBeenCalledTimes(1) // its watcher tells how it ended
    expect(onEnd.mock.calls[0][0]).toMatchObject({ state: 'failed', exit: 2 })
  })

  it('goes where the change leads, or lets a notice go there once the dialog was closed', async () => {
    const goOn = vi.fn()
    const h = await renderPanel(
      <Toaster>
        <Asker ask={{ ...threshold, goOn }} />
      </Toaster>,
      { routes: { 'POST /app/commands': command(), 'POST /app/commands/c1/run': command({ state: 'running', started: 2 }) } },
    )
    const slow = { timeout: 3000 }
    const start = async () => {
      const before = runs(h).length
      fireEvent.click(screen.getByRole('button', { name: 'Change' }))
      await press('Apply', slow)
      await waitFor(() => expect(runs(h)).toHaveLength(before + 1), slow)
      h.event('command:c1', command({ state: 'running', started: 2 }))
      await screen.findByRole('button', { name: 'Close' }, slow)
    }
    await start()
    h.event('command:c1', command({ state: 'done', exit: 0, started: 2, ended: 3 }))
    await waitFor(() => expect(goOn).toHaveBeenCalledTimes(1), slow)
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull(), slow)

    goOn.mockClear()
    await start()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull(), slow)
    h.event('command:c1', command({ state: 'done', exit: 0, started: 2, ended: 3 }))
    const show = await screen.findByRole('button', { name: 'Show' }, slow)
    expect(goOn).not.toHaveBeenCalled() // the person may be anywhere by now
    fireEvent.click(show)
    expect(goOn).toHaveBeenCalledTimes(1)
  })

  it('gives the keys to its action once that can run, also beside a choice, and to Cancel when it removes something', async () => {
    const choice = { label: 'Keep it for its next try instead', apply: (request: Ask['request']) => request }
    const h = await open({ ...threshold, choice }, { 'POST /app/commands': command(), 'POST /app/commands/c1/run': command({ state: 'running', started: 2 }) })
    const apply = screen.getByRole('button', { name: 'Apply' })
    await waitFor(() => expect(apply).toHaveFocus())
    // A key still held down from what opened the dialog confirms nothing.
    expect(fireEvent.keyDown(apply, { key: 'Enter', repeat: true })).toBe(false)
    expect(fireEvent.keyDown(apply, { key: 'Enter' })).toBe(true)
    expect(runs(h)).toEqual([])
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    cleanup()
    await open({ ...threshold, destructive: true }, { 'POST /app/commands': command() })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Apply' })).toBeEnabled())
    await waitFor(() => expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus())
  })

  it('gives the keys to Close once the change has run, unless the person is elsewhere in it', async () => {
    const running = command({ state: 'running', started: 2 })
    const routes = { 'POST /app/commands': command(), 'POST /app/commands/c1/run': running }
    const h = await open(threshold, routes)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Apply' })).toHaveFocus())
    await press('Apply')
    h.event('command:c1', running)
    const close = await screen.findByRole('button', { name: 'Close' })
    expect(close).not.toHaveFocus() // while it runs, one more Enter does not put it out of sight
    h.event('command:c1', command({ state: 'failed', exit: 3, started: 2, ended: 3 }))
    await waitFor(() => expect(close).toHaveFocus())
    expect(fireEvent.keyDown(close, { key: 'Enter', repeat: true })).toBe(false)
    cleanup()

    const again = await open(threshold, routes)
    await press('Apply')
    again.event('command:c1', running)
    const copy = await screen.findByRole('button', { name: /^Copy/ })
    copy.focus()
    again.event('command:c1', command({ state: 'done', exit: 0, started: 2, ended: 3 }))
    expect(await screen.findByText('Done')).toBeInTheDocument()
    expect(copy).toHaveFocus()
  })

  it('gives the keys to Close when what comes next removes something, or when nothing more can run', async () => {
    const dry = command({ id: 'd1', kind: 'runs.rm', line: 'forge runs rm /runs/p1 --dry-run', copy: 'x', dry_run: true })
    const real = command({ id: 'r1', kind: 'runs.rm', line: 'forge runs rm /runs/p1 --yes', copy: 'y', destructive: true })
    const remove: Ask = { title: 'Delete this run?', action: 'Delete', destructive: true, dryRun: true, request: { kind: 'runs.rm', run: 'k1' } }
    const routes = { 'POST /app/commands': (body: { dry_run?: boolean }) => (body.dry_run ? dry : real), 'POST /app/commands/d1/run': { ...dry, state: 'running' } }
    const dryRun = async () => {
      const h = await open(remove, routes)
      const key = await screen.findByRole('button', { name: 'Dry run' })
      await waitFor(() => expect(key).toBeEnabled())
      key.focus()
      fireEvent.click(key)
      await waitFor(() => expect(runs(h)).toHaveLength(1))
      h.event('command:d1', { ...dry, state: 'running' })
      const close = await screen.findByRole('button', { name: 'Close' })
      expect(key).toHaveFocus() // and next it is the key that deletes
      return { h, close }
    }
    const well = await dryRun()
    well.h.event('command:d1', { ...dry, state: 'done', exit: 0, output: [] })
    expect(await screen.findByRole('button', { name: 'Delete' })).toBeEnabled()
    await waitFor(() => expect(well.close).toHaveFocus())
    cleanup()

    const badly = await dryRun()
    badly.h.event('command:d1', { ...dry, state: 'failed', exit: 3, output: [{ stream: 'err', text: 'forge runs rm: it runs\n' }] })
    await waitFor(() => expect(badly.close).toHaveFocus())
    cleanup()

    await open(threshold, { 'POST /app/commands': () => new Response('{"error":"gone","detail":"this run is gone"}', { status: 409 }) })
    expect(await screen.findByText('This run is gone.')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus())
  })

  it('has what is on screen read again once a change ended, well or not, here or after the dialog was closed', async () => {
    await new Promise((resolve) => setTimeout(resolve, 60)) // what the changes of the tests before still have to tell
    const looks = vi.fn()
    function Looker() {
      useLookAgain(looks)
      return null
    }
    const h = await renderPanel(
      <Toaster>
        <Asker ask={threshold} />
        <Looker />
      </Toaster>,
      { routes: { 'POST /app/commands': command(), 'POST /app/commands/c1/run': command({ state: 'running', started: 2 }) } },
    )
    const slow = { timeout: 3000 }
    const start = async () => {
      const before = runs(h).length
      fireEvent.click(screen.getByRole('button', { name: 'Change' }))
      await press('Apply', slow)
      await waitFor(() => expect(runs(h)).toHaveLength(before + 1), slow)
      h.event('command:c1', command({ state: 'running', started: 2 }))
      return screen.findByRole('button', { name: 'Close' }, slow)
    }
    const close = await start()
    expect(looks).toHaveBeenCalledTimes(1) // it opened
    h.event('command:c1', command({ state: 'done', exit: 0, started: 2, ended: 3 }))
    await waitFor(() => expect(looks).toHaveBeenCalledTimes(2))
    fireEvent.click(close)
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull(), slow)

    fireEvent.click(await start())
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull(), slow)
    h.event('command:c1', command({ state: 'failed', exit: 1, started: 2, ended: 3 })) // it may have changed a part
    await waitFor(() => expect(looks).toHaveBeenCalledTimes(3))
  })

  it('runs nothing on Cancel or Escape', async () => {
    const onEnd = vi.fn()
    const h = await open({ ...threshold, onEnd }, { 'POST /app/commands': command() })
    await screen.findByText(inFull(/qa-threshold P1/))
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    fireEvent.click(screen.getByRole('button', { name: 'Change' }))
    const dialog = await screen.findByRole('alertdialog')
    await screen.findByText(inFull(/qa-threshold P1/))
    fireEvent.keyDown(dialog, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(runs(h)).toEqual([])
    expect(onEnd.mock.calls).toEqual([[undefined], [undefined]]) // each time: it never ran
  })

  it('goes when the person goes back to the page before, and what runs goes on', async () => {
    const onEnd = vi.fn()
    const h = await open({ ...threshold, onEnd }, {
      'POST /app/commands': command(),
      'POST /app/commands/c1/run': command({ state: 'running', started: 2 }),
    })
    await screen.findByText(inFull(/qa-threshold P1/))
    fireEvent.popState(window)
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(runs(h)).toEqual([])
    expect(onEnd.mock.calls).toEqual([[undefined]]) // it never ran
    fireEvent.click(screen.getByRole('button', { name: 'Change' }))
    await screen.findByRole('alertdialog')
    await press('Apply')
    await waitFor(() => expect(runs(h)).toEqual(['/app/commands/c1/run']))
    h.event('command:c1', command({ state: 'running', started: 2 }))
    await screen.findByRole('button', { name: 'Close' })
    fireEvent.popState(window)
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    h.event('command:c1', command({ state: 'done', exit: 0, started: 2, ended: 3 }))
    await waitFor(() => expect(onEnd).toHaveBeenCalledTimes(2))
    expect(onEnd.mock.calls[1][0]).toMatchObject({ state: 'done' })
  })

  it('runs a dry run first, shows its report, then asks again before the change', async () => {
    const dry = command({ id: 'd1', kind: 'runs.rm', line: 'forge runs rm /runs/p1 --dry-run --worktrees', copy: 'x', dry_run: true })
    const real = command({ id: 'r1', kind: 'runs.rm', line: 'forge runs rm /runs/p1 --yes --worktrees', copy: 'y', destructive: true })
    const prepared: unknown[] = []
    const h = await open(
      {
        title: 'Delete this run?',
        action: 'Delete',
        destructive: true,
        dryRun: true,
        request: { kind: 'runs.rm', run: 'k1', worktrees: true },
      },
      {
        'POST /app/commands': (body: { dry_run?: boolean }) => {
          prepared.push(body)
          return body.dry_run ? dry : real
        },
        'POST /app/commands/d1/run': { ...dry, state: 'running' },
        'POST /app/commands/r1/run': { ...real, state: 'running' },
      },
    )
    expect(await screen.findByText(inFull('forge runs rm /runs/p1 --dry-run --worktrees'))).toBeInTheDocument()
    expect(screen.getByText('Dry run first')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Dry run' }))
    await waitFor(() => expect(runs(h)).toEqual(['/app/commands/d1/run']))
    h.event('command:d1', { ...dry, state: 'done', exit: 0, output: [{ stream: 'out', text: '  worktree  /w/a  task-a (clean)\nforge runs rm: dry run, nothing was changed\n' }] })
    expect(await screen.findByText(/worktree \/w\/a/)).toBeInTheDocument()
    expect(screen.getByText("Dry run done: nothing was changed")).toBeInTheDocument()
    expect(await screen.findByText(inFull('forge runs rm /runs/p1 --yes --worktrees'))).toBeInTheDocument()
    expect(prepared).toEqual([
      { kind: 'runs.rm', run: 'k1', worktrees: true, dry_run: true },
      { kind: 'runs.rm', run: 'k1', worktrees: true },
    ])
    const remove = screen.getByRole('button', { name: 'Delete' })
    expect(remove).toHaveClass('text-alert-ink')
    fireEvent.click(remove)
    await waitFor(() => expect(runs(h)).toEqual(['/app/commands/d1/run', '/app/commands/r1/run']))
  })

  it('starts a dry run by itself when its own key led here, and never the change', async () => {
    const dry = command({ id: 'd1', kind: 'runs.rm', line: 'forge runs rm /runs/p1 --dry-run', copy: 'x', dry_run: true })
    const real = command({ id: 'r1', kind: 'runs.rm', line: 'forge runs rm /runs/p1 --yes', copy: 'y', destructive: true })
    const h = await open(
      { title: 'Delete this run?', action: 'Delete', destructive: true, dryRun: 'now', request: { kind: 'runs.rm', run: 'k1' } },
      { 'POST /app/commands': (body: { dry_run?: boolean }) => (body.dry_run ? dry : real), 'POST /app/commands/d1/run': { ...dry, state: 'running' }, 'POST /app/commands/r1/run': { ...real, state: 'running' } },
    )
    await waitFor(() => expect(runs(h)).toEqual(['/app/commands/d1/run']))
    h.event('command:d1', { ...dry, state: 'done', exit: 0, output: [] })
    expect(await screen.findByRole('button', { name: 'Delete' })).toBeEnabled()
    expect(runs(h)).toEqual(['/app/commands/d1/run'])
  })

  it('says in its own words why a command of forge failed, with what it printed under it', async () => {
    const h = await open(threshold, {
      'POST /app/commands': command(),
      'POST /app/commands/c1/run': command({ state: 'running' }),
    })
    await press('Apply')
    await waitFor(() => expect(runs(h)).toHaveLength(1))
    h.event('command:c1', command({
      state: 'failed',
      exit: 3,
      output: [
        { stream: 'out', text: 'checking\n' },
        { stream: 'err', text: 'forge control: qa-threshold: P9 is not a level\n' },
      ],
    }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Failed: qa-threshold: P9 is not a level')
    const printed = screen.getByText('What it printed, exit 3').closest('details')!
    expect(printed).not.toHaveAttribute('open')
    expect(within(printed).getByText(/forge control: qa-threshold: P9 is not a level/)).toHaveClass('text-glass-red')
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
  })

  it('says why a command failed also where a summary would have told what it did', async () => {
    const Told = ({ state }: { state: CommandState }) => (state.output.some(({ text }) => text.startsWith('{')) ? <span>It is told.</span> : null)
    const h = await open({ ...threshold, summary: (state) => <Told state={state} /> }, {
      'POST /app/commands': command(),
      'POST /app/commands/c1/run': command({ state: 'running' }),
    })
    await press('Apply')
    await waitFor(() => expect(runs(h)).toHaveLength(1))
    h.event('command:c1', command({ state: 'failed', exit: 2, output: [{ stream: 'err', text: 'forge issues: gh issue list failed: not signed in\n' }] }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Failed: gh issue list failed: not signed in')
    expect(document.querySelector('[data-slot=command-summary]')).toBeNull()
    // What it answered before it failed is told as ever.
    h.event('command:c1', command({ state: 'failed', exit: 1, output: [{ stream: 'out', text: '{"done": []}\n' }] }))
    expect(await screen.findByText('It is told.')).toBeInTheDocument()
  })

  it('offers no change after a dry run that found nothing to do', async () => {
    const dry = command({ id: 'd1', kind: 'findings.file', line: 'forge issues /work/shop', copy: 'x', dry_run: true })
    const prepared: unknown[] = []
    const h = await open(
      {
        title: 'File this finding on GitHub?',
        action: 'File on GitHub',
        dryRun: 'now',
        nothing: (state) => state.output.some(({ text }) => text.includes('nothing')),
        request: { kind: 'findings.file', project: '1a2b3c4d', fps: ['0123456789ab'] },
      },
      {
        'POST /app/commands': (body: { dry_run?: boolean }) => {
          prepared.push(body)
          return dry
        },
        'POST /app/commands/d1/run': { ...dry, state: 'running' },
      },
    )
    await waitFor(() => expect(runs(h)).toEqual(['/app/commands/d1/run']))
    h.event('command:d1', { ...dry, state: 'done', exit: 0, output: [{ stream: 'out', text: 'nothing to file' }] })
    expect(await screen.findByText('nothing to file')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus())
    expect(screen.queryByRole('button', { name: 'File on GitHub' })).toBeNull()
    expect(prepared).toHaveLength(1)
  })

  it('keeps the last lines of any other failure in view, with its exit code', async () => {
    const h = await open(threshold, { 'POST /app/commands': command(), 'POST /app/commands/c1/run': command({ state: 'running' }) })
    await press('Apply')
    await waitFor(() => expect(runs(h)).toHaveLength(1))
    h.event('command:c1', command({ state: 'failed', exit: 1, output: [{ stream: 'err', text: 'forge control: it is asked\nTraceback: no such file\n' }] }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Failed: exit 1')
    expect(screen.getByText(/no such file/)).toHaveClass('text-glass-red')
    expect(screen.queryByText(/What it printed/)).toBeNull()
  })

  it('says why the server refused, and lets the user try again', async () => {
    let busy = true
    const h = await open(threshold, {
      'POST /app/commands': command(),
      'POST /app/commands/c1/run': () =>
        busy ? new Response('{"error":"busy","detail":"another command is changing this run"}', { status: 409 }) : command({ state: 'running' }),
    })
    await press('Apply')
    expect(await screen.findByText('Another command is changing this run.')).toBeInTheDocument()
    busy = false
    await press('Apply')
    await waitFor(() => expect(runs(h)).toHaveLength(2))
  })

  it('only offers to copy in read-only mode', async () => {
    const writeText = vi.fn(async () => {})
    Object.assign(navigator, { clipboard: { writeText } })
    await open(threshold, { 'POST /app/commands': command({ read_only: true }) }, { read_only: true, data_server: { state: 'up' } })
    await screen.findByText(inFull(/qa-threshold P1/))
    expect(screen.queryByRole('button', { name: 'Apply' })).toBeNull()
    expect(screen.getByText('Read-only: copy the command')).toBeInTheDocument()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Copy command' })))
    expect(writeText).toHaveBeenCalledWith('forge control set /runs/p1 qa-threshold P1 --actor ui')
  })

  it('shows what a command reads on its input, and copies it piped in', async () => {
    const answer = command({
      kind: 'control.answer',
      line: 'forge control retry /runs/p1 t1 --answer-file - --actor ui',
      input: 'the value date',
      copy: "printf '%s' 'the value date' | forge control retry /runs/p1 t1 --answer-file - --actor ui",
    })
    const writeText = vi.fn(async () => {})
    Object.assign(navigator, { clipboard: { writeText } })
    await open({ title: 'Send this answer?', action: 'Send', request: { kind: 'control.answer', run: 'k1', task: 't1', text: 'the value date' } }, {
      'POST /app/commands': answer,
    })
    expect(await screen.findByText('With this on its input')).toBeInTheDocument()
    expect(screen.getByText('the value date')).toBeInTheDocument()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Copy command' })))
    expect(writeText).toHaveBeenCalledWith(answer.copy)
  })

  it('writes the letters of that input which do not show by their numbers', async () => {
    const input = 'the value date\u200b\u202e'
    await open({ title: 'Send this answer?', action: 'Send', request: { kind: 'control.answer', run: 'k1', task: 't1', text: input } }, {
      'POST /app/commands': command({ kind: 'control.answer', line: 'forge control retry /runs/p1 t1 --answer-file - --actor ui', input }),
    })
    expect(await screen.findByLabelText('Its input')).toHaveTextContent('the value date<U+200B U+202E>')
  })

  it('shows a harness update step by step, waits for what uses it, and can stop waiting', async () => {
    const steps = ['npm install -g @openai/codex@latest', 'codex --version', 'forge doctor']
    const update = command({
      id: 'u1',
      kind: 'harness.update',
      run: undefined,
      harness: 'codex',
      line: steps.join('\n'),
      copy: steps.join(' && '),
      steps,
      timeout: 1200,
    })
    const waiting = { ...update, state: 'waiting' as const, waits_for: ['the session codex · forge · sol', 'docs · dwarf'] }
    const h = await open(
      { title: 'Update codex to 0.180.0?', action: 'Update when idle', wait: true, request: { kind: 'harness.update', harness: 'codex' } },
      {
        'POST /app/commands': update,
        'POST /app/commands/u1/run?when=idle': waiting,
        'POST /app/commands/u1/cancel': { ...update, state: 'stopped', detail: 'cancelled before it ran', ended: 3 },
      },
    )
    const lines = await screen.findByRole('list', { name: 'Steps' })
    expect([...lines.querySelectorAll('code')].map((code) => code.textContent)).toEqual(steps)
    fireEvent.click(screen.getByRole('button', { name: 'Update when idle' }))
    // An update runs with when=idle: it waits instead of being refused while codex is in use.
    await waitFor(() => expect(h.fetch.mock.calls.some(([path]) => path === '/app/commands/u1/run?when=idle')).toBe(true))
    h.event('command:u1', waiting)
    expect(await screen.findByText('Waits for 2 uses to end.')).toBeInTheDocument()
    expect(screen.getByText('the session codex · forge · sol')).toBeInTheDocument()
    expect(screen.getByText('Waiting')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Stop waiting' }))
    await waitFor(() => expect(h.fetch.mock.calls.some(([path]) => path === '/app/commands/u1/cancel')).toBe(true))
    h.event('command:u1', { ...update, state: 'stopped', detail: 'cancelled before it ran', ended: 3 })
    expect(await screen.findByText('Not run')).toBeInTheDocument()
    expect(screen.getByText('cancelled before it ran')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Stop waiting' })).toBeNull()
  })

  it('marks the step running, and where each step starts in the output', async () => {
    const steps = ['brew upgrade --cask codex', 'codex --version', 'forge doctor']
    const update = command({ id: 'u2', kind: 'harness.update', harness: 'codex', line: steps.join('\n'), copy: steps.join(' && '), steps })
    const h = await open(
      { title: 'Update codex?', action: 'Update', wait: true, request: { kind: 'harness.update', harness: 'codex' } },
      { 'POST /app/commands': update, 'POST /app/commands/u2/run?when=idle': { ...update, state: 'running', started: 2 } },
    )
    fireEvent.click(await screen.findByRole('button', { name: 'Update' }))
    h.event('command:u2', {
      ...update,
      state: 'running',
      started: 2,
      step: 1,
      output: [
        { stream: 'out', text: '==> Upgrading codex\n' },
        { stream: 'step', text: 'codex --version' },
        { stream: 'out', text: 'codex-cli 0.180.0\n' },
      ],
    })
    expect(await screen.findByText('Running: step 2 of 3')).toBeInTheDocument()
    const running = screen.getByRole('list', { name: 'Steps' }).querySelector('[aria-current="step"]')
    expect(running).toHaveTextContent('codex --version')
    const marks = [...document.querySelectorAll('[data-slot="step-mark"]')].map((mark) => mark.textContent)
    expect(marks).toEqual(['$ brew upgrade --cask codex\n', '\n$ codex --version\n'])
  })

  it('offers a choice that changes the command until its dry run ran', async () => {
    const rm = (branches: boolean, dry: boolean) =>
      command({
        id: `${branches ? 'b' : 'n'}${dry ? 'd' : 'r'}`,
        kind: 'worktrees.rm',
        line: `forge worktrees rm /w/a${branches ? ' --branches' : ''}${dry ? ' --dry-run' : ''} --json --actor ui`,
        copy: 'x',
        dry_run: dry,
      })
    const prepared: unknown[] = []
    const h = await open(
      {
        title: 'Remove 1 worktree?',
        action: 'Remove',
        destructive: true,
        dryRun: true,
        request: { kind: 'worktrees.rm', paths: ['/w/a'] },
        choice: { label: 'Also delete merged branches', apply: (request, on) => ({ ...request, branches: on }) },
      },
      {
        'POST /app/commands': (body: { branches?: boolean; dry_run?: boolean }) => {
          prepared.push(body)
          return rm(!!body.branches, !!body.dry_run)
        },
        'POST /app/commands/bd/run': { ...rm(true, true), state: 'running' },
      },
    )
    expect(await screen.findByText(inFull('forge worktrees rm /w/a --dry-run --json --actor ui'))).toBeInTheDocument()
    const box = screen.getByRole('checkbox', { name: 'Also delete merged branches' })
    fireEvent.click(box)
    expect(await screen.findByText(inFull('forge worktrees rm /w/a --branches --dry-run --json --actor ui'))).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Dry run' }))
    await waitFor(() => expect(runs(h)).toEqual(['/app/commands/bd/run']))
    expect(box).toBeDisabled() // the change runs with the choice its dry run had
    h.event('command:bd', { ...rm(true, true), state: 'done', exit: 0, output: [] })
    expect(await screen.findByText(inFull('forge worktrees rm /w/a --branches --json --actor ui'))).toBeInTheDocument()
    expect(prepared).toEqual([
      { kind: 'worktrees.rm', paths: ['/w/a'], branches: false, dry_run: true },
      { kind: 'worktrees.rm', paths: ['/w/a'], branches: true, dry_run: true },
      { kind: 'worktrees.rm', paths: ['/w/a'], branches: true },
    ])
  })
})

describe('a question that comes up by itself', () => {
  const slow = { timeout: 3000 }

  function Goal({ got }: { got: (ask: AskFunction) => void }) {
    const ask = useAsk()
    useEffect(() => got(ask), [ask, got])
    return <input aria-label="Goal" />
  }

  async function asks() {
    let ask: AskFunction = () => {}
    const got = (fn: AskFunction) => void (ask = fn)
    const h = await renderPanel(<Goal got={got} />, { routes: { 'POST /app/commands': command() } })
    return { h, ask: (asked: Partial<Ask>) => act(() => ask({ ...threshold, ...asked })) }
  }

  it('waits for its turn, and goes once its answer was given elsewhere', async () => {
    const { ask } = await asks()
    const until = new AbortController()
    const first = vi.fn()
    const second = vi.fn()
    ask({ title: 'First?', unasked: true, onEnd: first })
    ask({ title: 'Second?', unasked: true, until: until.signal, onEnd: second })
    ask({ title: 'Third?', unasked: true })
    expect(await screen.findByText('First?')).toBeInTheDocument()
    expect(screen.getAllByRole('alertdialog')).toHaveLength(1)
    await press('Cancel')
    expect(await screen.findByText('Second?')).toBeInTheDocument()
    expect(first.mock.calls).toEqual([[undefined]])
    act(() => until.abort())
    expect(await screen.findByText('Third?')).toBeInTheDocument()
    expect(screen.queryByText('Second?')).toBeNull()
    expect(second).not.toHaveBeenCalled()
  })

  it('takes no key the person types elsewhere, and waits behind what they ask themselves', async () => {
    const { ask } = await asks()
    const goal = screen.getByRole('textbox', { name: 'Goal' })
    goal.focus()
    fireEvent.keyDown(goal, { key: 'a' })
    ask({ title: 'Of an AI?', unasked: true })
    ask({ title: 'Mine?' })
    expect(await screen.findByText('Mine?')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cancel' }).closest('[inert]')).toBeNull()
    await press('Cancel')
    expect(await screen.findByText('Of an AI?', undefined, slow)).toBeInTheDocument()
    const dialog = screen.getByRole('alertdialog')
    await waitFor(() => expect(dialog).toHaveFocus()) // and none of its keys
    expect(screen.getByRole('button', { name: 'Cancel' }).closest('[inert]')).not.toBeNull()
    fireEvent.keyDown(dialog, { key: 'Escape' })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Cancel' }).closest('[inert]')).toBeNull(), slow)
    expect(screen.getByRole('button', { name: 'Apply' })).toBeEnabled()
    expect(dialog).toHaveFocus()
    fireEvent.keyDown(dialog, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  })

  it('stays when the person goes back, as it is about no page', async () => {
    const { ask } = await asks()
    const onEnd = vi.fn()
    ask({ title: 'Merge it?', unasked: true, onEnd })
    await screen.findByText('Merge it?')
    fireEvent.popState(window)
    await press('Cancel', slow)
    expect(onEnd).toHaveBeenCalledTimes(1)
  })

  it('stays with its outcome once the person confirmed it', async () => {
    const { h, ask } = await asks()
    const until = new AbortController()
    const run = vi.fn(() => Promise.resolve())
    ask({ title: 'Merge it?', unasked: true, until: until.signal, run })
    await press('Apply', slow)
    expect(run.mock.calls).toEqual([['c1']])
    expect(runs(h)).toEqual([]) // the answer starts it, not the app's own route
    act(() => until.abort())
    h.event('command:c1', command({ state: 'done', exit: 0, started: 2, ended: 3 }))
    expect(await screen.findByText('Done')).toBeInTheDocument()
  })
})

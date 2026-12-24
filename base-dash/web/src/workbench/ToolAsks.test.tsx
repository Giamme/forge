import { fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CommandState } from '@/lib/commands'
import { SYSTEM_KEY } from '@/lib/notifications'
import { appWindow, noteWord } from '@/test/app-window'
import { renderPanel } from '@/test/panel'
import { TOOL_ASKS_TOPIC, ToolAsks } from './ToolAsks'

const merge = {
  id: 'a1',
  key: 'user:github',
  extension: 'GitHub',
  tool: 'github__merge',
  title: 'Merge a pull request',
  project: '/shop',
  action: 'merge',
  action_title: 'Merge the pull request',
  fields: { number: '7' },
  line: 'gh pr merge 7',
}

const command = (over: Partial<CommandState> = {}): CommandState => ({
  id: 'c1',
  kind: 'extension.act',
  line: merge.line,
  copy: merge.line,
  state: 'prepared',
  output: [],
  prepared: 1,
  timeout: 120,
  ...over,
})

const ANSWER = 'POST /app/extensions/tool/answer'

async function asked(routes: Record<string, unknown> = {}) {
  const answered = vi.fn(() => ({}))
  const h = await renderPanel(<ToolAsks />, { routes: { 'POST /app/commands': command(), [ANSWER]: answered, ...routes }, values: { [SYSTEM_KEY]: true } })
  h.event(TOOL_ASKS_TOPIC, { asks: [merge] })
  return { h, answered }
}

async function press(name: string) {
  await waitFor(() => expect(screen.getByRole('button', { name })).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name }))
}

afterEach(() => vi.restoreAllMocks())

describe('what an AI asks', () => {
  it('runs once the person confirmed: their answer names the command, which the app then starts', async () => {
    const { h, answered } = await asked()
    expect(await screen.findByText('Merge the pull request?')).toBeInTheDocument()
    expect(screen.getByText(/Your AI asks to run this through GitHub's tool github__merge, in its project, and waits/)).toBeInTheDocument()
    await press('Run')
    await waitFor(() => expect(answered.mock.calls).toEqual([[{ id: 'a1', command: 'c1' }]]))
    h.event(TOOL_ASKS_TOPIC, { asks: [] })
    h.event('command:c1', command({ state: 'done', exit: 0, started: 2, ended: 3 }))
    expect(await screen.findByText('Done')).toBeInTheDocument()
    await press('Close')
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(answered).toHaveBeenCalledTimes(1)
  })

  it('is told when the person declines, and only by the window where they did', async () => {
    const { h, answered } = await asked()
    await screen.findByText('Merge the pull request?')
    h.event(TOOL_ASKS_TOPIC, { asks: [merge, { ...merge, id: 'a2', action_title: 'Close the issue' }] })
    h.event(TOOL_ASKS_TOPIC, { asks: [{ ...merge, id: 'a2', action_title: 'Close the issue' }] }) // the first was answered in another window
    expect(await screen.findByText('Close the issue?')).toBeInTheDocument()
    expect(screen.queryByText('Merge the pull request?')).toBeNull()
    expect(answered).not.toHaveBeenCalled()
    await press('Cancel')
    await waitFor(() => expect(answered.mock.calls).toEqual([[{ id: 'a2', command: '' }]]))
  })

  it('is the system’s to say while no window is in front', async () => {
    const shown: unknown[][] = []
    vi.stubGlobal(
      'Notification',
      class {
        static permission = 'granted'
        constructor(...given: unknown[]) {
          shown.push(given)
        }
      },
    )
    vi.spyOn(document, 'hasFocus').mockReturnValue(false)
    const { h } = await asked()
    h.event(TOOL_ASKS_TOPIC, { asks: [merge] })
    expect(shown).toEqual([['Merge the pull request?', { body: 'Your AI waits for your answer. GitHub', tag: 'a1', icon: '/favicon.svg' }]])
  })

  it('goes from the system’s notifications once it is answered, in whichever window', async () => {
    const own = appWindow('linux', { notes: 'granted' })
    vi.spyOn(document, 'hasFocus').mockReturnValue(false)
    const { h } = await asked()
    expect(own.said('forge:notes:')).toEqual([noteWord({ show: { id: 'a1', title: 'Merge the pull request?', body: 'Your AI waits for your answer. GitHub' } })])
    h.event(TOOL_ASKS_TOPIC, { asks: [] })
    expect(own.said('forge:notes:')).toEqual([noteWord({ gone: ['a1'] })])
  })
})

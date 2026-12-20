import { describe, expect, it, vi } from 'vitest'
import { draftNow } from '@/lib/plans'
import { PrefsStore } from '@/lib/prefs'
import { frameMethods, type FrameEnv } from './extension-methods'

function env(projectRoot: string, prefs = new PrefsStore()) {
  const openPanel = vi.fn()
  const value = {
    key: 'built-in:github',
    id: 'github',
    panel: 'detail',
    extension: () => undefined,
    data: {} as FrameEnv['data'],
    store: { openPanel } as unknown as FrameEnv['store'],
    prefs,
    frame: () => null,
    project: () => null,
    projectRoot: () => projectRoot,
    onProject: () => () => {},
  } satisfies FrameEnv
  return { value, openPanel, prefs }
}

const call = { signal: new AbortController().signal, emit: () => {}, keep: () => {} } as never

describe('ui.start_run', () => {
  it('writes the goal in, in the frame’s project, and opens Start a run for the user to send', async () => {
    const { value, openPanel, prefs } = env('/work/shop')
    expect(await frameMethods(value)['ui.start_run']({ goal: 'Checkout fails on Safari (#7)' }, call)).toEqual({})
    expect(draftNow(prefs)).toMatchObject({ goal: 'Checkout fails on Safari (#7)', repo: '/work/shop' })
    expect(openPanel).toHaveBeenCalledWith('start-run')
  })

  it('keeps the repository picked there when the frame has no project', async () => {
    const prefs = new PrefsStore()
    await frameMethods(env('/work/shop', prefs).value)['ui.start_run']({ goal: 'one' }, call)
    await frameMethods(env('', prefs).value)['ui.start_run']({ goal: 'two' }, call)
    expect(draftNow(prefs)).toMatchObject({ goal: 'two', repo: '/work/shop' })
  })
})

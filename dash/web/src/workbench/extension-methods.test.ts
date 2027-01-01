import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { toast } from '@/components/ui/toast'
import { clearDesk, deskAt, talkPlace } from '@/lib/chat-desk'
import { chatPlace, talksBeside } from '@/lib/extension-chats'
import { syncPanels } from '@/lib/extensions'
import { ForgeData } from '@/lib/forgedata'
import { draftNow, writeGoal } from '@/lib/plans'
import { PrefsStore } from '@/lib/prefs'
import type { Socket } from '@/lib/socket'
import { withAgent } from '@/test/agents'
import { stubFetch } from '@/test/fakes'
import { inTwo, runDetail, runSummary } from '@/test/runs'
import { parse } from './address'
import { frameMethods, type FrameEnv } from './extension-methods'
import { registry } from './registry'
import { Selection } from './selection'

function env(projectRoot: string, prefs = new PrefsStore()) {
  const begin = vi.fn()
  const value = {
    key: 'built-in:github',
    id: 'github',
    panel: 'detail',
    extension: () => undefined,
    data: {} as FrameEnv['data'],
    store: { begin } as unknown as FrameEnv['store'],
    prefs,
    frame: () => null,
    project: () => null,
    projectRoot: () => projectRoot,
    onProject: () => () => {},
  } satisfies FrameEnv
  return { value, begin, prefs }
}

// The person is at the extension: their last click or key was in a page of it.
const call = { signal: new AbortController().signal, emit: () => {}, keep: () => {}, here: async () => true } as never

describe('ui.start_run', () => {
  it('writes the goal in, in the frame’s project, and goes to Home for the user to send', async () => {
    const { value, begin, prefs } = env('/work/shop')
    expect(await frameMethods(value)['ui.start_run']({ goal: 'Checkout fails on Safari (#7)' }, call)).toEqual({ opened: 'start-run' })
    expect(draftNow(prefs)).toMatchObject({ goal: 'Checkout fails on Safari (#7)', repo: '/work/shop' })
    expect(begin).toHaveBeenCalledOnce()
  })

  it('keeps the repository picked there when the frame has no project', async () => {
    const prefs = new PrefsStore()
    await frameMethods(env('/work/shop', prefs).value)['ui.start_run']({ goal: 'one' }, call)
    await frameMethods(env('', prefs).value)['ui.start_run']({ goal: 'two' }, call)
    expect(draftNow(prefs)).toMatchObject({ goal: 'two', repo: '/work/shop' })
  })

  it('goes back to the chat that stands beside the page and came from Forge, with the goal in its composer', async () => {
    const about = { extension: 'github', key: 'built-in:github', chat: 'detail', title: 'Maintainer' }
    const place = chatPlace('github', 'detail', '/work/shop')
    syncPanels([withAgent('github', 'GitHub', { id: 'detail', title: 'Maintainer', agent: 'Maintainer' }, 'Reads issues')])
    onTestFinished(() => registry.clear())
    onTestFinished(talksBeside('ext.github.detail', { key: 'c1', repo: '/work/shop', about, place }))
    onTestFinished(() => clearDesk(talkPlace('c1')))
    const sent: unknown[] = []
    stubFetch({
      'POST /app/chats/c1/hand': (body: unknown) => {
        sent.push(body)
        return { key: 'c1', chat_dir: '/d/c1', id: 'c1', repo: '/work/shop', model: 'opus:high', title: 'x', made: 1, updated: 1, state: 'idle', about: null, messages: [], turn: null }
      },
    })
    onTestFinished(() => void vi.unstubAllGlobals())
    const { value, begin, prefs } = env('/work/shop')
    const openChat = vi.fn()
    const store = { begin, openChat, address: () => parse('#/home'), api: { getPanel: () => ({ api: { isVisible: true } }) } }
    await frameMethods({ ...value, store: store as never })['ui.start_run']({ goal: 'Mend the login' }, call)
    await vi.waitFor(() => expect(openChat).toHaveBeenCalledWith('c1'))
    expect(sent).toEqual([{ repo: '/work/shop' }])
    expect(deskAt(talkPlace('c1'))).toMatchObject({ text: 'Mend the login', goal: true })
    expect([begin.mock.calls.length, draftNow(prefs).goal]).toEqual([0, ''])
  })

  // startOn asks for a goal that is about a run or a branch, where forge has one run as given.
  function startOn(about: Record<string, unknown>, over = {}) {
    const { value, begin, prefs } = env('/work/shop')
    const asks: string[] = []
    const run = { key: 'k7', run_id: 'r7', goal: 'Refunds', repo: '/work/shop/api', repo_root: '/work/shop', task_count: 2, counts: { MERGED: 2 }, ...over }
    const socket = {
      subscribe: (topic: string, handler: (data: unknown) => void) => {
        asks.push(topic)
        const full = topic === 'runs' ? { runs: [runSummary({ key: 'k1' }), runSummary(run)] } : topic.startsWith('/api/projects/checkout') ? { branch: 'main', dirty: null } : runDetail(run)
        queueMicrotask(() => handler({ seq: 1, at: 1, full }))
        return () => {}
      },
    } as unknown as Socket
    const start = frameMethods({ ...value, data: new ForgeData(socket) })['ui.start_run']
    return { asked: async () => start({ goal: 'Mend it', ...about }, call), draft: () => draftNow(prefs), begin, asks }
  }

  it('goes on from the work of a run that is done, which its branch stands for too', async () => {
    for (const about of [{ after: 'k7' }, { after: 'k7', branch: 'forge/r7-integration' }, { branch: 'forge/r7-integration' }]) {
      const { asked, draft } = startOn(about)
      await asked()
      expect(draft()).toMatchObject({ goal: 'Mend it', repo: '/work/shop', after: { key: 'k7', title: 'Refunds' }, branch: '' })
    }
  })

  it('starts from the project once a branch has the work of that run, and says which', async () => {
    const { asked, draft } = startOn({ after: 'k7' }, { landed: { branch: 'main', at: 1 } })
    await asked()
    expect(draft()).toMatchObject({ repo: '/work/shop', after: null, branch: 'main' })
    // Merged on a server alone it is not in the branch here yet, and its own work is there to go on from.
    const merged = startOn({ after: 'k7' }, { landed: { branch: 'origin/main', at: null, remote: true } })
    await merged.asked()
    expect(merged.draft()).toMatchObject({ after: { key: 'k7', title: 'Refunds' }, branch: '' })
  })

  it('goes on in the project alone from a run that worked in others too', async () => {
    const own = (api = {}) => ({ ...inTwo({}, { path: '/work/shop', root: '/work/shop', ...api }), kind: 'plan', task_count: 2 })
    const waits = startOn({ after: 'k7' }, own())
    await waits.asked()
    expect(waits.draft()).toMatchObject({ repo: '/work/shop', also: [], after: { key: 'k7', title: 'Refunds' }, branch: '' })
    // Its part is in a branch here, whatever became of the others.
    const is = startOn({ after: 'k7' }, own({ landed: { branch: 'develop', at: 1 } }))
    await is.asked()
    expect(is.draft()).toMatchObject({ repo: '/work/shop', after: null, branch: 'develop' })
  })

  it('keeps the commit that the goal needs, of the branch it is about, else of the one that is checked out', async () => {
    const commit = '89e6b28a840e6067bc444b4b6ec160d4f24592c8'
    const of = async (about: Record<string, unknown>) => {
      const { asked, draft, asks } = startOn({ commit, ...about })
      await asked()
      return [draft().branch, draft().newest, asks]
    }
    expect(await of({ branch: 'feat/refunds' })).toEqual(['feat/refunds', { branch: 'feat/refunds', commit }, []])
    expect(await of({})).toEqual(['', { branch: 'main', commit }, [`/api/projects/checkout?folder=%2Fwork%2Fshop&files=0&needs=${commit}`]])
    expect(await of({ commit: undefined })).toEqual(['', null, []])
    for (const odd of ['main', 'c0ffee', `${commit}0`, commit.toUpperCase(), 7]) await expect(startOn({ commit: odd }).asked()).rejects.toMatchObject({ kind: 'invalid' })
  })

  it('says that a run is not done instead of leaving its work out', async () => {
    const { asked, draft, begin } = startOn({ after: 'k7' }, { counts: { MERGED: 1, RUNNING: 1 } })
    await expect(asked()).rejects.toMatchObject({ kind: 'unavailable', message: 'That run is not done. A new one can go on from its work once every task is in' })
    expect([draft().goal, begin.mock.calls]).toEqual(['', []])
  })

  it('tells of any other branch that the goal is about, and takes nothing that is none', async () => {
    const { asked, draft } = startOn({ branch: 'feat/refunds' })
    await asked()
    expect(draft()).toMatchObject({ repo: '/work/shop', after: null, branch: 'feat/refunds' })
    for (const branch of ['-f', 'a b', 'a\u202eb', 'x'.repeat(251), 7]) await expect(startOn({ branch }).asked()).rejects.toMatchObject({ kind: 'invalid' })
    await expect(startOn({ after: '../k7' }).asked()).rejects.toMatchObject({ kind: 'invalid' })
  })
})

describe('a page that the person is not at', () => {
  const away = { signal: new AbortController().signal, emit: () => {}, keep: () => {}, here: async () => false } as never

  it('only offers a goal, and what they were writing comes back with Undo', async () => {
    const told = vi.spyOn(toast, 'add').mockReturnValue('t1')
    const press = () => (told.mock.calls.at(-1)![0] as { actionProps: { onClick: () => void } }).actionProps.onClick()
    const { value, begin, prefs } = env('/work/shop')
    writeGoal(prefs, 'Make the checkout faster', '/work/api')
    expect(await frameMethods(value)['ui.start_run']({ goal: 'Mend the login' }, away)).toEqual({ offered: 'start-run' })
    expect(told.mock.calls[0][0]).toMatchObject({ title: 'A goal for a new run is ready', actionProps: { children: 'Show' } })
    expect(draftNow(prefs)).toMatchObject({ goal: 'Make the checkout faster', repo: '/work/api' })
    expect(begin).not.toHaveBeenCalled()
    press()
    expect(begin).toHaveBeenCalledOnce()
    expect(draftNow(prefs)).toMatchObject({ goal: 'Mend the login', repo: '/work/shop' })
    expect(told.mock.calls.at(-1)![0]).toMatchObject({ actionProps: { children: 'Undo' } })
    press()
    expect(draftNow(prefs)).toMatchObject({ goal: 'Make the checkout faster', repo: '/work/api' })
  })

  it('picks no run for them', async () => {
    const pickRun = vi.fn()
    const methods = frameMethods({ ...env('/work/shop').value, store: { selection: { pickRun, get: () => ({ run: null, task: null }) } } as never })
    await expect(methods['selection.pick']({ run: 'k1' }, away)).rejects.toMatchObject({ kind: 'unavailable' })
    expect(pickRun).not.toHaveBeenCalled()
  })
})

describe('ui.toast', () => {
  it('shows an error of any length, cut, and refuses only what is no text', () => {
    const told = vi.spyOn(toast, 'add').mockReturnValue('t1')
    const say = (params: Record<string, unknown>) => frameMethods({ ...env('/work/shop').value, id: `long-${told.mock.calls.length}` })['ui.toast'](params, call)
    const long = `${'a/long/path '.repeat(30)}could not be written`
    say({ title: long, description: `why: ${long}${long}` })
    const { title, description } = told.mock.calls[0][0] as { title: string; description: string }
    expect([title.length <= 200, title.startsWith('a/long/path a/long/path'), title.endsWith('…'), description.length <= 420]).toEqual([true, true, true, true])
    // No half of a letter that takes two stays at the end.
    say({ title: `${'a'.repeat(198)}\u{1f600}\u{1f600}` })
    expect((told.mock.calls[1][0] as { title: string }).title).toBe(`${'a'.repeat(198)}…`)
    for (const title of [7, '', undefined]) expect(() => say({ title })).toThrow('title is a text of 200 characters at most')
    told.mockRestore()
  })
})

describe('runs.get and runs.follow', () => {
  it('give what forge says now, not what the page had of the run the last time', async () => {
    const handlers = new Map<string, (data: unknown) => void>()
    const socket = {
      subscribe: (topic: string, handler: (data: unknown) => void) => {
        handlers.set(topic, handler)
        return () => handlers.delete(topic)
      },
    } as unknown as Socket
    const data = new ForgeData(socket, { linger: 0 })
    const methods = frameMethods({ ...env('/work/shop').value, data })
    const say = (seq: number, goal: string) => handlers.get('run:k1')!({ seq, at: seq, full: runDetail({ goal }) })
    const goalOf = async (answer: unknown) => ((await answer) as { goal: string }).goal

    const first = goalOf(methods['runs.get']({ run: 'k1' }, call))
    say(1, 'Before')
    expect(await first).toBe('Before')
    await vi.waitFor(() => expect(handlers.size).toBe(0)) // nobody watches the run any more

    const events: unknown[] = []
    const again = goalOf(methods['runs.get']({ run: 'k1' }, call))
    methods['runs.follow']({ run: 'k1' }, { signal: new AbortController().signal, emit: (_: string, event: { detail: { goal: string } }) => events.push(event.detail.goal), keep: () => {} } as never)
    expect(events).toEqual([])
    say(1, 'After')
    expect(await again).toBe('After')
    expect(events).toEqual(['After'])
  })
})

describe('a run in several repositories', () => {
  it('is told as the project has it: its folder, its branch and where its part of the work is', async () => {
    const run = { key: 'k7', ...inTwo({ landed: { branch: 'main', at: 5 } }, { branch: 'develop' }), repo_branch: 'main' }
    const detail = { ...runDetail(run), integration: { base: 'w0', accepted: 'w1', integrations: [], merged: [] }, repos: run.repos.map((repo) => ({ ...repo, base: `${repo.name}0`, accepted: `${repo.name}1` })) }
    const socket = {
      subscribe: (topic: string, handler: (data: unknown) => void) => {
        queueMicrotask(() => handler({ seq: 1, at: 1, full: topic === 'runs' ? { runs: [runSummary(run), runSummary({ key: 'k1' })] } : detail }))
        return () => {}
      },
    } as unknown as Socket
    const of = async (project: string) => {
      const methods = frameMethods({ ...env(project).value, data: new ForgeData(socket) })
      const { runs } = (await methods['runs.list']({}, call)) as { runs: Record<string, unknown>[] }
      const { repo_root, repo_branch, landed, integration } = (await methods['runs.get']({ run: 'k7' }, call)) as typeof detail
      const listed = [runs[0].repo_root, runs[0].repo_branch, runs[0].landed]
      expect(listed).toEqual([repo_root, repo_branch, landed])
      expect(runs[1].repo_root).toBe('/src/payments-api')
      return [...listed, integration.base, integration.accepted]
    }
    expect(await of('/src/web')).toEqual(['/src/web', 'main', { branch: 'main', at: 5 }, 'web0', 'web1'])
    expect(await of('/src/api')).toEqual(['/src/api', 'develop', undefined, 'api0', 'api1'])
    expect(await of('/src/other')).toEqual(['/src/web', 'main', undefined, 'w0', 'w1'])
  })
})

describe('the chat that started a run', () => {
  it('is the person’s own: no extension is told of it', async () => {
    const origin = { kind: 'chat', key: 'c1', title: 'What we pay for ads', message: 3 } as const
    const socket = {
      subscribe: (topic: string, handler: (data: unknown) => void) => {
        queueMicrotask(() => handler({ seq: 1, at: 1, full: topic === 'runs' ? { runs: [runSummary({ origin })] } : runDetail({ origin }) }))
        return () => {}
      },
    } as unknown as Socket
    const methods = frameMethods({ ...env('/work/shop').value, data: new ForgeData(socket) })
    const told: unknown[] = []
    const follow = { signal: new AbortController().signal, emit: (_: string, event: unknown) => told.push(event), keep: () => {} } as never
    told.push(await methods['runs.list']({}, call), await methods['runs.get']({ run: 'k1' }, call))
    methods['runs.follow']({}, follow)
    methods['runs.follow']({ run: 'k1' }, follow)
    await vi.waitFor(() => expect(told).toHaveLength(4))
    for (const answer of told) {
      expect(JSON.stringify(answer)).toContain('"key":"k1"')
      expect(JSON.stringify(answer)).not.toMatch(/origin|c1|ads/)
    }
  })
})

describe('runs.control', () => {
  it('asks in the confirm dialog with the app’s own command, naming the extension', async () => {
    const { value } = env('/work/shop')
    const asked: Parameters<NonNullable<FrameEnv['ask']>>[0][] = []
    const withAsk: FrameEnv = { ...value, extension: () => ({ name: 'GitHub' }) as never, ask: (a) => void asked.push(a) }
    const answer = frameMethods(withAsk)['runs.control']({ kind: 'control.answer', run: 'r1', task: 't1', text: 'The value date.', extension: 'user:evil' }, call)
    await vi.waitFor(() => expect(asked).toHaveLength(1))
    expect(asked[0].title).toBe('Answer a task’s question?')
    expect(asked[0].text).toContain('GitHub asks to answer a task’s question')
    // The key is the frame's own, whatever the call said.
    expect(asked[0].request).toEqual({ kind: 'control.answer', run: 'r1', task: 't1', text: 'The value date.', extension: 'built-in:github' })
    asked[0].onEnd?.(undefined)
    await expect(answer).rejects.toMatchObject({ kind: 'cancelled' })
  })

  it('is not asked from a background page', async () => {
    const { value } = env('/work/shop')
    await expect(frameMethods({ ...value, extension: () => ({ name: 'GitHub' }) as never })['runs.control']({ kind: 'control.answer' }, call)).rejects.toThrow(/background page/)
  })
})

describe('selection.pick', () => {
  it('takes only a run key, never a path or an address (Z32)', async () => {
    const pickRun = vi.fn()
    const { value } = env('/work/shop')
    const methods = frameMethods({ ...value, store: { selection: { pickRun, pickTask: vi.fn(), get: () => ({ run: null, task: null }) } } as never })
    for (const run of ['../k1', 'k1/../../app', 'k1?task=x', '#/settings', '', 7]) {
      await expect(methods['selection.pick']({ run }, call), String(run)).rejects.toThrow(/run's key/)
    }
    expect(pickRun).not.toHaveBeenCalled()
  })

  it('picks a run and its task as one change, so a run’s page goes to it once', async () => {
    const selection = new Selection()
    const changes: unknown[] = []
    selection.subscribe(() => changes.push(selection.get()))
    const { value } = env('/work/shop')
    const methods = frameMethods({ ...value, store: { selection } as never })
    await methods['selection.pick']({ run: 'k1', task: 't2' }, call)
    await methods['selection.pick']({ run: 'k2' }, call)
    expect(changes).toEqual([
      { run: 'k1', task: 't2' },
      { run: 'k2', task: null },
    ])
  })
})

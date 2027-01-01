// What the app says of the chat that started a run, and in which of its terminals that chat is open.
import { describe, expect, it } from 'vitest'
import { chatOf, plannedFrom, RunChat, startsIn, terminalOf, type RunSession } from './run-chat'
import type { TerminalInfo } from './terminals'

const session = (over: Partial<RunSession> = {}): RunSession => ({
  kind: 'session',
  harness: 'claude',
  session: 's-1',
  terminal: 't-1',
  dir: '/src/shop',
  there: true,
  state: 'read',
  title: 'Dark mode for the shop',
  open: 'idle',
  busy: false,
  messages: [],
  before: 0,
  after: 0,
  starts: [],
  ...over,
})

const terminal = (id: string, over: Partial<TerminalInfo> = {}): TerminalInfo => ({
  id,
  title: 'claude · shop',
  command: ['/usr/bin/claude'],
  dir: '/src/shop',
  opener: 'you',
  cols: 80,
  rows: 24,
  pid: 1,
  started: '',
  running: true,
  attached: 0,
  harness: 'claude',
  ...over,
})

const found = (chat: Parameters<typeof terminalOf>[0], ...sessions: TerminalInfo[]) => terminalOf(chat, { sessions } as Parameters<typeof terminalOf>[1])?.id

describe('the chat of a run', () => {
  it('is named by its title when it is a planning chat, else by who it was with', () => {
    expect(chatOf({ kind: 'chat', key: 'c1', title: 'Dark mode', message: 3 })).toEqual({ title: 'Dark mode', named: true, about: 'The planning chat that this run comes from' })
    expect(chatOf({ kind: 'chat', key: 'c1', title: ' ' })).toMatchObject({ title: 'a planning chat', named: false })
    expect(chatOf({ kind: 'session', harness: 'claude', session: 's-1' })).toEqual({ title: 'a chat with Claude', named: false, about: 'The chat with Claude that started this run' })
    expect(chatOf({ kind: 'session', harness: 'a-new-one' })?.title).toBe('a chat with a-new-one')
  })

  it('is none for a run that somebody started by hand, or that does not say', () => {
    expect(chatOf({ kind: 'hand', terminal: 't-1' })).toBeNull()
    expect(chatOf(undefined)).toBeNull()
  })

  it('leads to the runs that were planned from one goal of it', () => {
    const from = (key: string, message?: number) => ({ key, origin: { kind: 'chat', key: 'c1', message } as const })
    const runs = [from('k1', 3), from('k2', 5), from('k3', 3), { key: 'k4', origin: { kind: 'chat', key: 'c2', message: 3 } as const }, { key: 'k5' }, { key: 'k6', origin: { kind: 'hand' } as const }]
    expect(plannedFrom(runs, 'c1', 3).map((run) => run.key)).toEqual(['k1', 'k3'])
    expect(plannedFrom(runs, 'c1', 9)).toEqual([])
    expect(plannedFrom(undefined, 'c1', 3)).toEqual([])
  })

  it('says of each of its messages which runs began in it, and before which of its steps', () => {
    const starts = [
      { run: 'k2', message: 4 },
      { run: 'k1', message: 2 },
      { run: 'k3', message: 4 },
      { run: 'k4', message: 4, step: 3 },
    ]
    expect([...startsIn({ starts })]).toEqual([
      [4, [{ runs: ['k2', 'k3'] }, { step: 3, runs: ['k4'] }]],
      [2, [{ runs: ['k1'] }]],
    ])
  })

  it('is read in each of its shapes, and in no other', () => {
    const ok = (value: unknown) => RunChat.check(value, '', [])
    expect(ok({ kind: 'unknown' })).toBe(true)
    expect(ok({ kind: 'hand', at: 1, found: 'noted', terminal: 't-1' })).toBe(true)
    expect(ok({ kind: 'chat', at: 1, found: 'looked', key: 'c1', title: null, there: false })).toBe(true)
    expect(ok(session({ open: null, home: '/work/.claude', cut: false }))).toBe(true)
    expect(ok({ ...session(), state: 'lost' })).toBe(false)
    expect(ok({ kind: 'letter' })).toBe(false)
  })
})

describe('the terminal that a chat is open in', () => {
  it('is the one the run was started in, or the one in which the app went on with it', () => {
    expect(found(session(), terminal('t-9'), terminal('t-1'))).toBe('t-1')
    expect(found(session(), terminal('t-1'), terminal('t-2', { command: ['/usr/bin/claude', '--resume', 's-1'] }))).toBe('t-2')
    expect(found(session({ terminal: undefined }), terminal('t-9'))).toBeUndefined()
  })

  it('is none that ended, none that runs something else by now, and none of a chat that is open nowhere', () => {
    expect(found(session(), terminal('t-1', { running: false }))).toBeUndefined()
    expect(found(session(), terminal('t-1', { harness: undefined }))).toBeUndefined()
    expect(found(session({ open: false }), terminal('t-1'))).toBeUndefined()
    expect(terminalOf(session(), undefined)).toBeUndefined()
  })

  it('is the one in which somebody gave the command, for a run that no chat started', () => {
    const shell = terminal('t-3', { harness: undefined, command: ['/bin/bash'] })
    expect(found({ kind: 'hand', terminal: 't-3' }, shell)).toBe('t-3')
    expect(found({ kind: 'hand' }, shell)).toBeUndefined()
    expect(found({ kind: 'unknown' }, shell)).toBeUndefined()
    expect(found({ kind: 'chat', key: 'c1', there: true }, shell)).toBeUndefined()
  })

  // Codex runs the commands of all its chats in one process, which started in the first of its terminals.
  describe('of Codex', () => {
    const codex = (over: Partial<RunSession> = {}) => session({ harness: 'codex', terminal: undefined, open: null, ...over })
    const its = (id: string, said?: string, over: Partial<TerminalInfo> = {}) => terminal(id, { harness: 'codex', title: 'codex · shop', command: ['/usr/bin/codex'], said, ...over })

    it('is told by its title, which is cut when it is long', () => {
      expect(found(codex(), its('t-1', 'Prices | shop'), its('t-2', 'Dark mode for the shop | shop'))).toBe('t-2')
      expect(found(codex({ title: 'Add a dark theme to the shop and keep the old look' }), its('t-2', 'Add a dark theme to the shop… | shop'))).toBe('t-2')
      expect(found(codex({ title: 'Add a dark theme to the shop. Keep the old…' }), its('t-2', 'Add a dark theme to the shop. Keep the old... | shop'))).toBe('t-2')
      expect(found(codex(), its('t-2', 'Dark… | shop'))).toBeUndefined() // too little is left of it
    })

    it('is not told by a title that two chats have, or two terminals', () => {
      expect(found(codex({ same_title: true }), its('t-2', 'Dark mode for the shop | shop'))).toBeUndefined()
      expect(found(codex(), its('t-1', 'Dark mode for the shop | shop'), its('t-2', 'Dark mode for the shop | shop'))).toBeUndefined()
      const goesOn = its('t-2', 'Dark mode for the shop | shop', { command: ['/usr/bin/codex', 'resume', 's-1'] })
      expect(found(codex({ same_title: true }), its('t-1', 'Dark mode for the shop | shop'), goesOn)).toBe('t-2')
    })

    it('is not the one that the run was started in when that has another chat by now', () => {
      expect(found(codex({ terminal: 't-1' }), its('t-1', 'Prices | shop'))).toBeUndefined()
      expect(found(codex({ terminal: 't-1' }), its('t-1', 'shop'))).toBe('t-1') // it says nothing of a chat
      expect(found(codex({ terminal: 't-1' }), its('t-1'))).toBe('t-1')
    })
  })
})

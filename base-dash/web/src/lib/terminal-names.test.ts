// A terminal's two lines, from what runs in it and what that says it is doing.
import { describe, expect, it } from 'vitest'
import { folderOf, modelOf, namesOf } from './terminal-names'
import type { TerminalInfo } from './terminals'

const session = (over: Partial<TerminalInfo> = {}): TerminalInfo => ({
  id: 't1',
  title: 'zsh',
  command: ['/bin/zsh'],
  dir: '/home/me/code/payments-api',
  opener: 'you',
  cols: 80,
  rows: 24,
  pid: 1,
  started: '',
  running: true,
  attached: 1,
  ...over,
})
const claude = session({ title: 'claude · payments-api · opus', harness: 'claude', command: ['/usr/local/bin/claude', '--model', 'claude-opus-5-5'] })

describe('the two lines of a terminal', () => {
  it('are a harness with its model, and its task', () => {
    expect(namesOf({ ...claude, said: 'Fix the login tests' })).toEqual({
      name: 'claude · opus',
      about: 'Fix the login tests',
      folder: 'payments-api',
      short: 'Fix the login tests',
    })
  })

  it('are the folder when the program says nothing but its name', () => {
    expect(namesOf({ ...claude, said: 'Claude Code' }).about).toBe('payments-api')
    expect(namesOf(session({ said: '/bin/zsh' })).about).toBe('payments-api')
    expect(namesOf(session({ said: '~/code/payments-api' })).about).toBe('payments-api')
    expect(namesOf(session()).about).toBe('payments-api')
    expect(namesOf(session({ dir: '/home/me' })).about).toBe('~')
  })

  it('are of the folder it is in now, not of the one it opened in', () => {
    expect(namesOf(session({ folder: '/home/me/code/web' }))).toMatchObject({ about: 'web', folder: 'web' })
  })

  it('are what its shell runs, for as long as that runs', () => {
    expect(namesOf(session({ runs: 'npm run dev' }))).toMatchObject({ name: 'npm run dev', about: 'payments-api', short: 'npm run dev' })
    expect(namesOf(session({ runs: 'claude --continue', harness: 'claude', said: 'Fix the login tests' }))).toMatchObject({ name: 'claude', about: 'Fix the login tests' })
  })

  it('are told from the others that would read alike by a number', () => {
    expect(namesOf(session({ nth: 2 })).name).toBe('zsh 2')
    expect(namesOf({ ...claude, nth: 3 }).name).toBe('claude 3 · opus')
    expect(namesOf(session({ nth: 2, name: 'the server' })).name).toBe('the server')
  })

  it('are the name the person gave it, with what runs in it beside its folder', () => {
    expect(namesOf(session({ name: 'the server', runs: 'npm run dev' }))).toEqual({
      name: 'the server',
      about: 'npm run dev · payments-api',
      folder: 'payments-api',
      short: 'the server',
    })
    expect(namesOf({ ...claude, name: 'login', said: 'Fix the login tests' })).toMatchObject({ name: 'login', about: 'Fix the login tests', short: 'login' })
  })

  it('are cut short where a notice repeats them', () => {
    expect(namesOf({ ...claude, said: 'Rewrite the whole of the payments service in one go' }).short).toBe('Rewrite the whole of the payments servic…')
  })
})

describe('the model of a harness', () => {
  it('stands at the end of its title', () => {
    expect(modelOf(claude)).toBe('opus')
    expect(modelOf(session({ title: 'claude · payments-api', harness: 'claude' }))).toBeUndefined()
    expect(modelOf(session({ title: 'claude · opus', harness: 'claude', dir: '/home/me' }))).toBe('opus')
    expect(modelOf(session({ title: 'opus · opus' }))).toBeUndefined()
  })

  it('is not the folder it was opened in, in the home folder either', () => {
    expect(modelOf(session({ title: 'claude · me', harness: 'claude', dir: '/home/me' }))).toBeUndefined()
    expect(modelOf(session({ title: 'claude · me', harness: 'claude', dir: '/home/me/' }))).toBeUndefined()
  })
})

it('a folder is named by its last part, the home folder by ~', () => {
  expect([folderOf('/home/me/code/web/'), folderOf('/home/me'), folderOf('/'), folderOf('C:\\work\\api')]).toEqual(['web', '~', '/', 'api'])
})

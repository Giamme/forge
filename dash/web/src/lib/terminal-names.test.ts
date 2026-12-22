// A terminal's two lines, from what runs in it and the title its program gave its window.
import { act, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { modelOf, namesOf, saidTitle, titleWords, useSaidTitles } from './terminal-names'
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

describe('what a program calls its window', () => {
  it('is its words, without a turning sign, a user or a machine', () => {
    expect(titleWords('✳ Fix the login tests')).toBe('Fix the login tests')
    expect(titleWords('⠂ Fix the login tests')).toBe('Fix the login tests')
    expect(titleWords('me@box: ~/code/payments-api')).toBe('~/code/payments-api')
    expect(titleWords('me@box:~/code')).toBe('~/code')
    expect(titleWords('  vim\t README.md ')).toBe('vim README.md')
    expect(titleWords('\u202egnp.exe')).toBe('gnp.exe') // no character that turns the text around it
    expect(titleWords('✳ ')).toBe('')
  })

  it('is kept for each terminal, and tells the page only when its words change', () => {
    let renders = 0
    const { result } = renderHook(() => {
      renders++
      return useSaidTitles()
    })
    act(() => saidTitle('a', '✳ Fix the login tests'))
    expect(result.current.get('a')).toBe('Fix the login tests')
    const before = renders
    act(() => saidTitle('a', '⠂ Fix the login tests'))
    expect(renders).toBe(before)
    act(() => saidTitle('a', ''))
    expect(result.current.has('a')).toBe(false)
  })
})

describe('the two lines of a terminal', () => {
  it('are a harness with its model, and its task', () => {
    expect(namesOf(claude, 'Fix the login tests')).toEqual({ name: 'claude · opus', about: 'Fix the login tests', folder: 'payments-api' })
    expect(modelOf(session({ title: 'claude · payments-api', harness: 'claude' }))).toBeUndefined()
    expect(modelOf(session({ title: 'claude · opus', harness: 'claude' }))).toBe('opus')
  })

  it('are the folder when the program says nothing but its name', () => {
    expect(namesOf(claude, 'Claude Code').about).toBe('payments-api')
    expect(namesOf(session(), '/bin/zsh').about).toBe('payments-api')
    expect(namesOf(session()).about).toBe('payments-api')
    expect(namesOf(session({ dir: '/home/me' })).about).toBe('~')
    expect(namesOf(session(), '~/code/payments-api').about).toBe('~/code/payments-api')
  })
})

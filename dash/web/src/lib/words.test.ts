import { describe, expect, it } from 'vitest'
import { begun, listed, quoted, saysMore, sentence, upper } from './words'

describe('upper', () => {
  it('begins a sentence', () => {
    expect(['', 'a', 'one of these'].map(upper)).toEqual(['', 'A', 'One of these'])
  })
})

describe('begun', () => {
  it('begins a phrase that stands by itself', () => {
    expect(['quiet for 7 min', 'not installed', ''].map(begun)).toEqual(['Quiet for 7 min', 'Not installed', ''])
  })

  it('leaves a program and a file as they are typed', () => {
    expect(['forge is missing', 'config.toml', 'gh'].map(begun)).toEqual(['forge is missing', 'config.toml', 'gh'])
  })
})

describe('saysMore', () => {
  it('leaves out a title that is the name again', () => {
    expect([saysMore('docs', 'Docs'), saysMore('csv-reader', 'CSV reader'), saysMore('t1', 't1'), saysMore('t1', null), saysMore('t1', undefined)]).toEqual(['', '', '', '', ''])
  })

  it('keeps one that says more, in any script', () => {
    expect(saysMore('docs', 'API docs for auth')).toBe('API docs for auth')
    expect(saysMore('t1', '検索を速くする')).toBe('検索を速くする')
  })
})

describe('listed', () => {
  it('reads as it would be said', () => {
    expect([[], ['a'], ['a', 'b'], ['a', 'b', 'c']].map((items) => listed(items))).toEqual(['', 'a', 'a and b', 'a, b and c'])
    expect(listed(['a', 'b'], 'or')).toBe('a or b')
  })
})

describe('sentence', () => {
  it('sets what a program said as a sentence', () => {
    expect(sentence('the data server exited')).toBe('The data server exited.')
    expect(sentence(' the port is taken ')).toBe('The port is taken.')
    expect(sentence('nothing answers: is it running?')).toBe('Nothing answers: is it running?')
    expect(sentence('')).toBe('')
  })

  it('leaves what is a sentence already as it is', () => {
    expect(sentence('Done.')).toBe('Done.')
    expect(sentence('notes is not a git repository. Run git init in it first.')).toBe('notes is not a git repository. Run git init in it first.')
    expect(sentence('It said "no."')).toBe('It said "no."')
  })

  it('leaves a program, a file and a name of code at its start as they are typed', () => {
    expect(sentence('forge could not list the runs')).toBe('forge could not list the runs.')
    expect(sentence("forge's profiles could not be read")).toBe("forge's profiles could not be read.")
    expect(sentence('gh: command not found')).toBe('gh: command not found.')
    expect(sentence('run_id is missing')).toBe('run_id is missing.')
    expect(sentence('config.toml has no profiles')).toBe('config.toml has no profiles.')
  })

  it('puts no stop behind a path or an address, which are there to be copied', () => {
    expect(sentence('no such file: /tmp/a.json')).toBe('No such file: /tmp/a.json')
    expect(sentence('see https://example.com/x')).toBe('See https://example.com/x')
  })
})

describe('quoted', () => {
  it('cuts a title that would run on', () => {
    expect(quoted('Orders')).toBe('“Orders”')
    expect(quoted('Orders from a cart', 9)).toBe('“Orders…”')
  })
})

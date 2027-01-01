import { describe, expect, it } from 'vitest'
import { SCAN } from '@/test/models'
import { findModels, writtenModel } from './model-search'
import { choicesOf } from './profile-draft'

const here = { choices: choicesOf(SCAN), scan: SCAN }
const specs = (typed: string, routed: string[] = []) => findModels(typed, routed, here).map((one) => one.spec)

describe('finding a model', () => {
  it('has all that run here while nothing is typed, those of the profiles first, and each once', () => {
    expect(specs('')).toEqual(['opus:medium', 'github-copilot/gpt-7-sol:medium:opencode', 'sol:medium:opencode', 'ollama/llama4:medium:opencode'])
    expect(findModels('', ['sol:medium:opencode', 'opus:high', 'opus:max'], here)).toEqual([
      { spec: 'sol:medium:opencode', about: 'github-copilot/gpt-6.2-sol on opencode · older', missing: false, older: false, routed: true },
      { spec: 'opus:high', about: 'claude-opus-5-5 on claude', missing: false, older: false, routed: true },
      { spec: 'opus:max', about: 'claude-opus-5-5 on claude', missing: false, older: false, routed: true },
      { spec: 'github-copilot/gpt-7-sol:medium:opencode', about: 'gpt-sol on opencode', missing: false, older: false, routed: false },
      { spec: 'ollama/llama4:medium:opencode', about: 'Llama 4 on opencode', missing: false, older: false, routed: false },
    ])
    expect(findModels('', [], here).filter((one) => one.older).map((one) => one.spec)).toEqual(['sol:medium:opencode'])
  })

  it.each([
    ['claude', ['opus:medium']], // its family and its harness
    ['llama 4', ['ollama/llama4:medium:opencode']],
    ['OPENCODE sol', ['sol:medium:opencode', 'github-copilot/gpt-7-sol:medium:opencode']],
    ['gemini', []],
  ])('goes by its name, its family and its harness: %s', (typed, found) => {
    expect(specs(typed)).toEqual(found)
  })

  it('takes the effort that is typed with it, from its first letter on', () => {
    expect(['opus high', 'opus:high', 'high opus', 'opus h', 'opus x', 'opus m', 'opus max', 'opus medium:'].map((typed) => specs(typed)[0])).toEqual([
      'opus:high', 'opus:high', 'opus:high', 'opus:high', 'opus:xhigh', 'opus:medium', 'opus:max', 'opus:medium',
    ])
    expect(specs('opus low high')).toEqual([])
    expect(specs('llama high')).toEqual([]) // it has none to choose
  })

  it('has the one that is called so before those that have it in their name', () => {
    expect(specs('sol')).toEqual(['sol:medium:opencode', 'github-copilot/gpt-7-sol:medium:opencode'])
    expect(specs('sol', ['github-copilot/gpt-7-sol:high:opencode'])).toEqual(['sol:medium:opencode', 'github-copilot/gpt-7-sol:high:opencode'])
  })

  it('gives one of a profile at the effort it has there, until another is asked for', () => {
    expect(specs('opus', ['opus:high', 'opus:xhigh'])).toEqual(['opus:high', 'opus:xhigh'])
    expect(specs('opus hi', ['opus:high', 'opus:xhigh'])).toEqual(['opus:high'])
    expect(specs('opus low', ['opus:high'])).toEqual(['opus:low'])
  })

  it('says of one that a profile names why it does not run here, and nothing before the models are read', () => {
    expect(findModels('', ['sol:high:codex', 'nova:high', 'opus:high'], here).map(({ about, missing }) => [about, missing]).slice(0, 3)).toEqual([
      ['codex is not on this machine', true],
      ['forge does not know it', true],
      ['claude-opus-5-5 on claude', false],
    ])
    expect(findModels('so', ['sol:high:codex', 'opus:high'], { choices: [], scan: undefined })).toEqual([{ spec: 'sol:high:codex', about: 'on codex', missing: false, older: false, routed: true }])
  })
})

describe('a model written out', () => {
  it('is taken when forge knows what runs it', () => {
    expect(writtenModel(' nova:high:opencode ', here)).toEqual({ spec: 'nova:high:opencode', about: 'on opencode', missing: false, older: false, routed: false })
    expect(writtenModel('gpt-oss', here)).toEqual({ spec: 'gpt-oss', about: 'antigravity is not on this machine', missing: true, older: false, routed: false })
    expect(writtenModel('nova:high', here)).toBeNull()
    expect(writtenModel('two words', here)).toBeNull()
  })

  it('is taken as it is where the models could not be read', () => {
    expect(writtenModel('nova:high', { choices: [], scan: undefined })).toEqual({ spec: 'nova:high', about: '', missing: false, older: false, routed: false })
  })
})

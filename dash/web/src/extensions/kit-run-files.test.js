// @vitest-environment node
// What a run changed, as the kit tells an extension (run-files.js), with the actions of the guide on a repository of its own.
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { bothOf, changesOf, commitOf, read } from '../../../internal/extensions/kit/run-files.js'
import { gitProject } from './git-project.js'

// The actions are read from the guide, so that what it shows is what works.
const guide = readFileSync(new URL('../../../../docs/extensions.md', import.meta.url), 'utf8')
const said = /### What a run changed[\s\S]*?```json\n([\s\S]*?)```/.exec(guide)[1]
const { actions } = JSON.parse(`{${said}}`)

const BEFORE = { 'recipes/bread.md': 'Flour, water.\n', 'recipes/soup.md': 'Water, salt, and all that the garden has in autumn.\n', 'recipes/old.md': 'Turnips.\n', 'notes.md': 'Buy flour.\n' }
const AFTER = { 'recipes/bread.md': 'Flour, water, salt.\n', 'recipes/soup.md': null, 'recipes/winter/soup.md': BEFORE['recipes/soup.md'], 'recipes/old.md': null, 'recipes/tëa.md': 'Tea.\n', 'notes.md': 'Buy salt.\n' }

let project
let bridge
let run
beforeAll(() => {
  project = gitProject()
  const base = project.commit(BEFORE)
  project.git('checkout', '-q', '-b', 'forge/r1-integration')
  project.commit(AFTER)
  project.git('checkout', '-q', '-b', 'forge/r1/tea')
  project.commit({ 'recipes/tëa.md': 'Green tea.\n', 'recipes/cake.md': 'Cake.\n' })
  project.git('checkout', '-q', 'main')
  run = { run_id: 'r1', goal: 'More to eat', integration: { base } }
  bridge = { act: project.actOf({ actions }), runs: { get: async () => ({ run }) } }
})
afterAll(() => project.remove())

describe('the files that a run changed', () => {
  const brief = (list) => list.map(({ how, path, was }) => [how, path, was]).sort((a, b) => (a[1] < b[1] ? -1 : 1))

  it('are listed with where they lay before, and read as they were and as they are', async () => {
    const { goal, list } = await changesOf(bridge, { run: 'k1' })
    expect(goal).toBe('More to eat')
    expect(brief(list)).toEqual([
      ['changed', 'recipes/bread.md', 'recipes/bread.md'],
      ['gone', 'recipes/old.md', 'recipes/old.md'],
      ['new', 'recipes/tëa.md', null],
      ['moved', 'recipes/winter/soup.md', 'recipes/soup.md'],
    ])
    await bothOf(list, (commit, path) => read(bridge, 'recipe', { at: `${commit}:${path}` }))
    const of = (path) => list.find((one) => one.path === path)
    expect(of('recipes/bread.md')).toMatchObject({ before: BEFORE['recipes/bread.md'], after: AFTER['recipes/bread.md'], read: true })
    expect(of('recipes/old.md')).toMatchObject({ before: 'Turnips.\n', after: null })
    expect(of('recipes/tëa.md')).toMatchObject({ before: null, after: 'Tea.\n' })
    expect(of('recipes/winter/soup.md').after).toBe(BEFORE['recipes/soup.md'])
  })

  it('are of a task what it has on its own branch too, and what the run brings together counts first', async () => {
    const { list } = await changesOf(bridge, { run: 'k1', task: 'tea' })
    expect(brief(list).map(([how, path]) => `${how} ${path}`)).toContain('new recipes/cake.md')
    await bothOf(list, (commit, path) => read(bridge, 'recipe', { at: `${commit}:${path}` }))
    expect(list.find(({ path }) => path === 'recipes/tëa.md').after).toBe('Tea.\n')
  })

  it('can be other things than files, as an extension makes them of these', async () => {
    const { list } = await changesOf(bridge, { run: 'k1' }, (files) => files.filter(({ how }) => how === 'new').map((one) => ({ ...one, title: 'Tea' })))
    expect(list).toEqual([expect.objectContaining({ title: 'Tea', from: run.integration.base })])
  })

  it('come as bytes where one asks for them, and as nothing where git has none or has too much', async () => {
    const at = `${run.integration.base}:recipes/old.md`
    expect(await read(bridge, 'recipe', { at }, { base64: true })).toBe(btoa('Turnips.\n'))
    expect(await read(bridge, 'recipe', { at: `${run.integration.base}:recipes/none.md` })).toBeNull()
    expect(await read({ act: async () => ({ stdout: 'half of it', code: 0, truncated: true }) }, 'recipe', { at })).toBeNull()
  })

  it('are none before the run has anything', async () => {
    expect(await commitOf(bridge, [null, undefined, 'forge/none'])).toBeNull()
    const early = { ...bridge, runs: { get: async () => ({ run_id: 'r2', integration: {} }) } }
    expect(await changesOf(early, { run: 'k2' })).toEqual({ goal: 'r2', list: [] })
  })
})

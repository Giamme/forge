// The flat plan's layout: each task in its wave, beside what it waits on, and the lines that say something
// others do not.
import { describe, expect, it } from 'vitest'
import { task } from '@/test/runs'
import { planColumns, planLinks } from './planmap'

const t = (id: string, deps: string[] = []) => task({ id, deps })

describe('planColumns', () => {
  it('puts the tasks of a wave beside what they wait on', () => {
    const tasks = [t('a'), t('b'), t('c'), t('on-c', ['c']), t('on-a', ['a']), t('on-both', ['a', 'c'])]
    const columns = planColumns({ tasks, waves: [['a', 'b', 'c'], ['on-c', 'on-a', 'on-both']] })
    expect(columns.map((c) => [c.name, c.tasks.map((x) => x.id)])).toEqual([
      ['Wave 1', ['a', 'b', 'c']],
      ['Wave 2', ['on-a', 'on-both', 'on-c']],
    ])
  })

  it('keeps a task in no wave, and a run without waves', () => {
    expect(planColumns({ tasks: [t('a'), t('b')], waves: [['a']] }).map((c) => c.name)).toEqual(['Wave 1', 'Not in a wave'])
    expect(planColumns({ tasks: [t('a')], waves: [] }).map((c) => c.name)).toEqual(['Tasks'])
    expect(planColumns({ tasks: [], waves: [[]] })).toEqual([])
  })
})

describe('planLinks', () => {
  it('has a line for each dependency, and marks one that others imply', () => {
    const links = planLinks({ tasks: [t('a'), t('b', ['a']), t('c', ['a', 'b', 'gone'])] })
    expect(links).toEqual([
      { from: 'a', to: 'b', implied: false },
      { from: 'a', to: 'c', implied: true },
      { from: 'b', to: 'c', implied: false },
    ])
  })
})

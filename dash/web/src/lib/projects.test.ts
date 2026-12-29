import { describe, expect, it } from 'vitest'
import { onlyOpened } from './opened-folders'
import { newestFirst, projectsToPick, workFirst, type ProjectRow } from './projects'

const project = (name: string, over: Partial<ProjectRow> = {}): ProjectRow => ({ id: name, name, root: `/w/${name}`, exists: true, runs: 1, live: 0, last: 10, ...over })
const names = (list: ProjectRow[]) => list.map(({ name }) => name)

describe('the order of projects', () => {
  it('is by the last run, or by when one was opened if that is later', () => {
    const list = [project('old'), project('opened', { runs: 0, last: null, opened: 25 }), project('new', { last: 30, opened: 5 }), project('again', { last: 1, opened: 28 }), project('never', { last: null })]
    expect(names(newestFirst(list))).toEqual(['new', 'again', 'opened', 'old', 'never'])
    expect(names([...list, project('at work', { live: 1 })].sort(workFirst))).toEqual(['at work', 'new', 'again', 'opened', 'old', 'never'])
  })
})

describe('the projects to pick from', () => {
  it('are the newest whose folder is there', () => {
    const list = Array.from({ length: 14 }, (_, n) => project(`p${n}`, { last: n, exists: n !== 12 }))
    expect(names(projectsToPick(list, 'p13', 4))).toEqual(['p13', 'p11', 'p10', 'p9'])
  })

  it('and the picked one, however old, and gone or not', () => {
    const list = Array.from({ length: 6 }, (_, n) => project(`p${n}`, { last: n }))
    expect(names(projectsToPick(list, 'p0', 3))).toEqual(['p5', 'p4', 'p0'])
    expect(names(projectsToPick([project('gone', { exists: false }), project('there')], 'gone'))).toEqual(['gone', 'there'])
    expect(names(projectsToPick(list, null, 2))).toEqual(['p5', 'p4'])
  })
})

it('a project comes off the list only while it was opened and no run was in it', () => {
  expect([project('a', { runs: 0, opened: 3 }), project('b', { opened: 3 }), project('c', { runs: 0 })].map(onlyOpened)).toEqual([true, false, false])
})

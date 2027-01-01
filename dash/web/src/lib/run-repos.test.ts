// What a sentence says of a run that works in several repositories, and which of them a task, a file or a project is in.
import { describe, expect, it } from 'vitest'
import { inTwo, runDetail, runSummary } from '@/test/runs'
import type { RunLanding, TakeIn } from './forge'
import { bareOf, branchesIn, detailIn, fileIn, folderOf, inText, intoText, namesOf, ownNames, ownPath, ownRepo, projectIn, projectOf, repoOfTask, runIn, startedFrom, triedText, waitingOf } from './run-repos'

const landing = (...repos: Partial<NonNullable<RunLanding['repos']>[number]>[]) =>
  ({ branch: 'main', repos: repos.map((one) => ({ branch: 'main', has: false, ...one })) }) as unknown as RunLanding

describe('the names of a run’s repositories', () => {
  it('are those of their folders, with the folder around where two are called the same', () => {
    expect(namesOf(['/src/web', '/src/api'])).toEqual(['web', 'api'])
    expect(namesOf(['/src/shop/api', '/src/blog/API/', '/src/web'])).toEqual(['shop-api', 'blog-API', 'web'])
    expect(namesOf(['C:\\src\\shop\\api', 'C:\\src\\blog\\api'])).toEqual(['shop-api', 'blog-api'])
  })

  it('are all said while they are few, and counted above that', () => {
    const on = (branch: string, ...names: string[]) => names.map((name) => ({ name, branch }))
    expect(branchesIn(on('main', 'web', 'api'))).toBe('main of web and api')
    expect(branchesIn([...on('main', 'web'), ...on('develop', 'api')])).toBe('main of web and develop of api')
    expect(branchesIn(on('main', 'web', 'api', 'docs', 'infra'))).toBe('main of 4 repositories')
    expect(branchesIn([...on('main', 'web'), { name: 'api', branch: null }])).toBeNull()
    expect(branchesIn([])).toBeNull()
  })
})

describe('where such a run goes', () => {
  it('began on the branch that all of them share, or on none that one could name', () => {
    expect(startedFrom(runSummary(inTwo()))).toBe('main')
    expect(startedFrom(runSummary(inTwo({}, { branch: 'develop' })))).toBeNull()
    expect(startedFrom(runSummary({ repo_branch: 'release' }))).toBe('release')
  })

  it('goes into those that get work of it', () => {
    expect(intoText(landing({ name: 'web' }, { name: 'api' }))).toBe('web and api')
    expect(intoText({ ...landing({ name: 'web' }), branch: null })).toBeNull()
    expect(intoText({ branch: 'main' } as RunLanding)).toBe('main')
    expect(intoText(null)).toBeNull()
    expect(waitingOf(landing({ name: 'web', has: true }, { name: 'api' })).map(({ name }) => name)).toEqual(['api'])
  })

  it('is in the branches that have its parts, as git says now or as forge last said', () => {
    const run = runSummary(inTwo({ landed: { branch: 'main', at: 1 } }, { landed: { branch: 'develop', at: 1 } }))
    expect(inText(run, null)).toBe('main of web and develop of api')
    expect(inText(run, landing({ name: 'web' }, { name: 'api' }))).toBe('main of web and api')
    // One that it changed nothing in got nothing, and one whose branch nobody knows is not made up.
    expect(inText(runSummary(inTwo({ landed: { branch: 'main', at: 1 } }, { changed: false })), null)).toBe('main of web')
    expect(inText(runSummary(inTwo()), null)).toBe('your branches')
    expect(inText(runSummary({ landed: { branch: 'main', at: 1 } }), null)).toBe('main')
  })

  it('says of a try which of them stood in the way', () => {
    const tried = (repo: string | null) => ({ branch: null, repo, repos: [{ name: 'web', branch: 'main' }, { name: 'api', branch: 'develop' }] }) as unknown as TakeIn
    expect(triedText(tried('api'))).toBe('develop of api')
    expect(triedText(tried(null))).toBe('main of web and develop of api')
    expect(triedText({ branch: 'main' } as TakeIn)).toBe('main')
  })

  it('knows those that have no checks to run, of those that it changed', () => {
    const checks = (status: string) => ({ verification: { status } }) as object
    expect(bareOf(runDetail(inTwo(checks('PASS'), checks('UNVERIFIED'))))).toEqual(['api'])
    expect(bareOf(runDetail(inTwo(checks('PASS'), { ...checks('UNVERIFIED'), changed: false })))).toEqual([])
    expect(bareOf(runDetail())).toEqual([])
  })
})

describe('what is in which of them', () => {
  const run = runSummary(inTwo({}, { path: '/src/api/.forge/worktrees/fix', root: '/src/api', branch: 'fix' }))

  it('is a task by what forge says of it, and its parts with it', () => {
    expect(repoOfTask(run, 'codes')?.name).toBe('api')
    expect(repoOfTask(run, 'codes/rules')?.name).toBe('api')
    expect(repoOfTask(run, 'gone')).toBeNull()
    expect(repoOfTask(runSummary(), 'page')).toBeNull()
    expect(projectOf(run, 'codes')).toBe('/src/api')
    expect(projectOf(run, 'page')).toBe('/src/web')
  })

  it('is a file of the whole run by the name in front of it', () => {
    expect(fileIn(run, 'api/src/codes.ts')).toEqual({ project: '/src/api', file: 'src/codes.ts' })
    expect(fileIn(run, 'src/app.ts')).toEqual({ project: '/src/web', file: 'src/app.ts' })
    expect(ownPath(run.repos, 'web/src/app.ts')).toBe('src/app.ts')
    expect(ownPath(undefined, 'web/src/app.ts')).toBe('web/src/app.ts')
    expect(ownNames(['web/src/app.ts', 'src/app.ts', 'api/codes.ts'], 'web')).toEqual(['src/app.ts', 'src/app.ts', 'api/codes.ts'])
  })

  it('is a folder: that of one of them, and without a name the first', () => {
    expect([folderOf(run, 'api'), folderOf(run, null), folderOf(run)]).toEqual(['/src/api/.forge/worktrees/fix', '/src/web', '/src/web'])
    expect([projectIn(run, 'api'), projectIn(run)]).toEqual(['/src/api', '/src/web'])
  })
})

describe('a run as one of its projects has it', () => {
  const landed = { branch: 'develop', at: 5 }
  const run = runSummary({ repo_branch: 'main', ...inTwo({}, { branch: 'develop', landed }) })

  it('has the branch it began on there, and where its part went', () => {
    expect(ownRepo(run, '/src/api')?.name).toBe('api')
    expect(runIn(run, '/src/api')).toMatchObject({ repo: '/src/api', repo_root: '/src/api', repo_branch: 'develop', landed })
    expect(runIn(run, '/src/web').landed).toBeUndefined()
  })

  it('is what it is anywhere else, as is a run in one repository', () => {
    expect(runIn(run, '/src/docs')).toBe(run)
    const one = runSummary({ repo_root: '/src/shop' })
    expect(runIn(one, '/src/shop')).toBe(one)
  })

  it('has the commits of that one: where its work began, and where it stands', () => {
    const two = inTwo()
    const at = (name: string) => ({ base: `${name} began`, accepted: `${name} stands` })
    const integration = { ...at('web'), branch: 'forge/r1-integration', integrations: [] }
    const detail = runDetail({ ...two, repos: two.repos.map((repo) => ({ ...repo, ...at(repo.name) })), integration })
    expect(detailIn(detail, '/src/api').integration).toEqual({ ...integration, ...at('api') })
    expect(detailIn({ ...detail, integration: null }, '/src/api').integration).toBeNull()
  })
})

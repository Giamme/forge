// Addresses from outside the page (Z32): each item an address names is held to its kind's shape before
// the page is shown, so a decoded "/" or "?" never reaches a read, an arrangement or the picked
// project, and the app goes to the nearest page above with a notice.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/components/ui/toast'
import { mountWorkbench, type Mounted } from '@/test/workbench'
import { parse } from './address'
import { wellFormed } from './address-items'
import { resolve } from './pages'
import { registry } from './registry'

let mounted: Mounted | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  registry.clear()
  vi.restoreAllMocks()
})

const page = (text: string) => {
  const a = parse(text)
  return a ? (resolve(a)?.page.id ?? null) : null
}

describe('the items an address names', () => {
  it('are held to their kind’s shape', () => {
    expect(wellFormed('runs/run', { run: '20261216-101744-52e6' })).toBe(true)
    expect(wellFormed('runs/run', { run: '../../app/health' })).toBe(false)
    expect(wellFormed('projects/project', { project: '3fa2c01b' })).toBe(true)
    expect(wellFormed('projects/project', { project: 'a/../../app/folders' })).toBe(false)
    expect(wellFormed('extensions/panel', { extension: 'github', panel: 'prs' })).toBe(true)
    expect(wellFormed('extensions/panel', { extension: 'GitHub', panel: 'prs' })).toBe(false)
    expect(wellFormed('extensions/panel', { extension: 'github', panel: 'prs.html' })).toBe(false)
    expect(wellFormed('new', { step: 'plan' }, { plan: '3fa2c01b77aa' })).toBe(true)
    expect(wellFormed('new', { step: 'plan' }, { plan: '..' })).toBe(false)
    expect(wellFormed('new', { step: 'chat' }, { chat: '../plans' })).toBe(false)
    expect(wellFormed('home', {})).toBe(true)
  })

  it('make no page when one is malformed, however it was spelled', () => {
    expect(page('#/runs/k1/tasks')).toBe('runs/run')
    expect(page('#/projects/shop/runs')).toBe('projects/project')
    expect(page('#/extensions/github/prs')).toBe('extensions/panel')
    expect(page('#/workspaces/u-abcdefghij?run=k1&project=3fa2c01b')).toBe('workspaces')
    for (const text of [
      '#/runs/..%2F..%2Fapp%2Fhealth/tasks',
      '#/runs/k1%3Fx%3D1/tasks',
      '#/runs/%2E%2E%2F/tasks',
      '#/projects/a%2F..%2F..%2Fapp%2Ffolders',
      '#/projects/%3Cimg%20src%3Dx%20onerror%3Dalert(1)%3E',
      '#/projects/%5C..%5Capp',
      '#/extensions/github/..%2F..%2Fapp',
      '#/extensions/Not%20an%20id/prs',
      '#/workspaces/u-abc%2F..',
      '#/workspaces/u-abcdefghij?run=..%2F..%2Fapp%2Fhealth',
      '#/workspaces/u-abcdefghij?project=a%2F..',
    ]) {
      expect(page(text), text).toBeNull()
    }
  })

  it('send a malformed address to the nearest page above it, with a notice, and read nothing from it', () => {
    const add = vi.spyOn(toast, 'add')
    const fetched = vi.spyOn(globalThis, 'fetch')
    mounted = mountWorkbench({}, [], '')
    const m = mounted
    m.store.go('#/projects/a%2F..%2F..%2Fapp%2Ffolders/runs')
    expect(window.location.hash).toBe('#/projects')
    expect(add).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'There is nothing at that address' }))
    expect(m.saved.get('projects.picked')).toBeUndefined()
    m.store.go('#/runs/..%2F..%2Fapp%2Fhealth/tasks')
    expect(window.location.hash).toBe('#/runs/all')
    expect(m.store.selection.get().run).toBeNull()
    const urls = fetched.mock.calls.map(([input]) => String(input instanceof Request ? input.url : input))
    expect(urls.filter((url) => url.includes('..') || url.includes('/app/folders') || url.includes('/app/health'))).toEqual([])
  })
})

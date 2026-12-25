// The stage loader: forge-ui's stage asks about reduced motion as it starts, and the app's own
// "Less motion" answers yes whatever the system says.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { systemMode } from '@/test/system-mode'
import { createStage } from './load'

const asked: boolean[] = []

vi.mock('@forge-ui-static/runmodel.js', () => ({ default: {} }))
vi.mock('@forge-ui-static/cloudmodel.js', () => ({ default: {} }))
vi.mock('@forge-ui-static/icons.js', () => ({}))
// As scene3d.js does: the question comes before the stage's first await.
vi.mock('@forge-ui-static/scene3d.js', () => ({
  createStage: async () => {
    asked.push(matchMedia('(prefers-reduced-motion: reduce)').matches)
    await Promise.resolve()
    return { dispose() {} }
  },
}))

afterEach(() => {
  asked.length = 0
  delete document.documentElement.dataset.motion
})

describe('createStage', () => {
  it('lets the system answer when the app leaves motion to it', async () => {
    await createStage(document.createElement('div'), {})
    expect(asked).toEqual([false])
  })

  it('answers reduced motion when the app is set to less motion, and gives matchMedia back', async () => {
    const system = window.matchMedia
    document.documentElement.dataset.motion = 'less'
    await createStage(document.createElement('div'), {})
    expect(asked).toEqual([true])
    expect(window.matchMedia).toBe(system)
    expect(window.matchMedia('(prefers-reduced-motion: reduce)').matches).toBe(false)
  })

  it('answers other questions as the system does', async () => {
    document.documentElement.dataset.motion = 'less'
    const system = window.matchMedia
    const spy = vi.fn(system)
    window.matchMedia = spy
    try {
      vi.resetModules()
      const { createStage: fresh } = await import('./load')
      await fresh(document.createElement('div'), {})
      expect(spy).toHaveBeenCalledWith('(prefers-reduced-motion: reduce)')
    } finally {
      window.matchMedia = system
    }
  })

  it('tells the stage when the system goes light or dark', async () => {
    const turn = systemMode('dark')
    vi.resetModules()
    const { createStage: fresh } = await import('./load')
    await fresh(document.createElement('div'), {})
    const told = vi.fn()
    window.addEventListener('forge-theme', told)
    turn('light')
    window.removeEventListener('forge-theme', told)
    expect(told).toHaveBeenCalledTimes(1)
  })
})

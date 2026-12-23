// The theme as an extension's page gets it: with how long things move, which goes to nothing with less motion, and told
// again when that setting changes.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { frameTheme, FRAME_TOKENS, watchTheme } from './bridge-theme'

afterEach(() => {
  document.documentElement.removeAttribute('style')
  document.documentElement.removeAttribute('data-motion')
})

describe('the theme an extension gets', () => {
  it('says how long things move, as the page has it now', () => {
    expect(FRAME_TOKENS).toEqual(expect.arrayContaining(['motion-fast', 'motion-base', 'motion-slow', 'ease-out', 'ease-in-out']))
    const root = document.documentElement
    root.style.setProperty('--fd-motion-base', '160ms')
    expect(frameTheme(root).tokens['motion-base']).toBe('160ms')
    root.style.setProperty('--fd-motion-base', '0ms')
    expect(frameTheme(root).tokens['motion-base']).toBe('0ms')
  })

  it('is told again when the person asks for less motion', async () => {
    const changed = vi.fn()
    const stop = watchTheme(changed)
    document.documentElement.dataset.motion = 'less'
    await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(1))
    stop()
    delete document.documentElement.dataset.motion
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(changed).toHaveBeenCalledTimes(1)
  })
})

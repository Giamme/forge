// The one switch of what moves behind Home, as the key at the top of Home.
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderPanel } from '@/test/panel'
import { EffectsKey } from './EffectsKey'
import { onStruck } from './use-effects'

const card = vi.hoisted(() => ({ there: true }))
vi.mock('./molten', () => ({ cardOf: () => (card.there ? { getExtension: () => null } : null), SHINE_SIZE: { width: 64, height: 40 } }))

afterEach(() => {
  cleanup()
  vi.resetModules()
})

describe('the flame at the top of Home', () => {
  it('turns what moves behind Home off and on, and strikes it as it comes back', async () => {
    const struck = vi.fn()
    const stop = onStruck(struck)
    const h = await renderPanel(<EffectsKey />)
    const key = screen.getByRole('button', { name: 'Background effects' })
    expect(key).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(key)
    await waitFor(() => expect(h.saved.get('app.background-effects')).toBe(false))
    expect(key).toHaveAttribute('aria-pressed', 'false')
    expect(struck).not.toHaveBeenCalled()
    fireEvent.click(key)
    await waitFor(() => expect(h.saved.get('app.background-effects')).toBe(true))
    expect(struck).toHaveBeenCalledOnce()
    stop()
  })
})

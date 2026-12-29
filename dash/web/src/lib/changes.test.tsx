// What counts as a change that one saw happen.
import { renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { useChanges } from './changes'

describe('useChanges', () => {
  const seen = (of: string | undefined, says: string) => renderHook((props: { of: string | undefined; says: string }) => useChanges(props.of, props.says), { initialProps: { of, says } })

  it('counts what changes under the eyes of the person, and not what the page opened with', () => {
    const { result, rerender } = seen('cart', 'running')
    expect(result.current).toBe(0)
    rerender({ of: 'cart', says: 'running' })
    expect(result.current).toBe(0)
    rerender({ of: 'cart', says: 'merged' })
    expect(result.current).toBe(1)
    rerender({ of: 'cart', says: 'failed' })
    expect(result.current).toBe(2)
  })

  it('begins anew with another thing, whose state is no news, and counts nothing for one without a name', () => {
    const { result, rerender } = seen('cart', 'running')
    rerender({ of: 'cart', says: 'merged' })
    rerender({ of: 'tests', says: 'failed' })
    expect(result.current).toBe(0)
    const nameless = seen(undefined, 'running')
    nameless.rerender({ of: undefined, says: 'merged' })
    expect(nameless.result.current).toBe(0)
  })
})

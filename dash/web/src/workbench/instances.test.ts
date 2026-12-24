// Panel instances (Z19): many panels of one kind, each <kind>:<key> with its own title and parameters,
// kept with the page's arrangement, and put back where it was when it closed, like any panel.
import { afterEach, describe, expect, it } from 'vitest'
import { mountWorkbench, type Mounted } from '@/test/workbench'
import { instanceOf, registry } from './registry'

let mounted: Mounted | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

describe('the registry', () => {
  it('takes an instance of a kind that has them, as its kind under its own id', () => {
    expect(instanceOf('terminal:t-1')).toEqual({ kind: 'terminal', key: 't-1' })
    expect(instanceOf('ext.github.prs')).toBeNull()
    expect(registry.get('terminal:t-1')).toMatchObject({ id: 'terminal:t-1', title: 'Terminal', role: 'main', instances: true })
    expect(registry.known('terminal:t-1')).toBe(true)
    expect(registry.component('terminal:t-1')).toBe('terminal')
    // The kind is no panel of its own, and a kind without instances has none.
    expect(registry.get('terminal')).toBeUndefined()
    expect(registry.known('terminal')).toBe(false)
    expect(registry.panels().some((p) => p.id === 'terminal')).toBe(false)
    expect(registry.known('runs:x')).toBe(false)
    expect(registry.get('runs:x')).toBeUndefined()
    expect(registry.known('terminal:a b')).toBe(false)
  })

  it('takes the path of a part as the key of its session', () => {
    expect(instanceOf('task-session:k1.cart/cart-code')).toEqual({ kind: 'task-session', key: 'k1.cart/cart-code' })
    expect(registry.known('task-session:k1.cart/cart-code')).toBe(true)
  })
})

describe('an instance on a page', () => {
  it('opens with its title and parameters, beside another, and is kept with the arrangement', () => {
    mounted = mountWorkbench({}, [], '#/terminals')
    const m = mounted
    m.store.openInstance('terminal', 't1', { title: 'zsh', params: { lamp: 'green' } })
    m.store.openInstance('terminal', 't2', { title: 'claude', beside: 'terminal:t1', direction: 'right' })
    const t1 = m.api.getPanel('terminal:t1')!
    const t2 = m.api.getPanel('terminal:t2')!
    expect(t1.title).toBe('zsh')
    expect(t1.params).toEqual({ lamp: 'green' })
    expect(t2.group.id).not.toBe(t1.group.id)

    // Another page and back: the arrangement brings both back, with their titles and parameters.
    m.store.go('#/home')
    expect(m.api.getPanel('terminal:t1')).toBeUndefined()
    m.store.go('#/terminals')
    expect(m.api.getPanel('terminal:t1')?.title).toBe('zsh')
    expect(m.api.getPanel('terminal:t1')?.params).toEqual({ lamp: 'green' })
    expect(m.api.getPanel('terminal:t2')?.title).toBe('claude')
  })

  it('comes back where it was when it closed', () => {
    mounted = mountWorkbench({}, [], '#/terminals')
    const m = mounted
    m.store.openInstance('terminal', 't1', { title: 'zsh' })
    m.store.openInstance('terminal', 't2', { title: 'claude', beside: 'terminal:t1', direction: 'below' })
    const groups = m.api.groups.length
    m.api.getPanel('terminal:t2')!.api.close()
    expect(m.api.groups.length).toBe(groups - 1)
    m.store.openInstance('terminal', 't2', { title: 'claude' })
    expect(m.api.groups.length).toBe(groups)
    expect(m.api.getPanel('terminal:t2')?.group.id).not.toBe(m.api.getPanel('terminal:t1')?.group.id)
  })
})

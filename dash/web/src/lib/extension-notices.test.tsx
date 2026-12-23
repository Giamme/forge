import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { Toaster, toast } from '@/components/ui/toast'
import { extensionNotice, MOST_NOTICES } from './extension-notices'

afterEach(cleanup)

describe('the notices of extensions', () => {
  it('leave room for the app’s own when a page tells of every step', () => {
    render(<Toaster />)
    act(() => {
      toast.add({ title: 'Closed Changes', actionProps: { children: 'Undo' } })
      extensionNotice('ci', { title: 'The run failed' })
      for (let n = 1; n <= 500; n++) extensionNotice('loop', { title: `Step ${n}` })
    })
    const there = [...document.querySelectorAll('[data-slot=toast]')].map((one) => one.querySelector('[data-slot=toast-title]')?.textContent)
    expect(there).toHaveLength(MOST_NOTICES + 2)
    expect(there).toEqual(expect.arrayContaining(['Step 498', 'Step 499', 'Step 500', 'The run failed', 'Closed Changes']))
  })

  it('take nothing over from the one whose place they take', () => {
    render(<Toaster />)
    act(() => extensionNotice('other', { title: 'A note has something to show', description: 'Other', data: { lamp: 'red' }, actionProps: { children: 'Show it' } }))
    expect(screen.getByRole('button', { name: 'Show it', hidden: true })).toBeTruthy()
    act(() => {
      for (let n = 0; n < MOST_NOTICES; n++) extensionNotice('other', { title: `Plain ${n}` })
    })
    expect(screen.queryByRole('button', { name: 'Show it', hidden: true })).toBeNull()
    expect(screen.queryByText('Other')).toBeNull()
    expect(document.querySelectorAll('[data-slot=toast]')).toHaveLength(MOST_NOTICES)
  })
})

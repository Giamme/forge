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

  it('say a thing once, however often it comes while it is up', () => {
    render(<Toaster />)
    const there = () => [...document.querySelectorAll('[data-slot=toast]')].map((one) => one.querySelector('[data-slot=toast-title]')?.textContent)
    act(() => {
      extensionNotice('again', { title: 'Copied', description: 'Again', data: { lamp: 'green' } })
      extensionNotice('again', { title: '6 files made', description: 'Again', data: { lamp: 'green' } })
      for (let n = 0; n < 5; n++) extensionNotice('again', { title: 'Copied', description: 'Again', data: { lamp: 'green' } })
    })
    expect(there().sort()).toEqual(['6 files made', 'Copied'])
    // What a key does is of its own notice: two of those stay two.
    act(() => {
      for (let n = 0; n < 2; n++) extensionNotice('again', { title: 'Deleted', actionProps: { children: 'Undo' } })
    })
    // The oldest had to go for them: the files, since Copied came again after it.
    expect(there().sort()).toEqual(['Copied', 'Deleted', 'Deleted'])
  })

  it('beat for nothing: the amber of what is at work is a remark in a notice', () => {
    render(<Toaster />)
    act(() => {
      extensionNotice('remarks', { title: 'Nothing was changed', data: { lamp: 'amber' } })
      extensionNotice('remarks', { title: 'It was not saved', data: { lamp: 'red' } })
    })
    const lampOf = (title: string) => screen.getByText(title).closest('[data-slot=toast]')!.querySelector('[data-slot=lamp]')?.getAttribute('data-state')
    expect([lampOf('Nothing was changed'), lampOf('It was not saved')]).toEqual(['hollow-amber', 'red'])
  })
})

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { holdBack, typedIn, useOnceQuiet, watchTyping } from './unasked'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const press = (key: string) => fireEvent.keyDown(document.activeElement ?? document.body, { key })
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms))

describe('a dialog that comes up by itself', () => {
  function Quiet({ item }: { item?: string }) {
    return (
      <>
        <input aria-label="Goal" />
        <iframe title="Canvas, Draw" />
        <button>Elsewhere</button>
        <p>{useOnceQuiet(item, true) ?? 'nothing'}</p>
      </>
    )
  }

  it('waits until the person stops typing, and not for one who does not type', () => {
    const stop = watchTyping()
    const { rerender } = render(<Quiet />)
    const goal = screen.getByLabelText('Goal')
    goal.focus()
    press('a')
    rerender(<Quiet item="Merge it?" />)
    for (let i = 0; i < 10; i++) {
      wait(400)
      press('b')
      expect(screen.queryByText('Merge it?')).toBeNull()
    }
    wait(1000)
    expect(screen.getByText('Merge it?')).toBeInTheDocument()
    // A key in a field that lost the focus since, as the palette's when its command runs, is no typing.
    press('c')
    screen.getByRole('button').focus()
    rerender(<Quiet item="Close it?" />)
    wait(1)
    expect(screen.getByText('Close it?')).toBeInTheDocument()
    stop()
  })

  it('waits for one who types in an extension’s page too, of which this window sees no key', () => {
    render(<Quiet item="Merge it?" />)
    const canvas = screen.getByTitle<HTMLIFrameElement>('Canvas, Draw')
    canvas.focus()
    for (let i = 0; i < 5; i++) {
      typedIn(canvas)
      wait(600)
      expect(screen.queryByText('Merge it?')).toBeNull()
    }
    wait(1000)
    expect(screen.getByText('Merge it?')).toBeInTheDocument()
  })

  it('takes a Space in its field, which is no answer there', () => {
    render(<input aria-label="Name" />)
    const stop = holdBack(window, vi.fn())
    vi.advanceTimersByTime(600)
    const name = screen.getByLabelText('Name')
    expect(fireEvent.keyDown(name, { key: 'a' })).toBe(true)
    expect(fireEvent.keyDown(name, { key: ' ' })).toBe(true)
    expect(fireEvent.keyDown(document.body, { key: ' ' })).toBe(false)
    stop()
  })

  it('takes no key until there was none for a moment, and no answer typed in a row with other keys', () => {
    const heard: string[] = []
    const free = vi.fn()
    const stop = holdBack(window, free)
    const listen = (event: KeyboardEvent) => heard.push(event.key)
    document.addEventListener('keydown', listen)
    for (const key of ['g', 'i', 't', 'Tab', 'Tab', 'Enter']) {
      press(key)
      vi.advanceTimersByTime(300)
    }
    expect([heard, free.mock.calls.length]).toEqual([[], 0])
    vi.advanceTimersByTime(300)
    expect(free).toHaveBeenCalledTimes(1)
    press('Tab') // one looks at the dialog now
    press('Enter') // and one who does not types on
    press('Escape')
    expect(heard).toEqual(['Tab'])
    vi.advanceTimersByTime(600)
    press('Enter')
    expect(heard).toEqual(['Tab', 'Enter'])
    stop()
    press('Enter')
    expect(heard).toEqual(['Tab', 'Enter', 'Enter'])
    document.removeEventListener('keydown', listen)
  })
})

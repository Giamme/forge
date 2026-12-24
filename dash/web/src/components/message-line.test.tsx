// The field one writes to an agent in, and its key.
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { MessageLine } from './message-line'

function Line({ onSend, ...props }: { onSend: (text: string) => void; empty?: boolean; full?: string }) {
  const [text, setText] = useState('')
  return <MessageLine label="A word to cart" hint="Tell cart something" action="Send" value={text} onChange={setText} onSend={onSend} {...props} />
}

describe('MessageLine', () => {
  it('sends what was typed with Enter or its key, and begins a new line with Shift Enter', async () => {
    const onSend = vi.fn()
    render(<Line onSend={onSend} />)
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
    const field = screen.getByRole('textbox', { name: 'A word to cart' })
    await userEvent.type(field, '  round once{Shift>}{Enter}{/Shift}at the end {Enter}')
    expect(field).toHaveValue('  round once\nat the end ')
    expect(onSend.mock.calls).toEqual([['round once\nat the end']])
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(onSend).toHaveBeenCalledTimes(2)
  })

  it('is as high as what is typed, and one line again once that is sent', async () => {
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(300)
    vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(function (this: Element) {
      return 10 + 18 * (this as HTMLTextAreaElement).value.split('\n').length
    })
    const { rerender } = render(<MessageLine label="A word" hint="" action="Send" value={'one\ntwo\nthree'} onChange={() => {}} onSend={() => {}} />)
    expect(screen.getByRole('textbox')).toHaveStyle({ height: '64px' })
    rerender(<MessageLine label="A word" hint="" action="Send" value="" onChange={() => {}} onSend={() => {}} />)
    expect(screen.getByRole('textbox')).toHaveStyle({ height: '28px' })
    expect(screen.getByRole('textbox').getAttribute('style')).toBe('height: 28px;') // nothing is left of the measuring
    vi.restoreAllMocks()
  })

  it('sends nothing typed only where that means something, and says why it takes no more', async () => {
    const onSend = vi.fn()
    const { rerender } = render(<Line onSend={onSend} />)
    await userEvent.type(screen.getByRole('textbox'), '   {Enter}')
    expect(onSend).not.toHaveBeenCalled()
    rerender(<Line onSend={onSend} empty />)
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(onSend.mock.calls).toEqual([['']])
    rerender(<Line onSend={onSend} empty full="20 messages wait already" />)
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Send' })).toHaveAttribute('title', '20 messages wait already')
  })
})

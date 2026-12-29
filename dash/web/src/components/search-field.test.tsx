import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { SearchField } from './search-field'

function Field({ shortcut, outside }: { shortcut?: string; outside?: (key: string) => void }) {
  const [text, setText] = useState('')
  return (
    <div onKeyDown={(event) => outside?.(event.key)}>
      <SearchField label="Filter runs" value={text} onValue={setText} shortcut={shortcut} />
      <output>{text}</output>
    </div>
  )
}

const field = () => screen.getByRole('searchbox', { name: 'Filter runs' })
const clear = () => screen.queryByRole('button', { name: 'Clear the words' })

describe('SearchField', () => {
  it('has a key that takes the words out once there are any, and leaves the keyboard in the field', async () => {
    render(<Field />)
    expect(clear()).toBeNull()
    await userEvent.type(field(), 'cart')
    expect(screen.getByRole('status')).toHaveTextContent('cart')
    await userEvent.click(clear()!)
    expect(field()).toHaveValue('')
    expect(field()).toHaveFocus()
    expect(clear()).toBeNull()
  })

  it('empties itself on Escape, and leaves the next one to what it stands in', () => {
    const outside = vi.fn()
    render(<Field outside={outside} />)
    fireEvent.change(field(), { target: { value: 'cart' } })
    expect(fireEvent.keyDown(field(), { key: 'Escape' })).toBe(false)
    expect(field()).toHaveValue('')
    expect(outside).not.toHaveBeenCalled()
    expect(fireEvent.keyDown(field(), { key: 'Escape' })).toBe(true)
    expect(outside).toHaveBeenCalledExactlyOnceWith('Escape')
  })

  it('shows the key that goes to it while it is empty', async () => {
    render(<Field shortcut="/" />)
    expect(field()).toHaveAttribute('aria-keyshortcuts', '/')
    expect(screen.getByText('/')).toBeInTheDocument()
    await userEvent.type(field(), 'cart')
    expect(screen.queryByText('/')).toBeNull()
  })
})

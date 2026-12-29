import { describe, expect, it } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { useKept } from './kept'

function Field({ item, first = '' }: { item: string; first?: string }) {
  const [text, setText] = useKept(`note:${item}`, first)
  return (
    <>
      <input aria-label={item} value={text} onChange={(event) => setText(event.target.value)} />
      <button onClick={() => setText('')}>Empty {item}</button>
      <button onClick={() => setText((now) => `${now}!`)}>Add to {item}</button>
    </>
  )
}

const field = (item: string) => screen.getByLabelText<HTMLInputElement>(item)
const write = (item: string, text: string) => fireEvent.change(field(item), { target: { value: text } })

describe('useKept', () => {
  it('keeps what was written for a panel that is built again, by item', () => {
    const { unmount } = render(<Field item="login" />)
    write('login', 'use the old')
    unmount()
    render(
      <>
        <Field item="login" />
        <Field item="tests" />
      </>,
    )
    expect(field('login').value).toBe('use the old')
    expect(field('tests').value).toBe('')
  })

  it('starts from the text it was given, and keeps an emptied one empty', () => {
    const { unmount } = render(<Field item="rule" first="Money is cents" />)
    expect(field('rule').value).toBe('Money is cents')
    write('rule', '')
    unmount()
    render(<Field item="rule" first="Money is cents" />)
    expect(field('rule').value).toBe('')
  })

  it('forgets a field that is back as it was: a new first text shows', () => {
    const { unmount } = render(<Field item="rule" first="Money is cents" />)
    write('rule', 'Money is')
    write('rule', 'Money is cents')
    unmount()
    render(<Field item="rule" first="Money is whole cents" />)
    expect(field('rule').value).toBe('Money is whole cents')
  })

  it('shows the same text in two places, and changes from the text there is', () => {
    render(
      <>
        <Field item="login" />
        <Field item="login" />
      </>,
    )
    const [one, two] = screen.getAllByLabelText<HTMLInputElement>('login')
    fireEvent.change(one, { target: { value: 'hello' } })
    expect(two.value).toBe('hello')
    act(() => {
      const add = screen.getAllByText('Add to login')
      add[0].click()
      add[1].click()
    })
    expect(one.value).toBe('hello!!')
    fireEvent.click(screen.getAllByText('Empty login')[1])
    expect(one.value).toBe('')
  })
})

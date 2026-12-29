import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Problem } from './problem'

describe('Problem', () => {
  it('says what a program said as a sentence, and tells a screen reader', () => {
    render(<Problem text="the index could not be read: no such file" />)
    expect(screen.getByRole('alert')).toHaveTextContent('The index could not be read: no such file.')
  })

  it('is not there while nothing went wrong', () => {
    const { container } = render(
      <>
        <Problem text="" />
        <Problem text={null} />
        <Problem text={false} />
        <Problem />
      </>,
    )
    expect(container).toBeEmptyDOMElement()
  })
})

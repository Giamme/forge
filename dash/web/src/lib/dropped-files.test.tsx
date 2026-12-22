import { cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { guardDroppedFiles } from './dropped-files'

beforeAll(() => {
  guardDroppedFiles()
  guardDroppedFiles()
})
afterEach(cleanup)

// carries lets go of a drag over an element, and answers what the page did with it.
function carries(name: 'dragOver' | 'drop', element: Element, types: string[]) {
  const dataTransfer = { types, files: [], dropEffect: 'copy' }
  const event = createEvent[name](element, { dataTransfer })
  fireEvent(element, event)
  return { kept: event.defaultPrevented, effect: dataTransfer.dropEffect }
}

describe('a file let go of beside what takes it', () => {
  it('opens nothing in place of the page, and the pointer says so', () => {
    render(<p>Runs</p>)
    expect(carries('dragOver', screen.getByText('Runs'), ['Files'])).toEqual({ kept: true, effect: 'none' })
    expect(carries('drop', screen.getByText('Runs'), ['Files'])).toEqual({ kept: true, effect: 'none' })
  })

  it('leaves what is dragged within the page alone', () => {
    render(<p>Runs</p>)
    expect(carries('drop', screen.getByText('Runs'), ['text/plain'])).toEqual({ kept: false, effect: 'copy' })
  })

  it('goes to what takes it', () => {
    const took = vi.fn()
    render(
      <>
        <div
          data-testid="box"
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault()
            took()
          }}
        />
        <input type="file" aria-label="Pictures" />
      </>,
    )
    expect(carries('dragOver', screen.getByTestId('box'), ['Files'])).toEqual({ kept: true, effect: 'copy' })
    carries('drop', screen.getByTestId('box'), ['Files'])
    expect(took).toHaveBeenCalledOnce()
    expect(carries('drop', screen.getByLabelText('Pictures'), ['Files'])).toEqual({ kept: false, effect: 'copy' })
  })
})

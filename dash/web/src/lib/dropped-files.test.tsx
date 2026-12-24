import { cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react'
import type { DragEvent } from 'react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { guardDroppedFiles, takeFiles } from './dropped-files'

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

describe('a file or a link let go of beside what takes it', () => {
  // The second is a file in WebKit on Linux, the third a link from another program.
  it.each([[['Files']], [['text/uri-list', 'text/html']], [['text/plain', 'text/html', 'text/uri-list']]])('opens nothing in place of the page, and the pointer says so: %s', (types) => {
    render(<p>Runs</p>)
    expect(carries('dragOver', screen.getByText('Runs'), types)).toEqual({ kept: true, effect: 'none' })
    expect(carries('drop', screen.getByText('Runs'), types)).toEqual({ kept: true, effect: 'none' })
  })

  it('goes where words go, when it is a link', () => {
    render(
      <>
        <input aria-label="Goal" />
        <input aria-label="Pictures" type="file" />
        <textarea aria-label="Prompt" readOnly />
      </>,
    )
    const link = ['text/plain', 'text/uri-list']
    expect(carries('drop', screen.getByLabelText('Goal'), link)).toEqual({ kept: false, effect: 'copy' })
    expect(carries('drop', screen.getByLabelText('Goal'), ['Files'])).toEqual({ kept: true, effect: 'none' })
    for (const other of ['Pictures', 'Prompt']) expect(carries('drop', screen.getByLabelText(other), link), other).toEqual({ kept: true, effect: 'none' })
  })

  it('leaves what is dragged within the page alone', () => {
    render(<p>Runs</p>)
    expect(carries('drop', screen.getByText('Runs'), ['text/plain'])).toEqual({ kept: false, effect: 'copy' })
  })

  // As dockview does for every drag over a panel.
  const answered = (event: DragEvent) => event.preventDefault()

  it('goes to what takes it, and nowhere else in the same panel', () => {
    const took = vi.fn()
    render(
      <section onDragOverCapture={answered}>
        <p>Runs</p>
        <div
          data-testid="box"
          onDragOver={takeFiles}
          onDrop={(event) => {
            takeFiles(event)
            took()
          }}
        />
        <input type="file" aria-label="Pictures" />
      </section>,
    )
    expect(carries('dragOver', screen.getByText('Runs'), ['Files'])).toEqual({ kept: true, effect: 'none' })
    expect(carries('dragOver', screen.getByTestId('box'), ['Files'])).toEqual({ kept: true, effect: 'copy' })
    carries('drop', screen.getByTestId('box'), ['Files'])
    expect(took).toHaveBeenCalledOnce()
    expect(carries('drop', screen.getByLabelText('Pictures'), ['Files'])).toEqual({ kept: false, effect: 'copy' })
  })
})

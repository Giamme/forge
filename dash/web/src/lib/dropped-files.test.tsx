import { cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react'
import type { DragEvent } from 'react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { guardDroppedFiles } from './dropped-files'
import { useFileDrop } from './use-file-drop'

beforeAll(() => {
  guardDroppedFiles()
  guardDroppedFiles()
})
afterEach(cleanup)

// carries lets go of a drag over an element, and answers what the page did with it.
function carries(name: 'dragEnter' | 'dragOver' | 'drop', element: Element, types: string[]) {
  const dataTransfer = { types, files: [], dropEffect: 'copy' }
  const event = createEvent[name](element, { dataTransfer })
  fireEvent(element, event)
  return { kept: event.defaultPrevented, effect: dataTransfer.dropEffect }
}

describe('what is let go of beside what takes it', () => {
  // The second is a file in WebKit on Linux, the next two are links from another program, and the last are words.
  it.each([[['Files']], [['text/uri-list', 'text/html']], [['text/plain', 'text/html', 'text/uri-list']], [['text/uri-list']], [['text/plain', 'text/html']]])('opens nothing in place of the page, and the pointer says so: %s', (types) => {
    render(<p>Runs</p>)
    for (const name of ['dragEnter', 'dragOver', 'drop'] as const) expect(carries(name, screen.getByText('Runs'), types), name).toEqual({ kept: true, effect: 'none' })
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
    for (const types of [link, ['text/uri-list']]) expect(carries('drop', screen.getByLabelText('Goal'), types)).toEqual({ kept: false, effect: 'copy' })
    expect(carries('drop', screen.getByLabelText('Goal'), ['Files'])).toEqual({ kept: true, effect: 'none' })
    for (const other of ['Pictures', 'Prompt']) expect(carries('drop', screen.getByLabelText(other), link), other).toEqual({ kept: true, effect: 'none' })
  })

  it('leaves alone what is the app’s own', () => {
    render(<p>Runs</p>)
    expect(carries('drop', screen.getByText('Runs'), ['application/x-forge-bar-app'])).toEqual({ kept: false, effect: 'copy' })
  })

  it('goes to what takes it, and nowhere else in the same panel', () => {
    const took = vi.fn()
    function Box() {
      const { over, place } = useFileDrop((types) => types.includes('Files'), took)
      return <div {...place}>{over ? 'Let go' : 'Box'}</div>
    }
    // As dockview does for every drag over a panel, and every drop on one.
    const answers = (event: DragEvent) => event.preventDefault()
    render(
      <section onDragOverCapture={answers} onDrop={answers}>
        <p>Runs</p>
        <Box />
        <input type="file" aria-label="Pictures" />
        <input aria-label="Goal" />
      </section>,
    )
    expect(carries('dragOver', screen.getByText('Runs'), ['Files'])).toEqual({ kept: true, effect: 'none' })
    for (const name of ['dragEnter', 'dragOver'] as const) expect(carries(name, screen.getByText(/Box|Let go/), ['Files']), name).toEqual({ kept: true, effect: 'copy' })
    carries('drop', screen.getByText('Let go'), ['Files'])
    expect(took).toHaveBeenCalledOnce()
    expect(screen.getByText('Box')).toBeTruthy()
    expect(carries('dragOver', screen.getByText('Box'), ['text/plain', 'text/uri-list'])).toEqual({ kept: true, effect: 'none' })
    expect(carries('drop', screen.getByLabelText('Pictures'), ['Files'])).toEqual({ kept: false, effect: 'copy' })
    // Words and links go into a field as everywhere: the browser puts them there when nobody answers.
    for (const words of [['text/plain'], ['text/plain', 'text/uri-list']]) {
      for (const name of ['dragOver', 'drop'] as const) {
        expect(carries(name, screen.getByLabelText('Goal'), words), name).toEqual({ kept: false, effect: 'copy' })
        expect(carries(name, screen.getByText('Runs'), words), name).toEqual({ kept: true, effect: 'none' })
      }
    }
    expect(carries('dragOver', screen.getByLabelText('Goal'), ['Files'])).toEqual({ kept: true, effect: 'none' })
    expect(carries('dragOver', screen.getByLabelText('Goal'), ['application/x-forge-bar-app', 'text/plain'])).toEqual({ kept: true, effect: 'copy' })
  })
})

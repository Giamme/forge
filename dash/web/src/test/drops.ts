// A drag from another program over a page in jsdom, which has none of the browser's own drag events.
import { createEvent, fireEvent } from '@testing-library/react'

// drags has what such a drag carries over at, or lets go of it there, and says whether that takes it.
export function drags(name: 'dragEnter' | 'dragOver' | 'dragLeave' | 'drop', at: Element, types = ['Files']): boolean {
  const event = createEvent[name](at, { dataTransfer: { types, files: [], dropEffect: 'none' } })
  fireEvent(at, event)
  return event.defaultPrevented
}

// A place that takes files dragged onto it from another program: a chat's message box, a terminal, the card that makes a
// workspace of a file.
import { useRef, useState, type DragEvent } from 'react'
import { takeFiles } from './dropped-files'

export interface FileDrop {
  over: boolean // files are held over the place now
  place: Record<'onDragEnter' | 'onDragOver' | 'onDragLeave' | 'onDrop', (event: DragEvent) => void>
}

// useFileDrop: takes says of a drag's types whether the place takes it now, and take gets the files that are let go of there.
export function useFileDrop(takes: (types: readonly string[]) => boolean, take: (files: File[]) => void): FileDrop {
  const [over, setOver] = useState(false)
  // A drag enters the next thing in the place before it leaves the last, so it has left the place when it leaves what it
  // entered last.
  const entered = useRef<EventTarget>(null)
  const holds = (event: DragEvent) => {
    if (!takes(event.dataTransfer.types)) return false
    takeFiles(event)
    return true
  }
  return {
    over,
    place: {
      onDragEnter(event) {
        if (!holds(event)) return
        entered.current = event.target
        setOver(true)
      },
      onDragOver: holds,
      onDragLeave(event) {
        if (event.target === entered.current) setOver(false)
      },
      onDrop(event) {
        setOver(false)
        if (holds(event)) take([...event.dataTransfer.files])
      },
    },
  }
}

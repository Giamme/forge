// A place that wants to know where the files are that a person drops on it, as a terminal does. Only the app's own window can
// say (droppedPaths): in a browser nothing is taken, and the pointer shows it.
import { useRef, useState, type DragEvent } from 'react'
import { droppedPaths, saysPaths } from './desktop'
import { bringsFiles } from './dropped-files'

export interface DroppedPaths {
  over: boolean // files are held over the place now
  place: Record<'onDragEnter' | 'onDragOver' | 'onDragLeave' | 'onDrop', (event: DragEvent) => void>
}

export function useDroppedPaths(take: (paths: string[]) => void, failed: () => void, off = false): DroppedPaths {
  const [over, setOver] = useState(false)
  // A drag enters the next thing in the place before it leaves the last, so it has left the place when it leaves what it
  // entered last.
  const entered = useRef<EventTarget>(null)
  const takes = (event: DragEvent) => !off && saysPaths() && bringsFiles(event.dataTransfer.types)
  return {
    over,
    place: {
      onDragEnter(event) {
        if (!takes(event)) return
        entered.current = event.target
        setOver(true)
      },
      onDragOver(event) {
        if (!takes(event)) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'copy'
      },
      onDragLeave(event) {
        if (event.target === entered.current) setOver(false)
      },
      onDrop(event) {
        setOver(false)
        if (!takes(event)) return
        event.preventDefault()
        droppedPaths([...event.dataTransfer.files]).then(take, failed)
      },
    },
  }
}

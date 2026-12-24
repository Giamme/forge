// A place that wants to know where the files are that a person drops on it, as a terminal does. Only the app's own window can
// say (droppedPaths): in a browser nothing is taken, and the pointer shows it.
import { useEffect, useRef, useState, type DragEvent } from 'react'
import { droppedPaths, saysPaths } from './desktop'

// A drag that goes on over the place says so at once; one that has left it does not.
const GONE = 100 // ms

export interface DroppedPaths {
  over: boolean // files are held over the place now
  place: { onDragOver(event: DragEvent): void; onDragLeave(): void; onDrop(event: DragEvent): void }
}

export function useDroppedPaths(take: (paths: string[]) => void, failed: () => void, off = false): DroppedPaths {
  const [over, setOver] = useState(false)
  const leaves = useRef(0)
  useEffect(() => () => window.clearTimeout(leaves.current), [])
  const takes = (event: DragEvent) => !off && saysPaths() && event.dataTransfer.types.includes('Files')
  const stays = (now: boolean) => {
    window.clearTimeout(leaves.current)
    setOver(now)
  }
  return {
    over,
    place: {
      onDragOver(event) {
        if (!takes(event)) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'copy'
        stays(true)
      },
      // It also leaves one thing in the place for the next, and WebKit does not say which.
      onDragLeave() {
        window.clearTimeout(leaves.current)
        leaves.current = window.setTimeout(() => setOver(false), GONE)
      },
      onDrop(event) {
        stays(false)
        if (!takes(event)) return
        event.preventDefault()
        droppedPaths([...event.dataTransfer.files]).then(take, failed)
      },
    },
  }
}

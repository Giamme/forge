// What Cmd W closes inside of a panel, before the panel, its region or the window (store.ts, close-front): of the drawer's
// Terminals the terminal on screen. A panel answers false when it has nothing to close.
type CloseOne = () => boolean

const handlers = new Map<string, CloseOne>()

export function onCloseInside(panel: string, close: CloseOne): () => void {
  handlers.set(panel, close)
  return () => {
    if (handlers.get(panel) === close) handlers.delete(panel)
  }
}

export const closeInside = (panel: string): boolean => handlers.get(panel)?.() ?? false

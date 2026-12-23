// The place of an extension's frame. A page that crashed or is stuck comes back only in a new frame, once the old one has
// left the app's page (pulse.ts), so what is in here is taken out for that moment and put in anew.
import { useState, type ReactNode } from 'react'
import { FramePlace } from './pulse'

export function Renewed({ children }: { children: ReactNode }) {
  const [there, setThere] = useState(true)
  return there ? <FramePlace.Provider value={setThere}>{children}</FramePlace.Provider> : null
}

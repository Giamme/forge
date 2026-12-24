// The place of an extension's frame. It is empty until this window knows whether the page comes from a name of its own
// (lib/frame-names.ts). A page that crashed or is stuck comes back only in a new frame, once the old one has left the
// app's page (pulse.ts), so what is in here is taken out for that moment and put in anew. Its key is the page's address: an
// extension that was turned off and on has another one, and nothing of the page before is to go on.
import { useState, type ReactNode } from 'react'
import { useNames } from '@/lib/frame-names'
import { FramePlace } from './pulse'

export function Renewed({ children }: { children: ReactNode }) {
  const [there, setThere] = useState(true)
  const known = useNames() !== undefined
  return there && known ? <FramePlace.Provider value={setThere}>{children}</FramePlace.Provider> : null
}

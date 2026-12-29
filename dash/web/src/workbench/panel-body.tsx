// A panel's body. Its code comes from the app when the panel first opens, and is asked for again when it gets lost
// (lib/again.ts). What the first load came to is kept, so one whose code still did not come is a page that says so.
//
// React has lazy and Suspense for this, which hold back what has come until the words in its place have stood for 300 ms. A
// panel's code is here in a few: with them every page opened a third of a second late the first time.
import { useEffect, useState, type ComponentType, type ReactNode } from 'react'
import { loadCode, notLoaded } from '@/lib/again'
import { NotLoaded, type Load } from './NotLoaded'
import type { PanelProps } from './panels'

export interface BodyProps extends PanelProps {
  waits: ReactNode // what stands in the panel until its code is there
}

export function panelBody(load: Load): ComponentType<BodyProps> {
  let coming: Promise<ComponentType<PanelProps>> | undefined
  let there: ComponentType<PanelProps> | undefined
  const come = () =>
    (coming ??= loadCode(load).then(
      (code) => (there = code.default),
      (error: unknown) => {
        if (!notLoaded(error)) throw error
        return (there = (props) => <NotLoaded {...props} load={load} />)
      },
    ))
  return function PanelBody({ waits, ...props }) {
    const [Body, setBody] = useState(() => there)
    const [failed, setFailed] = useState<{ error: unknown }>()
    useEffect(() => {
      if (Body) return
      let here = true
      come().then(
        (body) => here && setBody(() => body),
        (error: unknown) => here && setFailed({ error }),
      )
      return () => {
        here = false
      }
    }, [Body])
    if (failed) throw failed.error
    return Body ? <Body {...props} /> : waits
  }
}

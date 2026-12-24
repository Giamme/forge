// A panel's body. Its code comes from the app when the panel first opens, and is asked for again when it gets lost
// (lib/again.ts). React keeps what the first load came to, so one whose code still did not come is a page that says so.
import { lazy, type ComponentType } from 'react'
import { loadCode, notLoaded } from '@/lib/again'
import { NotLoaded, type Load } from './NotLoaded'
import type { PanelProps } from './panels'

export function panelBody(load: Load): ComponentType<PanelProps> {
  return lazy(() =>
    loadCode(load).catch((error: unknown) => {
      if (!notLoaded(error)) throw error
      return { default: (props: PanelProps) => <NotLoaded {...props} load={load} /> }
    }),
  )
}

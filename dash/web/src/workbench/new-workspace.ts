// What the ways to a new workspace share: the sidebar's New workspace key and the page of all workspaces.
import { useState } from 'react'
import { toast } from '@/components/ui/toast'
import { working } from '@/lib/forge'
import { useRuns } from '@/lib/live'
import { whyOf } from '@/lib/words'
import type { WorkbenchStore } from './store'
import type { Template } from './templates'

// WAYS is where the page of all workspaces has the ways to a new one, each with its picture.
export const WAYS = '#/workspaces?get=new'

export const READ_ONLY = 'Workspaces are read-only here: a later app keeps them'

// failed says in a notice what the app could not keep, make or delete, and why.
export const failed = (title: string) => (error: unknown) => {
  toast.add({ title, description: whyOf(error), data: { lamp: 'red' } })
}

// importWorkspaceFile makes a workspace from an exported file and goes to it. A notice says what came of it, and which
// panels this app does not have.
export async function importWorkspaceFile(store: WorkbenchStore, file: File) {
  try {
    const { name, skipped } = await store.importWorkspace(await file.text())
    toast.add({ title: `Imported ${name}`, description: skipped.length ? `Left out what this app has no panel for: ${skipped.join(', ')}.` : undefined, data: { lamp: skipped.length ? 'hollow-amber' : 'green' } })
  } catch (error) {
    failed(`${file.name} was not imported`)(error)
  }
}

// useMakeWorkspace makes a workspace from a template at once, under the template's name, and goes to it: the name is
// changed in its menu. One whose panels show a run starts with the run picked last, else the one at work, else the
// latest. making: one is being made.
export function useMakeWorkspace(store: WorkbenchStore): { make(template: Template): void; making: boolean } {
  const runs = useRuns().value?.runs
  const [making, setMaking] = useState(false)
  const runToShow = () => {
    const picked = store.selection.get().run
    const latest = [...(runs ?? [])].sort((a, b) => (b.updated ?? 0) - (a.updated ?? 0))
    return (latest.find((run) => run.key === picked) ?? latest.find(working) ?? latest[0])?.key
  }
  const make = (template: Template) => {
    setMaking(true)
    store
      .newWorkspace(store.freeName(template.name), { template: template.id, run: template.run && runToShow() })
      .catch(failed(`${template.name} was not made`))
      .finally(() => setMaking(false))
  }
  return { make, making }
}

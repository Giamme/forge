// What makes a folder a project and what takes it off the list again, each with what the person sees of it.
import { toast } from '@/components/ui/toast'
import type { ForgeData } from '@/lib/forgedata'
import { closeFolder, openFolder } from '@/lib/opened-folders'
import type { ProjectRow } from '@/lib/projects'
import { whyOf } from '@/lib/words'
import { fromHere } from './from-here'
import type { WorkbenchStore } from './store'

// openHere opens a folder and picks its project. On an extension's page the person stays, since the page works in that one
// from then on; elsewhere the project's own page comes.
export async function openHere(store: WorkbenchStore, data: ForgeData, path: string) {
  const way = fromHere(store)
  try {
    const { id, name } = await openFolder(data, path)
    way.go(() => (store.resolved?.page.area === 'extensions' ? store.pickProject(id) : store.openProject(id)), `${name} is a project now`)
  } catch (error) {
    toast.add({ title: 'The folder was not opened', description: whyOf(error), data: { lamp: 'red' } })
  }
}

// openDropped opens the folders that were let go of on the list of projects: one as openHere does, and several while the list
// stays, where they stand first.
export async function openDropped(store: WorkbenchStore, data: ForgeData, paths: string[]) {
  if (paths.length === 1) return openHere(store, data, paths[0]!)
  for (const path of paths) {
    try {
      await openFolder(data, path)
    } catch (error) {
      toast.add({ title: 'The folder was not opened', description: whyOf(error), data: { lamp: 'red' } })
    }
  }
}

// takeOff takes a project that no run was in off the list. Nothing in its folder changes. Undo puts it back, and goes back to
// its page if that was the page left by it.
export async function takeOff(store: WorkbenchStore, data: ForgeData, { id, root, name }: ProjectRow) {
  try {
    await closeFolder(data, root)
  } catch (error) {
    toast.add({ title: `${name} is still on the list`, description: whyOf(error), data: { lamp: 'red' } })
    return
  }
  const r = store.resolved
  const left = r?.page.id === 'projects/project' && r.params.project === id
  if (left) store.go('#/projects/all')
  const undo = async () => {
    const way = fromHere(store)
    try {
      await openFolder(data, root)
      if (left && way.here()) store.openProject(id)
    } catch (error) {
      toast.add({ title: `${name} is not back on the list`, description: whyOf(error), data: { lamp: 'red' } })
    }
  }
  toast.add({ title: `${name} is off the list`, description: 'Its folder stays as it is.', actionProps: { children: 'Undo', onClick: () => void undo() } })
}

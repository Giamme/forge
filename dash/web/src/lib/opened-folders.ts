// Folders that were opened as projects (internal/opened): each is a project before any run was in it, and comes off the
// list again while none was.
import { api } from './api'
import { tellWindow } from './desktop'
import type { ForgeData } from './forgedata'
import { PROJECTS, ProjectList, type ProjectRow } from './projects'

export interface OpenedProject {
  id: string
  root: string
  name: string
}

// openFolder makes the project of a folder one of the list. It is done once this page has that list: the project picked
// before then would not be on it, and the newest of the others would show.
export async function openFolder(data: ForgeData, path: string): Promise<OpenedProject> {
  const project = await api.post<OpenedProject>('/app/projects/open', { path })
  tellWindow('projects')
  await data.read(PROJECTS, ProjectList, {}, true)
  return project
}

export async function closeFolder(data: ForgeData, root: string): Promise<void> {
  await api.post('/app/projects/close', { root })
  tellWindow('projects')
  await data.read(PROJECTS, ProjectList, {}, true)
}

// onlyOpened: nothing but that it was opened makes it a project.
export const onlyOpened = (project: ProjectRow) => !!project.opened && project.runs === 0

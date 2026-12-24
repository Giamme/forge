// What an area says while it holds nothing (Z29): what goes there, and how to start, with the keys that
// do. One copy per area, so the area's page and its sidebar say the same. Home has its own (three ways
// to start), and so do the Terminals view (TerminalsHome), the Workspaces page (the dock's Watermark) and
// each Library list.
import type { IconName } from '@/components/icons'
import type { AreaId } from './pages'

export interface AreaEmptyText {
  title: string
  text: string // what goes there, then how it gets there
  actions: ({ label: string; icon: IconName } & ({ href: string } | { opensFolder: true }))[] // the first is the main one
}

export const AREA_EMPTY: Partial<Record<AreaId, AreaEmptyText>> = {
  runs: {
    title: 'No runs yet',
    text: 'A run is forge at work on a goal: it plans the tasks, does each in a worktree of its own and reviews them. Runs you start here, or your agent starts with forge run, show up here.',
    actions: [
      { label: 'Describe a goal', href: '#/new/describe', icon: 'plus' },
      { label: 'Talk it over first', href: '#/new/chat', icon: 'chat' },
    ],
  },
  projects: {
    title: 'No projects yet',
    text: 'A project is a folder of yours, such as a repository, with its runs, findings, memory and worktrees. Open one, or start a run in it.',
    actions: [
      { label: 'Open a folder', opensFolder: true, icon: 'folder' },
      { label: 'New run', href: '#/new/describe', icon: 'plus' },
    ],
  },
  extensions: {
    title: 'No extension shows a view yet',
    text: 'An extension adds panels, tabs and commands to the app, each in a sandbox of its own. Turn on one that is installed, or get one from the index.',
    actions: [
      { label: 'Manage extensions', href: '#/extensions/manage', icon: 'blocks' },
      { label: 'From the index', href: '#/extensions/manage?get=index', icon: 'search' },
    ],
  },
}

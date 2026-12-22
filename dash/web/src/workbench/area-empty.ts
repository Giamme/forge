// What an area says while it holds nothing (Z29): what goes there, and how to start, with the keys that
// do. One copy per area, so the area's page and its sidebar say the same. Home has its own (three ways
// to start), and so do the Terminals view (TerminalsHome), the Workspaces page (the dock's Watermark) and
// each Library list.
import type { IconName } from '@/components/icons'
import type { AreaId } from './pages'

export interface AreaEmptyText {
  title: string
  text: string // what goes there, then how it gets there
  actions: { label: string; href: string; icon: IconName }[] // the first is the main one
}

export const AREA_EMPTY: Partial<Record<AreaId, AreaEmptyText>> = {
  runs: {
    title: 'No runs yet',
    text: 'A run is forge at work on a goal: it plans the tasks, does each in a worktree of its own and reviews them. Runs you start here, or your agent starts with forge run, show up here.',
    actions: [
      { label: 'Describe a goal', href: '#/new/describe', icon: 'plus' },
      { label: 'Talk it through first', href: '#/new/chat', icon: 'chat' },
    ],
  },
  projects: {
    title: 'No projects yet',
    text: 'A project is a repository forge has run in, with its runs, its findings, its memory and its worktrees. Start a run in a repository and it becomes one.',
    actions: [{ label: 'New run', href: '#/new/describe', icon: 'plus' }],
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

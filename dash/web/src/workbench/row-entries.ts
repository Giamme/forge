// What the app itself does with a thing from its row's menu (RowMenu.tsx), wherever a list shows it.
import { toast } from '@/components/ui/toast'
import { copyText } from '@/lib/clipboard'
import type { RunSummary } from '@/lib/forge'
import { summaryOf, type Finding, type ProjectRow } from '@/lib/projects'
import { chatOf } from '@/lib/run-chat'
import { runTitle } from '@/lib/runview'
import { showIn, showWords } from '@/lib/show-in'
import { mayWork } from '@/lib/status'
import { openFinding } from './open-finding'
import type { RowEntry } from './RowMenu'
import type { WorkbenchStore } from './store'

function copy(text: string, what: string) {
  void copyText(text).then(
    () => toast.add({ title: `${what} copied`, description: text }),
    () => toast.add({ title: `${what} was not copied`, description: text, data: { lamp: 'hollow-amber' } }),
  )
}

export function runEntries(store: WorkbenchStore, run: RunSummary): RowEntry[] {
  return [
    { title: 'Open', icon: 'arrow', keys: 'Enter', run: () => store.openRun(run.key) },
    ...(mayWork(run) ? [{ title: 'Follow in Terminals', icon: 'term', run: () => store.followRun(run.key, runTitle(run)) } as const] : []),
    ...(chatOf(run.origin) ? [{ title: 'Its chat', icon: 'chat', run: () => store.openRun(run.key, 'chat') } as const] : []),
    { title: 'Copy its id', icon: 'copy', run: () => copy(run.run_id ?? run.key, 'The run’s id') },
  ]
}

// diff is where the changes of the task are read (lib/diff.ts taskDiff).
export function taskEntries(store: WorkbenchStore, run: string, task: string, diff: string): RowEntry[] {
  const pick = () => store.selection.pickTask(task, run)
  const show = (panel: string) => () => {
    pick()
    store.openPanel(panel)
  }
  return [
    { title: 'Open', icon: 'arrow', keys: 'Enter', run: show('task-controls') },
    { title: 'Its session', icon: 'term', run: show('session') },
    {
      title: 'Its changes',
      icon: 'split',
      run: () => {
        pick()
        store.selection.pickDiff({ run, url: diff })
        store.openPanel('diff')
      },
    },
    { title: 'Open in the Inspector', icon: 'inspect', run: show('inspector') },
    { title: 'Copy its id', icon: 'copy', run: () => copy(task, 'The task’s id') },
  ]
}

export function findingEntries(store: WorkbenchStore, finding: Finding): RowEntry[] {
  const { run, task, location } = finding
  return [
    ...(run
      ? [
          { title: 'See it in the diff', icon: 'split' as const, keys: 'Enter', run: () => openFinding(store, finding) },
          { title: task ? 'Open its task' : 'Open its run', icon: 'arrow' as const, run: () => (task ? store.openTask(run, task) : store.openRun(run)) },
        ]
      : []),
    { title: 'Copy it', icon: 'copy', run: () => copy([summaryOf(finding), location].filter(Boolean).join(' · '), 'The finding') },
  ]
}

// off takes the project off the list, where that is all there is of it.
export function projectEntries(project: ProjectRow, open: () => void, startHere: () => void, off?: () => void): RowEntry[] {
  const show = project.exists && showWords()
  return [
    { title: 'Open', icon: 'arrow', keys: 'Enter', run: open },
    ...(project.exists ? [{ title: 'New run here', icon: 'plus' as const, run: startHere }] : []),
    ...(show ? [{ title: show, icon: 'folder' as const, run: () => void showIn(project.root) }] : []),
    { title: 'Copy its folder', icon: 'copy', run: () => copy(project.root, 'The folder') },
    ...(off ? [{ title: 'Take it off the list', icon: 'close' as const, run: off }] : []),
  ]
}

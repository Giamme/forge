// What the app itself does with a thing from its row's menu (RowMenu.tsx), wherever a list shows it.
import { toast } from '@/components/ui/toast'
import { copyText } from '@/lib/clipboard'
import { diffURL } from '@/lib/diff'
import type { RunSummary } from '@/lib/forge'
import { summaryOf, type Finding, type ProjectRow } from '@/lib/projects'
import { runTitle } from '@/lib/runview'
import { runState } from '@/lib/status'
import { openFinding } from './open-finding'
import type { RowEntry } from './RowMenu'
import type { WorkbenchStore } from './store'

function copy(text: string, what: string) {
  void copyText(text).then(
    () => toast.add({ title: `${what} copied`, description: text }),
    () => toast.add({ title: `${what} was not copied`, description: text, data: { lamp: 'amber' } }),
  )
}

export function runEntries(store: WorkbenchStore, run: RunSummary): RowEntry[] {
  return [
    { title: 'Open', icon: 'arrow', keys: 'Enter', run: () => store.openRun(run.key) },
    // In a run that has finished no task will work again: there is nothing to follow.
    ...(runState(run) === 'finished' ? [] : [{ title: 'Follow in Terminals', icon: 'term', run: () => store.followRun(run.key, runTitle(run)) } as const]),
    { title: 'Copy its id', icon: 'copy', run: () => copy(run.run_id ?? run.key, 'The run’s id') },
  ]
}

export function taskEntries(store: WorkbenchStore, run: string, task: string): RowEntry[] {
  const pick = () => store.selection.pickTask(task, run)
  const show = (panel: string) => () => {
    pick()
    store.openPanel(panel)
  }
  return [
    { title: 'Open in the Inspector', icon: 'arrow', keys: 'Enter', run: show('inspector') },
    { title: 'Its session', icon: 'term', run: show('session') },
    {
      title: 'Its diff',
      icon: 'split',
      run: () => {
        pick()
        store.selection.pickDiff({ run, url: diffURL.task(run, task) })
        store.openPanel('diff')
      },
    },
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

export function projectEntries(project: ProjectRow, open: () => void, startHere: () => void): RowEntry[] {
  return [
    { title: 'Open', icon: 'arrow', keys: 'Enter', run: open },
    ...(project.exists ? [{ title: 'New run here', icon: 'plus' as const, run: startHere }] : []),
    { title: 'Copy its folder', icon: 'copy', run: () => copy(project.root, 'The folder') },
  ]
}

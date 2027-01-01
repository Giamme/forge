// A run works on copies of a repository's last commit. A folder that is no repository yet, or one without a commit, is made
// ready for it here, by git's own commands: whoever opened a plain folder needs no terminal for that.
import { createElement } from 'react'
import { FirstCommit } from '@/components/first-commit'
import { useAsk } from '@/lib/ask'
import { repoName } from '@/lib/forge'
import { useForgeData } from '@/lib/live'
import { useDraft } from '@/lib/plans'
import { PROJECTS, type ProjectRow } from '@/lib/projects'
import type { WorkbenchStore } from './store'

interface Ready {
  commit?: boolean // it is a repository, and lacks only a commit
  onDone?: () => void
  goOn?: (repo: string) => void // where it leads, as Ask.goOn: repo is the repository's folder
}

// useReadyForRuns asks to make a folder a repository with a commit in it.
export function useReadyForRuns() {
  const ask = useAsk()
  const data = useForgeData()
  return (folder: string, { commit = false, onDone, goOn }: Ready = {}) =>
    ask({
      title: commit ? `Make the first commit in ${repoName(folder)}?` : `Make ${repoName(folder)} a git repository?`,
      text: (state) => createElement(FirstCommit, { takes: state?.takes }),
      action: commit ? 'Make the commit' : 'Make it one',
      request: { kind: 'repository.start', dir: folder },
      closeOnDone: true,
      onDone: () => {
        data.refresh(PROJECTS, Date.now()) // the list says which folders are repositories
        onDone?.()
      },
      goOn: goOn && ((state) => goOn(state.takes?.root ?? folder)),
    })
}

// useRunHere starts a run in a project: New run comes, with its folder picked, once that is a repository.
export function useRunHere(store: Pick<WorkbenchStore, 'go'>) {
  const [, change] = useDraft()
  const makeReady = useReadyForRuns()
  return ({ root, git }: Pick<ProjectRow, 'root' | 'git'>) => {
    const goOn = () => {
      change({ repo: root, also: [] })
      store.go('#/new/describe')
    }
    if (git === false) makeReady(root, { goOn })
    else goOn()
  }
}

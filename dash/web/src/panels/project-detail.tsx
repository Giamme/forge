// Details, a project's detail pane: what the tab in front has picked, in full. Beside the runs, the run;
// beside the findings, the finding; beside the worktrees, the worktree; beside the memory, who is told what.
// Outside a project's page it goes by the first of those lists that is on the page.
import { Say } from '@/components/say'
import { useWorkbench } from '@/workbench/context'
import { NoProject } from '@/workbench/PickInPlace'
import { FindingPeek } from './finding-detail'
import { MemoryPeek } from './memory-detail'
import { RunPeek } from './run-peek'
import { useProjectHere, useRunsHere } from './use-project'
import { WorktreePeek } from './worktree-detail'

const LISTS = ['project-runs', 'findings', 'memories', 'worktrees']

export default function ProjectDetailPanel() {
  const store = useWorkbench()
  const { project, loading, own } = useProjectHere()
  const { runs, shown } = useRunsHere(project)
  if (!project) return <NoProject busy={loading} />
  switch (own ? store.frontTab()?.panel : LISTS.find((id) => store.hasPanel(id))) {
    case 'findings':
      return <FindingPeek key={project.id} project={project} />
    case 'memories':
      return <MemoryPeek key={project.id} project={project} />
    case 'worktrees':
      return <WorktreePeek key={project.id} project={project} />
    default:
      if (runs.length) return <RunPeek run={shown} />
      // On the project's page the list beside this pane says already that there is none.
      return <Say>{own ? 'The run you pick shows here.' : `No run in ${project.name} yet. The one you pick shows here.`}</Say>
  }
}

// The count a page tab carries, for the tabs where it says whether to look: the problems of an extension, the
// open findings of a project. Null: the tab carries none, or its count is not known yet. A count of none is not
// shown: a tab with a number is one to look at.
import { extensionBySlug, useExtensions } from '@/lib/extensions'
import { useExtensionProblems } from '@/lib/extension-problems'
import { useProjects } from '@/lib/projects'
import { useWorkbench } from './context'

export function useTabCount(panel: string): number | null {
  const params = useWorkbench().resolved?.params ?? {}
  const extensions = useExtensions()?.extensions
  const [projects] = useProjects()
  const extension = panel === 'extension-problems' && params.extension ? extensionBySlug(extensions ?? [], params.extension) : undefined
  const problems = useExtensionProblems(extension)
  if (extension) return problems.count
  if (panel === 'findings' && params.project) return projects.value?.projects.find((p) => p.id === params.project)?.open_findings ?? null
  return null
}

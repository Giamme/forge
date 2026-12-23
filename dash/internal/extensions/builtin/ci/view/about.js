// about.js: what the person has before them, in words: it goes with their next message to the Mechanic, and answers an
// AI that asks what "this" is.
import { evidence } from '../hub/goals.js'
import { calledOf, saysOf, whereOf } from '../hub/past.js'
import { brokeAt, nameOf } from '../hub/shapes.js'
import { short } from '../hub/words.js'

export function saysNow(page) {
  const { desk } = page
  const { repo, shown, me, local } = desk
  if (!repo) return []
  const where = [{ id: 'repo', title: repo.slug, icon: 'folder-git-2', text: `The CI page shows the repository ${repo.slug}, whose main branch is ${repo.base}.${local?.here ? ` The project is on the branch ${local.here}.` : ''}${me ? ` The person is signed in as ${me}.` : ''}` }]
  if (shown?.kind === 'branch') {
    const branch = desk.branch(shown.name)
    return [...where, { id: 'item', title: calledOf(shown.name), icon: 'git-branch', text: `Before the person: the branch ${shown.name}${branch ? `, where ${saysOf(branch)}` : ''}.` }]
  }
  if (shown?.kind === 'flow') {
    const flow = desk.flow(shown.id)
    return flow ? [...where, { id: 'item', title: flow.name, icon: 'workflow', text: `Before the person: the workflow ${flow.name} (${flow.path}, number ${flow.id})${flow.on ? '' : ', which is turned off'}.` }] : where
  }
  if (shown?.kind !== 'run') return where
  const { run } = desk.shownRun()
  if (!run) return where
  const item = { id: 'item', title: nameOf(run), icon: 'workflow', text: `Before the person: the run ${run.id} of the workflow ${run.name} (#${run.n}, attempt ${run.attempt}), "${run.title}", on ${whereOf(run)} at ${short(run.sha)}. It ${run.state.live ? 'is' : 'has'} ${run.state.word}.` }
  if (desk.tab !== 'log') return [...where, item]
  const jobs = desk.jobs(run).value
  if (!jobs?.length) return [...where, item]
  const job = page.jobOf(jobs)
  const broke = brokeAt(job)
  const parts = [...where, item, { id: 'job', title: job.name, icon: 'text-search', text: `They read the log of its job "${job.name}" (job ${job.id}), which ${job.state.live ? 'is' : 'has'} ${job.state.word}${broke ? ` in the step "${broke.name}"` : ''}.` }]
  const { picked } = page.log
  const lines = page.view?.lines
  if (picked && lines) parts.push({ id: 'lines', title: picked.from === picked.to ? `Line ${picked.from + 1}` : `Lines ${picked.from + 1} to ${picked.to + 1}`, icon: 'list', text: `${picked.from === picked.to ? `The line they picked in it, ${picked.from + 1}` : `The lines they picked in it, ${picked.from + 1} to ${picked.to + 1}`}:\n${evidence(lines, { from: picked.from, to: picked.to + 1 }, 80).slice(0, 3000)}` })
  return parts
}

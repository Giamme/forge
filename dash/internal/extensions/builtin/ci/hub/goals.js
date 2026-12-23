// goals.js: a failure in words, for those it is handed to: a question to the Mechanic, the goal of a run of forge that
// mends it, a thing that goes along with a message.
import { whereOf } from './past.js'
import { nameOf } from './shapes.js'
import { stepIn } from './why.js'
import { clip, fewOf, plural, short } from './words.js'

// evidence are the lines that say why: those of each find, as many as there is room for. A line never comes twice.
export function evidence(lines, why, most = 60) {
  const ranges = why.finds?.length > 1 ? why.finds.map(({ at, to }) => [at, to]) : [[why.from, why.to]]
  const picked = []
  let last = -1
  for (const [from, to] of ranges) {
    if (picked.length && from > last + 1 && picked.length < most) picked.push('…')
    for (let i = Math.max(from, last + 1); i < to && picked.length < most; i++) {
      last = i
      if (lines[i] && lines[i].kind !== 'end') picked.push(clip(lines[i].text, 400))
    }
  }
  while (picked.length && !picked.at(-1).trim()) picked.pop()
  while (picked.length && !picked[0].trim()) picked.shift()
  return picked.join('\n')
}

// block is text as it was written, which may hold what looks like the end of a block.
const block = (text) => `\`\`\`\n${text.replaceAll('```', "'''")}\n\`\`\``
const NAMED = 8 // jobs that are named, where very many failed of the same
const named = (jobs) => fewOf(jobs.map(({ name }) => `"${name}"`), NAMED)
const jobsIn = (jobs) => `${jobs.length > 1 ? 'The jobs' : 'The job'} ${named(jobs)}`
export const placesOf = (why) => [...new Set((why?.finds ?? []).filter(({ path }) => path).map(({ path, line }) => (line ? `${path}:${line}` : path)))]

// questionOf asks why jobs of a run failed. The numbers are for the tools of whoever reads it.
export function questionOf(run, jobs, why, lines) {
  const at = why?.step ? `, in the step "${stepIn(jobs, why)}"` : ''
  const says = why?.title ? `: ${why.title}` : ''
  const wrote = why?.says || (why && !why.none && lines ? evidence(lines, why, 40) : '')
  const text = wrote && `\n\n${block(wrote)}`
  return `${jobsIn(jobs)} of ${nameOf(run)} failed on ${whereOf(run)}${at}${says}. Why, and what would mend it? (run ${run.id}, job ${jobs[0].id})${text}`.slice(0, 7800)
}

// aboutLines asks about lines of a log that somebody picked.
export const aboutLines = (run, job, { from, to }, text) => `About ${from === to ? `line ${from + 1}` : `lines ${from + 1} to ${to + 1}`} in the log of "${job.name}", ${nameOf(run)} on ${whereOf(run)} (run ${run.id}, job ${job.id}):\n\n${block(text.slice(0, 6000))}\n\n`

// carried is a failed run as it goes with a message: each cause once with what the log says of it, as much of that as
// there is room for. groups are as why.js puts them together, each with its log.
export function carried(run, groups, room = 7600) {
  const make = (most) =>
    [
      `The check ${nameOf(run)} failed on ${whereOf(run)}, at the commit ${short(run.sha)} (${run.said || run.title}): ${run.url}`,
      ...groups.map(({ jobs, title, why, log }) => {
        const says = why?.says || (why && !why.none && log && most ? evidence(log.lines, why, most) : '')
        const places = placesOf(why)
        return [`${jobsIn(jobs)} failed${why?.step ? ` in the step "${stepIn(jobs, why)}"` : ''}${title ? `: ${title}` : ''}`, says && block(says), places.length && `Places it names: ${places.slice(0, 8).join(', ')}`].filter(Boolean).join('\n\n')
      }),
    ].join('\n\n')
  return [60, 30, 14, 6].map(make).find(({ length }) => length <= room) ?? make(0).slice(0, room)
}

// goalOf is the goal of a run that mends it: what failed and where, what it wrote, what was found out about it, what
// came since it last passed, and how to see that it works.
export function goalOf(run, jobs, why, lines, { cause = null, since = null, url = run.url } = {}) {
  const places = placesOf(why)
  const step = stepIn(jobs, why)
  return [
    `Mend ${jobs.length > 1 ? 'the jobs' : 'the job'} ${named(jobs)} of the workflow ${run.name}.`,
    `${jobs.length > 1 ? 'They' : 'It'} failed on ${run.branch ? 'the branch ' : ''}${whereOf(run)}, at the commit ${short(run.sha)} (${run.said || run.title})${step ? `, in the step "${step}"` : ''}:`,
    why && !why.none && lines && block(evidence(lines, why)),
    cause && `What was found out: ${cause.cause}`,
    cause?.goal && cause.goal,
    places.length && `Places it names: ${places.slice(0, 12).join(', ')}`,
    since?.commits?.length && `It last passed before ${since.n === 1 ? 'this commit' : `these ${plural(since.n, 'commit')}`}:\n${since.commits.slice(0, 10).map(({ sha, title }) => `- ${short(sha)} ${title}`).join('\n')}`,
    why?.command && `The step runs this, which should pass in the end:\n\n${block(clip(why.command, 1500))}`,
    `The run: ${url}`,
  ].filter(Boolean).join('\n\n').slice(0, 10_000)
}

// ---- a run that GitHub could not begin, for a mistake in its workflow file

const wrongIn = (faults) => faults.map(({ line, says }) => `- ${line ? `line ${line}: ` : ''}${says}`).join('\n')
export const goalOfFile = (run, faults) =>
  [
    `Mend the workflow file ${run.path}: GitHub could not begin ${nameOf(run)} on ${whereOf(run)}, at the commit ${short(run.sha)} (${run.said || run.title}).`,
    faults.length ? `What is wrong in it, as far as the file shows:\n${wrongIn(faults)}` : 'GitHub names the mistake on the page of the run.',
    `The run: ${run.url}`,
  ].join('\n\n')
export const questionOfFile = (run, faults) => `GitHub could not begin ${nameOf(run)} on ${whereOf(run)} (run ${run.id}): there is a mistake in ${run.path}. What is it, and what would mend it?${faults.length ? `\n\nWhat the file shows:\n${wrongIn(faults)}` : ''}`

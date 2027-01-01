// goal.js: what a run is asked for: to build a change, or to write the tests that it lacks. The person reads it before
// anything starts. It names the change's folder, by which the page knows later which change the run was about (ties.js).
import { deltasOf } from '../read/change.js'
import { clip, listed, plural } from './words.js'

const MOST = 10_000 // letters that the app takes of a goal
export const folderOf = (name) => `openspec/changes/${name}`

// saysWhere tells what each paper of a change is for: "its proposal says why, its design how, and its tasks the steps." No
// file is named without its folder: every change has a tasks.md, and the app looks for the files that a goal names, to say
// which of them nobody committed yet.
function saysWhere({ name, papers, specs, tracks }) {
  const at = (path) => `${folderOf(name)}/${path}`
  const own = papers.filter((one) => !['proposal.md', 'design.md', ...tracks].includes(one))
  const known = [
    papers.includes('proposal.md') && ['its proposal', 'why'],
    papers.includes('design.md') && ['its design', 'how'],
    specs.length && ['its specs', 'what has to be true afterwards'],
    ...tracks.filter((one) => papers.includes(one)).map((path) => [path === 'tasks.md' ? 'its tasks' : at(path), 'the steps']),
  ].filter(Boolean).map(([what, says], i) => `${what} ${i ? '' : what.endsWith('s') ? 'say ' : 'says '}${says}`)
  const all = known.length > 2 ? `${known.slice(0, -1).join(', ')}, and ${known.at(-1)}` : listed(known)
  return `${all ? `: ${all}` : ''}.${own.length ? ` Read ${listed(own.map(at))} too.` : ''}`
}

// goalOf is the goal of a run that builds a change. command says that openspec is on this computer, so the run can ask it.
// Forge runs no two tasks side by side that edit the same file, so a run of several leaves the ticks to its last one.
export function goalOf(change, { command = true } = {}) {
  const scenarios = deltasOf(change).some((one) => one.kind !== 'removed' && one.scenarios.length)
  const { done, all } = change.count
  const tracks = listed(change.tracks.map((path) => `${folderOf(change.name)}/${path}`))
  return clip([
    change.title,
    `Build the OpenSpec change in ${folderOf(change.name)}${saysWhere(change)}`,
    [
      all > 0 && `Tick each task in ${tracks} once it is done.${done ? ' The ones that are ticked are done already.' : ''}`,
      all > 1 && `If the work is split, only its last part edits ${change.tracks.length > 1 ? 'those files' : 'that file'}, so that the others can run side by side.`,
      scenarios && 'Write a test for every scenario, and give it the scenario’s name.',
      'Leave archiving the change to me.',
    ].filter(Boolean).join(' '),
    command ? `Done when the tests pass and openspec validate ${change.name} finds nothing wrong.` : 'Done when the tests pass.',
  ].join('\n\n'), MOST)
}

const stepsOf = ({ steps, more }) => [more, ...steps.map(({ word, text }) => `${word.toUpperCase()} ${text.replace(/\s+/g, ' ')}`)].filter(Boolean).join(', ')

// goalOfTests is the goal of a run that writes the tests that some scenarios lack: [{spec, requirement, scenario}].
export function goalOfTests(change, lacking) {
  const one = lacking.length === 1
  return clip([
    one ? `Test “${clip(lacking[0].scenario.name, 120)}”` : `Write ${plural(lacking.length, 'test')} that ${change.title} lacks`,
    `The OpenSpec change in ${folderOf(change.name)} has ${one ? 'a scenario' : `${lacking.length} scenarios`} that no test is named after:`,
    lacking.map(({ spec, requirement, scenario }) => `- ${scenario.name} (${spec}, “${requirement}”): ${stepsOf(scenario)}`).join('\n'),
    `Write a test for ${one ? 'it' : 'each of them'}, and give it the scenario’s name. Where the code does not do what a scenario says, mend the code. Leave archiving the change to me.`,
    'Done when the tests pass.',
  ].join('\n\n'), MOST)
}

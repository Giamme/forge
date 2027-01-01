// goal.js: what a run is asked for: to build a change, or to write the tests that it lacks. The person reads it before
// anything starts. It names the change's folder, by which the page knows later which change the run was about (ties.js).
import { deltasOf } from '../read/change.js'
import { clip, listed, plural } from './words.js'

const MOST = 10_000 // letters that the app takes of a goal
export const folderOf = (name) => `openspec/changes/${name}`

const SAYS = { 'proposal.md': 'why', 'design.md': 'how', 'specs/': 'what has to be true afterwards' }

// saysWhere tells what each paper of a change is for: "Its proposal.md says why, design.md how, and tasks.md the steps."
function saysWhere({ papers, specs, tracks }) {
  const says = { ...SAYS, ...Object.fromEntries(tracks.map((path) => [path, 'the steps'])) }
  const there = ['proposal.md', 'design.md', 'specs/', ...tracks].filter((one) => (one === 'specs/' ? specs.length : papers.includes(one)))
  const own = papers.filter((one) => !(one in says))
  const known = there.map((one, i) => `${one} ${i ? '' : 'says '}${says[one]}`)
  const last = known.length > 2 ? `${known.slice(0, -1).join(', ')}, and ${known.at(-1)}` : listed(known)
  return [known.length && `Its ${last}.`, own.length && `Read ${listed(own)} too.`].filter(Boolean).join(' ')
}

// goalOf is the goal of a run that builds a change. command says that openspec is on this computer, so the run can ask it.
export function goalOf(change, { command = true } = {}) {
  const scenarios = deltasOf(change).some((one) => one.kind !== 'removed' && one.scenarios.length)
  const { done, all } = change.count
  const tracks = listed(change.tracks)
  return clip([
    change.title,
    `Build the OpenSpec change in ${folderOf(change.name)}. ${saysWhere(change)}`.trim(),
    [
      all > 0 && `Tick each task in ${tracks} once it is done.${done ? ' The ones that are ticked are done already.' : ''}`,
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
    lacking.map(({ spec, requirement, scenario }) => `- ${scenario.name} (specs/${spec}/spec.md, “${requirement}”): ${stepsOf(scenario)}`).join('\n'),
    `Write a test for ${one ? 'it' : 'each of them'}, and give it the scenario’s name. Where the code does not do what a scenario says, mend the code. Leave archiving the change to me.`,
    'Done when the tests pass.',
  ].join('\n\n'), MOST)
}

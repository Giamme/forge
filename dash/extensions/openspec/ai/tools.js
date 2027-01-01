// tools.js: what an AI reads of the project's changes that no file says: where each stands, what OpenSpec would say against
// one, and what a run of forge has done of it. Each tool is in forge-extension.json under its name. These only read; those
// that write are in writing.js and comments.js, and none archives a change: that takes the person's word.
import { calledBy } from '../read/change.js'
import { those } from '../read/comments.js'
import { GROUPS, sizeOf } from '../desk/stands.js'
import { standOf } from '../desk/runs.js'
import { listed, plural } from '../desk/words.js'
import { cut, deltasText, standText, tasksText } from '../desk/told.js'
import { proofOf } from '../desk/work.js'

const ROOM = 40_000 // letters of an answer
const OLDS = 20 // archived changes that are named
const LEVELS = { error: 'error', blocks: 'the archive would refuse it', warning: 'warning' }
const CHECKS = { PASS: 'passed', FAIL: 'failed', RUNNING: 'are running', INTERRUPTED: 'were stopped' }

// whole waits for what is read only once somebody asks (kept in desk.js).
async function whole(read) {
  const one = read()
  await one.work
  if (one.trouble) throw one.trouble
  if (!one.value) throw new Error('It could not be read to the end. Ask again.')
  return one.value
}

const nameLine = ({ name, title }) => (title === calledBy(name) ? name : `${name} (“${title}”)`)

function rowOf(desk, change) {
  const stand = desk.stand(change)
  const specs = change.specs.map(({ spec }) => spec)
  const { all, done } = desk.countOf(change)
  return `- ${nameLine(change)}: ${[stand.word, stand.next].filter(Boolean).join(', ')}.${all ? ` ${done} of ${plural(all, 'task')} done.` : ''}${specs.length ? ` It changes ${listed(specs)}.` : ''}`
}

async function overview(desk, project) {
  const { changes, specs, past, tree } = desk
  await Promise.all([...changes.values()].map((change) => [change, desk.stand(change).run]).filter(([, run]) => run).map(([change, run]) => desk.work(change, { run }).work))
  const groups = GROUPS.map(([id, title]) => [title, [...changes.values()].filter((change) => desk.stand(change).group === id)]).filter(([, own]) => own.length)
  return [
    `${project.name}${tree?.branch ? ` is on ${tree.branch}` : ''}: ${plural(changes.size, 'open change')}, ${plural(specs.size, 'spec')}, ${plural(past.length, 'archived change')}.`,
    ...groups.map(([title, own]) => `${title.replace('you', 'the person')}\n${own.map((change) => rowOf(desk, change)).join('\n')}`),
    specs.size > 0 && `Specs\n${[...specs.values()].map((spec) => `- ${spec.id}: ${plural(spec.requirements.length, 'requirement')}`).join('\n')}`,
    past.length > 0 && `Archived, the newest first\n${past.slice(0, OLDS).map(({ folder }) => `- ${folder}`).join('\n')}${past.length > OLDS ? `\n… and ${past.length - OLDS} more in openspec/changes/archive/` : ''}`,
  ].filter(Boolean).join('\n\n')
}

// changeBy is the open change that an AI means: by its name, or by words of its title.
export function changeBy(desk, words) {
  const wanted = words.trim().toLowerCase()
  const all = [...desk.changes.values()]
  const [found, ...others] = [all.filter(({ name }) => name.toLowerCase() === wanted), all.filter(({ name, title }) => name.toLowerCase().includes(wanted) || title.toLowerCase().includes(wanted))].find(({ length }) => length) ?? []
  if (found && !others.length) return found
  const old = desk.past.find(({ name }) => name === wanted)
  if (!found && old) throw new Error(`${old.name} is archived: its files are in openspec/changes/archive/${old.folder}, and the specs say what it says.`)
  throw new Error(`${found ? `Several open changes are called like ${words}` : `There is no open change ${words}`}. The open ones: ${listed(all.map(({ name }) => name)) || 'none'}.`)
}

// faultLines are faults as an AI reads them: what it is, and where it stands.
export const faultLines = (faults) => faults.map(({ level, says, path, line }) => `- ${LEVELS[level]}: ${says}${path ? ` (${path}${line ? `:${line}` : ''})` : ''}`).join('\n')

const proofText = (desk, { change, tests, where }) => {
  const { groups, all, have } = proofOf(change, tests, desk.spec)
  if (!all) return ''
  const rows = groups.flatMap(({ requirement, rows: own }) => own.map(({ scenario, places }) => `- ${requirement}: ${scenario.name}: ${places.length ? places.map(({ path, line }) => `${path}:${line}`).join(', ') : 'NO TEST HAS THIS NAME'}`))
  return `Tests, by the scenarios’ names, ${where === 'branch' ? 'on the branch of its run' : 'in the files here'}: ${have} of ${all}\n${rows.join('\n')}`
}

async function changeText(desk, change) {
  const stand = desk.stand(change)
  const { run } = stand
  const work = run || change.count.done ? await whole(() => desk.work(change, { run })) : null
  const now = work?.change ?? change
  const faults = desk.faults(change)
  const left = [...(desk.tree?.left ?? [])].filter((path) => path.startsWith(`changes/${change.name}/`))
  const wait = those(desk.comments.of(change.name).list, 'open', 'sent')
  return [
    `${nameLine(change)}, in openspec/changes/${change.name}\n${standText(stand)}${stand.key === 'build' ? '' : ` The change has ${sizeOf(change) || 'nothing in it yet'}.`}${left.length ? ` Nobody committed ${plural(left.length, 'file')} of it yet.` : ''}`,
    run && runLine(run),
    change.why && `Why\n${change.why}`,
    faults.length > 0 && `What OpenSpec would say against it\n${faultLines(faults)}`,
    wait.length > 0 && `${plural(wait.length, 'comment')} on it ${wait.length === 1 ? 'waits' : 'wait'} for an answer: the tool comments has ${wait.length === 1 ? 'it' : 'them'}.`,
    desk.sharedBy(change).length > 0 && `Others that change the same\n${desk.sharedBy(change).map(({ change: other, requirements }) => `- ${other.name}: ${listed(requirements.map(({ name }) => name))}`).join('\n')}`,
    deltasText(change),
    now.count.all > 0 && `Its tasks, ${now.count.done} of ${now.count.all} done\n${tasksText(now)}`,
    work && proofText(desk, work),
  ].filter(Boolean).join('\n\n')
}

function runLine(run) {
  const { landed } = run
  const checks = CHECKS[run.verification_status]
  return `Its run is ${run.run_id}: ${{ 'needs-you': 'it waits for an answer', planned: 'its plan waits for a yes', running: 'at work' }[standOf(run)] ?? standOf(run)}${landed ? `, and its work is in ${landed.branch ?? 'the branch of the person'}${landed.remote ? ' on the server' : ''}` : ''}.${checks ? ` Its own checks ${checks}.` : ''}`
}

// runBy is the run that an AI means: by its number, as its folder is called, or the newest one of a change.
function runBy(desk, { run, change }) {
  const { runs } = desk.ties
  if (run) {
    const found = runs.find((one) => one.key === run || one.run_id === run) ?? runs.find((one) => one.run_id?.endsWith(run))
    if (!found) throw new Error(`Forge has no run ${run} in this project. The newest: ${listed(runs.slice(0, 5).map(({ run_id: id }) => id)) || 'none'}.`)
    return found
  }
  if (!change) throw new Error('Say which: a run by its number, or a change by its name.')
  const old = desk.past.find(({ name }) => name === change)
  const { name } = old ?? changeBy(desk, change)
  const [found] = desk.runsOf(name)
  if (!found) throw new Error(`No run of forge was about ${name} yet.`)
  return found
}

// onDesk makes the handler of a tool: its work gets the desk of the project that the AI works in (desks.js).
export const onDesk = (desks) => (work) => (input, call) => desks.at(call, async (desk, project) => {
  if (desk.missing) throw new Error(`${project.name} does not use OpenSpec: it has no folder openspec/. The person sets it up with openspec init.`)
  const said = await work(desk, input, { call, project })
  return typeof said === 'string' ? cut(said, ROOM, 'The rest is in openspec/.') : said
})

// toolsOf gives the handlers, by the tools' names. screen asks the page that the person has before them (screen.js).
export function toolsOf(desks, screen) {
  const on = onDesk(desks)

  return {
    changes: on((desk, _input, { project }) => overview(desk, project)),

    change: on((desk, { change }) => changeText(desk, changeBy(desk, change))),

    run: on(async (desk, asked) => {
      const run = runBy(desk, asked)
      const about = await desk.whatFor(run.key)
      if (!about.name) return `${runLine(run)} It builds no change of OpenSpec: its goal names none.`
      const change = about.old ? await whole(() => desk.old(about.old.folder)) : about.change
      const work = await whole(() => desk.work(change, { run }))
      const now = work.change
      return [
        `${nameLine(now)}\n${runLine(run)}${about.old ? ` The change is archived, in openspec/changes/archive/${about.old.folder}.` : ''}`,
        proofText(desk, work) || 'It changes no requirement that a test could be named after.',
        now.count.all > 0 && `Its tasks, ${now.count.done} of ${now.count.all} ticked\n${tasksText(now)}`,
      ].filter(Boolean).join('\n\n')
    }),

    selection: on(async (_desk, _input, { project }) => (await screen.where(project)) ?? 'The person does not have the OpenSpec page of this project before them.'),

    show: on(async (desk, { change, spec, requirement }, { call, project }) => {
      if (!change === !spec) throw new Error('Say one of the two: a change, or a spec.')
      const old = change && desk.past.find(({ name }) => name === change)
      if (spec && !desk.specs.has(spec)) throw new Error(`There is no spec ${spec}. There are: ${listed([...desk.specs.keys()]) || 'none'}.`)
      const what = spec ? { spec } : { change: old && !desk.changes.has(change) ? change : changeBy(desk, change).name }
      const shown = await screen.show(call, project, { ...what, ...(requirement && { requirement }) })
      return shown ? 'It is before the person now.' : 'The person has a notice with a key that opens it.'
    }),
  }
}

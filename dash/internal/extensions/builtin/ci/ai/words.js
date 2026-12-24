// words.js: runs, jobs, logs and workflows as an AI reads them: plain lines, each with what to call the thing by in the
// next tool call.
import { evidence, placesOf } from '../hub/goals.js'
import { branchOf, passed, rateOf, usual } from '../hub/past.js'
import { brokeAt, EVENTS, familiesOf, nameOf, spanOf } from '../hub/shapes.js'
import { AGAIN, stepIn } from '../hub/why.js'
import { about, ago, clip, exactly, fewOf, inBytes, lasted, listed, on, plural, short } from '../hub/words.js'

export const MOST = 60_000 // characters of one answer
const LONG = 600 // of one line of a log
const STEPS = 12 // jobs of a run whose steps are all named
const JOBS = 60 // jobs of a run that are named one by one

const said = (parts) => parts.filter(Boolean).join(' ')
export const cut = (text, how) => (text.length > MOST ? `${text.slice(0, MOST)}\n… cut here, ${text.length - MOST} characters more. ${how}` : text)

// ---- runs

export const called = (run) => `${nameOf(run)} (run ${run.id})`
const WAS = ['cancelled', 'left out', 'given up']
const is = ({ live, lamp, word }) => (live || lamp === 'hollow-amber' ? `is ${word}` : WAS.includes(word) ? `was ${word}` : /^(ran|could)/.test(word) ? word : `has ${word}`)
const took = (run) => (run.to ? spanOf(run) >= 1000 && `took ${lasted(spanOf(run))}` : run.from && run.state.lamp === 'amber' ? `for ${about(spanOf(run))} now` : '')

const onBranch = (run) => (run.branch ? ` on ${branchOf(run)}` : '') // a few have none
const ended = (text) => (/[.!?…]$/.test(text) ? text : `${text}.`)

export const rowOf = (run, why = '') =>
  `- ${called(run)}: ${run.state.word},${onBranch(run)} at ${short(run.sha)}, "${clip(run.title, 120)}", by ${run.who}, ${ago(run.made)}${took(run) ? `, ${took(run)}` : ''}${run.attempt > 1 ? `, attempt ${run.attempt}` : ''}.${why ? ` ${ended(why)}` : ''}`

function jobText(job, whole) {
  const broke = brokeAt(job)
  const head = `- ${job.name} (job ${job.id}): ${job.state.word}${broke ? ` in step ${broke.number}, "${broke.name}"` : ''}${job.from ? `, ${lasted(spanOf(job))}` : ''}${job.machine ? `, on ${job.machine}` : ''}${job.kept ? ', kept from an earlier attempt' : ''}`
  if (!whole) return head
  return [head, ...job.steps.map((step) => `    ${step.number} ${step.name}: ${step.state.word}${step.from && step.to && !step.skipped ? `, ${lasted(step.to - step.from)}` : ''}`)].join('\n')
}

// jobsText are the jobs of a run. Of very many only those that matter are named, and the rest is counted.
function jobsText(jobs) {
  if (!jobs.length) return 'None. A run without jobs has a mistake in its workflow file as a rule: why reads the file.'
  if (jobs.length <= JOBS) return jobs.map((job) => jobText(job, jobs.length <= STEPS || job.state.bad || job.state.live)).join('\n')
  const loud = jobs.filter(({ state }) => state.bad || state.live)
  const counts = familiesOf(jobs).map(({ name, jobs: own }) => `- ${name}: ${plural(own.length, 'job')}, ${[...Map.groupBy(own, ({ state }) => state.word)].map(([word, some]) => `${some.length} ${word}`).join(', ')}`)
  return [`${jobs.length} of them, by kind:\n${counts.join('\n')}`, loud.length && `Those that failed or still go on:\n${loud.slice(0, JOBS).map((job) => jobText(job, loud.length <= STEPS)).join('\n')}${loud.length > JOBS ? `\n- and ${loud.length - JOBS} more` : ''}`].filter(Boolean).join('\n\n')
}

// runText is a run, whole: its jobs with their steps, what it waits for, what it noted and what it left behind.
export function runText(run, { newest, jobs, waits, notes, artifacts, own, pull }) {
  return cut([
    `# ${nameOf(run)}: ${run.title}`,
    said([`Run ${run.id} ${is(run.state)}${run.attempt > 1 || newest.attempt > 1 ? `, attempt ${run.attempt} of ${newest.attempt}` : ''}.`, `${run.branch ? `Branch ${branchOf(run)}, commit` : 'Commit'} ${run.sha}.`, `It began with ${EVENTS[run.event] ?? run.event}${run.event === 'schedule' ? '' : ` by ${run.by}`}${run.again ? `, tried again by ${run.again}` : ''}, ${ago(run.made)}${took(run) ? `, and ${took(run).replace('for', 'runs for')}` : ''}.`, `Its file is ${run.path}.`, pull && `It belongs to the pull request #${pull.number}, "${pull.title}".`, own && `The branch holds the work of forge's run ${own.run_id}.`, run.url]),
    run.held && `${run.by} is new to this repository: somebody has to let it begin. The person can, in the CI page.`,
    waits.length && `## What it waits for\n\n${waits.map(waitText).join('\n')}`,
    `## Its jobs\n\n${jobsText(jobs)}`,
    notes.length && `## What it noted\n\n${notes.map(({ jobs: own, path, line, title, text, lamp }) => `- ${path ? `${path}:${line}: ` : ''}${{ red: 'error', 'hollow-amber': 'warning' }[lamp] ?? 'note'} in ${fewOf(own.map(({ name }) => name))}: ${[title, clip(text, 600)].filter(Boolean).join(': ')}`).join('\n')}`,
    artifacts.length && `## What it left behind\n\n${artifacts.map(({ name, size, gone, until }) => `- ${name}, ${inBytes(size)}${gone ? ', gone by now' : until ? `, until ${on(until)}` : ''}`).join('\n')}`,
    jobs.some(({ state }) => state.bad) && 'The tool why says why it failed.',
  ].filter(Boolean).join('\n\n'), 'Read the log of one job with log.')
}

export const waitText = ({ name, may, who, until }) => `- It goes on to ${name} once ${until && until > Date.now() ? `it is ${exactly(until)}` : 'somebody approves it'}: ${may ? 'the person may, in the CI page' : `${listed(who) || 'somebody else'} may`}.`

// ---- lines of a log

const KINDS = { error: '[error] ', warning: '[warning] ', notice: '[notice] ', command: '[command] ' }

// numbered are lines of a log with their numbers, from and to as places in it.
export function numbered(lines, from, to) {
  const wide = String(to).length
  return lines.slice(from, to).flatMap(({ kind, text }, i) => (kind === 'end' ? [] : [`${String(from + i + 1).padStart(wide)}  ${KINDS[kind] ?? ''}${clip(text, LONG)}`])).join('\n')
}

// around are the lines that have what was looked for (at, as places) with two more on each side, as many as fit.
export function around(lines, at, most) {
  const parts = []
  let left = most
  for (const i of at) {
    const last = parts.at(-1)
    const [from, to] = [Math.max(0, i - 2), Math.min(lines.length, i + 3)]
    const more = last && from <= last.to ? to - last.to : to - from
    if (more > left) break
    left -= more
    if (last && from <= last.to) last.to = to
    else parts.push({ from, to })
  }
  return { text: parts.map(({ from, to }) => numbered(lines, from, to)).join('\n…\n'), n: at.filter((i) => parts.some(({ from, to }) => i >= from && i < to)).length }
}

// ---- why it failed

const block = (text) => `\`\`\`\n${text.replaceAll('```', "'''")}\n\`\`\``
const causeText = ({ cause, sure, goal, flaky, by, at }) => [`${by} wrote this down ${ago(at) === 'now' ? 'just now' : ago(at)} (${sure}${flaky ? ', and that it comes and goes' : ''}): ${cause.trim()}`, goal && `The goal it gave for a run: ${goal.trim()}`].filter(Boolean).join('\n\n')

function reasonText({ jobs, title, why, log, trouble }, causes) {
  const [job] = jobs
  const names = listed(jobs.map(({ name, id }) => `${name} (job ${id})`))
  const known = jobs.map(({ id }) => causes[id]).filter(Boolean)
  const broke = brokeAt(job)
  const head = `## ${title ?? `${job.name} ${job.state.word}`}\n\n${names}${broke ? `, in step ${broke.number}, "${stepIn(jobs, { step: broke })}"` : ''}.`
  if (!why || why.none) return [head, trouble?.kind === 'gone' ? 'GitHub no longer has its log.' : trouble ? `Its log could not be read: ${trouble.message}.` : 'Its log has nothing of a step that failed.', ...known.map(causeText)].join('\n\n')
  if (why.unbegun) return [head, why.says ? `${why.refused ? 'They said' : 'GitHub says'}: ${why.says}` : why.refused ? 'They gave no reason.' : 'No machine took it, and GitHub says no more.', ...known.map(causeText)].join('\n\n')
  const [from, to] = why.finds.length > 1 ? [why.finds[0].at, why.finds.at(-1).to] : [why.from, why.to]
  return [
    head,
    `The lines ${from + 1} to ${to} of ${jobs.length > 1 ? `the log of ${job.name}` : 'its log'} say it${why.finds.length > 1 ? ', the first of each' : ''}:\n\n${block(evidence(log.lines, why, 70))}`,
    why.n > why.finds.length && `There are ${why.n - why.finds.length} more in the log.`,
    placesOf(why).length && `Places it names, as they were at that commit: ${placesOf(why).slice(0, 20).join(', ')}.`,
    why.command && `The step runs: ${why.command.includes('\n') ? `\n\n${block(clip(why.command, 1500))}` : `\`${why.command}\``}`,
    why.again && AGAIN[why.again],
    ...known.map(causeText),
  ].filter(Boolean).join('\n\n')
}

const MANY = 20 // commits that are named, or runs and workflows that are well

function sinceText(run, { same, green, first, n, whole, later, base, between }, main) {
  return [
    '## Since when',
    [
      later && `- It passes again since ${called(later)}, ${ago(later.made)}: "${later.title}".`,
      same && `- The same commit passed in ${called(same)}, ${ago(same.made)}. So it comes and goes, or something outside the code changed.`,
      green && `- It last passed on ${branchOf(run)} in ${called(green)}, ${ago(green.made)}, at ${short(green.sha)}.`,
      n > 1 && `- It failed ${n} times in a row${whole ? ', the first time' : ' or more, as far back as was read:'} in ${called(first)}, ${ago(first.made)}.`,
      !green && !same && whole && run.branch && `- ${n > 1 ? 'It never passed' : 'Nothing of it ran before'} on ${branchOf(run)}.`,
      base && `- On ${main} it ${passed(base) ? 'passes' : 'fails too'}, in ${called(base)}, ${ago(base.made)}.`,
    ].filter(Boolean).join('\n'),
    between?.commits.length && `${plural(between.n, 'commit')} came since it last passed:\n\n${between.commits.slice(0, MANY).map(({ sha, title, by }) => `- ${short(sha)} ${title} (${by})`).join('\n')}${between.n > MANY ? `\n- and ${between.n - MANY} more` : ''}${between.files.length ? `\n\nWhat changed: ${between.files.slice(0, 40).join(', ')}${between.files.length > 40 ? ` and ${between.files.length - 40} more files` : ''}.` : ''}`,
  ].filter(Boolean).join('\n\n').trim()
}

const faultsText = (faults) => faults.map(({ line, says }) => `- ${line ? `line ${line}: ` : ''}${says}`).join('\n')

// unstartedText is a run that GitHub could not begin, with the mistakes its file has.
export const unstartedText = (run, file) =>
  [
    `# Why ${called(run)} could not start`,
    `GitHub found a mistake in ${run.path}, at ${short(run.sha)}${onBranch(run)}. It has no jobs and no log.`,
    file?.faults.length ? `What is wrong in the file, as far as it shows:\n\n${faultsText(file.faults)}` : 'Nothing in the file looks wrong from here: GitHub names the mistake on the page of the run.',
    file && `The file:\n\n\`\`\`yaml\n${file.text.trimEnd()}\n\`\`\``,
    run.url,
  ].filter(Boolean).join('\n\n')

// whyText is why a run failed: each cause once with the jobs it took down, then since when.
export function whyText(run, { groups, rest, causes, since, main }) {
  return cut([
    `# Why ${called(run)} failed`,
    `"${run.title}",${onBranch(run)} at ${short(run.sha)}, by ${run.who}, ${ago(run.made)}${run.attempt > 1 ? `, attempt ${run.attempt}` : ''}. ${run.url}`,
    ...groups.map((group) => reasonText(group, causes)),
    rest.length && `${plural(rest.length, 'more job')} failed, whose logs were not read: ${rest.map(({ name, id }) => `${name} (job ${id})`).join(', ')}.`,
    groups.length > 0 && groups.every(({ why }) => why?.refused) ? 'Nothing in the code is wrong as far as this says. It goes on once somebody runs it again and lets it in.' : sinceText(run, since, main),
  ].filter(Boolean).join('\n\n'), 'Read one job with log.')
}

// ---- workflows

export function goesText(runs) {
  const { all, good, again } = rateOf(runs)
  const ms = usual(runs)
  return all ? said([`${good} of the last ${all} passed${again ? `, ${again} of them only when tried again` : ''}.`, ms && `It takes ${about(ms)} as a rule.`]) : 'It did not run of late.'
}

// places are the repository's environments: what an input of that type may be.
const inputText = ({ id, title, type, options, value, needed }, places) => `- ${id}${title && title !== id ? ` ("${title}")` : ''}: ${type}${options.length || (type === 'environment' && places.length) ? `, one of ${(options.length ? options : places).join(', ')}` : ''}${value === '' || value === null ? '' : `, ${value} when left out`}${needed ? ', has to be given' : ''}`

export function flowRow(flow, file, runs) {
  return said([
    `- ${flow.name} (workflow ${flow.id}, ${flow.path})${flow.on ? '' : ', turned off'}:`,
    file?.on.length ? `it runs on: ${file.on.map(({ title }) => title).join('; ')}.` : '',
    file?.problem && `Its file could not be read: ${file.problem}.`,
    goesText(runs),
  ])
}

export function flowText(flow, { file, trouble, ref, runs, flaky, places }) {
  const jobs = (all) => all.map(({ id, name, needs, machine, size, gate, uses, most }) => `- ${id}${name === id ? '' : ` ("${name}")`}: ${[uses ? `calls ${uses}` : `on ${machine || 'a machine it does not name'}`, size === null ? 'as many as its list has' : size > 1 && `${size} at once`, needs.length && `waits for ${listed(needs)}`, gate && `goes to ${gate}`, most && `${most} min at most`].filter(Boolean).join(', ')}`).join('\n')
  return cut([
    `# ${flow.name}`,
    said([`Workflow ${flow.id}, ${flow.path}, ${flow.on ? 'on' : flow.idle ? 'turned off by GitHub, as nothing happened for 60 days' : 'turned off'}.`, goesText(runs), flow.url]),
    file?.on.length && `## When it runs\n\n${file.on.map(({ title }) => `- ${title}`).join('\n')}`,
    file && !file.problem && `## Started by hand\n\n${file.inputs ? `${file.inputs.length ? `It asks for:\n\n${file.inputs.map((one) => inputText(one, places)).join('\n')}` : 'It asks for nothing.'}\n\nstart_workflow takes workflow ${flow.id}, a branch as ref, and inputs as a JSON object of strings.` : 'It cannot be: its file has no workflow_dispatch under on.'}`,
    file?.jobs.length && `## Its jobs\n\n${jobs(file.jobs)}`,
    flaky.length && `## Jobs that failed and then passed with the same code\n\n${flaky.map(({ name, runs: own }) => `- ${name}, ${plural(own.length, 'time')} of late: ${own.slice(0, 5).map(called).join(', ')}`).join('\n')}`,
    runs.length && `## Its last runs\n\n${runs.slice(0, 10).map((run) => rowOf(run)).join('\n')}`,
    file?.faults.length && `## What is wrong in its file\n\n${faultsText(file.faults)}`,
    file ? `## Its file on ${ref}\n\n\`\`\`yaml\n${file.text.trimEnd()}\n\`\`\`` : trouble && `Its file could not be read on ${ref}: ${trouble.detail || trouble.message}.`,
  ].filter(Boolean).join('\n\n'), 'Read the file in the project.')
}

// ---- all of it

// mainText is how the main branch stands, what failed first. Where very many are well, only their names are told.
function mainText(last, failed) {
  const [bad, others] = [last.filter(({ state }) => state.bad), last.filter(({ state }) => !state.bad)]
  const well = others.filter(passed)
  const told = well.length > MANY ? others.filter((run) => !passed(run)) : others
  return [...bad.map(failed), ...told.map((run) => rowOf(run)), told !== others && `- ${well.length} others passed: ${well.map(called).join(', ')}.`].filter(Boolean).join('\n')
}

// flowsText are the workflows with how they went. Where there are very many, those that are well are only counted.
function flowsText(flows, runs) {
  const all = flows.map((flow) => ({ flow, own: runs.filter((run) => run.flow === flow.id) }))
  const told = all.length > MANY ? all.filter(({ flow, own }) => !flow.on || own.some(({ state }) => state.bad)) : all
  const left = all.length - told.length
  return [...told.map(({ flow, own }) => `- ${flow.name} (workflow ${flow.id})${flow.on ? '' : ', turned off'}: ${goesText(own)}`), left && `- ${left} more, of which none failed of late: workflows lists them.`].filter(Boolean).join('\n')
}

export function overviewText({ repo, me, local, branches, waiting, more, going, broken, main, reasons, flows, runs, total }) {
  const failed = (run) => rowOf(run, reasons.get(run))
  return cut([
    `# The workflows of ${repo.slug}`,
    said([`${repo.url}/actions.`, me && `The person is signed in as ${me} and ${repo.writes ? 'may run, cancel and start them' : 'may only look'}.`, repo.archived && 'The repository is archived: its workflows do not run any more.', `The main branch is ${repo.base}.`, local?.here && `The project is on the branch ${local.here}.`]),
    `## The main branch, ${repo.base}\n\n${main?.last.length ? mainText(main.last, failed) : 'Nothing ran on it yet.'}`,
    waiting.length && `## Waits for somebody\n\n${waiting.map(({ runs: own, older, says }) => `${own.map((run) => rowOf(run)).join('\n')}${says ? `\n${says.replace(/^/gm, '  ')}` : ''}${older ? `\n  - ${older} older of the same ${older === 1 ? 'waits' : 'wait'} too.` : ''}`).join('\n')}${more ? `\n- and ${more} more` : ''}`,
    going.length && `## Runs now\n\n${going.slice(0, 20).map((run) => rowOf(run)).join('\n')}${going.length > 20 ? `\n- and ${going.length - 20} more` : ''}`,
    `## Other branches that are broken\n\n${broken.length ? `${broken.slice(0, 20).map(({ bad }) => failed(bad[0])).join('\n')}${broken.length > 20 ? `\n- and ${broken.length - 20} more` : ''}` : `None of ${plural(branches.length - 1, 'branch', 'branches')}.`}`,
    flows.length && `## Workflows\n\n${total > runs.length ? `How they went is from ${runs.length} of the ${total} runs, the newest.\n\n` : ''}${flowsText(flows, runs)}`,
  ].filter(Boolean).join('\n\n'), 'Use runs.')
}

// tools.js: what an AI reads of the project's workflows, and the cause it writes down for a failed job. Each tool is in
// forge-extension.json under its name, with what it takes. What runs, cancels or starts something on GitHub is not here:
// those tools are actions of the manifest, and the app asks the person about each.
import { troubleIn } from '../hub/gh.js'
import { spelled } from '../hub/hidden.js'
import { addCause } from '../hub/kept.js'
import { find, finderOf, mainPart } from '../hub/log.js'
import { branchesOf, merged, passed, standing, waitingOf, waitsForYes } from '../hub/past.js'
import { brokeAt, nameOf } from '../hub/shapes.js'
import { runOf as runOfBranch } from '../hub/ties.js'
import { clip, inBytes, listed, plural, short } from '../hub/words.js'
import { around, called, cut, flowRow, flowText, numbered, overviewText, rowOf, runText, unstartedText, waitText, whyText } from './words.js'

const ROWS = 30 // runs, when no other number is asked for
const LINES = 120 // lines of a log, likewise
const DEEP = 8 // failed jobs of a run whose logs are read
const BROKEN = 6 // broken branches of which the overview says why
const FILES = 20 // workflows whose files are read for the list of them
const HELD = 10 // that wait for somebody, of which the overview says for whom
const TRIED = 8 // runs that passed only when tried again, whose first try is looked at
const NINE = 9 * 60_000 // ms that wait waits at most
const FRESH = 90_000 // ms that it waits for a new commit's runs to begin

const wrong = (error) => {
  const trouble = troubleIn(error)
  const help = { 'signed-out': 'The person signs in with `gh auth login` in a terminal.', missing: 'The person installs gh from https://cli.github.com.', 'no-repo': '`gh repo create --source . --push` puts the project there: ask the person first.' }[trouble.kind]
  return new Error([`${trouble.message}.`, trouble.detail && trouble.detail !== trouble.message ? trouble.detail : '', help].filter(Boolean).join(' '))
}

const IS = {
  failed: ({ bad }) => bad,
  running: ({ lamp }) => lamp === 'amber',
  waiting: ({ lamp }) => lamp === 'hollow-amber',
  passed: ({ word }) => word === 'passed',
  cancelled: ({ word }) => word === 'cancelled',
}
const KIND = { failed: 'bad', running: 'live', waiting: 'waits', passed: 'good', cancelled: 'off' } // in KINDS of shapes.js
const pause = (ms, signal) => new Promise((resolve) => {
  const timer = setTimeout(resolve, ms)
  signal?.addEventListener('abort', () => (clearTimeout(timer), resolve()), { once: true })
})

// known says of a thing that GitHub does not have that it has no such thing, in place of "Not Found".
const known = (reading, what) => reading.catch((error) => {
  throw troubleIn(error).kind === 'gone' ? new Error(`GitHub has no ${what} here`) : error
})

// flowBy is a workflow by its number, its name or its file.
async function flowBy(reader, words) {
  const flows = await reader.flows()
  const wanted = words.trim().toLowerCase()
  const is = (test) => flows.filter(test)
  const [found, ...others] = [is(({ id }) => id === wanted), is(({ name, file, path }) => [name, file, path].some((one) => one.toLowerCase() === wanted)), is(({ name }) => name.toLowerCase().includes(wanted))].find(({ length }) => length) ?? []
  if (!found || others.length) throw new Error(`${found ? `Several workflows are called like ${words}` : `There is no workflow ${words}`}. The workflows: ${flows.map(({ id, name, file }) => `${name} (${id}, ${file})`).join(', ') || 'none'}`)
  return found
}

// runBy is the run an AI means: by its number, or the one of a branch that failed of those that count now, else its
// newest.
async function runBy(reader, { run, branch, attempt }) {
  if (!run && !branch) throw new Error('Say which: a run by its number, or a branch')
  if (run) {
    const newest = await known(reader.run(run), `run ${run}`)
    return { newest, run: await reader.attempt(newest, attempt) }
  }
  const [{ base }, { runs }] = [await reader.repo(), await reader.runs({ branch })]
  if (!runs.length) throw new Error(`Nothing ran on the branch ${branch}`)
  const newest = standing(runs, branch === base).bad[0] ?? runs[0]
  return { newest, run: await reader.attempt(newest, attempt) }
}

// toolsOf gives the handlers, by the tools' names. readers read GitHub for a call (reader.js), and screen asks the
// page the person has before them (screen.js).
export function toolsOf(readers, screen) {
  const on = (work) => async (input, call) => {
    try {
      return spelled(await work(await readers.of(call), input, call))
    } catch (error) {
      throw wrong(error)
    }
  }

  return {
    overview: on(async (reader) => {
      const repo = await reader.repo()
      const [{ runs, total }, flows, local] = await Promise.all([reader.latest(), reader.flows(), reader.local()])
      const { me, heads } = await reader.heads([repo.base, local?.here, ...runs.filter(({ fork }) => !fork).map(({ branch }) => branch)])
      const branches = branchesOf(runs, heads, { main: repo.base, here: local?.here })
      const main = branches.find((one) => one.main)
      const broken = branches.filter((one) => one.bad.length && !one.main && !one.gone)
      // What waits for a yes, or runs, may do so for longer than the newest runs go back.
      const late = total > runs.length ? await Promise.all(['waiting', 'action_required', 'in_progress'].map((status) => reader.runs({ kind: { status } }).then((read) => read.runs, () => []))) : []
      const all = merged(...late, runs)
      const held = waitingOf(all)
      const why = [...(main?.bad ?? []).slice(0, DEEP), ...broken.slice(0, BROKEN).map(({ bad }) => bad[0])]
      const reasons = new Map(await Promise.all(why.map(async (run) => [run, await reader.reason(run)])))
      const waiting = await Promise.all(held.slice(0, HELD).map(async ({ runs: own, older }) => ({ runs: own, older, says: own[0].held ? `- ${own[0].by} is new here: the person can let ${own.length > 1 ? 'them' : 'it'} begin in the CI page, after a look at the change.` : (await reader.waits(own[0]).catch(() => [])).map(waitText).join('\n') })))
      return overviewText({ repo, me, local, branches, waiting, more: held.length - waiting.length, going: all.filter((run) => run.state.live && !waitsForYes(run)), broken, main, reasons, flows, runs, total })
    }),

    runs: on(async (reader, { branch, workflow, state, mine, find: words, most = ROWS }) => {
      const flow = workflow ? await flowBy(reader, workflow) : null
      const me = mine ? await reader.me() : null
      // GitHub picks out runs of a kind or of a person among all of them, but not among those of a branch or a workflow.
      const narrow = !branch && !flow && (!!state || mine)
      const { runs, total } = await (narrow ? reader.narrowed(KIND[state], me) : reader.runs({ branch, flow: flow?.id }))
      const text = words?.toLowerCase()
      const fits = (run) => (!flow || run.flow === flow.id) && (!state || IS[state](run.state)) && (!mine || run.by === me || run.again === me) && (!text || [run.title, run.branch, run.sha, run.name].some((one) => one.toLowerCase().includes(text)))
      const all = runs.filter(fits)
      const among = `the ${plural(runs.length, 'newest run', 'newest runs')}${narrow ? ` that ${[mine && 'are of the person', state && `${state === 'running' || state === 'waiting' ? 'are' : 'have'} ${state}`].filter(Boolean).join(' and ')}` : ''}${flow ? ` of ${flow.name}` : ''}${branch ? ` on ${branch}` : ''}`
      if (!runs.length) return narrow ? 'There is no such run.' : `Nothing ran${flow ? ` of ${flow.name}` : ''}${branch ? ` on the branch ${branch}` : ''} yet.`
      if (!all.length) return `None of ${among} fits. ${total > runs.length ? `There are ${total} in all: name a branch or a workflow to look further back.` : ''}`.trim()
      return cut(`${all.slice(0, most).map((run) => rowOf(run)).join('\n')}${all.length > most ? `\n\n${all.length - most} more of ${among} fit.` : ''}${!branch && !flow && total > runs.length ? `\n\nThis looked through ${among}, of ${total}.` : ''}`, 'Narrow it.')
    }),

    run: on(async (reader, input) => {
      const { run, newest } = await runBy(reader, input)
      const [jobs, waits, artifacts, own, read] = await Promise.all([
        reader.jobs(run),
        run.state.word === 'waiting for approval' ? reader.waits(run) : [],
        run.state.live ? [] : reader.artifacts(run).catch(() => []),
        reader.own(),
        reader.heads([run.branch]).catch(() => null),
      ])
      const notes = jobs.length ? await reader.notes(run, jobs, run.attempt === newest.attempt).catch(() => []) : []
      return runText(run, { newest, jobs, waits, artifacts, notes, own: runOfBranch(run.branch, own), pull: run.fork ? null : read?.heads.get(run.branch)?.pull })
    }),

    why: on(async (reader, input) => {
      const { run } = await runBy(reader, input)
      const bad = (await reader.jobs(run)).filter(({ state }) => state.bad)
      if (run.state.word === 'could not start' && !bad.length) return unstartedText(run, await reader.file(run.path, run.sha).catch(() => null))
      if (!bad.length) return `${called(run)} ${run.state.live ? 'is' : 'has'} ${run.state.word}${run.state.bad ? ', but none of its jobs failed: GitHub may say more on the page of the run' : ': none of its jobs failed'}. ${run.url}`
      const [groups, causes, since, repo] = await Promise.all([reader.reasons(run, bad.slice(0, DEEP)), reader.causes(), reader.since(run), reader.repo()])
      return whyText(run, { groups, rest: bad.slice(DEEP), causes, since, main: repo.base })
    }),

    // Of a log that is too long to be read whole, the middle is missing, unless it can be read on in the page.
    log: on(async (reader, { job: id, step, find: words, from, lines = LINES }) => {
      const { job, run } = await known(reader.job(id), `job ${id}`)
      const what = `${job.name} (job ${job.id}) of ${called(run)}`
      const steps = () => job.steps.map(({ number, name, state }) => `${number} ${name} (${state.word})`).join('; ')
      const own = step && stepBy(job, step)
      if (step && !own) throw new Error(`${job.name} has no step ${step}. Its steps: ${steps() || 'none'}`)
      if (!job.from) return `${what} has no log: it ${job.state.live ? `is ${job.state.word}` : 'ended before a machine took it'}.`
      if (job.state.live) {
        if (!own) return `${what} still runs, and GitHub gives the whole log only once it has ended. With step, one that has ended can be read. Its steps: ${steps()}`
        if (own.state.live) return `The step "${own.name}" of ${what} has not ended yet. wait waits for the run.`
        const read = await reader.step(job, own)
        const at = from ? Math.min(from, read.length) - 1 : Math.max(0, read.length - lines)
        return cut(`The step ${own.number}, "${own.name}", of ${what}, which still runs. Lines ${at + 1} to ${Math.min(read.length, at + lines)} of the ${read.length} of this step:\n\n${numbered(read, at, at + lines)}`, 'Ask for fewer lines.')
      }
      const log = await reader.log(job, run)
      const { lines: all, parts } = log
      const part = own ? parts.find((one) => one.step.number === own.number) : mainPart(parts, brokeAt(job))
      if (own && (!part || part.from === null)) return `The step ${own.number}, "${own.name}", of ${what} wrote nothing: it was ${own.state.word}.`
      const { slug } = await reader.repo()
      const more = log.hole ? `\n\nThe log is too long to be read whole here: ${log.hole.total ? `${inBytes(log.hole.to - log.hole.from)} of its ${inBytes(log.hole.total)} are left out in the middle, where line ${log.hole.head.length + 1} says so, and the lines after that are numbered as if nothing was missing` : `it ends at line ${log.hole.head.length}, but for what the failed steps wrote`}. All of it is what \`gh api repos/${slug}/actions/jobs/${job.id}/logs\` writes, with --allow-escape-sequences from gh 2.97 on.` : ''
      if (words) {
        const [first, last] = own ? [part.from, part.to] : [0, all.length]
        const hits = find(all, finderOf(words)).filter((i) => i >= Math.max(first, (from ?? 1) - 1) && i < last)
        if (!hits.length) return `No line of ${own ? `the step "${own.name}" of ` : ''}the log of ${what} has "${words}".${more}`
        const { text, n } = around(all, hits, lines)
        return cut(`${plural(hits.length, 'line')} of the log of ${what} ${hits.length === 1 ? 'has' : 'have'} "${words}"${n < hits.length ? `, the first ${n} of them here. Read on with from ${hits[n] + 1}` : ''}:\n\n${text}${more}`, 'Ask for fewer lines.')
      }
      const begin = from ? from - 1 : Math.max(part?.from ?? 0, (part?.to ?? all.length) - lines)
      if (begin >= all.length) throw new Error(`The log of ${job.name} has ${plural(all.length, 'line')}`)
      const end = Math.min(all.length, begin + lines, from ? all.length : (part?.to ?? all.length))
      const inside = parts.filter((one) => one.from !== null && one.from < end && one.to > begin).map(({ step: one, from: a, to: b }) => `${one.number} "${one.name}" (lines ${a + 1} to ${b}, ${one.state.word})`)
      return cut(`Lines ${begin + 1} to ${end} of the ${all.length} of the log of ${what}. They are of ${inside.length > 1 ? 'the steps' : 'step'} ${listed(inside)}.\n\n${numbered(all, begin, end)}${more}`, 'Ask for fewer lines.')
    }),

    wait: on(async (reader, { run: id, branch }, { signal } = {}) => {
      if (!id && !branch) throw new Error('Say what to wait for: a run by its number, or a branch')
      const began = Date.now()
      // The branch may just have been pushed: then its newest commit has no runs yet, and those of the one before do not count.
      const head = id ? null : await reader.head(branch).catch(() => null)
      let sha = null
      for (;;) {
        const runs = id ? [await known(reader.run(id, { age: 0 }), `run ${id}`)] : (await reader.runs({ branch, age: 0 })).runs
        const past = Date.now() - began
        if (!id && !sha && head && !runs.some((run) => run.sha === head.sha) && past < FRESH && !signal?.aborted) {
          await pause(5000, signal)
          continue
        }
        if (!runs.length) return `Nothing ran on the branch ${branch}.`
        sha ??= runs[0].sha
        const own = id ? runs : runs.filter((run) => run.sha === sha)
        const going = own.filter(({ state }) => state.live)
        if (!going.length || going.every(waitsForYes) || past > NINE || signal?.aborted) return waited(reader, own, { late: going.length > 0, head: !id && head && head.sha !== sha ? head : null })
        await pause(past < 120_000 ? 10_000 : 20_000, signal)
      }
    }),

    workflows: on(async (reader) => {
      const [flows, repo] = [await reader.flows(), await reader.repo()]
      if (!flows.length) return `${repo.slug} has no workflows yet. One is a file in .github/workflows.`
      const rows = await Promise.all(flows.slice(0, FILES).map(async (flow) => {
        const [file, { runs }] = await Promise.all([flow.own ? reader.file(flow.path, repo.base).catch(() => null) : null, reader.runs({ flow: flow.id, age: 60_000 }).catch(() => ({ runs: [] }))])
        return flowRow(flow, file, runs)
      }))
      return cut([...rows, ...flows.slice(FILES).map((flow) => `- ${flow.name} (workflow ${flow.id}, ${flow.path})${flow.on ? '' : ', turned off'}`)].join('\n'), 'Read one with workflow.')
    }),

    workflow: on(async (reader, { workflow, ref }) => {
      const [flow, repo] = [await flowBy(reader, workflow), await reader.repo()]
      const at = ref ?? repo.base
      const [read, { runs }] = await Promise.all([flow.own ? reader.file(flow.path, at).catch((error) => ({ trouble: troubleIn(error) })) : { trouble: { message: 'GitHub writes this workflow itself: it has no file' } }, reader.runs({ flow: flow.id })])
      const flaky = await reader.flaky(runs.filter((run) => passed(run) && run.attempt > 1).slice(0, TRIED)).catch(() => [])
      const places = read.inputs?.some(({ type }) => type === 'environment') ? await reader.environments().catch(() => []) : []
      return flowText(flow, { ...(read.trouble ? { file: null, trouble: read.trouble } : { file: read }), ref: at, runs, flaky, places })
    }),

    selection: on(async (reader) => (await screen.where(reader.project)) ?? 'The person does not have the CI page of this project before them.'),

    show: on(async (reader, { run, job, line, branch, workflow }, call) => {
      const show = async (what) => ((await screen.show(call, reader.project, what)) ? 'The person has it before them.' : 'The person is elsewhere in the app, or writes in the page: a notice offers to show it to them.')
      if (job) {
        const own = await known(reader.job(job), `job ${job}`)
        return show({ run: own.run.id, attempt: own.run.attempt, job: own.job.id, ...(line && { line }) })
      }
      if (run) return show({ run: (await known(reader.run(run), `run ${run}`)).id })
      if (branch) return show({ branch })
      if (workflow) return show({ workflow: (await flowBy(reader, workflow)).id })
      throw new Error('Say what to show: a run, a job, a branch or a workflow')
    }),

    write_cause: on(async (reader, { job: id, cause, sure, goal = null, flaky = false }, call) => {
      const { job, run } = await known(reader.job(id), `job ${id}`)
      if (!job.state.bad) throw new Error(`${job.name} (job ${job.id}) ${job.state.live ? 'is' : 'has'} ${job.state.word}: there is no failure to explain`)
      const before = (await reader.causes())[job.id]
      await addCause(call.store, job.id, { run: run.id, name: job.name, cause: cause.trim(), sure, goal: goal?.trim() || null, flaky, by: call.by || 'An AI', at: Date.now() })
      return `It stands on "${job.name}" of ${nameOf(run)} in the CI page${before ? `, in place of what ${before.by} wrote` : ''}.${goal ? ' The person can start a run of forge from it there.' : ''}`
    }),
  }
}

// stepBy is a step of a job by its number or its name, or by a part of its name when only one has it.
function stepBy({ steps }, words) {
  const wanted = words.trim().toLowerCase()
  const part = steps.filter(({ name }) => name.toLowerCase().includes(wanted))
  return steps.find(({ number, name }) => String(number) === wanted || name.toLowerCase() === wanted) ?? (part.length === 1 ? part[0] : null)
}

// waited says how runs went that were waited for.
async function waited(reader, runs, { late, head }) {
  const bad = runs.filter(({ state }) => state.bad)
  const reasons = new Map(await Promise.all(bad.slice(0, DEEP).map(async (run) => [run, await reader.reason(run)])))
  const held = runs.filter(waitsForYes)
  const waits = (await Promise.all(held.map((run) => (run.held ? [] : reader.waits(run).catch(() => []))))).flat()
  return [
    head && `Nothing ran on the newest commit of ${head.name}, ${short(head.sha)} "${clip(head.title, 100)}", for a minute and a half. These are of the one before.`,
    late ? (held.length && held.length === runs.filter(({ state }) => state.live).length ? 'It waits for somebody, not for a machine.' : 'It still runs after nine minutes: call wait again.') : runs.length > 1 ? `All ${runs.length} have ended.` : 'It has ended.',
    runs.map((run) => rowOf(run, reasons.get(run))).join('\n'),
    waits.map(waitText).join('\n'),
    bad.length && `why says more: with run ${bad[0].id}.`,
  ].filter(Boolean).join('\n\n')
}

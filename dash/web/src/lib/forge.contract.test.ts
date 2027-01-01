// @vitest-environment node
// The contract: the forge-ui of this checkout, on its demo runs, answers in the shapes the panels read
// (lib/forge.ts), and so does forge itself of a project's pages (lib/project-screens.ts). A field forge
// renames or retypes fails here, not in a panel. Skipped without Python or outside a forge checkout.
import { type ChildProcess, execFileSync, spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { AgentList, Controls, ExecutionDetail, FinalReviewDetail, GroupDetail, RunDetail, RunLanding, RunList, type RunSummary, SkillNames, TaskChecks, TaskDetail, Transcript } from './forge'
import { DiffDetail } from './diff'
import { FilesAnswer, RunFindings } from './files'
import { checksGoal } from './fix-goal'
import { notesOf, pageName, screensOf, type Pictures, unseenIn } from './looks'
import { nextOf } from './next'
import { onlyOpened } from './opened-folders'
import { pagesOf, PlanScreens, ProjectScreens, Tried } from './project-screens'
import { Findings, Memories, ProjectDetail, ProjectList, Triage } from './projects'
import { RunChat } from './run-chat'
import { problemsOf, type Shape } from './shape'
import { VerificationLines, VerificationLog, type VerifyView } from './verification'

const ROOT = fileURLToPath(new URL('../../../..', import.meta.url))
const BOOTSTRAP = 'import sys; sys.path.insert(0, sys.argv.pop(1)); from forge_ui.__main__ import main; sys.exit(main(sys.argv[1:]))'
// forge-ui's rich plan and solo fixtures, and a plan with a task split twice, made with forge's own
// decomposition module, as forge-ui's decomposition tests make it. The solo run and the split plan
// worked in repositories that are here: the first has a memory, the second has none yet. A task of the rich plan has
// pictures of its pages, of every kind that forge takes, and so have a group of it, its newest final review and the solo
// run; another task's review saw none. The last one works in two repositories, web and api: its review saw the pages of both,
// and the checks of the api kept it out of their branches.
const FIXTURES = `
import json, shutil, sys, pathlib
root, base = sys.argv[1], pathlib.Path(sys.argv[2])
sys.path[:0] = [root + '/ui/tests', root + '/ui', root + '/scripts']
import run_fixture, forge_decompose
rich = run_fixture.make_plan(base)
(rich / 'tasks' / 'reader' / 'answers.jsonl').write_text('{"at": 5, "attempt": 1, "question": "Which one?", "answer": "The first"}\\n')
reader = rich / 'tasks' / 'reader'
def pictures(at, index, *inside):
    at.mkdir(parents=True, exist_ok=True)
    for name in inside:
        (at / name).mkdir(exist_ok=True)
        (at / name / '1-start.png').write_bytes(b'\\x89PNG\\r\\n\\x1a\\n')
    (at / 'index.json').write_text(json.dumps(index))
one = {'file': '1-start.png', 'commit': 'c1', 'route': '/', 'width': 1280, 'state': 'empty', 'title': 'The start page', 'notes': ['A file did not load.']}
came = {'status': 'ok', 'reason': None, 'commit': 'c1', 'images': [one]}
when = {'task': 'reader', 'attempt': '1', 'started': 3.5, 'ended': 4.5}
pictures(reader / 'screenshots', {**when, **came}, '')
pictures(reader / 'capture-request', {**when, **came, 'request': 'the start page'}, '')
named = {'file': '1-start.png', 'path': 'docs/start.png', 'source': 'repo', 'note': 'as drawn'}
seen = {**when, 'status': 'ok', 'after': came, 'before': {**came, 'images': [{**one, 'width': 'wide'}]}, 'references': [named],
        'missing_references': [{'path': 'docs/end.png', 'reason': 'no such file'}]}
pictures(reader / 'qa-screens', seen, 'after', 'before', 'reference')
(rich / 'groups.tsv').write_text('look\\tgroup\\topus\\treader,page\\tThe look\\tIt all fits\\n')
for folder in (rich / 'groups' / 'look', rich / run_fixture.REVIEW_NEW):
    pictures(folder / 'screens', seen, 'after', 'before', 'reference')
pictures(rich / 'tasks' / 'page' / 'qa-screens', {**when, 'status': 'unseen', 'reason': 'its pages need the project\\'s own server',
                                                  'offer': 'npm run dev', 'after': {}, 'before': {}, 'references': [], 'missing_references': []})
print(rich)
# The chats that started them: the rich plan an agent's session, which Claude Code keeps in a folder of its own here, the solo
# run a planning chat that is gone since, and the split plan nobody but its user.
talk, talks = 'd0849fa6-1eef-458f-825a-d81a38dd431f', base / 'claude' / 'projects' / '-work-shop'
talks.mkdir(parents=True)
shutil.copy(root + '/ui/tests/sessions/claude.jsonl', talks / (talk + '.jsonl'))
def started(run, kind, **more):
    (run / 'origin.json').write_text(json.dumps({'v': 1, 'kind': kind, 'at': 5, **more}))
started(rich, 'session', harness='claude', session=talk, home=str(base / 'claude'), dir=str(base), terminal='t1')
solo = run_fixture.make_solo(base)
started(solo, 'chat', chat=str(base / 'chats' / 'shop'), title='What to do about D', message=3)
pictures(solo / 'screens', {**seen, 'task': 'solo'}, 'after', 'before', 'reference')
(base / 'told' / '.forge').mkdir(parents=True)
(base / 'told' / '.forge' / 'memory.md').write_text('## Known traps\\n- Keep the lock\\n')
(base / 'repo').mkdir()
(solo / 'repo').write_text(str(base / 'told') + '\\n')
print(solo)
plan = base / 'split-plan'
(plan / 'tasks').mkdir(parents=True)
(plan / 'tasks.tsv').write_text('d\\t-\\thigh\\tsrc/,docs/\\tsol\\topus\\tThe whole of D\\nc\\td\\tlow\\tc.txt\\tsol\\topus\\tC\\n')
for task in 'dc':
    (plan / 'tasks' / task).mkdir()
    (plan / 'tasks' / task / 'prompt.md').write_text('Do %s.\\n' % task)
(plan / 'run_id').write_text('split-plan\\n')
(plan / 'repo').write_text(str(base / 'repo') + '\\n')
(plan / 'goal.txt').write_text('Build D and C\\n')
started(plan, 'hand')
def child(tid, files, deps=()):
    return {'id': tid, 'deps': list(deps), 'difficulty': 'low', 'files': files, 'title': 'Part ' + tid, 'prompt': 'Do part %s.' % tid}
first = dict(child('a', ['src/a/']), split={'reason': 'two steps', 'tasks': [child('one', ['src/a/one.py']), child('two', ['src/a/two.py'], deps=['one'])]})
forge_decompose.split(plan, 'd', {'reason': 'two halves', 'tasks': [first, child('b', ['docs/'])]}, by='planner')
forge_decompose.settle(plan, by='planner')
print(plan)
import several_fixture
shop = several_fixture.Shop()
(base / 'both').mkdir()
print(shop.build(base / 'both'))
shop.checked(web='PASS', api='FAIL')
shop.review()
shop.pictures()
shop.try_it(web='held', api='checks')
shop.checked(several_fixture.TRY + '/', web='PASS', api='FAIL')
`

function python(): string | null {
  for (const name of ['python3', 'python']) {
    try {
      const version = execFileSync(name, ['-c', 'import sys; print(sys.version_info >= (3, 9))'], { encoding: 'utf8' })
      if (version.trim() === 'True') return name
    } catch {
      // not this one
    }
  }
  return null
}

const PYTHON = existsSync(join(ROOT, 'ui', 'tools', 'demo_runs.py')) ? python() : null

// As the app starts it: it alone may read, by the token that both have.
const TOKEN = 'a-token-of-the-contract-test-0123456789'

let server: ChildProcess | undefined
let base = ''
let tmp = ''

beforeAll(async () => {
  if (!PYTHON) return
  tmp = mkdtempSync(join(tmpdir(), 'forge-dash-contract-'))
  const env = { ...process.env, XDG_CONFIG_HOME: join(tmp, 'config'), FORGE_RUN_REGISTRY: 'on' }
  const dirs = execFileSync(PYTHON, ['-I', join(ROOT, 'ui', 'tools', 'demo_runs.py'), join(tmp, 'runs'), '--runs', '4'], {
    encoding: 'utf8',
  })
    .split('\n')
    .filter(Boolean)
  // forge-ui's own test fixtures add what the demo runs lack: a solo run, and a plan with every file.
  const fixtures = execFileSync(
    PYTHON,
    ['-I', '-c', FIXTURES, ROOT, join(tmp, 'fixtures')],
    { encoding: 'utf8' },
  )
    .split('\n')
    .filter(Boolean)
  for (const dir of [...dirs, ...fixtures]) {
    execFileSync(PYTHON, ['-I', join(ROOT, 'scripts', 'forge_registry.py'), 'register', dir], { env })
  }
  // A folder that somebody opened as a project, in which no run was.
  mkdirSync(join(tmp, 'notes'))
  const folders = join(tmp, 'projects.json')
  writeFileSync(folders, JSON.stringify({ folders: [{ root: join(tmp, 'notes'), opened: 1_765_800_000 }] }))
  const registry = join(tmp, 'config', 'forge', 'runs')
  server = spawn(PYTHON, ['-I', '-c', BOOTSTRAP, join(ROOT, 'ui'), '--port', '0', '--registry-dir', registry, '--read-only', '--idle-exit', '120'], {
    env: { ...env, FORGE_UI_FOLDERS: folders, FORGE_UI_TOKEN: TOKEN },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  base = await new Promise<string>((resolve, reject) => {
    let out = ''
    const timer = setTimeout(() => reject(new Error(`forge-ui did not start: ${out}`)), 20_000)
    server!.stdout!.on('data', (chunk: Buffer) => {
      out += chunk.toString()
      const match = /forge-ui on (http:\/\/127\.0\.0\.1:\d+)\//.exec(out)
      if (match) {
        clearTimeout(timer)
        resolve(match[1])
      }
    })
    server!.on('exit', (code) => reject(new Error(`forge-ui exited (${code}): ${out}`)))
  })
}, 60_000)

afterAll(() => {
  server?.kill()
  if (tmp) rmSync(tmp, { recursive: true, force: true })
})

const ask = (path: string) => fetch(base + path, { headers: { 'X-Forge-UI-Token': TOKEN } })

async function get(path: string): Promise<unknown> {
  const response = await ask(path)
  expect(response.status, path).toBe(200)
  return response.json()
}

// fits checks an answer against its shape and says where it does not fit.
async function fits<T>(path: string, shape: Shape<T>): Promise<T> {
  const answer = await get(path)
  expect(problemsOf(shape, answer), `${path} as ${shape.name}`).toEqual([])
  return answer as T
}

const enc = encodeURIComponent

describe.skipIf(!PYTHON)("forge-ui's answers fit the app's shapes", () => {
  it('the run list, every run, task, check and step', async () => {
    const { runs } = await fits('/api/runs', RunList)
    expect(runs.length).toBeGreaterThan(3)
    const seen = { plans: 0, solos: 0, subPlans: 0, tasks: 0, executions: 0, now: 0, split: 0, finalReviews: 0, controls: 0, transcripts: 0, diffs: 0, pinned: 0, answers: 0, pictures: 0, noted: 0, unseen: 0 }
    // The Diff panel's answers: a task's diff, the diff a review read, a final review's combined diff.
    const diff = async (path: string) => {
      const answer = await fits(path, DiffDetail)
      if (answer.available) seen.diffs++
      seen.pinned += answer.findings.filter((f) => f.pin && f.pin.index !== null).length
    }
    // Each picture of a task, a group or a review is at the address that the app asks for it at.
    const pages = async (path: string, detail: Pictures, images = 0) => {
      const { screens, wanted } = screensOf(path, detail)
      if (images) expect(screens.length, path).toBeGreaterThan(0)
      if (notesOf(screens).length) seen.noted++
      for (const { address } of [...screens, ...wanted].flatMap((page) => page.looks)) {
        const picture = await ask(address)
        expect([picture.status, picture.headers.get('content-type')], address).toEqual([200, 'image/png'])
        seen.pictures++
      }
    }
    const keys = new Set(runs.map((run: RunSummary) => run.key))
    const queue = [...keys]
    while (queue.length) {
      const key = queue.shift()!
      const run = await fits(`/api/runs/${key}`, RunDetail)
      seen[run.kind === 'solo' ? 'solos' : 'plans']++
      if (run.parent) seen.subPlans++
      if (run.final_review) seen.finalReviews++
      // A plan's controls are forge control show's answer, through forge-ui.
      if (run.kind === 'plan' && !run.removed) {
        const controls = await fits(`/api/runs/${key}/controls`, Controls)
        expect(Object.keys(controls.tasks).sort()).toEqual(run.tasks.map((t) => t.id).sort())
        seen.controls++
      }
      // The Files panel's answers: who touched which file, and every review's findings.
      await fits(`/api/runs/${key}/files`, FilesAnswer)
      await fits(`/api/runs/${key}/findings`, RunFindings)
      for (const review of run.final_reviews) {
        const at = `/api/runs/${key}/final-reviews/${enc(review.name)}`
        await pages(at, await fits(at, FinalReviewDetail), review.screens?.images)
        await diff(`${at}/diff`)
      }
      for (const group of run.groups ?? []) {
        const at = `/api/runs/${key}/groups/${enc(group.id)}`
        await pages(at, await fits(at, GroupDetail), group.screens?.images)
      }
      seen.unseen += unseenIn({ ...run, final_reviews: [] }).length
      for (const task of run.tasks) {
        seen.tasks++
        if (task.now) seen.now++
        const detail = await fits(`/api/runs/${key}/tasks/${enc(task.id)}`, TaskDetail)
        seen.answers += detail.answers?.length ?? 0
        await pages(`/api/runs/${key}/tasks/${enc(task.id)}`, detail, task.screens?.images)
        await fits(`/api/runs/${key}/tasks/${enc(task.id)}/checks`, TaskChecks)
        await diff(`/api/runs/${key}/tasks/${enc(task.id)}/diff`)
        for (const execution of task.executions) {
          seen.executions++
          await fits(`/api/runs/${key}/executions/${enc(execution.id)}`, ExecutionDetail)
          if (execution.role === 'qa') await diff(`/api/runs/${key}/executions/${enc(execution.id)}/diff`)
          // What a dwarf or a reviewer said and did: the Session panel's view.
          if (execution.role === 'dwarf' || execution.role === 'qa') {
            const transcript = await fits(`/api/runs/${key}/executions/${enc(execution.id)}/transcript`, Transcript)
            if (transcript.events.length) seen.transcripts++
          }
        }
        // A split task's subtasks are a run of their own, never in the list.
        const sub = task.decomposition?.sub
        if (sub && !keys.has(sub.key)) {
          seen.split++
          keys.add(sub.key)
          queue.push(sub.key)
        }
      }
    }
    // The demo runs cover what the panels draw: both kinds, a working task, a split task, reviews.
    expect(seen.plans).toBeGreaterThan(0)
    expect(seen.solos).toBeGreaterThan(0)
    expect(seen.now).toBeGreaterThan(0)
    expect(seen.split).toBeGreaterThan(0)
    expect(seen.subPlans).toBeGreaterThan(0)
    expect(seen.finalReviews).toBeGreaterThan(0)
    expect(seen.controls).toBeGreaterThan(0)
    expect(seen.transcripts).toBeGreaterThan(0)
    expect(seen.diffs).toBeGreaterThan(0)
    expect(seen.pinned).toBeGreaterThan(0)
    expect(seen.answers).toBe(1)
    // Of its task: before it, at work, in review, merged, and the one its brief names; of a group, a final review and a run
    // of one task the three of a review.
    expect(seen.pictures).toBeGreaterThanOrEqual(5 + 3 * 3)
    expect(seen.noted).toBeGreaterThanOrEqual(4)
    expect(seen.unseen).toBe(1)
    expect(seen.executions).toBeGreaterThan(seen.tasks)
  }, 120_000)

  it('a run in several repositories, with what is of each', async () => {
    const { runs } = await fits('/api/runs', RunList)
    const listed = runs.find((run) => run.repos)!
    expect(listed).toMatchObject({ repos: [{ name: 'web', branch: 'main' }, { name: 'api', branch: 'main' }], not_taken: { repo: 'api', branches: { web: 'main', api: 'main' } } })
    const run = await fits(`/api/runs/${listed.key}`, RunDetail)
    expect(run.tasks.map(({ id, repo }) => [id, repo])).toEqual([['a', 'api'], ['b', 'web']])
    expect(run.repos!.map(({ verification }) => verification?.status)).toEqual(['PASS', 'FAIL'])
    const landing = await fits(`/api/runs/${run.key}/landing`, RunLanding)
    expect(landing.repos!.map(({ name, has, change }) => [name, has, change?.files])).toEqual([['web', false, 1], ['api', false, 1]])
    // What it says of them is what the page says: whose checks fail, and with whose branch.
    const [tried] = run.integration!.integrations
    expect(checksGoal(run)).toContain('What ran in api:\n\n```\ntest api\n```')
    expect(checksGoal(run, tried)).toContain('with "Both sides" in main of api')
    expect(nextOf(run, Date.now() / 1000, landing)).toMatchObject({ act: { do: 'fix' }, text: 'Both tasks are in, but the checks of api fail.' })
    // The output of each one's checks, alone and with the branch.
    const { default: view } = (await import('@forge-ui-static/verifyview.js')) as unknown as { default: VerifyView }
    for (const within of [{ repo: 'api' }, { try: tried.name, repo: 'api' }]) {
      expect((await fits(view.logPath(run.key, null, null, within), VerificationLog)).tail).toContain('api says FAIL')
      expect((await fits(view.linesPath(run.key, null, 1, within), VerificationLines)).lines).toEqual(['api says FAIL'])
    }
    for (const { id, repo } of run.timeline.verifications) expect((await fits(`/api/runs/${run.key}/executions/${enc(id)}`, ExecutionDetail)).repo).toBe(repo)
    const review = `/api/runs/${run.key}/final-reviews/${enc(run.final_reviews[0].name)}`
    expect(screensOf(review, await fits(review, FinalReviewDetail)).screens.map(pageName)).toEqual(['Start page of web', 'Start page of api'])
    // It is a run of each project.
    const { projects } = await fits('/api/projects', ProjectList)
    for (const { name, root } of run.repos!) {
      const project = projects.find((one) => one.root === root)!
      const detail = await fits(`/api/projects/${project.id}`, ProjectDetail)
      expect(detail.runs.map(({ key }) => key), name).toEqual([run.key])
    }
  }, 60_000)

  it('the chat that started each run, of every kind, and an agent’s for nobody but the app', async () => {
    const { runs } = await fits('/api/runs', RunList)
    const chats = await Promise.all(runs.map(async (run) => ({ run, chat: await fits(`/api/runs/${run.key}/chat`, RunChat) })))
    // The list says the same of each as its chat does.
    for (const { run, chat } of chats) expect(chat.kind, run.key).toBe(run.origin?.kind ?? 'unknown')
    const of = <K extends RunChat['kind']>(kind: K) => chats.map(({ chat }) => chat).find((chat): chat is Extract<RunChat, { kind: K }> => chat.kind === kind)
    expect(of('session')).toMatchObject({ found: 'noted', state: 'read', harness: 'claude', terminal: 't1', there: false })
    expect(of('session')!.messages.map((message) => message.role)).toEqual(expect.arrayContaining(['user', 'assistant']))
    expect(of('chat')).toMatchObject({ title: 'What to do about D', message: 3, there: false })
    expect([!!of('hand'), !!of('unknown')]).toEqual([true, true])
    const session = runs.find((run) => run.origin?.kind === 'session')!
    expect((await fetch(`${base}/api/runs/${session.key}/chat`)).status).toBe(403)
  })

  it("the agents and skills the controls' pickers offer", async () => {
    const { runs } = await fits('/api/runs', RunList)
    const plan = runs.find((run: RunSummary) => run.kind === 'plan')!
    await fits(`/api/agents?run=${plan.key}`, AgentList)
    await fits('/api/skills', SkillNames)
  }, 60_000)

  it("a project's findings, its memories and its triage", async () => {
    const { projects } = await fits('/api/projects', ProjectList)
    expect(projects.filter(onlyOpened).map(({ name, git, last, opened }) => ({ name, git, last, opened }))).toEqual([{ name: 'notes', git: false, last: null, opened: 1_765_800_000 }])
    const seen = { findings: 0, checkouts: 0 }
    for (const project of projects) {
      const at = `/api/projects/${project.id}`
      await fits(at, ProjectDetail)
      seen.findings += (await fits(`${at}/findings`, Findings)).rows.length
      seen.checkouts += (await fits(`${at}/memories`, Memories)).sources.length
      if (project.exists) await fits(`${at}/triage`, Triage)
    }
    expect(seen.findings).toBeGreaterThan(0)
    expect(seen.checkouts).toBe(5) // one with a memory, one without, the two that one run worked in, and the opened folder
  }, 60_000)
})

// How the pages of a plan are seen, as `forge run show` has it.
const OF_A_PLAN = `
import importlib.util, json, pathlib, sys
root, plan, repo = sys.argv[1:]
sys.path.insert(0, root + '/scripts')
spec = importlib.util.spec_from_file_location('screenshots', root + '/scripts/forge-screenshots.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
print(json.dumps(module.plan_screens(pathlib.Path(plan), pathlib.Path(repo))))
`

describe.skipIf(!PYTHON)("forge's word on a project's pages fits the app's shapes", () => {
  const sudo = process.getuid?.() === 0 // Chrome takes no root without this
  const env = { ...process.env, ...(sudo ? { FORGE_BROWSER_ARGS: '--no-sandbox' } : {}) }
  const run = (args: string[]) => {
    const { stdout, stderr } = spawnSync(PYTHON!, args, { encoding: 'utf8', env })
    if (!stdout) throw new Error(stderr)
    return JSON.parse(stdout) as unknown
  }

  it('how the reviews see them, of a plan too, and what a look now found', () => {
    const [repo, plan, out] = ['pages', 'pages-plan', 'pages-look'].map((name) => join(tmp, name))
    mkdirSync(join(plan, 'tasks', 'front'), { recursive: true })
    mkdirSync(repo)
    writeFileSync(join(repo, 'index.html'), '<!doctype html><title>Shop</title><h1>Shop</h1><button hidden>Buy</button>')
    writeFileSync(join(plan, 'tasks', 'front', 'prompt.md'), 'Make it brighter.\n')
    writeFileSync(join(plan, 'tasks.tsv'), 'front\t-\tlow\tindex.html\tsol\topus\tThe front page\n')
    const git = (...args: string[]) => execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args])
    git('init', '-q')
    git('add', 'index.html')
    git('commit', '-q', '-m', 'A page')
    const screens = (...args: string[]) => run([join(ROOT, 'scripts', 'forge-screens.py'), ...args, '--repo', repo, '--json'])
    const now = screens('show') as ProjectScreens
    expect(problemsOf(ProjectScreens, now)).toEqual([])
    const planned = run(['-c', OF_A_PLAN, ROOT, plan, repo]) as PlanScreens
    expect(problemsOf(PlanScreens, planned)).toEqual([])
    expect(planned.tasks).toEqual(['front'])
    if (!now.browser) return // nobody can look here
    const found = screens('try', '--out', out) as Tried
    expect(problemsOf(Tried, found)).toEqual([])
    expect(found).toMatchObject({ status: 'ok', reason: null })
    expect(pagesOf('p1', 'c1', found).map(({ name, wide }) => [name, wide])).toEqual([
      ['Start page', 1280],
      ['Start page', 390],
    ])
  }, 120_000)
})

// lay-out.mjs: puts the made-up shop (shop.mjs) on a disk: a git repository with the branches that forge's runs left in it,
// and what forge keeps of those runs. Nothing of it ever ran. One change, add-discount-codes, is not committed yet.
//
//   node dash/web/e2e/fixtures/openspec/lay-out.mjs <folder> <folder for the runs>      prints the runs' folders, one a line
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { goalOf } from '../../../../extensions/openspec/desk/goal.js'
import { changeOf } from '../../../../extensions/openspec/read/change.js'
import { BUILT, CHANGES, changeFiles, PAST, RUNS, shopFiles } from './shop.mjs'

const LATE = 'add-discount-codes' // the change that nobody committed yet
const two = (n) => String(n).padStart(2, '0')
const idOf = (at, i) => `${at.getFullYear()}${two(at.getMonth() + 1)}${two(at.getDate())}-${two(at.getHours())}${two(at.getMinutes())}${two(at.getSeconds())}-${(0x7c1e + i * 0x311).toString(16)}`

function write(dir, files) {
  for (const [path, text] of Object.entries(files)) {
    const at = join(dir, ...path.split('/'))
    mkdirSync(dirname(at), { recursive: true })
    writeFileSync(at, text)
  }
}

// gitIn runs git in a folder, with the time that a commit gets.
const gitIn = (dir, env) => (at, ...args) => {
  const stamp = new Date(at).toISOString()
  const got = spawnSync('git', ['-c', 'user.name=Ada', '-c', 'user.email=ada@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args], { cwd: dir, encoding: 'utf8', timeout: 60_000, env: { ...env, GIT_AUTHOR_DATE: stamp, GIT_COMMITTER_DATE: stamp } })
  if (got.status !== 0) throw new Error(`git ${args.join(' ')}: ${got.stderr || got.error}`)
  return got.stdout.trim()
}

// settle gives all that a run wrote the time of its last step: nothing of it is newer.
function settle(dir, at) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) settle(path, at)
    else if (statSync(path).mtimeMs > at) utimesSync(path, at / 1000, at / 1000)
  }
  utimesSync(dir, at / 1000, at / 1000)
}

const pastOf = (name) => Object.entries(PAST).find(([folder]) => folder.endsWith(name))?.[1]
const requestOf = (name) => goalOf(changeOf(name, new Map(Object.entries(changeFiles(CHANGES[name] ?? pastOf(name))))))

// layOut writes the shop into dir and its runs into runs, and says where they are: {root, runs: {change: folder}, ids}.
export function layOut(dir, runs, { env = process.env, now = Date.now() } = {}) {
  mkdirSync(dir, { recursive: true })
  const git = gitIn(dir, env)
  const commit = (at, message, files) => {
    write(dir, files)
    git(at, 'add', '-A')
    git(at, 'commit', '-q', '-m', message)
    return git(at, 'rev-parse', 'HEAD')
  }
  const HOUR = 3_600_000
  const files = Object.entries(shopFiles()).filter(([path]) => !path.includes(`/${LATE}/`))
  const isCart = (path) => path.includes('/keep-cart-on-failed-payment/') || path === 'tests/cart.test.ts'
  git(now, 'init', '-q', '-b', 'main')
  git(now, 'config', 'core.autocrlf', 'false')
  const first = commit(now - 30 * 24 * HOUR, 'The shop', Object.fromEntries(files.filter(([path]) => !isCart(path))))
  commit(now - 7 * HOUR, 'Plan: keep the cart when a payment fails', { ...Object.fromEntries(Object.entries(changeFiles(CHANGES['keep-cart-on-failed-payment'])).map(([path, text]) => [`openspec/changes/keep-cart-on-failed-payment/${path}`, text])) })
  const made = {}
  const ids = {}
  RUNS.forEach((run, i) => {
    const begun = now - run.hours * HOUR
    const ended = run.took ? begun + run.took * 60_000 : now - 20_000
    const id = idOf(new Date(begun), i)
    const base = git(now, 'rev-parse', 'HEAD')
    const work = run.change === 'keep-cart-on-failed-payment' ? Object.fromEntries(files.filter(([path]) => isCart(path))) : run.change === 'cancel-an-order' ? { 'src/orders.ts': '// What an order costs, its number, and how it is cancelled\nexport const orders = (what: string) => what.trim()\n' } : BUILT[run.change]
    git(now, 'checkout', '-q', '-b', `forge/${id}-integration`)
    const tip = commit(ended - 60_000, `forge: ${requestOf(run.change).split('\n')[0]}`, work)
    git(now, 'checkout', '-q', 'main')
    if (run.is === 'landed') {
      git(ended + 20 * 60_000, 'merge', '-q', '--no-ff', '-m', `forge: take in ${id}`, `forge/${id}-integration`)
      git(now, 'branch', '-q', '-D', `forge/${id}-integration`)
    }
    const goal = requestOf(run.change)
    const at = (path, text, time) => {
      write(join(runs, id), { [path]: text })
      utimesSync(join(runs, id, ...path.split('/')), time / 1000, time / 1000)
    }
    const start = { run_id: `${id}\n`, repo: `${dir.replaceAll(sep, '/')}\n`, 'repo.identity': JSON.stringify({ root: dir.replaceAll(sep, '/'), branch: 'main' }), 'goal.txt': `${goal.split('\n')[0]}\n`, 'request.md': `${goal}\n`, max_parallel: '3\n', qa_threshold: 'P2\n', 'run.start': '', 'integration.base': `${base}\n`, 'waves.tsv': run.tasks.map(([name], n) => `${n + 1}\t${name}\n`).join(''), 'tasks.tsv': `# id deps difficulty files dwarf qa title\n${run.tasks.map(([name, title, level, own], n) => [name, n ? run.tasks[n - 1][0] : '-', level, own.join(','), 'sonnet:high', 'opus:xhigh', title].join('\t') + '\n').join('')}` }
    for (const [path, text] of Object.entries(start)) at(path, text, begun)
    for (const [name, title, , , status] of run.tasks) {
      at(`tasks/${name}/prompt.md`, `${title}.\n`, begun)
      if (status !== 'PENDING') at(`tasks/${name}/status`, `${status === 'MERGED' ? 'PASS' : status}\n`, ended - 120_000)
      if (status === 'MERGED') at(`tasks/${name}/merged`, '', ended - 90_000)
    }
    at('accepted.integration', `${tip}\n`, ended - 60_000)
    if (run.is !== 'running') for (const [path, text] of [['verification.status', 'PASS\n'], ['final-review.verdict', 'PASS\n']]) at(path, text, ended)
    if (run.is === 'landed') at('integrated', `target=${tip}\nbranch=main\nat=${Math.round(ended / 1000) + 20 * 60}\n`, ended + 20 * 60_000)
    settle(join(runs, id), run.is === 'landed' ? ended + 20 * 60_000 : ended)
    made[run.change] = join(runs, id)
    ids[run.change] = id
  })
  write(dir, Object.fromEntries(Object.entries(shopFiles()).filter(([path]) => path.includes(`/${LATE}/`))))
  return { root: dir, first, runs: made, ids }
}

// build has the work of add-discount-codes on the branch that is checked out, as an agent in a terminal leaves it.
export const builtByHand = (dir) => write(dir, BUILT[LATE])

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [dir, runs] = process.argv.slice(2).map((path) => resolve(path))
  if (!runs) throw new Error('two folders: one for the shop, one for its runs')
  if (existsSync(dir)) throw new Error(`${dir} is there already`)
  console.log(Object.values(layOut(dir, runs).runs).join('\n'))
}

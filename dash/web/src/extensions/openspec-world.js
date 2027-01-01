// openspec-world.js: the made-up shop that uses OpenSpec on a disk of its own (e2e/fixtures/openspec), and the app around an
// extension that reads it: its files, its store, forge's runs, and the actions of the manifest, run for real. A stand-in
// answers for openspec itself.
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, vi } from 'vitest'
import { layOut } from '../../e2e/fixtures/openspec/lay-out.mjs'
import { openspec } from '../../e2e/fixtures/openspec/openspec.mjs'
import { RUNS } from '../../e2e/fixtures/openspec/shop.mjs'
import { fakeBridge } from './fake-bridge.js'

const here = import.meta.url // on its own, or the bundler of the tests writes another address in its place
export const manifest = JSON.parse(readFileSync(fileURLToPath(new URL('../../../extensions/openspec/forge-extension.json', here)), 'utf8'))
const env = { ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_'))), GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' }
const failure = (kind, message) => Object.assign(new Error(message), { kind })

// rowOf is a run as the app lists it.
function rowOf(run, { root, id, goal, now }) {
  const created = now / 1000 - run.hours * 3600
  const updated = run.took ? created + run.took * 60 : now / 1000 - 20
  const counts = {}
  for (const [, , , , status] of run.tasks) counts[status] = (counts[status] ?? 0) + 1
  const isOver = run.is !== 'running'
  return {
    key: `run-${run.change}`, kind: 'plan', run_id: id, repo_root: root, repo_branch: 'main', goal: goal.split('\n')[0], request: goal, created, updated,
    worked: isOver ? run.took * 60 : 0, task_count: run.tasks.length, counts, task_statuses: run.tasks.map(([name, , , , status]) => ({ id: name, status })),
    ...(isOver ? { verification_status: 'PASS', final_review: 'PASS' } : { at_work: { command: 'run', at: created } }),
    ...(run.is === 'landed' && { landed: { branch: 'main', at: updated + 1200 } }),
  }
}

// The shop is laid out once for all tests of a file, with git's many steps, and each test has a copy of it.
const newHome = () => realpathSync(mkdtempSync(join(tmpdir(), 'forge-openspec-')))
let first = null
function laidOut() {
  if (first) return first
  const home = newHome()
  const now = Date.now()
  first = { home, now, ...layOut(join(home, 'shop').split(sep).join('/'), join(home, 'runs'), { env, now }) }
  return first
}
const gone = (home) => rmSync(home, { recursive: true, force: true, maxRetries: 3 })
afterAll(() => first && gone(first.home))

// shopWorld is the shop, which answers as the app does. most is how many entries a listing of its files has.
export function shopWorld({ most = 2000 } = {}) {
  const laid = laidOut()
  const { now } = laid
  const home = newHome()
  const root = join(home, 'shop').split(sep).join('/')
  cpSync(join(laid.home, 'shop'), root, { recursive: true, preserveTimestamps: true })
  const goalOf = (change) => readFileSync(join(laid.runs[change], 'request.md'), 'utf8').trim()
  const world = {
    manifest,
    root,
    runs: RUNS.map((run) => rowOf(run, { root, id: laid.ids[run.change], goal: goalOf(run.change), now })).reverse(),
    asked: [], // [action, fields]
    read: [], // files that somebody read
    openspec, // null for a computer that has none
    answer: 'yes', // what the person says when the app asks
    most,
    project: { id: 'shop', name: 'Shop', root },
  }
  const at = (path) => join(root, ...path.split('/'))
  world.git = (...args) => spawnSync('git', ['-c', 'user.name=Ada', '-c', 'user.email=ada@example.invalid', ...args], { cwd: root, env, encoding: 'utf8' }).stdout.trim()
  world.text = (path) => (existsSync(at(path)) ? readFileSync(at(path), 'utf8') : null)
  world.put = (path, text) => {
    mkdirSync(dirname(at(path)), { recursive: true })
    writeFileSync(at(path), text)
  }
  world.move = (path, to) => {
    mkdirSync(dirname(at(to)), { recursive: true })
    renameSync(at(path), at(to))
  }
  world.remove = (path) => rmSync(at(path), { recursive: true, force: true })
  world.end = () => gone(home)

  const fake = fakeBridge()
  Object.assign(world, { emit: fake.emit, told: fake.told, opened: fake.opened })
  const walk = (folder, deep, under = '') => readdirSync(folder, { withFileTypes: true }).filter(({ name }) => !name.startsWith('.')).flatMap((one) => {
    const path = under + one.name
    const { size, mtimeMs } = statSync(join(folder, one.name))
    if (!one.isDirectory()) return [{ path, dir: false, size, modified: Math.round(mtimeMs) }]
    return [{ path, dir: true, modified: Math.round(mtimeMs) }, ...(deep ? walk(join(folder, one.name), deep, `${path}/`) : [])]
  })
  world.bridge = Object.assign(fake.bridge, {
    files: {
      list: async ({ folder, path = '', deep = false }) => {
        if (!existsSync(at(folder))) return { entries: [], missing: true }
        if (!existsSync(join(at(folder), path))) throw failure('unavailable', `there is no ${path} in the folder`)
        const all = walk(join(at(folder), path), deep, path && `${path}/`)
        return { entries: all.slice(0, world.most), truncated: all.length > world.most }
      },
      read: async ({ folder, path }) => {
        world.read.push(path)
        const text = world.text(`${folder}/${path}`)
        if (text === null) throw failure('unavailable', `there is no ${path} in the folder`)
        return { path, text, version: String(text.length) }
      },
      watch: async () => {},
    },
    act: async (name, fields = {}, { base64 = false } = {}) => {
      const action = manifest.actions[name]
      if (!action) throw failure('invalid', `no action ${name}`)
      world.asked.push([name, fields])
      for (const [field, { pattern }] of Object.entries(action.fields ?? {})) if (!new RegExp(pattern, 'u').test(fields[field] ?? '\n')) throw failure('invalid', `the field ${field} of ${name} does not fit ${pattern}: ${fields[field]}`)
      const [program, ...args] = action.run.map((word) => word.replace(/\{(\w+)\}/g, (_, field) => fields[field]))
      if (action.changes && world.answer !== 'yes') throw failure('cancelled', 'the person said no')
      if (program === 'openspec') {
        if (!world.openspec) throw failure('unavailable', 'openspec is not installed')
        return { truncated: false, ...world.openspec(args, root) }
      }
      const input = action.stdin ? fields[action.stdin] : ''
      if (input.length > 64 << 10) throw failure('too_large', 'more than is piped in')
      const { stdout, stderr, status } = spawnSync(program, args, { cwd: root, env, input, maxBuffer: 1 << 28 })
      return { ...(base64 ? { stdout: '', data: stdout.toString('base64') } : { stdout: stdout.toString() }), stderr: stderr.toString(), code: status, truncated: false }
    },
    runs: {
      list: async () => ({ runs: world.runs.map(({ request: _request, ...row }) => row) }),
      get: async ({ run: key }) => {
        world.asked.push(['run', key])
        const run = world.runs.find((one) => one.key === key)
        if (!run) throw failure('unavailable', 'there is no such run')
        return { run }
      },
      follow: async () => {},
    },
    project: { get: async () => world.project },
    // What a page asks of the app is noted, and nothing comes of it.
    ui: Object.fromEntries(['toast', 'open', 'openUrl', 'copy', 'startRun', 'notify'].map((name) => [name, vi.fn(async () => ({}))])),
    bus: { send: vi.fn(async () => {}) },
    pieces: { changed: vi.fn(async () => {}), pick: vi.fn(async () => {}) },
  })
  return world
}

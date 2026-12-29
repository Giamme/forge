// GitHub for the tests of the extensions that show it: the invented repository of e2e/fakegh behind the bridge, which
// runs an action as the app does, from the manifest, with each of its fields checked.
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, vi } from 'vitest'
import { shop } from '../../e2e/fakegh/shop.mjs'
import { World } from '../../e2e/fakegh/world.mjs'
import { fakeBridge } from './fake-bridge.js'

const here = import.meta.url
const at = (path) => fileURLToPath(new URL(path, here))
const all = (folder, coding) => Object.fromEntries(readdirSync(at(`../../e2e/fakegh/${folder}/`)).map((name) => [name.replace(/\.\w+$/, ''), readFileSync(at(`../../e2e/fakegh/${folder}/${name}`), coding)]))
const parts = { diffs: all('diffs', 'utf8'), pictures: all('pictures', 'base64'), flows: all('flows', 'utf8') }

export const NOW = Date.parse('2026-12-22T12:00:00Z')
export const ownFile = (id, name) => readFileSync(at(`../../../internal/extensions/builtin/${id}/${name}`), 'utf8')
export const manifestOf = (id) => JSON.parse(ownFile(id, 'forge-extension.json'))

// lineOf is the command of an action with its fields filled in: {line, args, stdin}. What the app would refuse fails.
export function lineOf(manifest, action, fields = {}) {
  const one = manifest.actions[action]
  if (!one) throw new Error(`the manifest has no action ${action}`)
  expect(Object.keys(fields).sort(), `the fields of ${action}`).toEqual(Object.keys(one.fields ?? {}).sort())
  for (const [name, { pattern }] of Object.entries(one.fields ?? {})) {
    expect(fields[name], `${name} of ${action}`).toBeTypeOf('string')
    expect(fields[name], `${name} of ${action}`).toMatch(new RegExp(pattern))
  }
  const args = one.run.map((arg) => {
    const whole = /^\{(\w+)\}$/.exec(arg)
    if (whole) expect(fields[whole[1]], `${whole[1]} of ${action} is a whole argument`).not.toMatch(/^-/)
    return arg.replace(/\{(\w+)\}/g, (all_, name) => fields[name] ?? all_)
  })
  return { line: args.join(' '), args, stdin: one.stdin ? fields[one.stdin] : '', changes: !!one.changes }
}

// printed is what gh prints for a read, with a terminal's codes in it where GitHub sent them: runRead in
// internal/extensions/act.go.
function printed(world, [program, ...rest], stdin) {
  const plain = () => world.run(program, rest, stdin)
  if (program !== 'gh' || rest[0] !== 'api' || rest.some((arg) => /^(graphql|--jq)$/.test(arg))) return plain()
  const told = world.run(program, ['api', '--allow-escape-sequences', ...rest.slice(1)], stdin)
  return told.stderr.includes('unknown flag: --allow-escape-sequences') ? plain() : told
}

const MOST = 4 << 20 // bytes of what a program writes that the app takes: past that it stops the program

// taken is what a program wrote, as the app gives it to a page.
function taken(result) {
  if (result.stdout.length * 3 <= MOST) return { ...result, truncated: false }
  const bytes = new TextEncoder().encode(result.stdout)
  return bytes.length <= MOST ? { ...result, truncated: false } : { ...result, code: -1, stdout: new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes.slice(0, MOST)), truncated: true }
}

// shopBridge is the bridge of an extension whose project is on that GitHub. ran holds each command that was run and
// asked those that change something; refuse makes the person say no to them.
export function shopBridge(id, { project = { id: 'p1', name: 'shop', root: '/work/shop' }, runs = [], mode = '' } = {}) {
  const manifest = manifestOf(id)
  const world = new World(shop(NOW, parts), { now: () => NOW })
  world.data.mode = mode
  const { bridge, ...files } = fakeBridge()
  const fake = { manifest, world, ran: [], asked: [], refuse: false, project, runs, ...files }
  const act = vi.fn(async (action, fields) => {
    const { line, args, stdin, changes } = lineOf(manifest, action, fields)
    if (changes && fake.refuse) throw Object.assign(new Error('the user said no'), { kind: 'cancelled' })
    if (!fake.project || fake.project.missing) throw Object.assign(new Error('this action runs in the picked project, and none is picked'), { kind: 'unavailable' })
    fake.ran.push(line)
    if (changes) fake.asked.push(stdin ? `${line} <<< ${stdin}` : line)
    return taken(changes ? world.run(args[0], args.slice(1), stdin) : printed(world, args, stdin))
  })
  bridge.project = { get: async () => fake.project }
  fake.bridge = {
    ...bridge,
    act,
    runs: { list: async () => ({ runs: fake.runs }), follow: async () => ({}) },
    bus: { send: vi.fn(async () => {}) },
    ui: Object.fromEntries(['toast', 'open', 'openUrl', 'copy', 'startRun', 'confirm', 'prompt', 'save'].map((name) => [name, vi.fn(async () => (name === 'confirm' ? { confirmed: true } : {}))])),
    pieces: { changed: vi.fn(async () => {}) },
  }
  return fake
}

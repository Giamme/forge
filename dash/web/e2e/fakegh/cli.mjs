// cli.mjs FOLDER ARGUMENTS…: the stand-in gh on a command line. The world is kept in FOLDER/gh-world.json, each
// command that changes it is a line of FOLDER/gh-calls.log, and FOLDER/gh-mode has it fail as gh does when it is
// signed out, offline and so on (the names are MODES in world.mjs); a number in it has each answer take so many ms.
// A repository in FOLDER/gh-origin.git is what git
// pushes to: its branches are on this GitHub too.
import { spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { shop } from './shop.mjs'
import { World } from './world.mjs'

const [folder, ...args] = process.argv.slice(2)
const kept = join(folder, 'gh-world.json')

const all = (folder, coding) => {
  const at = join(dirname(fileURLToPath(import.meta.url)), folder)
  return Object.fromEntries(readdirSync(at).map((name) => [name.replace(/\.\w+$/, ''), readFileSync(join(at, name), coding)]))
}
const fresh = () => shop(Date.now(), { diffs: all('diffs', 'utf8'), pictures: all('pictures', 'base64'), flows: all('flows', 'utf8') })
const write = (data) => {
  writeFileSync(`${kept}.${process.pid}`, JSON.stringify(data)) // several run at once: none reads half a file
  renameSync(`${kept}.${process.pid}`, kept)
}

if (!existsSync(kept)) write(fresh())
const world = new World(JSON.parse(readFileSync(kept, 'utf8')))
const mode = join(folder, 'gh-mode')
world.data.mode = existsSync(mode) ? readFileSync(mode, 'utf8').trim() : ''
const slow = Number(world.data.mode)
if (slow) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, slow)

const origin = (...words) => spawnSync('git', ['--git-dir', join(folder, 'gh-origin.git'), ...words], { encoding: 'utf8' }).stdout
if (existsSync(join(folder, 'gh-origin.git'))) {
  const { base } = world.data.repo
  for (const line of origin('for-each-ref', '--format=%(refname:short)%09%(objectname)%09%(committerdate:iso-strict)%09%(contents:subject)', 'refs/heads').split('\n')) {
    const [name, sha, at, title] = line.split('\t')
    if (!title || name === base || world.data.branches.some((one) => one.sha === sha)) continue
    world.data.branches = [...world.data.branches.filter((one) => one.name !== name), { name, sha, at, title, by: world.data.me, diff: origin('diff', `${base}...${name}`) }]
  }
}

const reads = args.some((arg) => arg === '-' || arg === 'body=@-') || (args.slice(0, 2).join(' ') === 'workflow run' && args.includes('--json'))
const stdin = reads ? readFileSync(0, 'utf8') : ''
const { code, stdout, stderr } = world.run('gh', args, stdin)
if (world.changed) {
  write(world.data)
  appendFileSync(join(folder, 'gh-calls.log'), `${args.join(' ')}${stdin ? ` <<< ${stdin.replaceAll('\n', '\\n')}` : ''}\n`)
}
process.stdout.write(stdout)
process.stderr.write(stderr)
process.exitCode = code

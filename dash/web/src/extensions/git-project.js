// A project's repository on the disk, for the tests of what forge's extensions read with git: their own actions, as the
// manifest writes them, on commits that a test makes.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = import.meta.url // on its own, or the bundler of the tests writes another address in its place
const HOMES = ['../../../internal/extensions/builtin/', '../../../extensions/'].map((at) => fileURLToPath(new URL(at, here))) // in the program, and beside it
const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')))
const SETTINGS = ['user.name=Ada', 'user.email=ada@example.invalid', 'core.autocrlf=false', 'commit.gpgsign=false', 'init.defaultBranch=main'].flatMap((one) => ['-c', one])

export function gitProject() {
  const root = mkdtempSync(join(tmpdir(), 'forge-git-project-'))
  const git = (...args) => execFileSync('git', [...SETTINGS, ...args], { cwd: root, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  git('init', '-q')
  const said = new Map() // what the actions answered since the last commit: a program takes its time to start
  return {
    root,
    git,
    // commit writes files, takes away those that are null, and answers the commit's address.
    commit(files) {
      for (const [path, text] of Object.entries(files)) {
        const at = join(root, path)
        if (text === null) rmSync(at)
        else {
          mkdirSync(dirname(at), { recursive: true })
          writeFileSync(at, text)
        }
      }
      said.clear()
      git('add', '-A')
      git('commit', '-q', '-m', 'a change')
      return git('rev-parse', 'HEAD')
    },
    // actOf runs the actions of an extension as the app's broker does: each field in its place or piped in, and what git
    // says as it is, or in base64 for who asks for that. extension is one of forge's by its id, or a manifest.
    actOf(extension) {
      const { actions } = typeof extension === 'string' ? JSON.parse(readFileSync(HOMES.map((home) => join(home, extension, 'forge-extension.json')).find(existsSync), 'utf8')) : extension
      return async (name, fields = {}, { base64 = false } = {}) => {
        const { run, fields: declared, stdin } = actions[name]
        for (const [field, value] of Object.entries(fields)) if (!new RegExp(declared[field].pattern ?? '', 'u').test(value)) throw Object.assign(new Error(`${field}: ${value}`), { kind: 'invalid' })
        const line = run.map((word) => word.replace(/\{(\w+)\}/g, (_, field) => fields[field]))
        const input = stdin && fields[stdin]
        const key = [...line, input].join('\0')
        if (!said.has(key)) said.set(key, spawnSync(line[0], line.slice(1), { cwd: root, env, input }))
        const { stdout, stderr, status } = said.get(key)
        return { ...(base64 ? { stdout: '', data: stdout.toString('base64') } : { stdout: stdout.toString() }), stderr: stderr.toString(), code: status, truncated: false }
      }
    },
    remove: () => rmSync(root, { recursive: true, force: true, maxRetries: 3 }),
  }
}

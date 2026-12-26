import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

// The git actions an extension's manifest declares, run for real in a folder, as the app's broker runs them: each
// field checked, the words filled in, and a program that says more than most bytes stopped there.
export function gitBridge(folder, { actions }, { most = 4 << 20 } = {}) {
  const asked = []
  const failure = (kind, message) => Object.assign(new Error(message), { kind })
  return {
    asked,
    act: async (name, fields = {}) => {
      const action = actions[name]
      if (!action) throw failure('invalid', `no action ${name}`)
      asked.push(name)
      for (const [field, { pattern = '^[A-Za-z0-9._/@:+=,-]{1,256}$' }] of Object.entries(action.fields ?? {})) {
        if (!new RegExp(pattern).test(fields[field] ?? '\n')) throw failure('invalid', `the field ${field} of ${name} does not fit ${pattern}: ${fields[field]}`)
      }
      for (const field of Object.keys(fields)) if (!action.fields?.[field]) throw failure('invalid', `${name} has no field ${field}`)
      if (action.stdin && fields[action.stdin].length > 64 << 10) throw failure('too_large', 'more than is piped in')
      const [program, ...args] = action.run.map((word) => word.replace(/\{([a-z]\w*)\}/g, (_, field) => fields[field]))
      const { stdout, stderr, status } = spawnSync(program, args, { cwd: folder, input: action.stdin ? fields[action.stdin] : '', maxBuffer: 1 << 28 })
      return { stdout: stdout.subarray(0, most).toString('utf8'), stderr: stderr.toString('utf8'), code: status, truncated: stdout.length > most }
    },
  }
}

// A git repository in a folder of its own: write puts files (null takes one away), commit answers the commit's id.
export function tinyRepo(...how) {
  const folder = mkdtempSync(join(tmpdir(), 'forge-architecture-'))
  const git = (...args) =>
    execFileSync('git', ['-c', 'user.name=Tester', '-c', 'user.email=tester@example.test', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args], {
      cwd: folder,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null', GIT_AUTHOR_DATE: `${1_790_000_000 + clock * 60} +0000`, GIT_COMMITTER_DATE: `${1_790_000_000 + clock++ * 60} +0000` },
    })
      .toString()
      .trim()
  let clock = 0
  git('init', '-q', '-b', 'main', ...how)
  const write = (files) => {
    for (const [path, text] of Object.entries(files)) {
      if (text === null) rmSync(join(folder, path))
      else {
        mkdirSync(dirname(join(folder, path)), { recursive: true })
        writeFileSync(join(folder, path), text)
      }
    }
  }
  // commits makes many at once, on top of what is there, each of them with no more than it puts: [[files, about]].
  // Two programs for each, as commit starts them, take seconds on a computer that has much to do.
  const commits = (all) => {
    const data = (text) => `data ${Buffer.byteLength(text)}\n${text}\n`
    const from = git('for-each-ref', 'refs/heads/main') && 'from refs/heads/main^0\n'
    const words = all.map(([files, about], i) => {
      const put = Object.entries(files).map(([path, text]) => `M 100644 inline ${path}\n${data(text)}`)
      return `commit refs/heads/main\ncommitter Tester <tester@example.test> ${1_790_000_000 + clock++ * 60} +0000\n${data(about)}${i ? '' : from}${put.join('')}\n`
    })
    execFileSync('git', ['fast-import', '--quiet', '--force'], { cwd: folder, input: words.join(''), stdio: ['pipe', 'pipe', 'pipe'] })
    git('reset', '-q', '--hard', 'main')
  }
  return {
    folder,
    git,
    write,
    commits,
    commit: (files, about = 'A change') => {
      write(files)
      git('add', '-A')
      git('commit', '-q', '-m', about)
      return git('rev-parse', 'HEAD')
    },
    end: () => rmSync(folder, { recursive: true, force: true }),
  }
}

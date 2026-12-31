// bench.mjs: how well an AI designs with the tools of Design: thirteen tasks, each on a board of its own in an app of its own, scored
// by code alone. It is for whoever changes the tools or the skills, to hold before against after. Nothing runs it by itself, and CI
// never does: the AI is yours, and each task is a session that you pay for. So without --yes it only says what it would do.
//
//   node scripts/design-bench/bench.mjs                                    what there is, and what a run of it starts
//   node scripts/design-bench/bench.mjs --yes --client 'claude -p --mcp-config {mcp} --allowedTools "mcp__design" --append-system-prompt-file {agent}'
//
// --client is any command that is a client of MCP. It is run by the shell in the project's folder, with the prompt on its standard
// input, and in its text {mcp} is a file that says where the tools are (as Claude Code and others read it), {prompt} a file with the
// prompt, {agent} the Designer's own instructions and {skills} the folder of its skills. --only phone,flow does these tasks alone,
// --keep DIR leaves each project there with what was said and called, --minutes N (15) is how long one may take, --bin FILE is the
// app's program. The app has to be built (npm run build, then go build -o bin/forge-dash .).
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { added } from './measure.mjs'
import { scoreOf, TASKS } from './tasks.mjs'

const DASH = resolve(import.meta.dirname, '../../..')
const DESIGN = join(DASH, 'internal/extensions/builtin/design')
const TEXT = /\.(html|css|json|md|tsx?|svg)$/

const { values: said } = parseArgs({
  options: { yes: { type: 'boolean' }, client: { type: 'string' }, only: { type: 'string' }, keep: { type: 'string' }, minutes: { type: 'string', default: '15' }, bin: { type: 'string', default: join(DASH, 'bin/forge-dash') } },
})
const only = said.only?.split(',').map((id) => id.trim())
const lost = only?.find((id) => !TASKS.some((task) => task.id === id))
if (lost) fail(`There is no task ${lost}: ${TASKS.map(({ id }) => id).join(', ')}`)
const tasks = TASKS.filter(({ id }) => !only || only.includes(id))

function fail(why) {
  console.error(why)
  process.exit(2)
}

if (!said.yes) {
  console.log(`${tasks.length} tasks, each a session of the AI that you name with --client:\n`)
  for (const { id, title, prompt } of tasks) console.log(`  ${id.padEnd(13)} ${title}\n${' '.repeat(16)}${prompt}`)
  console.log(`\nNothing was started. ${tasks.length} sessions use up your quota with that AI: say --yes with --client to begin.`)
  process.exit(0)
}
if (!said.client) fail('Say in --client which command to run: the head of this file has an example.')
if (!existsSync(said.bin)) fail(`${said.bin} is not there: build the app first.`)

// filesIn reads the texts of a project, and names its other files.
function filesIn(root) {
  const files = {}
  const walk = (folder) => {
    for (const name of readdirSync(folder)) {
      if (name === '.git' || name === 'node_modules') continue
      const at = join(folder, name)
      if (statSync(at).isDirectory()) walk(at)
      else files[relative(root, at).replaceAll('\\', '/')] = TEXT.test(name) ? readFileSync(at, 'utf8') : `${statSync(at).size} bytes`
    }
  }
  walk(root)
  return files
}

// opened starts an app of its own in a home of its own, with Design allowed on it, and answers what to ask of it. Its tools draw in a
// page, so a browser that nobody sees has that open.
async function opened(box, project) {
  const dirs = Object.fromEntries(['home', 'config', 'state', 'data', 'cache'].map((name) => [name, join(box, name)]))
  for (const dir of Object.values(dirs)) mkdirSync(dir, { recursive: true })
  const env = { ...process.env, HOME: dirs.home, XDG_CONFIG_HOME: dirs.config, XDG_STATE_HOME: dirs.state, XDG_DATA_HOME: dirs.data, XDG_CACHE_HOME: dirs.cache, FORGE_DASH_FORGE: resolve(DASH, '..'), FORGE_DASH_PORT: '0' }
  for (const name of ['FORGE_DASH_TOKEN', 'FORGE_UI_TOKEN', 'FORGE_DASH_BROWSER', 'FORGE_DASH_READONLY', 'FORGE_DASH_BIN']) delete env[name]
  const settings = join(dirs.config, 'forge/dash')
  mkdirSync(settings, { recursive: true })
  writeFileSync(join(settings, 'prefs.json'), JSON.stringify({ 'harnesses.checks': 'off', 'setup.done': true }))
  const run = (...args) => spawnSync(said.bin, args, { cwd: project, env, encoding: 'utf8', timeout: 180_000 })
  const { stdout, stderr } = run('open', '--no-browser', project)
  const link = /http:\/\/127\.0\.0\.1:\d+\/\?token=\S+/.exec(stdout)?.[0]
  if (!link) throw new Error(`The app did not start: ${stdout}${stderr}`)
  const { origin, searchParams } = new URL(link)
  const headers = { 'X-Forge-Dash-Token': searchParams.get('token'), 'Content-Type': 'application/json' }
  const { chromium } = await import('playwright-core')
  const browser = await chromium.launch({ channel: 'chrome' })
  const close = async () => {
    await browser.close().catch(() => {})
    run('stop', '--force')
  }
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    await page.goto(link)
    const { extensions } = await (await fetch(`${origin}/app/extensions`, { headers })).json()
    const { key, digest } = extensions.find(({ id }) => id === 'design')
    await fetch(`${origin}/app/extensions/allow`, { method: 'POST', headers, body: JSON.stringify({ key, digest }) })
    await page.evaluate("location.hash = '#/extensions/design/design'")
    // tool calls one of them for the scores: what that says is not the AI's.
    const tool = (name, fields) => run('ext', 'call', `design__${name}`, '--fields', JSON.stringify(fields))
    for (let i = 0; i < 40 && tool('read', { of: 'boards' }).status !== 0; i++) await new Promise((done) => setTimeout(done, 500))
    const ready = tool('read', { of: 'boards' })
    if (ready.status !== 0) throw new Error(`The tools do not answer: ${ready.stderr}`)
    return { env, close, tool: (name, fields) => tool(name, fields).stdout ?? '' }
  } catch (error) {
    await close()
    throw error
  }
}

// asked runs the client on a prompt, and answers what it said.
const asked = (command, { cwd, prompt }) =>
  new Promise((done) => {
    const client = spawn(command, { cwd, shell: true, stdio: ['pipe', 'pipe', 'pipe'], detached: process.platform !== 'win32' })
    let [text, wrong] = ['', '']
    client.stdout.on('data', (part) => (text += part))
    client.stderr.on('data', (part) => (wrong += part))
    const late = setTimeout(() => {
      wrong += '\nIt took too long.'
      try {
        process.kill(process.platform === 'win32' ? client.pid : -client.pid)
      } catch {
        // it ended just now
      }
    }, Number(said.minutes) * 60_000)
    client.on('close', (code) => (clearTimeout(late), done({ text, wrong, code })))
    client.stdin.on('error', () => {}) // one that takes the prompt from a file closes this
    client.stdin.end(prompt)
  })

const quoted = (path) => `'${path.replaceAll("'", "'\\''")}'`

async function one(task) {
  const box = said.keep ? join(resolve(said.keep), task.id) : mkdtempSync(join(tmpdir(), 'design-bench-'))
  if (said.keep) rmSync(box, { recursive: true, force: true })
  const project = join(box, 'harbour')
  const before = task.files()
  for (const [path, text] of Object.entries(before)) {
    mkdirSync(dirname(join(project, path)), { recursive: true })
    writeFileSync(join(project, path), text)
  }
  const git = (...args) => spawnSync('git', ['-c', 'user.name=Bench', '-c', 'user.email=bench@example.invalid', ...args], { cwd: project })
  for (const args of [['init', '-q', '-b', 'main'], ['add', '.'], ['commit', '-qm', 'start']]) git(...args)
  const app = await opened(join(box, 'app'), project)
  try {
    const board = 'shop'
    const checkBefore = task.isFresh ? '' : app.tool('check', { board })
    const [log, mcp, words] = ['calls.jsonl', 'mcp.json', 'prompt.txt'].map((name) => join(box, name))
    writeFileSync(log, '')
    writeFileSync(words, task.prompt)
    const env = Object.fromEntries(Object.entries(app.env).filter(([name]) => /^(HOME|PATH|XDG_\w+|FORGE_\w+)$/.test(name)))
    writeFileSync(mcp, JSON.stringify({ mcpServers: { design: { command: process.execPath, args: [join(import.meta.dirname, 'listen.mjs'), log, said.bin, 'mcp'], env } } }, null, 2))
    const command = said.client.replace(/\{(mcp|prompt|agent|skills)\}/g, (_, what) => quoted({ mcp, prompt: words, agent: join(DESIGN, 'agents/designer.md'), skills: join(DESIGN, 'skills') }[what]))
    const began = Date.now()
    const { text, wrong, code } = await asked(command, { cwd: project, prompt: task.prompt })
    const minutes = (Date.now() - began) / 60_000
    const calls = readFileSync(log, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line))
    const after = filesIn(project)
    const boards = ['shop', 'design/system'].filter((name) => after[`design/${name === 'shop' ? 'boards/shop' : 'system'}/board.json`])
    const steps = boards.reduce((sum, name) => sum + (app.tool('history', { board: name }).match(/^- /gm) ?? []).length, 0)
    const [made] = task.compares ? added(before, after) : []
    const seen = made ? app.tool('compare', { board, frame: made.id, ...task.compares }) : ''
    const differs = /look the same/.test(seen) ? 0 : /under 0\.1 %/.test(seen) ? 0.001 : /([\d.]+) % of it is another/.test(seen) ? Number(/([\d.]+) % of it/.exec(seen)[1]) / 100 : null
    const check = boards.includes('shop') ? app.tool('check', { board }) : ''
    const result = scoreOf(task, { before, after, said: text, calls, steps, checkBefore, check, differs })
    const sum = (what) => calls.reduce((all, call) => all + call[what], 0)
    const row = { id: task.id, score: result.score, calls: calls.length, failed: calls.filter(({ failed }) => failed).length, steps, went: sum('went'), came: sum('came'), pictures: sum('pictures'), minutes, points: result.points, code, wrong: wrong.trim().slice(-400) }
    if (said.keep) writeFileSync(join(box, 'result.json'), JSON.stringify({ ...row, said: text, check }, null, 2))
    return row
  } finally {
    await app.close()
    if (!said.keep) rmSync(box, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
}

const COLUMNS = [['task', 13], ['score', 6], ['calls', 6], ['failed', 7], ['steps', 6], ['sent', 8], ['answered', 9], ['pictures', 9], ['minutes', 8]]
const line = (cells) => cells.map((cell, i) => (i ? String(cell).padStart(COLUMNS[i][1]) : String(cell).padEnd(COLUMNS[i][1]))).join(' ')
console.log(line(COLUMNS.map(([name]) => name)))
const rows = []
for (const task of tasks) {
  let row
  try {
    row = await one(task)
  } catch (error) {
    console.log(`${task.id.padEnd(13)} did not run: ${error.message}`)
    continue
  }
  rows.push(row)
  console.log(line([row.id, row.score, row.calls, row.failed, row.steps, row.went, row.came, row.pictures, row.minutes.toFixed(1)]))
  for (const { what, got, of } of row.points.filter((point) => point.got < 1)) console.log(`${' '.repeat(16)}${got.toFixed(2)} of 1, × ${of}: ${what}`)
  if (row.code) console.log(`${' '.repeat(16)}the client ended with ${row.code}: ${row.wrong}`)
}
if (rows.length > 1) {
  const mean = (what) => rows.reduce((sum, row) => sum + row[what], 0) / rows.length
  console.log(line(['mean', ...['score', 'calls', 'failed', 'steps', 'went', 'came', 'pictures'].map((what) => Math.round(mean(what))), mean('minutes').toFixed(1)]))
}
process.exitCode = rows.length === tasks.length ? 0 : 1

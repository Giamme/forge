// openspec.mjs: a stand-in for OpenSpec's command, for the tests: it checks a change, says how a file of one is written, and
// archives one, as 2.5.0 answers with --json. It reads with the extension's own modules, which say the same as the real one, and reaches no network. As a
// program it notes each of its calls in openspec-calls.log beside the one that started it:
//
//   node openspec.mjs <folder for the log> validate <change> --type change --json
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { today } from '../../../../extensions/openspec/desk/words.js'
import { changeOf } from '../../../../extensions/openspec/read/change.js'
import { ofChange } from '../../../../extensions/openspec/read/check.js'
import { specOf } from '../../../../extensions/openspec/read/spec.js'
import { settingsOf } from '../../../../extensions/openspec/read/ways.js'

const LEVELS = { error: 'ERROR', warning: 'WARNING', blocks: 'INFO' }

function filesIn(folder, under = '') {
  const files = new Map()
  for (const name of existsSync(folder) ? readdirSync(folder) : []) {
    const at = join(folder, name)
    if (statSync(at).isDirectory()) for (const [path, text] of filesIn(at, `${under}${name}/`)) files.set(path, text)
    else files.set(under + name, readFileSync(at, 'utf8'))
  }
  return files
}

const headed = (name, raw) => raw.replace(/^.*$/m, `### Requirement: ${name}`)

// merged is the text of a spec with what a change does to it, and how much that was.
function merged(text, { spec: id, purpose, deltas }, change) {
  const from = text ?? `# ${id} Specification\n\n## Purpose\n\n${purpose || `TBD - created by archiving change ${change}. Update Purpose after archive.`}\n\n## Requirements\n`
  const blocks = specOf(from).requirements.map(({ name, raw }) => ({ name, raw }))
  const totals = { added: 0, modified: 0, removed: 0, renamed: 0 }
  const at = (name) => blocks.findIndex((one) => one.name === name)
  for (const { kind, name, was, raw } of ['renamed', 'removed', 'modified', 'added'].flatMap((one) => deltas.filter(({ kind }) => kind === one))) {
    if (was && at(was) >= 0) {
      blocks[at(was)] = { name, raw: headed(name, blocks[at(was)].raw) }
      totals.renamed++
    }
    if (kind === 'removed' && at(name) >= 0) blocks.splice(at(name), 1)
    if (kind === 'modified') blocks[at(name)] = { name, raw }
    if (kind === 'added' && at(name) < 0) blocks.push({ name, raw })
    if (kind !== 'renamed') totals[kind]++
  }
  const [before, after = ''] = from.split(/^## Requirements[ \t]*$/m)
  const rest = after.search(/^## /m)
  return { totals, text: `${[before.trimEnd(), '## Requirements', blocks.map((one) => one.raw).join('\n\n'), rest < 0 ? '' : after.slice(rest).trim()].filter(Boolean).join('\n\n').trimEnd()}\n` }
}

// openspec does what the command does in a folder: {stdout, stderr, code}.
export function openspec(args, cwd) {
  const [what, name] = args
  const root = join(cwd, 'openspec')
  const folder = join(root, 'changes', name ?? '')
  const say = (value, code = 0) => ({ stdout: `${JSON.stringify(value, null, 2)}\n`, stderr: '', code })
  const isThere = !!name && existsSync(folder)
  const specAt = (id) => join(root, 'specs', id, 'spec.md')
  const change = isThere && changeOf(name, filesIn(folder))
  const faults = change && ofChange(change, (id) => (existsSync(specAt(id)) ? specOf(readFileSync(specAt(id), 'utf8')) : null))
  if (what === 'validate') {
    if (!isThere) return { stdout: '', stderr: `Unknown item '${name}'\n`, code: 1 }
    const valid = !faults.some(({ level }) => level === 'error')
    return say({ items: [{ id: name, type: 'change', valid, issues: faults.map(({ level, path, says, line }) => ({ level: LEVELS[level], path: path.replace(/^specs\//, ''), message: says, line })) }], summary: { totals: { items: 1, passed: Number(valid), failed: Number(!valid) } }, version: '1.0' }, valid ? 0 : 1)
  }
  if (what === 'instructions') {
    const [, , flag, of] = args
    const paper = { proposal: 'proposal.md', specs: 'specs/**/*.md', design: 'design.md', tasks: 'tasks.md' }[name]
    if (flag !== '--change' || !of || !existsSync(join(root, 'changes', of)) || !paper) return say({ status: [{ severity: 'error', code: 'change_error', message: `Change '${of}' not found` }] }, 1)
    const { context, rules } = settingsOf(readFileSync(join(root, 'config.yaml'), 'utf8'))
    return say({ changeName: of, artifactId: name, schemaName: 'spec-driven', outputPath: paper, description: `How ${paper} is written`, instruction: `The instruction for ${name}.\n`, context, rules: rules(name), template: `The template of ${name}\n`, dependencies: [], unlocks: [] })
  }
  if (what !== 'archive') return { stdout: '2.5.0\n', stderr: '', code: 0 }
  const refused = (code, message) => say({ archive: null, root: { path: cwd, source: 'nearest' }, status: [{ severity: 'error', code, message }] }, 1)
  if (!isThere) return refused('archive_change_not_found', `Change '${name}' not found.`)
  const wrong = faults.find(({ level }) => level !== 'warning')
  if (wrong) return refused('archive_validation_failed', wrong.says)
  const totals = { added: 0, modified: 0, removed: 0, renamed: 0 }
  for (const one of change.specs) {
    const done = merged(existsSync(specAt(one.spec)) ? readFileSync(specAt(one.spec), 'utf8') : null, one, name)
    mkdirSync(dirname(specAt(one.spec)), { recursive: true })
    writeFileSync(specAt(one.spec), done.text)
    for (const kind of Object.keys(totals)) totals[kind] += done.totals[kind]
  }
  const archivedAs = `${today()}-${name}`
  const to = join(root, 'changes', 'archive', archivedAs)
  mkdirSync(dirname(to), { recursive: true })
  renameSync(folder, to)
  return say({ archive: { change: name, archivedAs, path: to, specsUpdated: change.specs.length > 0, totals }, root: { path: cwd, source: 'nearest' } })
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [log, ...args] = process.argv.slice(2)
  appendFileSync(join(log, 'openspec-calls.log'), `${args.join(' ')}\n`)
  const { stdout, stderr, code } = openspec(args, process.cwd())
  process.stdout.write(stdout)
  process.stderr.write(stderr)
  process.exitCode = code
}

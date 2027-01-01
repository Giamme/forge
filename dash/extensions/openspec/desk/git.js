// git.js: what git says of the project: which branch is checked out, what of openspec/ nobody committed yet, and how a change
// and its tests stand on the branches of a run. No branch is checked out for it, and nothing is written.
import { commitOf, read } from '../~kit/run-files.js'
import { linesFor, testsIn } from './tests.js'

const MANY = 300 // files that git is asked for at once: 64 KB of their names can go in
const words = new TextDecoder()
const strict = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

// bytesOf is what an action printed, as bytes: git says of each file how many of them it has.
async function bytesOf(forge, action, fields) {
  const said = await read(forge, action, fields, { base64: true })
  return said === null ? null : Uint8Array.from(atob(said), (letter) => letter.charCodeAt(0))
}

// split takes the answer of --batch apart, one file after the other, in the order in which they were asked for: Map(name ->
// bytes).
function split(bytes, names) {
  const files = new Map()
  let at = 0
  for (const name of names) {
    const end = bytes.indexOf(10, at)
    if (end < 0) break
    const [, kind, size] = /^\S+ (\S+) (\d+)$/.exec(words.decode(bytes.subarray(at, end))) ?? []
    at = end + 1
    if (!kind) continue // it says "missing", and nothing more
    if (kind === 'blob') files.set(name, bytes.subarray(at, at + Number(size)))
    at += Number(size) + 1
  }
  return files
}

export class Git {
  constructor(forge) {
    this.forge = forge
    this.kept = new Map() // what a commit holds never changes: a change at a commit, and the tests there
  }

  // look has the branch that is checked out (null for none), its commit, and the files of openspec/ that are not committed,
  // by their path in it. null where the project is no repository.
  async look() {
    const said = await read(this.forge, 'status')
    if (said === null) return null
    const left = new Set()
    let [branch, commit] = [null, null]
    const parts = said.split('\0')
    for (let i = 0; i < parts.length; i++) {
      const [, key, value] = /^# branch\.(oid|head) (.+)$/.exec(parts[i]) ?? []
      if (key === 'oid') commit = value === '(initial)' ? null : value
      if (key === 'head') branch = value === '(detached)' ? null : value
      const how = parts[i][0]
      // How many words stand before the path, by the kind of the line.
      const path = { 1: 8, 2: 9, u: 10, '?': 1 }[how] ? parts[i].split(' ').slice({ 1: 8, 2: 9, u: 10, '?': 1 }[how]).join(' ') : ''
      const from = path.indexOf('openspec/')
      if (from >= 0) left.add(path.slice(from + 'openspec/'.length))
      if (how === '2') i++ // the name it had before
    }
    return { branch, commit, left }
  }

  // who is the name that git puts under what is committed here, or ''.
  who = async () => (await read(this.forge, 'who'))?.trim().split('\n')[0] ?? ''

  // branches are those of forge's runs: Map(name -> commit).
  async branches() {
    const said = (await read(this.forge, 'branches')) ?? ''
    return new Map(said.split('\n').filter(Boolean).map((line) => [line.slice(line.indexOf(' ') + 1).replace(/^refs\/heads\//, ''), line.slice(0, line.indexOf(' '))]))
  }

  // tipsOf are the commits that hold a run's work: what it brought together, and the branches of its tasks that are not in
  // yet. Once its branches are gone, it is the commit that was taken in.
  async tipsOf(run, branches) {
    const own = `forge/${run.run_id}`
    const whole = branches.get(`${own}-integration`)
    const open = (run.task_statuses ?? []).filter(({ status }) => status !== 'MERGED').map(({ id }) => branches.get(`${own}/${id}`))
    const tips = [...new Set([whole, ...open].filter(Boolean))]
    if (tips.length) return tips
    const said = await this.forge.runs.get({ run: run.key }).catch(() => null)
    const { integration, final_review: review } = (said?.run && typeof said.run === 'object' ? said.run : said) ?? {}
    const last = await commitOf(this.forge, [integration?.accepted, review?.integration, review?.tip])
    return last ? [last] : []
  }

  // once asks for what a commit holds, one time.
  once(key, ask) {
    if (!this.kept.has(key)) {
      if (this.kept.size > 400) this.kept.delete(this.kept.keys().next().value)
      this.kept.set(key, ask().catch((error) => {
        this.kept.delete(key)
        throw error
      }))
    }
    return this.kept.get(key)
  }

  // filesAt are the files of a folder as a commit holds them: Map(path in the folder -> text), empty where it is not there.
  filesAt = (commit, folder) => this.once(`files ${commit} ${folder}`, async () => {
    const paths = ((await read(this.forge, 'files', { commit, folder })) ?? '').split('\0').filter((path) => /\.(?:md|ya?ml)$/i.test(path) && !path.includes('\n'))
    return new Map([...(await this.holds(commit, paths))].map(([path, file]) => [path.slice(folder.length + 1), words.decode(file)]))
  })

  // holds has some files as a commit holds them, many in one go: Map(path -> bytes), without those that are not there.
  async holds(commit, paths) {
    const files = new Map()
    for (let i = 0; i < paths.length; i += MANY) {
      const names = paths.slice(i, i + MANY).map((path) => `${commit}:${path}`)
      const bytes = await bytesOf(this.forge, 'texts', { names: names.join('\n') })
      for (const [name, file] of bytes ? split(bytes, names) : []) files.set(name.slice(commit.length + 1), file)
    }
    return files
  }

  // here has the texts of files of openspec/ as they are now, of those that nobody touched since the last commit: the commit
  // has the same, and one call brings hundreds. sizes is Map(path in it -> bytes that it has here): one that git writes here
  // in another way, with other ends of its lines, is left out, and so is one that is no text.
  async here(sizes) {
    const now = await this.look() // after the sizes were taken: one that somebody writes in between is among those left
    if (!now?.commit) return new Map()
    const same = [...sizes.keys()].filter((path) => !now.left.has(path) && !path.includes('\n'))
    const texts = new Map()
    for (const [full, file] of await this.holds(now.commit, same.map((path) => `openspec/${path}`))) {
      const path = full.slice('openspec/'.length)
      if (file.length !== sizes.get(path)) continue
      try {
        texts.set(path, strict.decode(file))
      } catch {
        // it is no text
      }
    }
    return texts
  }

  // testsAt says for each name of a scenario which tests carry it at a commit, or in the files as they are now where commit
  // is null: Map(name -> [{path, line}]).
  async testsAt(commit, names) {
    const wanted = linesFor(names)
    if (!wanted) return new Map()
    if (!commit) return testsIn((await this.found('tests-here', { names: wanted })), names)
    return this.once(`tests ${commit} ${wanted}`, async () => testsIn(await this.found('tests', { commit, names: wanted }), names))
  }
  // found is what git grep printed. It answers 1, and so nothing, where it found nothing.
  found = async (action, fields) => (await read(this.forge, action, fields)) ?? ''

  // thereAre are those of some paths that a commit has.
  async thereAre(commit, paths) {
    if (!commit || !paths.length) return new Set()
    return this.once(`there ${commit} ${paths.join('\n')}`, async () => {
      const lines = ((await read(this.forge, 'there', { names: paths.map((path) => `${commit}:${path}`).join('\n') })) ?? '').split('\n')
      return new Set(paths.filter((_, i) => /^[0-9a-f]+ (?:blob|tree) /.test(lines[i] ?? '')))
    })
  }
}

// git.js: what the extension asks git, by the actions its manifest declares. All of them read, at any commit and
// without a checkout, but for fetch, which the app asks the person about first. The app runs four reads of an extension
// at once, over all its pages, and takes 4 MB of what a program says: so the calls wait in line here, and what would be
// too much is asked for in parts.
import { spelled } from './hidden.js'

const AT_ONCE = 3
// The contents one call asks for, in bytes: a program takes a while to start, so there are few calls, and not so few
// that one waits long for the first of them.
export const MOST_BYTES = 2_400_000
const MOST_IDS = 900
// How many paths one call takes: an action has a field for each, p1 and on.
const FOLDERS = 15
const FILES = 12
const PIPED = 60_000 // or bytes of text, where it reads them
const USUAL = 4000 // bytes a file is taken for whose size git was not asked for
// The tree with nothing in it, which git knows by itself, in the repository of a commit: by the length of its ids.
const NOTHING = { 40: '4b825dc642cb6eb9a060e54bf8d69288fbee4904', 64: '6ef19b41225c5369f1c104d45d8d85efa9b057b53b14b4b9b939dd74decc5321' }
export const nothingOf = (commit) => NOTHING[commit.length]
// How many commits of a branch one call lists, and how many are looked at in all.
const PAGE = 9999
const LONGEST = 200_000
// And how many commits it takes to say what changes together.
const FEWEST = 30

export class GitError extends Error {
  constructor(message, kind = 'git') {
    super(message)
    this.kind = kind // git: git itself said no · none: no repository here · foreign: somebody else's · or the bridge's
  }
}

// refusal is what git said on its way out. It speaks the language of the computer: where there is no repository, all of
// them name the folder it looked for, or the setting with which it would look on another disk too.
function refusal(said, code) {
  const [allow] = /git config .*safe\.directory .+/.exec(said) ?? []
  if (allow) return new GitError(`This folder belongs to another user of this computer, so git leaves it alone. If you trust what is in it, run this in a terminal: ${allow}`, 'foreign')
  const last = said.split('\n').pop().replace(/^(fatal|error): /, '')
  return new GitError(last || `git ended with ${code}`, /not a git repository|GIT_DISCOVERY_ACROSS_FILESYSTEM|[:：]\s*\.git(\s|$)/i.test(said) ? 'none' : 'git')
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const fields0 = (text) => text.split('\0')
const halves = (all) => [all.slice(0, all.length >> 1), all.slice(all.length >> 1)]
// batchesOf parts contents, {blob, size} each, into as many as one call may ask for.
export function batchesOf(wanted) {
  const out = []
  let size = 0
  for (const one of wanted) {
    if (!out.length || size + one.size > MOST_BYTES || out.at(-1).length >= MOST_IDS) {
      out.push([])
      size = 0
    }
    out.at(-1).push(one)
    size += one.size + 80
  }
  return out
}
const groups = (all, size) => Array.from({ length: Math.ceil(all.length / size) }, (_, i) => all.slice(i * size, (i + 1) * size))
// several fills the fields of an action with paths; where there are fewer, the first stands for the rest.
const several = (paths, count) => Object.fromEntries(Array.from({ length: count }, (_, i) => [`p${i + 1}`, paths[i] ?? paths[0]]))
// evenly has the lines of a text all end one way, whatever system it was written on.
const evenly = (text) => (text.includes('\r') ? text.replace(/\r\n?/g, '\n') : text)

export class Git {
  constructor(forge) {
    this.forge = forge
    this.running = 0
    this.line = []
    // What can never be another: that a commit is there, and where two of them part.
    this.there = new Set()
    this.bases = new Map()
  }

  // ask runs an action once it has a place, and once more when the extension's other pages took them all.
  async ask(name, fields = {}, { codes = [0], base64 = false } = {}) {
    if (this.running >= AT_ONCE) await new Promise((resolve) => this.line.push(resolve))
    this.running++
    try {
      for (let turn = 0; ; turn++) {
        try {
          const { stdout, stderr, code, truncated, data } = await this.forge.act(name, fields, ...(base64 ? [{ base64 }] : []))
          if (truncated) throw new GitError('git answered with more than the app takes', 'too_large')
          if (codes.includes(code)) return base64 ? data : stdout
          throw refusal(String(stderr).trim(), code)
        } catch (error) {
          if (error.kind !== 'busy' || turn > 60) throw error
          await wait(60 + Math.random() * 120)
        }
      }
    } finally {
      this.running--
      this.line.shift()?.()
    }
  }

  // commit is the full id of the commit a name leads to, such as main, v2.1 or HEAD~3; null when there is none.
  async commit(ref) {
    if (!/^[^\s~^:?*[\\-][^\s~^:?*[\\]*([~^]\d{0,4}){0,4}$/.test(ref)) return null
    if (this.there.has(ref)) return ref
    const id = (await this.ask('commit', { ref }, { codes: [0, 1, 128] })).trim() || null
    if (id) this.there.add(id)
    return id
  }

  // refs are the branches and tags, the latest first.
  async refs() {
    const out = await this.ask('refs')
    return out
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const [full, at, tagged, time, about] = fields0(line)
        const [, kind, name] = /^refs\/(heads|remotes|tags)\/(.+)$/.exec(full) ?? []
        const commit = tagged || at
        this.there.add(commit)
        return { name, kind: { heads: 'branch', remotes: 'remote', tags: 'tag' }[kind], commit, time: Number(time) || 0, about: spelled(about) }
      })
      .filter((ref) => ref.name && !ref.name.endsWith('/HEAD'))
  }

  // fetch brings a branch or a pull request of a remote into this clone, once the person said yes to the command. It
  // answers the newest commit of it; null when they said no.
  async fetch(remote, ref) {
    const { code, stderr } = await this.forge.act('fetch', { remote, ref }).catch((error) => {
      if (error.kind === 'cancelled') return { code: null }
      throw error
    })
    if (code) throw new GitError(String(stderr).trim().split('\n').pop().replace(/^(fatal|error): /, '') || `git ended with ${code}`)
    return code === 0 ? this.commit('FETCH_HEAD') : null
  }

  // away are the contents of a commit that this clone left on its server (git clone --filter): a Set of their ids. git
  // fetches such a one by itself the moment somebody asks for it, if only for its size, and each with a call of its own.
  async away(commit) {
    this.partial ??= this.ask('partial', {}, { codes: [0, 1] }).then((said) => /\strue$/m.test(said), () => false)
    if (!(await this.partial)) return new Set()
    const said = await this.ask('held', { commit }).catch((error) => {
      if (error.kind === 'too_large') return ''
      throw error
    })
    return new Set(said.split('\n').filter((id) => id.startsWith('?')).map((id) => id.slice(1)))
  }
  // bring has git fetch the contents of some files of a commit that this clone left on its server, many with one call:
  // it is asked how much text they are, and gets all it needs for that at once.
  async bring(commit, files) {
    const calls = []
    let room = 0
    for (const { path } of files) {
      const line = `:(literal)${path}\n`
      const size = new TextEncoder().encode(line).length
      if (size > room) [room] = [PIPED, calls.push('--\n')]
      calls[calls.length - 1] += line
      room -= size
    }
    try {
      await Promise.all(calls.map((some) => this.ask('bring', { none: nothingOf(commit), commit, files: some })))
      this.alone = false
    } catch (error) {
      if (error.kind !== 'git' && error.kind !== 'timeout') throw error
      this.alone = true // nobody asks that server again by itself
      throw new GitError(`This clone left these files on its server, and git could not fetch them: ${error.message}`, 'away')
    }
    for (const file of files) delete file.away
  }

  // tree lists every file of a commit: {path, blob, size, away}. One that is too long is asked for in parts: the folders
  // of its top level, as many as one call takes, and where one of them is still too long, the folders in it. like is a
  // commit whose files are here: what differs from them is then fetched at once, where this clone left it away.
  async tree(commit, like = null) {
    let away = await this.away(commit)
    if (away.size && like && like !== commit) {
      await this.changed(commit, like).catch(() => {})
      away = await this.away(commit)
    }
    const found = []
    const take = (out) => {
      const folders = []
      for (const entry of fields0(out)) {
        const [, kind, blob, size = USUAL, path] = /^\d+ (\w+) ([0-9a-f]+)(?: +(-|\d+))?\t([\s\S]+)$/.exec(entry) ?? []
        if (kind === 'blob') found.push({ path, blob, size: Number(size) || 0, ...(away.has(blob) && { away: true }) })
        else if (kind === 'tree') folders.push(`${path}/`)
      }
      return folders
    }
    const under = async (paths) => {
      try {
        take(await this.ask(away.size ? 'names' : 'tree', { commit, ...several(paths, FOLDERS) }))
        return
      } catch (error) {
        if (error.kind !== 'too_large') throw error
      }
      if (paths.length > 1) return void (await Promise.all(halves(paths).map(under)))
      try {
        await Promise.all(groups(take(await this.ask('level', { commit, path: paths[0] })), FOLDERS).map(under))
      } catch (error) {
        // A folder with so many files right in it holds data, not a design.
        if (error.kind !== 'too_large') throw error
      }
    }
    await under(['.'])
    return found
  }

  // blobs reads contents: [{blob, size}] in, and work(blob, text) for each as it comes. A mark no file holds is asked
  // for after each: git says it is missing, and there one ends and the next begins.
  async blobs(wanted, work, { signal } = {}) {
    const read = async (ids) => {
      if (signal?.aborted) throw signal.reason
      const mark = `end-${Math.random().toString(36).slice(2, 12)}`
      let out
      try {
        out = await this.ask('blobs', { ids: ids.map((id) => `${id}\n${mark}\n`).join('') })
      } catch (error) {
        if (error.kind !== 'too_large' || ids.length === 1) {
          if (error.kind === 'too_large') return
          throw error
        }
        await read(ids.slice(0, ids.length >> 1))
        await read(ids.slice(ids.length >> 1))
        return
      }
      const parts = out.split(`\n${mark} missing\n`)
      ids.forEach((id, i) => {
        const part = parts[i] ?? ''
        const head = part.indexOf('\n')
        if (/ blob \d+$/.test(part.slice(0, head < 0 ? undefined : head))) work(id, head < 0 ? '' : evenly(part.slice(head + 1)))
      })
    }
    await Promise.all(batchesOf(wanted).map((batch) => read(batch.map(({ blob }) => blob))))
  }

  async blob(id) {
    let text = null
    await this.blobs([{ blob: id, size: 0 }], (_, said) => (text = said))
    return text
  }

  // codes finds names such as SHOP-ORD-001 in the files of a commit, or of the disk for null, given what they begin with:
  // [{path, line, code}]. What is written of them in papers is left out.
  async codes(commit, starts) {
    const out = await this.ask(commit ? 'codes' : 'codes-now', { starts: starts.join('|'), ...(commit && { commit }) }, { codes: [0, 1] })
    return out.split('\n').flatMap((row) => {
      const [path, line, code] = fields0(row)
      const [found] = /[A-Z][A-Z0-9-]*-\d+/.exec(code ?? '') ?? []
      return found ? [{ path: commit ? path.slice(commit.length + 1) : path, line: Number(line), code: found }] : []
    })
  }

  // reports are the files with a name that coverage reports have (read/coverage.js), those that git ignores too; report is
  // one of them as it stands on the disk.
  async reports() {
    const all = await Promise.all(['reports', 'reports-ignored'].map((name) => this.ask(name)))
    return [...new Set(all.flatMap(fields0).filter(Boolean))]
  }
  async report(path) {
    const data = await this.ask('report', { path }, { codes: [0, 1], base64: true })
    return data ? new TextDecoder().decode(Uint8Array.from(atob(data), (letter) => letter.charCodeAt(0))) : ''
  }

  // base is the last commit two have in common; null when they share none.
  async base(one, two) {
    if (one === two) return one
    const name = `${one} ${two}`
    if (!this.bases.has(name)) this.bases.set(name, (await this.ask('base', { one, two }, { codes: [0, 1] })).trim().split('\n')[0] || null)
    return this.bases.get(name)
  }

  // status is what the working tree holds that its last commit does not:
  // {branch, commit, files: [{path, state, from}]}, state new, changed or gone.
  async status() {
    const out = { branch: '', commit: null, files: [] }
    const entries = fields0(await this.ask('status'))
    for (let i = 0; i < entries.length; i++) {
      const line = entries[i]
      const [, key, value] = /^# branch\.(oid|head) (.+)$/.exec(line) ?? []
      if (key === 'oid') out.commit = /^[0-9a-f]+$/.test(value) ? value : null
      else if (key === 'head') out.branch = value === '(detached)' ? '' : value
      else if (line.startsWith('? ')) out.files.push({ path: line.slice(2), state: 'new' })
      else if (/^[12u] /.test(line)) {
        const steps = { 1: 8, 2: 9, u: 10 }[line[0]]
        const words = line.split(' ')
        const path = words.slice(steps).join(' ')
        const from = line[0] === '2' ? entries[++i] : undefined
        // What changes in a submodule is another repository's.
        if (words[2][0] === 'S') continue
        const gone = words[1].includes('D') && words[1][1] !== 'M'
        if (from !== undefined) out.files.push({ path: from, state: 'gone' })
        out.files.push({ path, state: gone ? 'gone' : words[1][0] === 'A' || from !== undefined ? 'new' : 'changed', ...(from !== undefined && !gone && { from }) })
      }
    }
    return out
  }

  // now reads files as they stand in the working tree: path to text. git grep prints whole files when any line will do.
  async now(paths) {
    const out = new Map()
    const read = async (some) => {
      let said
      try {
        said = await this.ask('now', several(some, FILES), { codes: [0, 1] })
      } catch (error) {
        if (error.kind !== 'too_large') throw error
        if (some.length > 1) await Promise.all(halves(some).map(read))
        return
      }
      const lines = new Map(some.map((path) => [path, []]))
      let into = null
      for (const line of said.split('\n')) {
        const cut = line.indexOf('\0')
        if (cut > 0) into?.push(line.slice(cut + 1))
        else if (line) into = lines.get(line)
      }
      for (const [path, all] of lines) out.set(path, all.length ? evenly(`${all.join('\n')}\n`) : '')
    }
    await Promise.all(groups(paths, FILES).map(read))
    return out
  }

  // history is a branch's own line of commits, the latest first, a merge as one of them:
  // [{commit, parent, time, who, about}]
  async history(commit, skip = 0, count = 100) {
    const out = await this.ask('history', { commit, skip: String(skip), count: String(count) })
    return out
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const [id, parent, time, who, about] = fields0(line)
        return { commit: id, parent: parent.split(' ')[0] || null, time: Number(time) || 0, who: spelled(who), about: spelled(about) }
      })
  }

  // commits is the same line from the first to the last, each only with its time: [{commit, time}].
  async commits(commit) {
    const all = []
    for (let more = true; more; ) {
      const out = await this.ask('line', { commit, skip: String(all.length), count: String(PAGE) })
      const page = out.split('\n').filter(Boolean)
      all.push(...page.map((one) => ({ commit: one.slice(0, one.indexOf(' ')), time: Number(one.slice(one.indexOf(' ') + 1)) || 0 })))
      more = page.length === PAGE && all.length < LONGEST
    }
    return all.reverse()
  }

  // together tells which files the last commits changed, merges left out: [{commit, time, who, files: [path]}]
  // Where they changed more than one answer holds they are fewer. The first commit of all, or of a clone that does not
  // go back to it, brings everything at once: that is no change.
  async together(commit, count = 500) {
    let out
    try {
      out = await this.ask('together', { commit, count: String(count) })
    } catch (error) {
      if (error.kind !== 'too_large' || count < FEWEST) throw error
      return this.together(commit, count >> 1)
    }
    return out
      .split('\x01')
      .filter(Boolean)
      .map((entry) => {
        const [head, ...rows] = entry.split('\n')
        const [id, time, who] = fields0(head)
        return { commit: id, time: Number(time) || 0, who, files: rows.filter(Boolean).map(unquote) }
      })
  }

  // changed lists the files two commits differ in, a moved one with where it was, and how many lines came and went in
  // each: [{path, state, from, more, less}]. Without two it is what git knows of the files on the disk.
  async changed(one, two = null) {
    const entries = fields0(await (two ? this.ask('changed', { one, two }) : this.ask('changed-now', { one })))
    const out = new Map()
    for (let i = 0; i < entries.length; i++) {
      const state = /^:\d+ \d+ [0-9a-f]+ [0-9a-f]+ (\w)\d*$/.exec(entries[i])?.[1]
      const count = state ? null : /^(-|\d+)\t(-|\d+)\t([\s\S]*)$/.exec(entries[i])
      if (state) {
        const from = state === 'R' || state === 'C' ? entries[++i] : undefined
        const path = entries[++i]
        out.set(path, { path, state: { A: 'new', C: 'new', D: 'gone', R: 'moved' }[state] ?? 'changed', ...(from !== undefined && { from }), more: 0, less: 0 })
      } else if (count) {
        // Of one that moved both its places follow.
        const path = count[3] || entries[(i += 2)]
        if (out.has(path)) Object.assign(out.get(path), { more: Number(count[1]) || 0, less: Number(count[2]) || 0 })
      }
    }
    return [...out.values()]
  }

  // diff is the change of one file between two commits, or between one and the working tree; old is where it was, when
  // it moved.
  diff(one, two, path, old = path) {
    return two ? this.ask('diff', { one, two, path, old }) : this.ask('diff-now', { one, path, old })
  }
}

// unquote reads a path as git writes one with odd letters in it: "caf\303\251.js".
export function unquote(path) {
  if (!/^".*"$/.test(path)) return path
  const bytes = []
  for (const [, octal, sign, plain] of path.slice(1, -1).matchAll(/\\([0-7]{3})|\\(.)|([^\\]+)/g)) {
    if (octal) bytes.push(parseInt(octal, 8))
    else bytes.push(...new TextEncoder().encode(sign ? ({ n: '\n', t: '\t', r: '\r' }[sign] ?? sign) : plain))
  }
  return new TextDecoder().decode(new Uint8Array(bytes))
}

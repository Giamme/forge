// How Architecture reads a repository: by git alone, at any commit, in parts that fit through the bridge. The
// repositories here are real ones in a folder of their own; the actions run as the manifest declares them.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import manifest from '../../../internal/extensions/builtin/architecture/forge-extension.json'
import { Git, unquote } from '../../../internal/extensions/builtin/architecture/read/git.js'
import { hash, Keep, key, pack, unpack } from '../../../internal/extensions/builtin/architecture/read/keep.js'
import { more, scan } from '../../../internal/extensions/builtin/architecture/read/scan.js'
import { Desk } from '../../../internal/extensions/builtin/architecture/desk.js'
import { piecesOf } from '../../../internal/extensions/builtin/architecture/view/diff.js'
import { fakeBridge } from './fake-bridge.js'
import { gitBridge, tinyRepo } from './git-bridge.js'
import { linksIn } from './read-project.js'

const FIRST = { 'src/main.js': "import './cart.js'\n", 'src/cart.js': 'export const cart = 1\n', 'README.md': '# Shop\n\nA shop that sells things to people.\n' }

let repo
let bridge
let git
beforeEach(() => {
  repo = tinyRepo()
  bridge = gitBridge(repo.folder, manifest)
  git = new Git(bridge)
})
afterEach(() => repo.end())

describe('a repository', () => {
  it('finds the commit of a branch, a tag and what came before', async () => {
    const one = repo.commit(FIRST, 'First')
    repo.git('tag', '-a', 'v1', '-m', 'One')
    const two = repo.commit({ 'src/cart.js': 'export const cart = 2\n' }, 'Second: "odd" words')
    repo.git('branch', 'side/a')
    expect([await git.commit('main'), await git.commit('v1'), await git.commit('HEAD~1'), await git.commit('side/a')]).toEqual([two, one, one, two])
    expect([await git.commit('nope'), await git.commit('--all'), await git.commit('a b'), await git.commit('HEAD:x')]).toEqual([null, null, null, null])
    const refs = await git.refs()
    expect(refs.map(({ name, kind, commit }) => [name, kind, commit]).sort()).toEqual([['main', 'branch', two], ['side/a', 'branch', two], ['v1', 'tag', one]])
    expect(refs.find(({ name }) => name === 'main')).toMatchObject({ about: 'Second: "odd" words', time: expect.any(Number) })
  })
  it('lists the files of a commit and reads what is in them', async () => {
    const commit = repo.commit({ ...FIRST, 'empty.js': '', 'näme with space.js': 'x\n\ny', 'pic.bin': 'a\0b' })
    const files = await git.tree(commit)
    expect(files.map(({ path }) => path).sort()).toEqual(['README.md', 'empty.js', 'näme with space.js', 'pic.bin', 'src/cart.js', 'src/main.js'])
    const texts = new Map()
    await git.blobs(files, (blob, text) => texts.set(files.find((file) => file.blob === blob).path, text))
    expect(texts.get('näme with space.js')).toBe('x\n\ny')
    expect(texts.get('empty.js')).toBe('')
    expect(texts.get('src/main.js')).toBe(FIRST['src/main.js'])
    expect(await git.blob(files.find(({ path }) => path === 'src/cart.js').blob)).toBe(FIRST['src/cart.js'])
  })
  it('reads what was written on Windows as the rest, committed or not', async () => {
    const compose = 'services:\n  api:\n    build: ./api\n    depends_on: [db]\n  db:\n    image: postgres:17\n'
    const windows = compose.replaceAll('\n', '\r\n')
    const commit = repo.commit({ ...FIRST, 'compose.yaml': windows })
    const waitsFor = async (now) => (await scan({ git, keep: new Keep(fakeBridge({}, { base64: true }).bridge), commit, now })).manifests.get('compose.yaml').services.api.after
    expect(await git.blob((await git.tree(commit)).find(({ path }) => path === 'compose.yaml').blob)).toBe(compose)
    expect(await waitsFor()).toEqual(['db'])
    repo.write({ 'compose.yaml': `${windows}  # more\r\n` })
    expect((await git.now(['compose.yaml'])).get('compose.yaml')).toBe(`${compose}  # more\n`)
    expect(await waitsFor(await git.status())).toEqual(['db'])
  })
  it('asks for less when an answer would be too long', async () => {
    const line = `export const word = '${'x'.repeat(60)}'\n`
    const many = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`src/big/${i}.js`, line.repeat(1800) + i]))
    const commit = repo.commit({ ...FIRST, ...many })
    const files = await git.tree(commit)
    // Said to be small, they are asked for together: the answer is cut off, and halves are asked for.
    const small = gitBridge(repo.folder, manifest, { most: 1 << 20 })
    const texts = []
    await new Git(small).blobs(files.map(({ blob }) => ({ blob, size: 1 })), (blob, text) => texts.push(text))
    expect(texts).toHaveLength(files.length)
    expect(small.asked.filter((name) => name === 'blobs').length).toBeGreaterThan(2)
  })
  it('looks at fewer commits where they changed more than an answer holds', async () => {
    repo.commits(Array.from({ length: 40 }, (_, i) => [{ [`src/${i}.js`]: `${i}\n`, 'src/all.js': `${i}\n` }, `Step ${i}`]))
    const main = await git.commit('main')
    const [all, some] = [await git.together(main), await new Git(gitBridge(repo.folder, manifest, { most: 2600 })).together(main)]
    expect(all).toHaveLength(40)
    expect(some.length).toBeLessThan(40)
    expect(some).toEqual(all.slice(0, some.length))
    await expect(new Git(gitBridge(repo.folder, manifest, { most: 100 })).together(main)).rejects.toMatchObject({ kind: 'too_large' })
  })
  it('lists the files of a very large project folder by folder, as many in one call as it takes', async () => {
    const many = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`src/part${i}/${i}.js`, `${i}`]))
    const commit = repo.commit({ ...FIRST, ...many })
    const files = (await git.tree(commit)).map(({ path }) => path).sort()
    const { act } = bridge
    const asked = []
    bridge.act = async (name, fields) => {
      if (name === 'tree') {
        const folders = [...new Set(Object.entries(fields).filter(([field]) => field !== 'commit').map(([, path]) => path))]
        asked.push(folders)
        // More than ten folders of src are too much for one answer.
        if (['.', 'src/'].some((path) => folders.includes(path)) || folders.length > 10) throw Object.assign(new Error('too much'), { kind: 'too_large' })
      }
      return act(name, fields)
    }
    expect((await git.tree(commit)).map(({ path }) => path).sort()).toEqual(files)
    expect(bridge.asked.filter((name) => name === 'level')).toHaveLength(2)
    expect(asked.length).toBeLessThan(16)
    // A folder with more files right in it than one answer holds is left out: the rest is still read.
    bridge.act = async (name, fields) => {
      if ((name === 'tree' && fields.p1 !== 'src/part1/') || (name === 'level' && fields.path === 'src/')) throw Object.assign(new Error('too much'), { kind: 'too_large' })
      return act(name, fields)
    }
    expect((await git.tree(commit)).map(({ path }) => path).sort()).toEqual(files.filter((path) => !path.includes('/')))
  })
  it('asks for three things at once at most, and again when the app is busy', async () => {
    const commit = repo.commit(FIRST)
    const { act } = bridge
    let running = 0
    let most = 0
    bridge.act = async (name, fields) => {
      most = Math.max(most, ++running)
      await new Promise((resolve) => setTimeout(resolve, 5))
      return act(name, fields).finally(() => running--)
    }
    await Promise.all(Array.from({ length: 7 }, () => git.tree(commit)))
    expect(most).toBe(3)

    let busy = 2
    bridge.act = async (name, fields) => {
      if (busy-- > 0) throw Object.assign(new Error('four are running'), { kind: 'busy' })
      return act(name, fields)
    }
    expect(await git.tree(commit)).toHaveLength(3)
  })
  it('says what git says', async () => {
    const { length } = repo.commit(FIRST)
    await expect(git.tree('0'.repeat(length))).rejects.toMatchObject({ kind: 'git', message: 'not a tree object' })
    repo.git('update-ref', '-d', 'HEAD')
    expect(await git.commit('HEAD')).toBeNull()
  })
  it('says so where there is no repository', async () => {
    repo.end()
    repo.write({ 'a.js': '' })
    await expect(git.refs()).rejects.toMatchObject({ kind: 'none' })
  })
  it('knows it in other languages, and when the folder is another user’s', async () => {
    const says = (stderr) => new Git({ act: async () => ({ stdout: '', stderr: `${stderr}\n`, code: 128 }) }).status()
    const none = [
      'errore fatale: non è un repository Git (né lo è alcuna delle directory genitrici): .git',
      'errore fatale: .git non è un repository Git (né lo è alcuna delle directory genitrici)',
      'fatal: 不是 git 仓库（或者任何父目录）：.git',
      'Schwerwiegend: Kein Git-Repository (oder irgendein Elternverzeichnis bis zum Einhängepunkt /home)\nStoppe bei Dateisystemgrenze (GIT_DISCOVERY_ACROSS_FILESYSTEM nicht gesetzt).',
    ]
    for (const one of none) await expect(says(one)).rejects.toMatchObject({ kind: 'none' })
    const foreign = "fatal: detected dubious ownership in repository at '/srv/shop'\nTo add an exception for this directory, call:\n\n\tgit config --global --add safe.directory /srv/shop"
    await expect(says(foreign)).rejects.toMatchObject({ kind: 'foreign', message: expect.stringMatching(/another user.*: git config --global --add safe\.directory \/srv\/shop$/) })
  })
})

describe('two commits', () => {
  it('part somewhere, differ in files, and one of them may have moved', async () => {
    const long = Array.from({ length: 30 }, (_, i) => `line ${i}`).join('\n')
    const one = repo.commit({ ...FIRST, 'src/old.js': long })
    repo.git('switch', '-q', '-c', 'side')
    const side = repo.commit({ 'src/old.js': null, 'src/new/place.js': `${long}\nmore`, 'src/main.js': "import './cart.js'\nimport './new/place.js'\n", 'src/cart.js': null })
    repo.git('switch', '-q', 'main')
    const main = repo.commit({ 'README.md': 'other' })
    expect(await git.base(side, main)).toBe(one)
    expect(await git.changed(one, side)).toEqual([
      { path: 'src/cart.js', state: 'gone', more: 0, less: 1 },
      { path: 'src/main.js', state: 'changed', more: 1, less: 0 },
      { path: 'src/new/place.js', state: 'moved', from: 'src/old.js', more: 2, less: 1 },
    ])
    expect(await git.diff(one, side, 'src/main.js')).toContain("+import './new/place.js'")
    expect(await git.diff(one, side, 'src/new/place.js', 'src/old.js')).toContain('rename from src/old.js')
    repo.git('switch', '-q', '--orphan', 'other')
    expect(await git.base(repo.commit({ 'x.js': '' }), main)).toBeNull()
  })
})

describe('git as people set it up', () => {
  afterEach(() => vi.unstubAllEnvs())
  // signed gives the last commit a signature, as one has it who signs each of theirs.
  const signed = () => {
    const [head, ...about] = repo.git('cat-file', 'commit', 'HEAD').split('\n\n')
    repo.write({ '.git/signed': `${head}\ngpgsig -----BEGIN PGP SIGNATURE-----\n \n iHUEABYKAB0=\n -----END PGP SIGNATURE-----\n\n${about.join('\n\n')}\n` })
    repo.git('reset', '-q', '--soft', repo.git('hash-object', '-t', 'commit', '-w', '.git/signed'))
  }
  it('says the same', async () => {
    const one = repo.commit({ ...FIRST, 'src/sum.js': 'const a = 1\n\nconst b = 2\n\nconst c = 3\n', 'src/tax.js': 'export const tax = 22\n'.repeat(9) }, 'First')
    repo.commit({ 'src/cart.js': 'export const cart = 2\n' }, 'Second')
    signed()
    repo.write({ 'src/sum.js': 'const a = 1\n\nconst b = 20\n\nconst c = 3\n', 'src/duty.js': 'export const tax = 22\n'.repeat(9), 'src/tax.js': 'export const tax = 22\n'.repeat(10) })
    repo.git('add', 'src/duty.js', 'src/tax.js')
    const all = async () => {
      const { commit, files } = await git.status()
      return {
        commit,
        files,
        texts: [...(await git.now(['src/sum.js', 'src/duty.js']))],
        history: await git.history(commit),
        line: await git.commits(commit),
        together: await git.together(commit),
        changed: [await git.changed(one, commit), await git.changed(commit)],
        diff: piecesOf('src/sum.js', await git.diff(commit, null, 'src/sum.js')),
      }
    }
    const plain = await all()
    expect(plain.files).toContainEqual({ path: 'src/duty.js', state: 'new' })
    expect(plain.history.map(({ about }) => about)).toEqual(['Second', 'First'])
    // Signatures shown with each commit (git itself stands in for the program that looks at them), columns beside what
    // is found, copies looked for, and more that dotfiles have.
    repo.write({ '.git/mine': '[log]\nshowSignature = true\n[gpg]\nprogram = git\n[submodule]\nrecurse = true\n[grep]\ncolumn = true\n[diff]\nrenames = copies\nsuppressBlankEmpty = true\nnoprefix = true\nexternal = false\n[color]\nui = always\n[status]\nshowUntrackedFiles = no\n' })
    vi.stubEnv('GIT_CONFIG_GLOBAL', join(repo.folder, '.git/mine'))
    expect(await all()).toEqual(plain)
  })
  it('leaves what changes in a submodule to its own repository', async () => {
    const id = 'a'.repeat(40)
    const said = [`# branch.oid ${id}`, '# branch.head main', `1 .M S.M. 160000 160000 160000 ${id} ${id} vendor/kit`, `1 .M N... 100644 100644 100644 ${id} ${id} src/main.js`, '']
    const { files } = await new Git({ act: async () => ({ stdout: said.join('\0'), stderr: '', code: 0 }) }).status()
    expect(files).toEqual([{ path: 'src/main.js', state: 'changed' }])
  })
})

// git clone --filter: what a commit holds stays on the server until somebody asks for it.
describe('a clone that left files on its server', () => {
  let clone
  afterEach(() => {
    vi.unstubAllEnvs()
    rmSync(clone, { recursive: true, force: true })
  })
  const cloned = (...how) => {
    // It is another folder here, and git fetches from those only when it is told that it may.
    vi.stubEnv('GIT_ALLOW_PROTOCOL', 'file')
    for (const one of ['allowFilter', 'allowAnySHA1InWant']) repo.git('config', `uploadpack.${one}`, 'true')
    clone = mkdtempSync(join(tmpdir(), 'forge-architecture-'))
    repo.git('clone', '-q', '--filter=blob:none', ...how, pathToFileURL(repo.folder).href, clone)
    bridge = gitBridge(clone, manifest)
    git = new Git(bridge)
    return new Keep(fakeBridge({}, { base64: true }).bridge)
  }
  const packs = () => readdirSync(join(clone, '.git/objects/pack')).filter((name) => name.endsWith('.pack')).length
  const alone = () => execFileSync('git', ['remote', 'set-url', 'origin', pathToFileURL(join(clone, 'nowhere')).href], { cwd: clone })
  const three = () => {
    const files = { ...FIRST, 'src/old.js': "import './cart.js'\n\nexport const old = 1\n", 'src/older.js': "import './old.js'\n" }
    return [repo.commit(files), repo.commit({ 'src/cart.js': 'export const cart = 2\n', 'src/old.js': null, 'src/older.js': null }), repo.commit({ 'src/new.js': "import './cart.js'\n\nexport const made = 1\n" })]
  }

  it('shows an old version with what is here, and by their names what is not', async () => {
    const [one, , main] = three()
    const keep = cloned()
    alone()
    const before = packs()
    expect((await git.tree(main)).filter(({ away }) => away)).toEqual([])
    expect((await git.tree(one)).filter(({ away }) => away).map(({ path }) => path)).toEqual(['src/cart.js', 'src/old.js', 'src/older.js'])
    const state = await scan({ git, keep, commit: one, like: main })
    expect([state.unread, state.away]).toEqual([3, 3])
    expect(linksIn(state)).toEqual(['src/main.js -> src/cart.js'])
    expect(await git.together(main)).toHaveLength(3)
    expect(packs()).toBe(before)
    // Who looks closer hears why it is not to be had.
    await expect(more({ git, keep, state, paths: ['src/old.js'] })).rejects.toMatchObject({ kind: 'away', message: expect.stringMatching(/^This clone left these files on its server, and git could not fetch them: /) })
  })
  it('has all of an old version fetched at once', async () => {
    const [one, , main] = three()
    const keep = cloned()
    const before = packs()
    const state = await scan({ git, keep, commit: one, like: main })
    expect([state.unread, state.away]).toEqual([0, 0])
    expect(linksIn(state)).toEqual(['src/main.js -> src/cart.js', 'src/old.js -> src/cart.js', 'src/older.js -> src/old.js'])
    expect(packs()).toBe(before + 1)
  })
  it('fetches for a film what there is now, and then once for each stop', async () => {
    const [one, , main] = three()
    cloned('--no-checkout')
    const desk = new Desk({ ...bridge, ...fakeBridge({}, { base64: true }).bridge, act: bridge.act })
    const before = packs()
    // First what the project says of itself, then its code.
    const past = await desk.past(main)
    expect(packs()).toBe(before + 2)
    await past.read()
    expect(past.stops.map(({ state }) => [state.files.size, state.unread, linksIn(state).length])).toEqual([[4, 0, 3], [2, 0, 1], [3, 0, 2]])
    expect(past.stops[0].commit).toBe(one)
    // The one in the middle holds nothing that the last one does not.
    expect(packs()).toBe(before + 3)
  })
  it('makes a film of the names of files where the server does not answer', async () => {
    const [, , main] = three()
    cloned('--no-checkout')
    alone()
    const past = await new Desk({ ...bridge, ...fakeBridge({}, { base64: true }).bridge, act: bridge.act }).past(main)
    await past.read()
    expect(past.stops.map(({ state }) => [state.files.size, state.away])).toEqual([[4, 4], [2, 2], [3, 3]])
  })
  it('reads the rest where somebody looks closer', async () => {
    const [, , main] = three()
    const keep = cloned('--no-checkout')
    const state = await scan({ git, keep, commit: main })
    expect([state.files.size, state.unread, state.away, linksIn(state)]).toEqual([3, 3, 3, []])
    const before = packs()
    await more({ git, keep, state, paths: ['src/new.js', 'src/cart.js'] })
    expect([state.unread, state.away, linksIn(state)]).toEqual([1, 1, ['src/new.js -> src/cart.js']])
    expect(packs()).toBe(before + 1)
  })
})

describe('what is not committed', () => {
  it('is told with its state, and read from the disk', async () => {
    const commit = repo.commit({ ...FIRST, 'src/gone.js': 'a\n', 'src/was here.js': `${'long line of words\n'.repeat(20)}` })
    repo.write({ 'src/main.js': "import './fresh.js'\nimport './cart.js'\n", 'src/fresh.js': 'x: 12:y\n\nlast', 'src/gone.js': null })
    repo.git('mv', 'src/was here.js', 'src/now there.js')
    const status = await git.status()
    expect(status).toMatchObject({ branch: 'main', commit })
    expect(status.files.sort((a, b) => (a.path < b.path ? -1 : 1))).toEqual([
      { path: 'src/fresh.js', state: 'new' },
      { path: 'src/gone.js', state: 'gone' },
      { path: 'src/main.js', state: 'changed' },
      { path: 'src/now there.js', state: 'new', from: 'src/was here.js' },
      { path: 'src/was here.js', state: 'gone' },
    ])
    const texts = await git.now(['src/fresh.js', 'src/main.js', 'src/now there.js'])
    expect(texts.get('src/fresh.js')).toBe('x: 12:y\n\nlast\n')
    expect(texts.get('src/now there.js').split('\n')).toHaveLength(21)

    const keep = new Keep(fakeBridge({}, { base64: true }).bridge)
    const state = await scan({ git, keep, commit, now: status })
    expect(linksIn(state)).toEqual(['src/main.js -> src/cart.js', 'src/main.js -> src/fresh.js'])
    expect([...state.files.keys()].sort()).toEqual(['src/cart.js', 'src/fresh.js', 'src/main.js', 'src/now there.js'])
    expect(state.sign).not.toBe(commit)
    expect((await git.changed(commit)).map(({ path, state }) => `${path} ${state}`)).toContain('src/main.js changed')
    expect(await git.diff(commit, null, 'src/main.js')).toContain("+import './fresh.js'")
  })
})

describe('the history', () => {
  it('is a branch’s own line: a merge is one step with all it brought', async () => {
    const one = repo.commit(FIRST, 'First')
    repo.git('switch', '-q', '-c', 'forge/r1/login')
    repo.commit({ 'src/login.js': '1\n' }, 'Login')
    repo.commit({ 'src/login.js': '1\n2\n', 'src/ü.js': '' }, 'More login')
    repo.git('switch', '-q', 'main')
    repo.git('merge', '-q', '--no-ff', '-m', 'forge: merge login', 'forge/r1/login')
    const main = await git.commit('main')
    const [merge, first] = await git.history(main)
    expect(merge).toMatchObject({ parent: one, who: 'Tester', about: 'forge: merge login' })
    expect(first).toMatchObject({ commit: one, parent: null, about: 'First' })
    expect(await git.history(main, 1, 1)).toHaveLength(1)

    const all = await git.together(main)
    // The first commit brings all there is: it says nothing of what changes together.
    expect(all.map(({ files }) => files)).toEqual([['src/login.js', 'src/ü.js'], ['src/login.js'], []])
  })
  it('reads the odd letters git writes', () => {
    expect([unquote('a.js'), unquote('"caf\\303\\251 \\"x\\".js"'), unquote('"a\\tb"')]).toEqual(['a.js', 'café "x".js', 'a\tb'])
  })
})

describe('what was read before', () => {
  it('is kept by its content, and not asked for again', async () => {
    const { bridge: app } = fakeBridge({}, { base64: true })
    const one = repo.commit(FIRST)
    const keep = new Keep(app)
    const seen = []
    const state = await scan({ git, keep, commit: one, work: (done, all) => seen.push([done, all]) })
    expect(seen[0]).toEqual([0, 3])
    expect(seen.at(-1)).toEqual([3, 3])
    expect(state.manifests.get('README.md').about).toBe('A shop that sells things to people.')
    await keep.saving

    bridge.asked.length = 0
    const again = await scan({ git, keep: new Keep(app), commit: one })
    expect(linksIn(again)).toEqual(linksIn(state))
    expect(bridge.asked).not.toContain('blobs')

    const two = repo.commit({ 'src/cart.js': "import './price.js'\n", 'src/price.js': '' })
    const next = new Keep(app)
    expect(linksIn(await scan({ git, keep: next, commit: two }))).toEqual(['src/cart.js -> src/price.js', 'src/main.js -> src/cart.js'])
    expect(linksIn(await scan({ git, keep: next, commit: one }))).toEqual(['src/main.js -> src/cart.js'])
  })
  it('is read again where it cannot be read, is of an older version, or has no room', async () => {
    const commit = repo.commit(FIRST)
    const { bridge: app, paths, put } = fakeBridge({}, { base64: true })
    await new Keep(app).place()
    const read = async () => {
      const keep = new Keep(app)
      const { files } = await scan({ git, keep, commit })
      await keep.saving
      return files.size
    }
    expect(await read()).toBe(2)
    const [there] = paths()
    expect(there).toMatch(/^read\/\w+\/facts-0\.bin$/)
    for (const said of [new Uint8Array([1, 2, 3]), await pack({ form: 1, all: { x: 1 } })]) {
      put(there, said)
      bridge.asked.length = 0
      expect(await read()).toBe(2)
      expect(bridge.asked).toContain('blobs')
    }
    app.files.put = async () => Promise.reject(new Error('full'))
    app.files.list = async () => Promise.reject(new Error('there is none yet'))
    expect(await read()).toBe(2)
  })
  it('of many projects goes when there is no room, the one written the longest ago first', async () => {
    const { bridge: app, paths } = fakeBridge({}, { base64: true })
    const keepOf = async (root, all, room) => {
      const keep = new Keep({ ...app, project: { get: async () => ({ root }) } }, { room })
      for (const [name, facts] of Object.entries(all)) keep.set(name, facts)
      await keep.save()
      return keep
    }
    const noise = Array.from({ length: 300 }, (_, i) => Math.sin(i))
    for (const root of ['/a', '/b', '/c']) await keepOf(root, { one: noise }, 1e6)
    const three = paths()
    expect(three).toHaveLength(3)
    const { size } = (await app.files.list({ folder: '~own', path: 'read', deep: true })).entries.find(({ dir }) => !dir)
    await keepOf('/b', { two: noise }, size * 2.5)
    const [a, b, c] = ['/a', '/b', '/c'].map((root) => `read/${hash(root)}/facts-0.bin`)
    expect(paths()).toEqual([b, c].sort())
    expect(three).toContain(a)
  })
  it('leaves nothing of a larger one before, and nothing in the store, where it stood once', async () => {
    const { bridge: app, paths, put } = fakeBridge({}, { base64: true })
    await app.store.set({ key: 'facts', scope: 'project', value: { form: 8, pieces: 1 } })
    await app.store.set({ key: 'facts.0', scope: 'project', value: 'x' })
    await app.store.set({ key: 'steps', scope: 'project', value: { list: [], at: 0 } })
    const keep = new Keep(app)
    put(`${await keep.place()}/facts-1.bin`, new Uint8Array([1]))
    put(`${await keep.place()}/past-1.bin`, new Uint8Array([1]))
    keep.set('one', { lines: 1 })
    await keep.save()
    expect(paths().map((path) => path.split('/').at(-1))).toEqual(['facts-0.bin', 'past-1.bin'])
    expect((await app.store.keys({ scope: 'project' })).keys).toEqual(['steps'])
  })
  it('is packed and unpacked whole, under short names', async () => {
    const value = { a: 'ä'.repeat(50_000), b: [1, null] }
    const packed = await pack(value)
    expect(packed.length).toBeLessThan(2000)
    expect(await unpack(packed)).toEqual(value)
    expect(key('0123456789abcdef0123', 'a/b.ts')).toBe('0123456789abcdefts')
    expect(key('0123456789abcdef0123', 'a/package.json')).toBe('0123456789abcdef.package.json')
    expect(hash('a')).not.toBe(hash('b'))
  })
  it('stops when it is told to', async () => {
    const commit = repo.commit(FIRST)
    const stop = new AbortController()
    stop.abort(new Error('enough'))
    await expect(scan({ git, keep: new Keep(fakeBridge({}, { base64: true }).bridge), commit, signal: stop.signal })).rejects.toThrow('enough')
  })
})

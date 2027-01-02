import { describe, expect, it } from 'vitest'
import schema from '../../../internal/extensions/schema.json'
import { cardDiff, cardLines, commandLine } from './extension-card'
import type { Asks } from './extensions'

const asks: Asks = {
  permissions: { runs: true, notify: true, programs: ['gh', 'glab'], hosts: ['api.github.com'], folders: ['docs'] },
  actions: {
    view: { title: 'View a pull request', run: ['gh', 'pr', 'view', '{number}', '--json', 'title'] },
    comment: { title: 'Comment', run: ['gh', 'pr', 'comment', '{number}', '--body-file', '-'], stdin: 'body', changes: true, cwd: 'project' },
    close: { title: 'Close it', run: ['glab', 'mr', 'close', "it's {n}"], changes: true, destructive: true, cwd: 'none' },
  },
  secrets: { token: { title: 'A token', header: 'Authorization', prefix: 'Bearer ', hosts: ['api.github.com'] } },
  on: [{ event: 'run.ended', when: { outcome: 'done' }, act: 'view', title: 'Show the pull request' }],
}
const programs = { gh: '/usr/bin/gh', glab: '' }

describe('the consent card', () => {
  it('says each thing it asks for, programs by their full path, actions by their command line', () => {
    const lines = cardLines(asks, programs)
    expect(lines.map((l) => [l.kind, l.text, l.code ?? '', l.tone ?? ''])).toEqual([
      ['runs', 'See forge’s runs, their tasks and the picked project', '', ''],
      ['notify', 'Put notifications in the bell', '', ''],
      ['program', 'Run gh, only as its actions below say', '/usr/bin/gh', ''],
      ['program', 'Run glab, which is not on PATH here', 'glab', ''],
      ['host', 'Reach api.github.com over https', 'https://api.github.com', ''],
      ['folder', 'Read and write docs in the picked project', 'docs', ''],
      ['action', 'Close it: asks you first, with this line, in an empty folder', "glab mr close 'it'\\''s {n}'", 'destructive'],
      ['action', 'Comment: asks you first, with this line, in the picked project', '/usr/bin/gh pr comment {number} --body-file - < {body}', 'changes'],
      ['action', 'View a pull request: runs at once, in the picked project', '/usr/bin/gh pr view {number} --json title', 'reads'],
      ['secret', 'Keep a secret, A token, that you type in; it goes only in the Authorization header to api.github.com', '', ''],
      ['trigger', 'When a run ends, if its outcome is done: Show the pull request', 'view', ''],
    ])
  })

  it('says that it reads the projects that are not picked', () => {
    const [line, ...others] = cardLines({ permissions: { projects: 'read' } })
    expect([line.kind, line.text, others]).toEqual(['projects', 'Read your other projects in the app too, not only the picked one: with the actions below that change nothing, and in the folders listed here', []])
    expect(cardDiff({ permissions: {} }, { permissions: { projects: 'read' } }).map(({ kind, change }) => [kind, change])).toEqual([['projects', 'new']])
  })

  it('says which program of this computer it talks to, each call, and which of them ask first', () => {
    const lines = cardLines({
      permissions: {},
      secrets: { key: { title: 'Its key', header: 'Authorization', local: 'ollama' } },
      local: [
        {
          id: 'ollama',
          title: 'Ollama',
          about: 'It writes the drawings',
          port: 11434,
          optional: true,
          probe: { path: '/api/version', has: 'version' },
          calls: [
            { method: 'POST', path: '/api/chat', title: 'Write', stream: true },
            { method: 'POST', path: '/api/pull', title: 'Fetch a model', stream: true, changes: true },
            { method: 'DELETE', path: '/api/blobs/*', changes: true },
          ],
        },
      ],
    })
    expect(lines.map((l) => [l.kind, l.text, l.code ?? '', l.tone ?? ''])).toEqual([
      ['secret', 'Keep a secret, Its key, that you type in; it goes only in the Authorization header to Ollama on this computer', '', ''],
      [
        'local',
        'Talk to Ollama on this computer, port 11434, while you run it. It writes the drawings. What Ollama does with what it hears is up to Ollama. It works without it, too.',
        '127.0.0.1:11434',
        '',
      ],
      ['call', 'Write: goes at once', 'POST /api/chat', 'reads'],
      ['call', 'Fetch a model: asks you first, each time', 'POST /api/pull', 'changes'],
      ['call', 'DELETE /api/blobs/*: asks you first, each time', 'DELETE /api/blobs/*', 'destructive'],
    ])
  })

  it('names run control and each control in words', () => {
    const lines = cardLines({ permissions: { runs: 'control', controls: ['control.answer', 'handoff.note'] } })
    expect(lines.map((l) => l.text)).toEqual([
      'See forge’s runs and the picked project, and ask to control runs: each control opens the confirm dialog first',
      'Ask to answer a task’s question',
      'Ask to write a note to a run’s handoff',
    ])
  })

  it('names each tool an AI may call, and whether it asks first', () => {
    const lines = cardLines({
      permissions: { programs: ['git'] },
      actions: { list: { title: 'List the tags', run: ['git', 'tag', '--list'] }, tag: { title: 'Tag a commit', run: ['git', 'tag', '{name}'], changes: true } },
      tools: { tags: { action: 'list', description: 'x' }, tag: { action: 'tag', title: 'Tag HEAD', description: 'y' } },
    }).filter((l) => l.kind === 'tool')
    expect(lines.map((l) => [l.text, l.code])).toEqual([
      ['Your AI may call Tag HEAD (it asks you first, as the extension does)', 'tag'],
      ['Your AI may call List the tags (it runs at once)', 'tags'],
    ])
  })

  it('says which kinds of files it opens wherever they are', () => {
    const lines = cardLines({ permissions: { files: { read: ['png', 'jpg', 'svg'], write: ['svg'] } }, app: { icon: 'box', open: 'main', opens: ['svg'] } })
    expect(lines.map((l) => [l.kind, l.text, l.code ?? ''])).toEqual([
      ['folder', 'Read and change every .svg file of the picked project, wherever it is', '*.svg'],
      ['folder', 'Read every .png or .jpg file of the picked project, wherever it is', '*.png *.jpg'],
      ['app', 'Have an icon of its own on the bar and a page that fills the window', ''],
      ['app', 'Be offered where the app shows a .svg file, to open it', ''],
    ])
  })

  it('says that it reads the project’s stylesheets and token files, and which those are', () => {
    const lines = (read: string[]) => cardLines({ permissions: { files: { read } } }).map((l) => [l.text, l.code])
    expect(lines(['png', 'css', 'scss', 'tokens'])).toEqual([
      ['Read every .png file of the picked project, wherever it is', '*.png'],
      ['Read the stylesheets and token files of the picked project, wherever they are', '*.css *.scss *.tokens *.tokens.json tokens.json theme.json *.resolver.json tailwind.config.*'],
    ])
    expect(lines(['less'])).toEqual([['Read the stylesheets of the picked project, wherever they are', '*.less']])
    expect(lines(['tokens'])[0][0]).toBe('Read the token files of the picked project, wherever they are')
  })

  it('is empty for an extension that asks for nothing', () => {
    expect(cardLines({ permissions: {}, actions: null, secrets: null, on: null })).toEqual([])
    expect(cardLines(undefined)).toEqual([])
  })

  it('marks what is new since it was allowed, and what it no longer asks for', () => {
    const allowed: Asks = { permissions: { runs: true, programs: ['gh'] }, actions: { view: asks.actions!.view } }
    const now: Asks = {
      permissions: { runs: true, programs: ['gh', 'git'] },
      actions: { view: { ...asks.actions!.view, changes: true } },
    }
    const lines = cardDiff(allowed, now, { gh: '/usr/bin/gh', git: '/usr/bin/git' })
    expect(lines.map((l) => [l.change ?? '', l.text])).toEqual([
      ['', 'See forge’s runs, their tasks and the picked project'],
      ['', 'Run gh, only as its actions below say'],
      ['new', 'Run git, only as its actions below say'],
      ['new', 'View a pull request: asks you first, with this line, in the picked project'],
      ['gone', 'View a pull request: runs at once, in the picked project'],
    ])
  })

  it('has a changed command once, with what is different, and not as a new one and one that is gone', () => {
    const list = { title: 'List them', run: ['gh', 'pr', 'list', '--state', 'open', '--limit', '30', '--repo', '{repo}', '--json', 'number,title'], timeout: 20 }
    const now = { title: 'List the open ones', run: list.run.map((word) => (word === '30' ? '50' : word)), timeout: 30 }
    const [line, ...others] = cardDiff({ actions: { list } }, { actions: { list: now } }, { gh: '/usr/bin/gh' })
    expect(others).toEqual([])
    expect(line).toMatchObject({ change: 'other', text: 'List the open ones: runs at once, in the picked project', code: '/usr/bin/gh pr list --state open --limit 50 --repo {repo} --json number,title' })
    expect(line.differs).toEqual([
      { what: 'Its command', command: true, was: '… --limit 30 --repo …', now: '… --limit 50 --repo …' },
      { what: 'What it is called', was: 'List them', now: 'List the open ones' },
      { what: 'Seconds it may take', was: '20', now: '30' },
    ])
    const [typed] = cardDiff({ actions: { list } }, { actions: { list: { ...list, stdin: 'text' } } })
    expect(typed.differs).toEqual([{ what: 'Its command', command: true, was: '… number,title', now: '… number,title < {text}' }])
  })

  it('has an action that no longer asks first, or runs elsewhere, as a new one, and the one you allowed as gone', () => {
    const run = ['make', 'clean']
    const was: Asks = { actions: { a: { title: 'A', run, changes: true }, b: { title: 'B', run, cwd: 'none' }, c: { title: 'C', run } }, paths: { make: '/usr/bin/make' } }
    const now: Asks = { actions: { a: { title: 'A', run }, b: { title: 'B', run }, c: { title: 'C', run: ['make', 'all'] } }, paths: { make: '/usr/bin/make' } }
    const told = (asks: Asks) => cardDiff(was, asks).map((l) => `${l.change} ${l.text}`)
    expect(told(now)).toEqual([
      'new A: runs at once, in the picked project',
      'new B: runs at once, in the picked project',
      'other C: runs at once, in the picked project',
      'gone A: asks you first, with this line, in the picked project',
      'gone B: runs at once, in an empty folder',
    ])
    expect(told({ ...now, paths: { make: '/tmp/make' } }).filter((line) => line.includes(' C:'))).toEqual(['new C: runs at once, in the picked project', 'gone C: runs at once, in the picked project'])
  })

  it('has everything else with a name once, too, however it is called now', () => {
    const agents = { helper: { title: 'Helper', file: 'agents/helper.md' } }
    const page = { handler: 'page' as const, description: 'Draws.' }
    const file = { path: 'a.onnx', url: 'https://huggingface.co/a.onnx', sha256: 'aa', size: 2_000_000 }
    const was: Asks = {
      app: { icon: 'pen', title: 'Design', open: 'canvas' },
      agents,
      chats: [{ id: 'helper', title: 'Helper', agent: 'helper' }],
      tools: { draw: { ...page, title: 'Draw' } },
      pieces: [{ id: 'mark', slot: 'runs.row', kind: 'mark', title: 'Rules' }],
      models: [{ id: 'small', title: 'Small', license: 'MIT', files: [file] }],
    }
    const now: Asks = {
      app: { ...was.app!, title: 'Drawing' },
      agents: { helper: { ...agents.helper, skills: ['pictures'] } },
      chats: was.chats,
      tools: { draw: { ...page, title: 'Draw it' }, look: { ...page, title: 'Look' } },
      pieces: [{ ...was.pieces![0], title: 'Checks' }],
      models: [{ ...was.models![0], files: [{ ...file, size: 3_000_000 }] }],
    }
    expect(cardDiff(was, now).map((l) => [l.kind, l.change, ...(l.differs ?? []).map((d) => `${d.what}: ${d.was} > ${d.now}`)])).toEqual([
      ['tool', 'other', 'What it is called: Draw > Draw it'],
      ['tool', 'new'],
      ['app', 'other', 'What it is called: Design > Drawing'],
      ['agent', 'other', 'Its skills: undefined > pictures'],
      // The chat's own words are the same, and there is one more tool that it may use.
      ['chat', 'other', 'What this line says: … your project and uses 1 tool of the extension > … your project and uses 2 tools of the extension'],
      ['piece', 'other', 'What it is called: Rules > Checks'],
      ['model', 'other', 'Its files: 2000000 > 3000000'],
    ])
  })

  it('says what is different behind a line that reads as before', () => {
    const tool = { handler: 'page' as const, title: 'Export a model', description: 'Writes a .glb with all its objects, which every browser opens. It lies beside the model, unless you say another file.', changes: 'document' as const, input: { type: 'object', properties: { name: { type: 'string' }, as: { enum: ['glb', 'stl'] } }, required: ['name'] } }
    const chat = { id: 'modeller', title: 'Modeller', agent: 'modeller', starters: ['Build a lantern', 'Build a bench'] }
    const agents = { modeller: { title: 'Modeller', file: 'agents/modeller.md' } }
    const now = {
      agents,
      tools: { export: { ...tool, description: 'Writes a .glb with all its objects, which every browser opens. It goes where your game has it, unless you say another file.', timeout: 300, input: { type: 'object', properties: { name: { type: 'string', description: 'The model' }, as: { enum: ['glb', 'stl', 'gif'] }, file: { type: 'string', description: 'Another place' } }, required: ['name'] } } },
      chats: [{ ...chat, starters: ['Build a lantern', 'Build a street'] }],
    }
    const lines = cardDiff({ agents, tools: { export: tool }, chats: [chat] }, now)
    expect(lines.map((l) => [l.change, l.kind])).toEqual([['other', 'tool'], [undefined, 'agent'], ['other', 'chat']])
    expect(lines[0].differs).toEqual([
      { what: 'What your AI is told about it', was: '… every browser opens. It lies beside the model, unless you say another file.', now: '… every browser opens. It goes where your game has it, unless you say another file.' },
      { what: 'What your AI is told about “name”', now: 'The model' },
      { what: 'What it takes as “as”', now: 'gif' },
      { what: 'It takes “file” now', now: 'Another place' },
      { what: 'Seconds it may take', now: '300' },
    ])
    expect(lines[2].differs).toEqual([{ what: 'What it offers to ask', was: 'Build a bench', now: 'Build a street' }])
    expect(cardDiff(now, { ...now, chats: [{ starters: ['Build a lantern', 'Build a street'], agent: 'modeller', title: 'Modeller', id: 'modeller' }] }).some((l) => l.change)).toBe(false)
  })

  it('leaves out no part that counts, by its name in the file where it has no words of its own', () => {
    const run = { title: 'View it', run: ['gh', 'view', '{n}'], fields: { n: { pattern: '^[0-9]+$' } } }
    const piece = { id: 'mark', slot: 'runs.row', kind: 'mark' as const, title: 'Rules', state: true, height: 200 }
    const model = { id: 'svg', title: 'Unlimited-SVG', license: 'MIT', files: [{ path: 'a.onnx', url: 'https://huggingface.co/a.onnx', sha256: 'aa', size: 2_000_000 }] }
    const was: Asks = { actions: { view: run }, pieces: [piece], models: [model] }
    const now: Asks = { actions: { view: { ...run, fields: { n: { pattern: '.*' } } } }, pieces: [{ ...piece, state: false, height: 300 }], models: [{ ...model, files: [{ ...model.files[0], sha256: 'bb' }] }] }
    expect(cardDiff(was, now).map((l) => [l.kind, l.change, ...(l.differs ?? []).map((d) => `${d.what}: ${d.was} > ${d.now}`)])).toEqual([
      ['action', 'other', 'What may stand for {n}: ^[0-9]+$ > .*'],
      ['piece', 'other', 'state: true > false', 'Its height: 200 > 300'],
      ['model', 'other', 'Its files: aa > bb'],
    ])
  })

  it('shows a program PATH now finds elsewhere as a new line, with its actions', () => {
    const allowed: Asks = { permissions: { programs: ['gh'] }, actions: { view: asks.actions!.view }, paths: { gh: '/usr/bin/gh' } }
    const now: Asks = { ...allowed, paths: { gh: '/home/me/bin/gh' } }
    const lines = cardDiff(allowed, now, { gh: '/home/me/bin/gh' })
    expect(lines.map((l) => [l.change ?? '', l.code])).toEqual([
      ['new', '/home/me/bin/gh'],
      ['new', '/home/me/bin/gh pr view {number} --json title'],
      ['gone', '/usr/bin/gh'],
      ['gone', '/usr/bin/gh pr view {number} --json title'],
    ])
  })

  it('says when the app cannot tell which actions of a program change something', () => {
    const lines = cardLines({ permissions: { programs: ['gh', 'jq'] }, paths: { gh: '/usr/bin/gh', jq: '/usr/bin/jq' } }, undefined, ['jq'])
    expect(lines.map((l) => l.text)).toEqual([
      'Run gh, only as its actions below say',
      'Run jq, only as its actions below say. The app does not know jq’s commands, so it cannot tell which of them change something: it asks you first only for the ones the extension marks',
    ])
  })

  it('says where its panels show when it names a role or a scope, by their titles', () => {
    const panels = [
      { id: 'prs', title: 'Pull requests', page: 'prs.html' },
      { id: 'detail', title: 'GitHub detail', page: 'detail.html' },
    ]
    const now: Asks = { places: { prs: { role: 'main', scope: 'project' }, detail: { role: 'detail' } } }
    expect(cardLines(now, undefined, [], panels).map((l) => l.text)).toEqual(['Show GitHub detail in the detail pane', 'Show Pull requests as a tab on every project page, given that project'])
    expect(cardDiff({}, now, undefined, [], panels).every((l) => l.change === 'new')).toBe(true)
  })

  it('says what makes it an app: its page, agents, chats, pieces, models, and what its frame may use', () => {
    const lines = cardLines({
      capabilities: ['wasm', 'fullscreen'],
      app: { title: 'Design', icon: 'pen', open: 'canvas' },
      tools: {
        add_frame: { handler: 'page', title: 'Add a frame', description: 'x', changes: 'document' },
        read_page: { handler: 'page', title: 'Read a page', description: 'y' },
      },
      agents: { designer: { title: 'Designer', file: 'agents/designer.md', skills: ['skills/web'] } },
      chats: [{ id: 'chat', title: 'Designer', agent: 'designer' }],
      pieces: [{ id: 'open', slot: 'run.header', kind: 'key', title: 'Open in Design', open: 'canvas' }],
      models: [
        {
          id: 'svg',
          title: 'Unlimited-SVG',
          license: 'MIT',
          files: [
            { path: 'a.onnx', url: 'https://huggingface.co/a.onnx', sha256: 'aa', size: 2_000_000_000 },
            { path: 'b.onnx', url: 'https://huggingface.co/b.onnx', sha256: 'bb', size: 600_000_000 },
          ],
        },
      ],
    })
    expect(lines.map((l) => [l.kind, l.text])).toEqual([
      ['tool', 'Your AI may call Add a frame (it changes the extension’s own documents at once, and you can undo it there)'],
      ['tool', 'Your AI may call Read a page (it only reads, at once)'],
      ['app', 'Have an icon of its own on the bar, Design, and a page that fills the window'],
      ['agent', 'Bring an agent, Designer, with its instructions and 1 skill of its own'],
      ['chat', 'Have a chat, Designer, where Designer answers on the harness you pick: it reads your project and uses 2 tools of the extension'],
      ['piece', 'Put a key, Open in Design: the strip at the top of a run\'s page'],
      ['model', 'Ask you to get the model Unlimited-SVG, 2.6 GB from huggingface.co. It runs on this computer'],
      ['capability', 'Run compiled code (WebAssembly) inside its own page'],
      ['capability', 'Fill the screen when you ask it to'],
    ])
  })

  it('has words for every capability that a manifest may name', () => {
    const lines = cardLines({ capabilities: schema.properties.capabilities.items.enum })
    expect(lines).toHaveLength(9)
    for (const { text, code } of lines) expect(text, code).not.toBe(`Use ${code}`)
  })

  it('says where a panel that names no role shows by its home', () => {
    const panels = [
      { id: 'notes', title: 'Notes', page: 'notes.html', home: 'right' as const },
      { id: 'log', title: 'Log', page: 'log.html', home: 'bottom' as const },
      { id: 'prs', title: 'Pull requests', page: 'prs.html' },
    ]
    const now: Asks = { places: { notes: { scope: 'project' }, log: { scope: 'run' }, prs: { scope: 'project' } } }
    expect(cardLines(now, undefined, [], panels).map((l) => l.text)).toEqual([
      'Show Log in the drawer',
      'Show Notes in the detail pane',
      'Show Pull requests as a tab on every project page, given that project',
    ])
  })

  it('writes an argument a shell would split in quotes', () => {
    expect(commandLine({ title: 't', run: ['git', 'log', '--format=%h %s', ''] })).toBe("git log '--format=%h %s' ''")
  })
})

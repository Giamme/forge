// The list of extensions under Manage, and the two ways to get more: from the index and a new one.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/components/ui/toast'
import { extension, MANIFEST, showManage } from '@/test/extensions'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const GITHUB = extension()
const CI = extension({ key: 'user:ci', id: 'ci', name: 'CI', state: 'on', about: 'The workflows of the picked project.', manifest: { ...MANIFEST, panels: [{ id: 'runs', title: 'Runs', page: 'r.html', role: 'main' as const, scope: 'project' as const }] } })
const DRAFT = extension({
  key: 'dev:/w/draft',
  id: 'draft',
  name: 'Draft',
  source: 'dev',
  state: 'problems',
  problems: [{ file: 'forge-extension.json', field: '/name', problem: 'it is missing', fix: 'add a name' }],
})

describe('the list of extensions', () => {
  it('lists each by where it comes from, with what it is for, what it adds and its state', async () => {
    const h = await showManage([CI, GITHUB, DRAFT])
    expect(screen.getByText('One waits for your OK: nothing of it runs until you have read what it asks for.')).toBeInTheDocument()
    const nav = screen.getByRole('navigation', { name: 'Extensions' })
    expect(within(nav).getAllByRole('region').map((r) => r.getAttribute('aria-label'))).toEqual(['Being written', 'Yours'])
    const row = (name: string) => within(screen.getByRole('navigation', { name: 'Extensions' })).getByRole('link', { name }).closest('li')!
    expect(row('CI')).toHaveTextContent('The workflows of the picked project.')
    expect(row('CI')).toHaveTextContent('1 tab on project pages')
    expect(within(row('CI')).getByText('On')).toBeInTheDocument()
    expect(row('Draft')).toHaveTextContent('Has problems')

    // A row goes to the extension's page; so does the key that says what to do there.
    fireEvent.click(within(row('Draft')).getByRole('button', { name: 'See what is wrong: Draft' }))
    expect(h.store.address().path).toEqual(['extensions', 'manage', 'draft'])
    act(() => void h.store.go('#/extensions/manage'))
    fireEvent.click(within(row('GitHub')).getByRole('button', { name: 'Read what it asks: GitHub' }))
    expect(screen.getByRole('region', { name: 'GitHub asks to' })).toBeInTheDocument()
    act(() => void h.store.go('#/extensions/manage'))
    fireEvent.click(within(row('CI')).getByRole('link', { name: 'CI' }))
    expect(screen.getByRole('heading', { name: 'CI' })).toBeInTheDocument()
  })

  it('turns one on and off from its row, and says why it could not', async () => {
    const off = extension({ key: 'user:tagger', id: 'tagger', name: 'Tagger', state: 'off' })
    const h = await showManage([CI, off], { routes: { 'POST /app/extensions/enable': { status: 409, body: { error: { code: 'changed', message: 'Tagger asks for more now' } } } } })
    fireEvent.click(screen.getByRole('button', { name: 'Turn off CI' }))
    await waitFor(() => expect(h.posted('/app/extensions/disable')).toEqual([{ key: 'user:ci', project: '' }]))
    expect(h.store.address().path).toEqual(['extensions', 'manage']) // the row's key is not the row's link
    fireEvent.click(screen.getByRole('button', { name: 'Turn on Tagger' }))
    await waitFor(() => expect(h.posted('/app/extensions/enable')).toEqual([{ key: 'user:tagger', project: '' }]))
  })

  it('changes nothing in read-only mode', async () => {
    await showManage([CI, GITHUB], { status: { read_only: true } })
    expect(screen.getByRole('button', { name: 'Turn off CI' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Read what it asks: GitHub' })).toBeEnabled()
  })

  it('says how to get one when there is none', async () => {
    const h = await showManage([])
    expect(screen.getByText('No extensions yet')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Copy: forge dash ext new NAME' })).toBeInTheDocument()
    fireEvent.click(within(screen.getByRole('region', { name: 'Get more' })).getByRole('link', { name: /^New extension/ }))
    expect(h.store.address().query.get).toBe('new')
    expect(screen.getByRole('form', { name: 'New extension' })).toBeInTheDocument()
  })
})

describe('from the index', () => {
  const commit = 'c'.repeat(40)
  const TAGGER = { id: 'tagger', name: 'Tagger', about: 'Tags a commit.', repo: 'Giamme/forge', path: 'examples/tagger', commit, license: 'MIT', permissions: { runs: 'read', programs: ['git'] }, changes: ['tag'] }
  const index = (extensions: unknown[]) => ({ url: 'https://raw.githubusercontent.com/Giamme/forge-skills/main/extensions.json', at: '2026-12-20T12:00:00Z', extensions })
  const at = '#/extensions/manage?get=index'

  it('lists the index with what each asks for, and installs one to show its own card', async () => {
    const h = await showManage([extension({ state: 'on' })], {
      at,
      routes: {
        'GET /app/extensions/index': index([TAGGER, { id: 'github', name: 'GitHub', repo: 'acme/github', path: '.', commit, installed: 'user:github', current: true }]),
        'POST /app/extensions/install': extension({ key: 'user:tagger', id: 'tagger', name: 'Tagger' }),
      },
    })
    const asks = await screen.findByRole('list', { name: 'What Tagger asks for' })
    expect(asks).toHaveTextContent('git')
    expect(asks).toHaveTextContent('Run git, with no command but those on its card')
    expect(asks).toHaveTextContent('Ask you first, with its exact command, before: tag')
    expect(screen.getByText('Nothing: it shows its panels and nothing else')).toBeInTheDocument() // the other one
    expect(screen.getByText(/Giamme\/forge\/examples\/tagger at ccccccc · MIT/)).toBeInTheDocument()
    expect(screen.getByText('Installed')).toBeInTheDocument()
    expect(screen.queryByLabelText('Find in the index')).toBeNull() // two need no field to find one
    fireEvent.click(screen.getByRole('button', { name: 'Install Tagger' }))
    await waitFor(() => expect(h.posted('/app/extensions/install')).toEqual([{ id: 'tagger' }]))
    await waitFor(() => expect(h.store.address().path).toEqual(['extensions', 'manage', 'tagger']))
    h.list([extension({ state: 'on' }), extension({ key: 'user:tagger', id: 'tagger', name: 'Tagger' })])
    expect(screen.getByRole('region', { name: 'Tagger asks to' })).toBeInTheDocument()
  })

  it('says how an installed one stands to it, and goes to its page', async () => {
    const own = (id: string) => extension({ key: `user:${id}`, id, name: id, state: 'on' })
    const listed = (id: string, more: object) => ({ ...TAGGER, id, name: id, installed: `user:${id}`, ...more })
    const h = await showManage([own('same'), own('older'), own('mine')], {
      at,
      routes: { 'GET /app/extensions/index': index([listed('same', { current: true }), listed('older', {}), listed('mine', { elsewhere: true })]) },
    })
    expect(await screen.findByText('Installed')).toBeInTheDocument()
    expect(screen.getByText('Installed, and the index has an update')).toBeInTheDocument()
    expect(screen.getByText('Installed from elsewhere')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Go to older' }))
    expect(h.store.address().path).toEqual(['extensions', 'manage', 'older'])
  })

  it('says of one for a newer forge that it needs that, and offers no install of it', async () => {
    const own = extension({ key: 'user:here', id: 'here', name: 'here', state: 'on' })
    const h = await showManage([own], {
      at,
      routes: { 'GET /app/extensions/index': index([{ ...TAGGER, newer: true }, { ...TAGGER, id: 'here', name: 'here', installed: 'user:here', newer: true }]) },
    })
    expect(await screen.findByText('Needs a newer Forge')).toBeInTheDocument()
    expect(screen.getByText('Installed. Its update needs a newer Forge')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Go to here' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Install/ })).toBeNull()
    fireEvent.click(screen.getAllByRole('link', { name: 'Update Forge' })[0])
    expect(h.store.address().path).toEqual(['settings', 'about'])
  })

  it('says in the row of one why it could not be installed', async () => {
    await showManage([], {
      at,
      routes: {
        'GET /app/extensions/index': index([TAGGER, { ...TAGGER, id: 'other', name: 'Other' }]),
        'POST /app/extensions/install': () => new Response(JSON.stringify({ error: 'the commit is not there' }), { status: 502 }),
      },
    })
    fireEvent.click(await screen.findByRole('button', { name: 'Install Other' }))
    expect(screen.getByRole('button', { name: 'Installing Other' })).toBeDisabled()
    const why = await screen.findByRole('alert')
    expect(why).toHaveTextContent('The commit is not there.')
    expect(why.closest('li')).toHaveTextContent('Other')
  })

  it('shows what a model weighs and its license before the install, the programs it talks to and its tools, and the examples last', async () => {
    const IMAGINE = {
      ...{ id: 'imagine', name: 'Imagine', about: 'Draws.', repo: 'Giamme/forge', path: 'dash/extensions/imagine', commit, license: 'MIT', permissions: { runs: 'read' }, capabilities: ['own-files'], tools: 14 },
      models: [{ id: 'bonsai', title: 'Bonsai Image 4B', license: 'Apache-2.0', size: 3_867_865_900, hosts: ['huggingface.co'], home: 'https://huggingface.co/bonsai', needs: ['gpu'], memory: 3900 }],
      local: [{ id: 'comfyui', title: 'ComfyUI', about: 'Draws with the models you have there.', port: 8188, optional: true }],
    }
    await showManage([], { at, routes: { 'GET /app/extensions/index': index([{ ...TAGGER, tags: ['git', 'example'] }, IMAGINE]) } })
    const asks = await screen.findByRole('list', { name: 'What Imagine asks for' })
    expect(asks).toHaveTextContent('Keep up to 2 GB of files of its own on this computer')
    const entry = asks.closest<HTMLElement>('dl')!.closest('li')!
    expect(entry).toHaveTextContent('Bonsai Image 4B, 3.9 GB')
    expect(entry).toHaveTextContent('Apache-2.0 · needs a graphics card the browser can use (WebGPU) · takes about 3.9 GB of memory while it works · from huggingface.co')
    expect(within(entry).getByRole('link', { name: 'About the model' })).toHaveAttribute('href', 'https://huggingface.co/bonsai')
    expect(entry).toHaveTextContent('ComfyUI on this computer, while you run it. It works without it, too')
    expect(entry).toHaveTextContent('Gets 14 tools')
    const examples = screen.getByRole('region', { name: 'Examples to learn from' })
    expect(within(examples).getByText('Tagger')).toBeInTheDocument()
    expect(entry.compareDocumentPosition(examples)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  })

  it('says in a notice that one is installed, or why not, to somebody who is on another page by then', async () => {
    const add = vi.spyOn(toast, 'add').mockReturnValue('')
    let end = (_answer: unknown) => {}
    const h = await showManage([], {
      at,
      routes: { 'GET /app/extensions/index': index([TAGGER]), 'POST /app/extensions/install': () => new Promise((resolve) => (end = resolve)) },
    })
    const install = async (answer: unknown) => {
      act(() => void h.store.go(at))
      fireEvent.click(await screen.findByRole('button', { name: 'Install Tagger' }))
      act(() => void h.store.go('#/runs/all'))
      await act(async () => end(answer))
      expect(h.store.address().path).toEqual(['runs', 'all'])
    }
    await install(new Response(JSON.stringify({ error: 'the commit is not there' }), { status: 502 }))
    expect(add).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'Tagger was not installed', description: 'The commit is not there.' }))
    await install(extension({ key: 'user:tagger', id: 'tagger', name: 'Tagger' }))
    expect(add).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'Tagger is installed: read what it asks for' }))
    act(() => add.mock.lastCall![0].actionProps!.onClick!(undefined as never))
    expect(h.store.address().path).toEqual(['extensions', 'manage', 'tagger'])
    act(() => h.store.back())
    await waitFor(() => expect(h.store.address().path).toEqual(['runs', 'all'])) // the page they were on is kept
  })

  it('finds one by name or by what it does once there are many, and closes to the list', async () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ ...TAGGER, id: `n${i}`, name: `Number ${i}`, about: i === 4 ? 'Draws graphs.' : 'Counts.' }))
    const h = await showManage([], { at, routes: { 'GET /app/extensions/index': index(many) } })
    fireEvent.change(await screen.findByLabelText('Find in the index'), { target: { value: 'graph' } })
    expect(screen.getAllByRole('button', { name: /^Install/ })).toEqual([screen.getByRole('button', { name: 'Install Number 4' })])
    fireEvent.change(screen.getByLabelText('Find in the index'), { target: { value: 'nothing like it' } })
    expect(screen.getByText('Nothing in the index has those words.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(h.store.address()).toEqual({ path: ['extensions', 'manage'], query: {} })
    expect(screen.getByText('No extensions yet')).toBeInTheDocument()
  })

  it('says in words that nothing answered, and brings the list with Try again', async () => {
    const reach = 'GitHub cannot be reached. This computer seems to be offline, or GitHub is down (no such host)'
    const away = () => new Response(JSON.stringify({ error: 'the index of extensions could not be read', detail: `the index of extensions could not be read: ${reach}` }), { status: 502 })
    const again = vi.fn(async (): Promise<unknown> => away())
    await showManage([], { at, routes: { 'GET /app/extensions/index': away, 'GET /app/extensions/index?refresh=1': again } })
    expect(await screen.findByText('The index could not be read')).toBeInTheDocument()
    expect(screen.getByRole('alert').textContent).toBe(`${reach}.`)
    expect(screen.queryByRole('button', { name: 'Read it again' })).toBeNull() // one key for it is enough
    const key = screen.getByRole('button', { name: 'Try again' })
    key.focus()
    fireEvent.click(key)
    expect(key).toHaveTextContent('Trying…')
    expect(screen.queryByText('Reading the index.')).toBeNull()
    await waitFor(() => expect(key).toHaveTextContent('Try again'))
    expect(key).toHaveFocus()
    again.mockImplementation(async () => ({ ...index([TAGGER]), note: reach }))
    fireEvent.click(key)
    expect(await screen.findByRole('button', { name: 'Install Tagger' })).toBeInTheDocument()
    expect(screen.getByText(`The index could not be read just now, so this is the copy from earlier: ${reach}.`)).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Read it again' })).toHaveFocus())
  })
})

describe('from a repository', () => {
  const at = '#/extensions/manage?get=from'
  const TIDES = extension({ key: 'user:tides', id: 'tides', name: 'Tides' })
  const refuse = (status: number, body: object) => new Response(JSON.stringify(body), { status })
  const field = () => screen.getByLabelText('Repository or folder')

  it('gets the one named, and goes to its card', async () => {
    const h = await showManage([], { at, routes: { 'POST /app/extensions/install': TIDES } })
    expect(screen.getByRole('button', { name: 'Get it' })).toBeDisabled()
    fireEvent.change(field(), { target: { value: ' acme/tides@v2 ' } })
    fireEvent.submit(screen.getByRole('form', { name: 'From a repository' }))
    await waitFor(() => expect(h.posted('/app/extensions/install')).toEqual([{ from: 'acme/tides@v2' }]))
    await waitFor(() => expect(h.store.address().path).toEqual(['extensions', 'manage', 'tides']))
    h.list([TIDES])
    expect(screen.getByRole('region', { name: 'Tides asks to' })).toBeInTheDocument()
    act(() => void h.store.go(at))
    expect(field()).toHaveValue('') // it is there: the next one is another
  })

  it('asks which one, where the repository has several', async () => {
    const found = [
      { path: 'extensions/tides', id: 'tides', name: 'Tides' },
      { path: 'extensions/moon', id: 'moon' },
    ]
    const h = await showManage([], {
      at,
      routes: { 'POST /app/extensions/install': (body: { path?: string }) => (body.path ? TIDES : refuse(422, { error: 'the extension was not installed', detail: 'acme/many has no extension at its root; it has 2', found })) },
    })
    fireEvent.change(field(), { target: { value: 'acme/many' } })
    fireEvent.click(screen.getByRole('button', { name: 'Get it' }))
    const which = await screen.findByRole('region', { name: 'Which one' })
    expect(within(which).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Tidesextensions/tidesGet it', 'moonextensions/moonGet it'])
    fireEvent.click(within(which).getByRole('button', { name: 'Get Tides' }))
    await waitFor(() => expect(h.posted('/app/extensions/install')).toEqual([{ from: 'acme/many' }, { from: 'acme/many', path: 'extensions/tides' }]))
    await waitFor(() => expect(h.store.address().path).toEqual(['extensions', 'manage', 'tides']))
  })

  it('puts it in the place of one installed only when told to, and says why it could not get one', async () => {
    const h = await showManage([TIDES], {
      at,
      routes: {
        'POST /app/extensions/install': (body: { from: string; replace?: boolean }) =>
          body.from === 'acme/gone' ? refuse(502, { error: 'the extension was not installed', detail: 'there is no public repository acme/gone' }) : body.replace ? TIDES : refuse(409, { error: 'the extension was not installed', detail: 'installed already' }),
      },
    })
    fireEvent.change(field(), { target: { value: 'acme/gone' } })
    fireEvent.click(screen.getByRole('button', { name: 'Get it' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('There is no public repository acme/gone')
    fireEvent.change(field(), { target: { value: '/work/tides' } })
    expect(screen.queryByRole('alert')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Get it' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Put this one in its place' }))
    await waitFor(() => expect(h.posted('/app/extensions/install').at(-1)).toEqual({ from: '/work/tides', replace: true }))
    await waitFor(() => expect(h.store.address().path).toEqual(['extensions', 'manage', 'tides']))
  })
})

describe('a new extension', () => {
  const at = '#/extensions/manage?get=new'
  const draft = extension({ key: 'dev:/drafts/ci-board', id: 'ci-board', name: 'CI board', source: 'dev', draft: true, dir: '/drafts/ci-board' })
  const form = () => within(screen.getByRole('form', { name: 'New extension' }))
  const describeIt = (name: string, what: string) => {
    fireEvent.change(form().getByLabelText('Name'), { target: { value: name } })
    fireEvent.change(form().getByLabelText('What it does'), { target: { value: what } })
  }

  it('starts with a harness, the description typed in for the user to send, and goes to the page of the draft', async () => {
    const h = await showManage([], {
      at,
      routes: { 'POST /app/extensions/new': draft, 'POST /app/harnesses/claude/sessions': { id: 't9', title: 'claude · ci-board', dir: '/drafts/ci-board', harness: 'claude', running: true } },
    })
    const beside = vi.spyOn(h.store, 'openPanelBeside').mockImplementation(() => {})
    // The form asks for the harnesses once it is open.
    h.event('harnesses', { harnesses: [{ id: 'claude', binary: 'claude', state: 'ready', channel: 'npm', skill: 'linked', models: null }] })
    const start = form().getByRole('button', { name: 'Start with claude' })
    expect(start).toBeDisabled()
    describeIt('CI board', 'Shows the workflows\nand their runs.')
    fireEvent.click(start)
    await waitFor(() => expect(h.posted('/app/harnesses/claude/sessions')).toHaveLength(1))
    expect(h.posted('/app/extensions/new')).toEqual([{ name: 'CI board', template: 'panel' }])
    const [session] = h.posted('/app/harnesses/claude/sessions') as { dir: string; typed: string }[]
    expect(session.dir).toBe('/drafts/ci-board')
    expect(session.typed).toContain('Shows the workflows and their runs.')
    expect(session.typed).toContain('/drafts/ci-board/.forge-skill/SKILL.md')
    expect(session.typed).not.toMatch(/\n/)
    await waitFor(() => expect(beside).toHaveBeenCalledWith('terminals'))
    expect(h.store.address().path).toEqual(['extensions', 'manage', 'ci-board'])
  })

  it('starts an app from its own starter, and says so to the AI that builds it', async () => {
    const board = extension({ key: 'dev:/drafts/whiteboard', id: 'whiteboard', name: 'Whiteboard', source: 'dev', draft: true, dir: '/drafts/whiteboard' })
    const h = await showManage([], { at, routes: { 'POST /app/extensions/new': board } })
    h.event('harnesses', { harnesses: [] })
    expect(form().getByRole('radio', { name: /^A panel/ })).toBeChecked()
    fireEvent.click(form().getByRole('radio', { name: /^An app/ }))
    expect(form().getByLabelText('What it does')).toHaveAttribute('placeholder', expect.stringContaining('whiteboard'))
    describeIt('Whiteboard', 'Sticky notes.')
    fireEvent.click(form().getByRole('button', { name: 'Make the folder and copy the prompt' }))
    const prompt = (await form().findByRole('textbox', { name: /prompt/ })) as HTMLTextAreaElement
    expect(h.posted('/app/extensions/new')).toEqual([{ name: 'Whiteboard', template: 'app' }])
    expect(prompt.value).toContain("forge's starter of an app")
  })

  it('stays half described while another page shows, until it is started or cancelled', async () => {
    const h = await showManage([], { at })
    describeIt('CI board', 'Shows the work')
    h.comeBack()
    h.list([])
    expect(form().getByLabelText('Name')).toHaveValue('CI board')
    expect(form().getByLabelText('What it does')).toHaveValue('Shows the work')
    fireEvent.click(form().getByRole('button', { name: 'Cancel' }))
    expect(h.store.address()).toEqual({ path: ['extensions', 'manage'], query: {} })
    act(() => void h.store.go(at))
    expect(form().getByLabelText('Name')).toHaveValue('')
  })

  it('makes the folder and gives the prompt for an AI elsewhere, then goes to its page', async () => {
    const h = await showManage([], { at, routes: { 'POST /app/extensions/new': draft } })
    h.event('harnesses', { harnesses: [] })
    describeIt('CI board', 'Shows the workflows.')
    fireEvent.click(form().getByRole('button', { name: 'Make the folder and copy the prompt' }))
    const prompt = (await form().findByRole('textbox', { name: /prompt/ })) as HTMLTextAreaElement
    expect(prompt.value).toContain('/drafts/ci-board')
    expect(prompt.value).toContain('Shows the workflows.')
    expect(form().queryByRole('button', { name: 'Make the folder and copy the prompt' })).toBeNull()
    fireEvent.click(form().getByRole('button', { name: 'Go to its page' }))
    expect(h.store.address().path).toEqual(['extensions', 'manage', 'ci-board'])
  })
})

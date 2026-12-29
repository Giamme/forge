// The diff (E8): each finding under the line it names, the keys that move between files and findings,
// the sources, a long diff drawn only where it shows, and a finding in the inspector opening the diff
// at its line.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { syncPanels, type Extension } from '@/lib/extensions'
import type { FinalReviewSummary, RunDetail } from '@/lib/forge'
import { diffDetail, diffFile, diffFinding } from '@/test/diffs'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import { execution, finding, runDetail, task, taskChecks, taskDetail } from '@/test/runs'
import { contextOf } from '@/workbench/extension-frames'
import DiffPanel from './diff'
import InspectorPanel from './inspector'

afterEach(() => {
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

const TASK_DIFF = '/api/runs/k1/tasks/token-model/diff'

function review(over: Partial<FinalReviewSummary>): FinalReviewSummary {
  return {
    name: 'final-review-1765902000-4242',
    source: 'review',
    at: 1_765_902_000,
    published: true,
    verdict: 'FAIL',
    state: 'done',
    spec: 'opus',
    threshold: 'P2',
    outdated: false,
    merged_since: [],
    findings: null,
    execution: 'qa-f',
    started: null,
    ended: null,
    duration_s: null,
    ...over,
  }
}

async function open(routes: Record<string, unknown>, { run = runDetail(), url = TASK_DIFF as string | null, task = null as string | null } = {}) {
  const values: Record<string, unknown> = { selection: { run: 'k1', task } }
  if (url) values.diff = { run: 'k1', url }
  const h = await renderPanel(<DiffPanel />, { values, routes })
  h.send('run:k1', run)
  return h
}

const region = () => screen.getByRole('region', { name: /^Diff of/ })
const files = () => within(screen.getByRole('navigation', { name: 'Changed files' })).getAllByRole('button')
const currentFile = () => files().find((b) => b.getAttribute('aria-current') === 'true')?.textContent
const currentFinding = () => document.querySelector('[role="note"][aria-current="true"]')?.getAttribute('data-finding')

describe('Diff', () => {
  it('shows each finding under the line it names, and the ones on no changed line apart', async () => {
    await open({ [TASK_DIFF]: diffDetail() })
    await screen.findByRole('region', { name: 'Diff of 2 files, 4 findings' })
    // Pinned to new line 40: right after that line.
    const pinned = screen.getByRole('note', { name: 'Finding P1: a missing status file raises instead of reading as PENDING.' })
    const before = pinned.parentElement!.previousElementSibling!.firstElementChild as HTMLElement
    expect(before).toHaveAttribute('data-line', '40')
    expect(before).toHaveAttribute('data-sign', '+')
    expect(before).toHaveTextContent('40+added: # A task without a status file has not started.')
    expect(within(pinned).getByText('review, try 2 · opus:xhigh · confirmed')).toBeInTheDocument()
    expect(within(pinned).getByText(/The read is not wrapped/)).toBeInTheDocument() // its details
    // On a file of the diff, outside its changed lines: under the file's header, with why.
    const outside = screen.getByRole('note', { name: /a huge wave number/ })
    expect(outside).toHaveTextContent('ui/reader.py:88 · line outside the changed hunks')
    expect(outside.parentElement!.previousElementSibling).toHaveTextContent('ui/reader.py')
    // On no file of this diff: first of all.
    const loose = screen.getByRole('note', { name: /encoded slash/ })
    expect(loose).toHaveTextContent('ui/server.py:55 · file not in this diff')
    expect(loose.parentElement!.previousElementSibling).toBeNull()
    // The files, each with its findings and its lines added and removed.
    expect(files().map((b) => b.textContent)).toEqual(['reader.py2+4−1', 'test_reader.py1+3'])
    expect(within(screen.getByRole('list', { name: 'In ui/tests' })).getByRole('button')).toHaveAttribute('title', 'ui/tests/test_reader.py')
    expect(within(files()[0]).getByLabelText('2 findings')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'ui/tests/test_reader.py' }).parentElement).toHaveTextContent('New file')
  })

  it('draws a letter that does not show by its number, underlines one that looks like another, and says which files have some', async () => {
    const files = diffDetail().files
    files[0].hunks[0].lines[3] = "+        if (is_admin\u202e \u2066): p\u0430y()"
    files.push(diffFile({ old: null, new: 'ui/\u202egnp.py', status: 'added', type: 'program', hunks: [] }))
    await open({ [TASK_DIFF]: diffDetail({ files, findings: [] }) })
    const diff = await screen.findByRole('region', { name: 'Diff of 3 files' })
    const line = diff.querySelector('[data-line="40"][data-sign="+"]') as HTMLElement
    expect(line).toHaveTextContent('added: if (is_adminU+202E U+2066): p\u0430y()')
    expect(within(line).getByText('U+202E')).toHaveAttribute('title', expect.stringContaining('turns the letters around it'))
    expect(within(line).getByText('\u0430')).toHaveClass('underline')
    expect(within(line).getByText('\u0430')).toHaveAttribute('title', 'U+0430, of another alphabet: it only looks like a')
    const notes = within(diff).getAllByRole('note').map((note) => note.textContent)
    expect(notes).toEqual([
      expect.stringMatching(/^Some letters in it do not show, or turn the words around them: U\+202E and U\+2066\./),
      expect.stringMatching(/^Some letters in it are of another alphabet/),
      expect.stringContaining('U+202E.'),
    ])
    expect(within(diff).getByRole('heading', { name: 'ui/U+202Egnp.py' })).toBeInTheDocument()
    // Over all of them, which files: one press goes there.
    expect(within(diff).getByText(/^Letters that do not show, or look like others/)).toHaveTextContent('are in reader.py and <U+202E>gnp.py.')
    fireEvent.click(within(diff).getByRole('button', { name: '<U+202E>gnp.py' }))
    expect(currentFile()).toBe('<U+202E>gnp.py, letters that do not show or look like others+4−1')
  })

  it('goes to the next and previous file with n and p, and finding with j and k', async () => {
    await open({ [TASK_DIFF]: diffDetail() })
    await screen.findByRole('region', { name: /^Diff of/ })
    expect(currentFile()).toMatch(/^reader\.py/)
    fireEvent.keyDown(region(), { key: 'n' })
    expect(currentFile()).toMatch(/^test_reader\.py/)
    fireEvent.keyDown(region(), { key: 'n' }) // the last file stays
    expect(currentFile()).toMatch(/^test_reader\.py/)
    fireEvent.keyDown(region(), { key: 'p' })
    expect(currentFile()).toMatch(/^reader\.py/)
    // j: the first finding from the file in view, then on in the order they show.
    fireEvent.keyDown(region(), { key: 'j' })
    expect(currentFinding()).toBe('qa-2:1')
    fireEvent.keyDown(region(), { key: 'j' })
    expect(currentFinding()).toBe('qa-2:0')
    fireEvent.keyDown(region(), { key: 'j' })
    expect(currentFinding()).toBe('qa-2:3')
    expect(currentFile()).toMatch(/^test_reader\.py/) // the finding's file
    fireEvent.keyDown(region(), { key: 'k' })
    expect(currentFinding()).toBe('qa-2:0')
    // A key with a modifier, or typed in a field, is not the diff's.
    fireEvent.keyDown(region(), { key: 'n', ctrlKey: true })
    expect(currentFile()).toMatch(/^reader\.py/)
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Task' }), { key: 'n' })
    expect(currentFile()).toMatch(/^reader\.py/)
    // A click in the list goes to that file.
    await userEvent.click(files()[1])
    expect(currentFile()).toMatch(/^test_reader\.py/)
    // So does a pick in the bar, which stands in for the list where there is no room for one.
    const picker = screen.getByRole('combobox', { name: 'File' })
    expect(picker).toHaveDisplayValue('ui/tests/test_reader.py')
    await userEvent.selectOptions(picker, 'ui/reader.py')
    expect(currentFile()).toMatch(/^reader\.py/)
    expect(picker).toHaveDisplayValue('ui/reader.py')
  })

  it('folds a file to its findings, and starts a very long one folded', async () => {
    const lines = Array.from({ length: 1200 }, (_, i) => `+line ${i + 1}`)
    const long = diffFile({ old: null, new: 'ui/data.json', status: 'added', additions: 1200, deletions: 0, hunks: [{ old_start: 0, old_lines: 0, new_start: 1, new_lines: 1200, section: null, lines }] })
    const odd = diffFile({ old: 'ui/run.sh', new: 'ui/run.sh', mode: ['100644', '100755'], additions: 0, deletions: 0, hunks: [] })
    const detail = diffDetail()
    await open({ [TASK_DIFF]: { ...detail, files: [detail.files[0], long, odd], findings: detail.findings.slice(0, 1).map((f) => ({ ...f, pin: { ...f.pin!, file: 0 } })) } })
    await screen.findByRole('region', { name: 'Diff of 3 files, 1 finding' })
    // The files of a folder stand in the order of their names, and so do their lines beside them.
    expect(files().map((b) => b.textContent)).toEqual(['data.json+1,200', 'reader.py1+4−1', 'run.sh'])
    expect(document.querySelectorAll('[data-sign]')).toHaveLength(9)
    expect(screen.getByRole('button', { name: 'ui/data.json' })).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByRole('heading', { name: 'ui/run.sh' }).parentElement).toHaveTextContent('ui/run.shMade executable')
    expect(screen.queryByRole('button', { name: 'ui/run.sh' })).toBeNull() // it has no lines to fold
    // Folded by hand, a file keeps what its reviewer said.
    await userEvent.click(screen.getByRole('button', { name: 'ui/reader.py' }))
    expect(document.querySelectorAll('[data-sign]')).toHaveLength(0)
    expect(screen.getByRole('note', { name: /a missing status file raises/ })).toBeInTheDocument()
    expect(screen.getByText('9 lines')).toBeInTheDocument()
    await userEvent.click(within(screen.getByText('9 lines')).getByRole('button', { name: 'Show them' }))
    expect(document.querySelectorAll('[data-sign]')).toHaveLength(9)
  })

  it('says which file and finding of how many is in view, and steps through them by hand', async () => {
    await open({ [TASK_DIFF]: diffDetail() })
    const inFiles = within(await screen.findByRole('group', { name: 'The files of this diff' }))
    const inFindings = within(screen.getByRole('group', { name: 'The findings of this diff' }))
    expect(inFiles.getByText('File 1 of 2')).toBeInTheDocument()
    expect(inFiles.getByRole('button', { name: 'Previous file' })).toBeDisabled()
    expect(inFindings.getByText('4 findings')).toBeInTheDocument() // none is picked yet
    await userEvent.click(inFiles.getByRole('button', { name: 'Next file' }))
    expect(inFiles.getByText('File 2 of 2')).toBeInTheDocument()
    expect(inFiles.getByRole('button', { name: 'Next file' })).toBeDisabled()
    expect(currentFile()).toMatch(/^test_reader\.py/)
    await userEvent.click(inFindings.getByRole('button', { name: 'Next finding' }))
    expect(inFindings.getByText(/^Finding \d of 4$/)).toBeInTheDocument()
    expect(currentFinding()).toBe('qa-2:3') // the first one from the file in view
  })

  it('opens on the whole run, and switches to what a final review read and to a task and its diffs', async () => {
    const base = runDetail()
    // The task's steps, its reviewer's among them: an execution's diff is its task's.
    base.tasks[0] = { ...base.tasks[0], executions: [...base.tasks[0].executions, execution({ id: 'qa-1', role: 'qa' })] }
    const run: RunDetail = runDetail({
      tasks: base.tasks,
      final_reviews: [
        review({ outdated: true, merged_since: ['tests'] }),
        review({ name: 'integrate-1765901800-4300', source: 'integrate', published: false, at: 1_765_901_800 }),
      ],
    })
    const whole = { kind: 'run', id: 'k1', which: null, execution: null, attempt: null, file: null }
    const h = await open(
      {
        '/api/runs/k1/diff': diffDetail({ source: whole, sources: [], files: [diffFile()], findings: [] }),
        '/api/runs/k1/files': {
          run: 'k1',
          files: [{ path: 'ui/reader.py', dir: 'ui', planned_by: [], touched_by: ['token-model', 'tests'], drift_by: [], conflict_by: [] }],
          planned_dirs: [],
          tasks: [],
          truncated: false,
          warnings: [],
        },
        '/api/runs/k1/final-reviews/final-review-1765902000-4242/diff': diffDetail({ source: { ...whole, kind: 'final_review', id: 'final-review-1765902000-4242', which: 'reviewed', execution: 'qa-f' } }),
        [TASK_DIFF]: diffDetail(),
        '/api/runs/k1/executions/qa-1/diff': diffDetail({
          source: { kind: 'execution', id: 'qa-1', which: 'reviewed', execution: 'qa-1', attempt: 1, file: null },
          files: [diffFile()],
          findings: [],
        }),
      },
      { run, url: null },
    )
    await screen.findByRole('region', { name: 'Diff of 1 file' })
    const source = screen.getByRole('group', { name: 'Diff source' })
    expect(within(source).getByRole('button', { name: 'Whole run' })).toHaveAttribute('aria-pressed', 'true')
    const asOf = screen.getByRole('combobox', { name: 'As of' })
    expect(asOf).toHaveValue('')
    expect(within(asOf).getAllByRole('option').map((o) => o.textContent?.replace(/,.*·/, ' ·'))).toEqual(['As it is now', 'Final review · asks for changes', 'Review on the way in · asks for changes'])
    // Who changed a file, and only their part of it.
    expect(await screen.findByRole('button', { name: 'tests' })).toHaveAttribute('title', 'Show only what tests changed')
    await userEvent.click(screen.getByRole('button', { name: 'token-model' }))
    expect(await screen.findByRole('region', { name: 'Diff of 2 files, 4 findings' })).toBeInTheDocument()
    expect(h.saved.get('diff')).toEqual({ run: 'k1', url: TASK_DIFF })
    await userEvent.click(within(source).getByRole('button', { name: 'Whole run' }))
    await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'As of' }), 'final-review-1765902000-4242')
    expect(await screen.findByRole('region', { name: 'Diff of 2 files, 4 findings' })).toBeInTheDocument()
    expect(screen.getByText('Merged after this review read it: tests.')).toBeInTheDocument()
    expect(h.saved.get('diff')).toEqual({ run: 'k1', url: '/api/runs/k1/final-reviews/final-review-1765902000-4242/diff' })
    await userEvent.click(within(source).getByRole('button', { name: 'By task' }))
    expect(screen.getByRole('combobox', { name: 'Task' })).toHaveValue('token-model')
    const which = screen.getByRole('combobox', { name: 'Which diff' })
    expect(within(which).getAllByRole('option').map((o) => o.textContent)).toEqual(['Latest try', 'The try before', 'Try 1 as reviewed · asks for changes'])
    await userEvent.selectOptions(which, 'qa-1')
    expect(await screen.findByRole('region', { name: 'Diff of 1 file' })).toBeInTheDocument()
    expect(h.saved.get('diff')).toEqual({ run: 'k1', url: '/api/runs/k1/executions/qa-1/diff' })
    expect(screen.getByRole('combobox', { name: 'Task' })).toHaveValue('token-model') // the review's task
  })

  it('opens at the picked task’s changes where the repository has moved, or at those that merged last, and says why there is no whole once asked', async () => {
    const whole = { kind: 'run', id: 'k1', which: null, execution: null, attempt: null, file: null }
    const routes = {
      '/api/runs/k1/diff': diffDetail({ available: false, reason: 'the repository is not there', source: whole, sources: [], files: [], findings: [] }),
      [TASK_DIFF]: diffDetail(),
      '/api/runs/k1/tasks/docs/diff': diffDetail(),
    }
    const run = runDetail({ tasks: [task({ merged_at: 100 }), task({ id: 'docs', merged_at: 200 }), task({ id: 'tests', status: 'RUNNING', merged_at: null })] })
    for (const [picked, shown] of [['token-model', 'token-model'], ['tests', 'docs'], [null, 'docs']]) {
      await open(routes, { run, url: null, task: picked })
      expect(await screen.findByRole('region', { name: 'Diff of 2 files, 4 findings' })).toBeInTheDocument()
      expect(screen.getByRole('combobox', { name: 'Task' })).toHaveValue(shown)
      if (picked) cleanup()
    }
    await userEvent.click(screen.getByRole('button', { name: 'Whole run' }))
    expect(await screen.findByText('Its work is not in the repository any more')).toBeInTheDocument()
  })

  it('offers the extension that is for the kind of its file', async () => {
    const h = await open({ [TASK_DIFF]: diffDetail() })
    await screen.findByRole('region', { name: /^Diff of/ })
    const app = { title: 'Reader', icon: 'eye', open: 'main', opens: ['py'] }
    const panels = [{ id: 'main', title: 'Reader', page: 'index.html', role: 'main' as const }]
    const reads: Extension = { key: 'user:reader', id: 'reader', name: 'Reader', source: 'user', trust: 'folder', state: 'on', hash: 'x', problems: [], frame: '/ext/reader/KEY/', manifest: { forge_dash_extension: 1, id: 'reader', name: 'Reader', panels, app } }
    await waitFor(() => expect(JSON.stringify(h.ws.sent)).toContain('"extensions"'))
    expect(screen.queryByRole('button', { name: 'Open in Reader' })).toBeNull()
    syncPanels([reads])
    h.event('extensions', { dir: '/x', extensions: [reads] })
    const opened = vi.spyOn(h.store, 'openPanel').mockImplementation(() => {})
    await userEvent.click(await screen.findByRole('button', { name: 'Open in Reader' }))
    await waitFor(() => expect(opened).toHaveBeenCalledWith('ext.reader.main'))
    expect(contextOf('user:reader', 'main')?.context).toMatchObject({ file: 'ui/reader.py', run: 'k1', task: 'token-model' })
    syncPanels([])
  })

  it('stays at a file one goes to where the diff ends before that is at its top', async () => {
    // jsdom has no layout: each row is 20 px high, and the scroller 100 px.
    const row = (el: HTMLElement) => el.hasAttribute('data-index')
    const spies = [
      vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) {
        return row(this) ? Number(this.dataset.index) * 20 : 0
      }),
      vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
        return row(this) ? 20 : 100
      }),
      vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(100),
      vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) {
        return this.querySelectorAll(':scope > [data-index]').length * 20
      }),
    ]
    try {
      const short = (name: string) => diffFile({ old: null, new: name, status: 'added', hunks: [{ old_start: 0, old_lines: 0, new_start: 1, new_lines: 1, section: null, lines: ['+a'] }] })
      await open({ [TASK_DIFF]: diffDetail({ files: ['a.svg', 'b.svg', 'c.svg'].map(short), findings: [] }) })
      await screen.findByRole('region', { name: 'Diff of 3 files' })
      // Nor does it scroll: it goes no further than its end, and tells of it, as a browser does.
      const box = region()
      let top = 0
      Object.defineProperty(box, 'scrollTop', {
        get: () => top,
        set: (to: number) => {
          top = Math.min(to, box.scrollHeight - box.clientHeight)
          fireEvent.scroll(box)
        },
      })
      const frames = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
      expect(box.scrollHeight).toBeGreaterThan(100)
      for (const [at, name] of [[2, 'c.svg'], [1, 'b.svg']] as const) {
        await userEvent.click(files()[at])
        await frames()
        expect(currentFile()).toMatch(name)
      }
      // From there on it follows the scroll again.
      box.scrollTop = 0
      await waitFor(() => expect(currentFile()).toMatch('a.svg'))
    } finally {
      for (const spy of spies) spy.mockRestore()
    }
  })

  it('says why there is no diff, and offers the changes that merged last', async () => {
    const mine = '/api/runs/k1/tasks/tests/diff'
    const source = { kind: 'task', id: 'tests', which: 'current', execution: null, attempt: 2, file: 'tasks/tests/changes.diff' }
    const h = await open(
      { [mine]: diffDetail({ available: false, reason: 'no changes.diff', source, files: [], findings: [], bytes: null, warnings: ['tasks/tests: 1 file skipped'] }), [TASK_DIFF]: diffDetail() },
      { url: mine },
    )
    expect(await screen.findByText('No changes yet')).toBeInTheDocument()
    expect(screen.getByText('tests is at work. Its changes show here once they go to review.')).toBeInTheDocument()
    expect(screen.getByText('tasks/tests: 1 file skipped')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: "Show token-model's changes" }))
    expect(await screen.findByRole('region', { name: /^Diff of/ })).toBeInTheDocument()
    expect(h.saved.get('diff')).toEqual({ run: 'k1', url: TASK_DIFF })
  })

  it('says of a task that changed no file that it did not, with the changes that merged last', async () => {
    const mine = '/api/runs/k1/tasks/docs/diff'
    const source = { kind: 'task', id: 'docs', which: 'current', execution: null, attempt: 1, file: 'tasks/docs/changes.diff' }
    const h = await open({ [mine]: diffDetail({ source, files: [], findings: [], bytes: 0 }), [TASK_DIFF]: diffDetail() }, { url: mine })
    expect(await screen.findByText('No file changed')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: "Show token-model's changes" }))
    expect(await screen.findByText(/^File 1 of/)).toBeInTheDocument()
    act(() => h.store.selection.pickDiff({ run: 'k1', url: mine }))
    expect(await screen.findByText('No file changed')).toBeInTheDocument()
    expect(screen.queryByText(/^File 1 of/)).toBeNull() // that was the other one's place
  })

  it('draws only the lines in view of a long diff', async () => {
    // jsdom has no layout: the scroller says it is 400 px high, and each drawn row 20.
    const height = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(400)
    const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800)
    const tall = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(200_000)
    const box = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.hasAttribute('data-index') ? 20 : 400
    })
    // Nor does jsdom scroll: the scroller keeps what it is told.
    const own = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollTo')
    HTMLElement.prototype.scrollTo = function (this: HTMLElement, options?: ScrollToOptions | number) {
      if (typeof options === 'object') this.scrollTop = options.top ?? 0
    } as typeof HTMLElement.prototype.scrollTo
    try {
      const lines = Array.from({ length: 5000 }, (_, i) => `+line ${i + 1}`)
      const long = diffDetail({
        files: [diffFile({ old: null, new: 'big.txt', status: 'added', additions: 5000, deletions: 0, hunks: [{ old_start: 0, old_lines: 0, new_start: 1, new_lines: 5000, section: null, lines }] })],
        findings: [diffFinding({ id: 'qa-2:9', location: 'big.txt:4000', pin: { file: 0, path: 'big.txt', line: 4000, side: 'new', hunk: 0, index: 3999 } })],
      })
      await open({ [TASK_DIFF]: long })
      await screen.findByRole('region', { name: 'Diff of 1 file, 1 finding' })
      const drawn = () => document.querySelectorAll('[data-sign]').length
      expect(drawn()).toBeGreaterThan(5)
      expect(drawn()).toBeLessThan(120)
      // j goes to the finding far down: it is the spot even before it is drawn.
      fireEvent.keyDown(region(), { key: 'j' })
      await waitFor(() => expect(region().scrollTop).toBeGreaterThan(70_000)) // some 4,000 rows of 20 px down
      fireEvent.scroll(region())
      await waitFor(() => expect(currentFinding()).toBe('qa-2:9')) // drawn now that it is in view
    } finally {
      if (own) Object.defineProperty(HTMLElement.prototype, 'scrollTo', own)
      else delete (HTMLElement.prototype as Partial<HTMLElement>).scrollTo
      tall.mockRestore()
      height.mockRestore()
      width.mockRestore()
      box.mockRestore()
    }
  })

  it('opens at a finding the inspector names', async () => {
    const executionDiff = diffDetail({ source: { kind: 'execution', id: 'qa-2', which: 'reviewed', execution: 'qa-2', attempt: 2, file: null } })
    const h = await renderPanel(
      <>
        <InspectorPanel />
        <DiffPanel />
      </>,
      {
        values: { selection: { run: 'k1', task: 'token-model' } },
        routes: {
          '/api/runs/k1/tasks/token-model': taskDetail({
            reviews: [
              {
                kind: 'primary',
                execution: 'qa-2',
                attempt: 2,
                spec: 'opus:xhigh',
                verdict: 'FAIL',
                state: 'done',
                findings: [finding({ location: 'ui/reader.py:40', summary: '- [P1][CONFIRMED] ui/reader.py:40 — a missing status file raises.' })],
                tests: null,
              },
            ],
          }),
          '/api/runs/k1/tasks/token-model/checks': taskChecks(),
          '/api/runs/k1/diff': diffDetail(),
          '/api/runs/k1/executions/qa-2/diff': executionDiff,
        },
      },
    )
    const openPanel = vi.spyOn(h.store, 'openPanel')
    h.send('run:k1', runDetail())
    await screen.findByRole('region', { name: /^Diff of/ })
    expect(screen.getByText('A missing status file raises.')).toBeInTheDocument() // the inspector words it without its head
    await userEvent.click(await screen.findByRole('button', { name: 'Open ui/reader.py:40 in the diff' }))
    expect(openPanel).toHaveBeenCalledWith('diff')
    await waitFor(() => expect(currentFinding()).toBe('qa-2:0'))
    expect(h.saved.get('diff')).toEqual({ run: 'k1', url: '/api/runs/k1/executions/qa-2/diff' })
    // The place was gone to once: the selection forgets it.
    expect(h.store.selection.getDiff()).toMatchObject({ finding: null, file: null })
  })
})

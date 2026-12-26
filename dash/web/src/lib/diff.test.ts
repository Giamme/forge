// The diff's model: rows numbered as git numbers them, each finding after the line it names, and the
// sources an endpoint names.
import { describe, expect, it } from 'vitest'
import { diffDetail, diffFile } from '@/test/diffs'
import { execution, partTask, runDetail, splitTask, task } from '@/test/runs'
import { cutShort, defaultDiff, DiffDetail, diffModel, diffURL, fileWords, FIRST, foldedFiles, foldersOf, inFolders, insteadOf, lastMerged, noDiff, oddOf, oddWords, placeOf, reviewLabel, reviewWords, taskDiff, taskFor, whereOf } from './diff'
import type { Task } from './forge'
import { problemsOf } from './shape'

describe('diffModel', () => {
  it('numbers lines as git does and puts each finding after the line it names', () => {
    const model = diffModel(diffDetail())
    const text = model.rows.map((row) => {
      switch (row.kind) {
        case 'file':
          return `file ${row.file}`
        case 'hunk':
          return row.text
        case 'line':
          return `${row.number ?? ''}${row.sign}`
        case 'finding':
          return `finding ${row.finding.id}`
        case 'folded':
          return `${row.lines} lines`
        default:
          return row.text
      }
    })
    expect(text).toEqual([
      'finding qa-2:2', // on no file of this diff: first
      'file 0',
      'finding qa-2:1', // on the file, outside its changed lines: under its header
      '@@ -38,5 +38,8 @@ def _tasks(reader):',
      '38 ',
      '39 ',
      '40-',
      '40+',
      'finding qa-2:0', // pinned to new line 40
      '41+',
      '42+',
      '43+',
      '44 ',
      '45 ',
      'file 1', // a new file is one part: nothing to name
      '1+',
      '2+',
      'finding qa-2:3',
      '3+',
    ])
    expect(model.fileRow).toEqual([1, 14])
    expect(model.findings.map((f) => f.id)).toEqual(['qa-2:2', 'qa-2:1', 'qa-2:0', 'qa-2:3'])
    expect(model.count).toEqual([2, 1])
    expect(model.worst).toEqual(['P1', 'P3'])
  })

  it('says what of a file is not here, and when the diff has no end', () => {
    const detail = diffDetail({ findings: [], truncated: true })
    const [first, second] = detail.files
    const notes = (files: DiffDetail['files']) => diffModel({ files, findings: [] }).rows.flatMap((row) => (row.kind === 'note' ? [row.text] : []))
    expect(notes([first, second])).toEqual([])
    expect(notes([first, { ...second, truncated: true }])).toEqual(['Its longest lines are cut at 2,000 characters.'])
    expect(notes([{ ...first, truncated: true, additions: 900 }])).toEqual(['The rest of this file is not here: the diff is longer than 20,000 lines.'])
    // A file that is cut says so itself.
    expect(cutShort({ ...detail, truncated: false })).toBeNull()
    expect(cutShort({ ...detail, files: [{ ...first, truncated: true }] })).toBeNull()
    expect(cutShort(detail)).toMatch(/its end is not here/)
    expect(cutShort({ ...detail, bytes: 9_000_000, files: [{ ...first, truncated: true }] })).toMatch(/its end is not here/)
    expect(cutShort({ ...detail, files: Array.from({ length: 300 }, () => first) })).toBe('Only the first 300 files are here.')
  })

  it('says what happened to a file besides its lines', () => {
    const bare = { additions: 0, deletions: 0, hunks: [] }
    expect(fileWords(diffFile())).toBe('')
    expect(fileWords(diffFile({ status: 'added', old: null }))).toBe('new file')
    expect(fileWords(diffFile({ ...bare, status: 'added', old: null }))).toBe('new file, empty')
    expect(fileWords(diffFile({ ...bare, status: 'added', old: null, binary: true }))).toBe('new file, binary')
    expect(fileWords(diffFile({ ...bare, mode: ['100644', '100755'] }))).toBe('made executable')
    expect(fileWords(diffFile({ mode: ['100755', '100644'], status: 'renamed' }))).toBe('renamed, no longer executable')
    expect(fileWords(diffFile({ ...bare, mode: ['100644', '120000'] }))).toBe('mode 100644 to 120000')
  })

  it('says what its lines do not say of themselves', () => {
    expect(fileWords(diffFile({ status: 'added', old: null, type: 'link' }))).toBe('new link, its line is where it leads')
    expect(fileWords(diffFile({ status: 'deleted', new: null, type: 'link' }))).toBe('deleted link')
    expect(fileWords(diffFile({ type: 'submodule' }))).toBe('submodule, its line is the commit it stands at')
    expect(fileWords(diffFile({ status: 'added', old: null, type: 'program' }))).toBe('new file, executable')
    expect(fileWords(diffFile({ type: 'program' }))).toBe('') // it was one before
    expect(fileWords(diffFile({ type: 'program', mode: ['100644', '100755'] }))).toBe('made executable')
    expect(fileWords(diffFile({ ends: { now: 'crlf', only: true } }))).toBe('only the ends of its lines changed: CR LF now, as on Windows')
    expect(fileWords(diffFile({ ends: { now: 'lf', only: false } }))).toBe('its lines end in LF now, not CR LF as on Windows')
  })

  it('finds the letters of a file that do not show or look like others, in what stays of it or is new', () => {
    const of = (lines: string[], over = {}) => oddOf(diffFile({ hunks: [{ old_start: 1, old_lines: 9, new_start: 1, new_lines: 9, section: null, lines }], ...over }))
    expect(of([' a', '-b\u200b', '+c'])).toBeNull() // one that goes
    expect(of([' \ufeffimport a', '+b'])).toBeNull() // the mark that begins many a file
    expect(of(['-\ufeffimport a', '+\ufeffimport b'])).toBeNull()
    expect(of([' a', '+\ufeffimport a'])).toEqual({ hidden: ['U+FEFF'], alike: false })
    expect(of([' a\u200b', '+\u202eb\u202e', '+const p\u0430y = 1'])).toEqual({ hidden: ['U+200B', 'U+202E'], alike: true })
    expect(of([' a'], { new: 'src/p\u0430y\u202egnp.sh' })).toEqual({ hidden: ['U+202E'], alike: true })
    expect(oddWords({ hidden: ['U+202E'], alike: false })).toEqual([expect.stringMatching(/^Some letters in it do not show, or turn the words around them: U\+202E\. A line can do other than it says/)])
    expect(oddWords({ hidden: ['U+202E', 'U+200B'], alike: true })).toEqual([expect.stringContaining('them: U+202E and U+200B. A'), expect.stringMatching(/^Some letters in it are of another alphabet/)])
    expect(oddWords({ hidden: ['1', '2', '3', '4', '5'], alike: false })[0]).toContain('them: 1, 2, 3 and 2 more. A')
  })

  it('says so under the file, also when it is folded', () => {
    const detail = diffDetail({ findings: [] })
    detail.files[1].hunks[0].lines[1] = '+    tasks = read(\u2066fixture\u2069)'
    const kinds = (folded?: Set<number>) => diffModel(detail, folded).rows.filter((row) => row.file === 1).map((row) => row.kind)
    expect(diffModel(detail).odd).toEqual([1])
    expect(kinds()).toEqual(['file', 'odd', 'line', 'line', 'line'])
    expect(kinds(new Set([1]))).toEqual(['file', 'odd', 'folded'])
    expect(diffModel(diffDetail()).odd).toEqual([])
  })

  it('puts the files of one folder together, and each finding stays on its file', () => {
    const at = (path: string) => diffFile({ old: path, new: path })
    const detail = diffDetail({ files: ['README.md', 'src/a.py', 'src/data/x.json', 'src/z.py'].map(at) })
    detail.findings = [{ ...detail.findings[0], pin: { ...detail.findings[0].pin!, file: 2, path: 'src/data/x.json' } }]
    const sorted = inFolders(detail)
    expect(foldersOf(sorted.files)).toEqual([
      { folder: '', files: [0] },
      { folder: 'src/', files: [1, 2] },
      { folder: 'src/data/', files: [3] },
    ])
    expect(sorted.files.map((file) => file.new)).toEqual(['README.md', 'src/a.py', 'src/z.py', 'src/data/x.json'])
    expect(sorted.findings[0].pin?.file).toBe(3)
    expect(inFolders(sorted)).toBe(sorted)
  })

  it('starts a long file folded, but for one with a finding on it, and keeps its findings in view', () => {
    const lines = Array.from({ length: 900 }, () => '+x')
    const detail = diffDetail()
    detail.files.push(diffFile({ new: 'ui/z.json', hunks: [{ old_start: 0, old_lines: 0, new_start: 1, new_lines: 900, section: null, lines }] }))
    expect([...foldedFiles(detail, {})]).toEqual([2])
    expect([...foldedFiles(detail, { 'ui/z.json': false, 'ui/reader.py': true })]).toEqual([0])
    detail.findings[0].pin!.file = 2
    expect([...foldedFiles(detail, {})]).toEqual([])
    // One of which only the ends of the lines changed has nothing to read, however short it is.
    detail.files.push(diffFile({ new: 'ui/ends.py', ends: { now: 'lf', only: true } }), diffFile({ new: 'ui/more.py', ends: { now: 'lf', only: false } }))
    expect([...foldedFiles(detail, {})]).toEqual([3])
    const rows = diffModel(diffDetail(), new Set([0])).rows.map((row) => (row.kind === 'finding' ? row.finding.id : row.kind === 'folded' ? `${row.lines} lines` : row.kind))
    expect(rows).toEqual(['qa-2:2', 'file', 'qa-2:1', 'qa-2:0', '9 lines', 'file', 'line', 'line', 'qa-2:3', 'line'])
  })

  it('finds the place a pick names: a finding, else a file', () => {
    const detail = diffDetail()
    const model = diffModel(detail)
    expect(placeOf(model, detail.files, { file: null, finding: 'qa-2:3' })).toEqual({ file: 1, finding: 'qa-2:3' })
    expect(placeOf(model, detail.files, { file: 'ui/tests/test_reader.py', finding: null })).toEqual({ file: 1, finding: null })
    expect(placeOf(model, detail.files, { file: 'gone.py', finding: 'nope:0' })).toBeNull()
    expect(placeOf(model, detail.files, { file: null, finding: FIRST })).toEqual({ file: 0, finding: 'qa-2:2' })
    expect(placeOf(diffModel({ ...detail, findings: [] }), detail.files, { file: null, finding: FIRST })).toBeNull()
  })
})

describe('diff sources', () => {
  it('reads which source an endpoint names', () => {
    const run = runDetail()
    expect(whereOf(diffURL.task('k1', 'token-model'), run)).toEqual({ kind: 'task', review: null, task: 'token-model' })
    expect(whereOf(diffURL.task('k1', 'token-model', 'prev'), run)).toEqual({ kind: 'task', review: null, task: 'token-model' })
    expect(whereOf(diffURL.execution('k1', 'token-model-dwarf-1'), run)).toEqual({ kind: 'task', review: null, task: 'token-model' })
    expect(whereOf(diffURL.run('k1'), run)).toEqual({ kind: 'run', review: null, task: null })
    expect(whereOf(diffURL.review('k1', 'final-review-1-2'), run)).toEqual({ kind: 'run', review: 'final-review-1-2', task: null })
    expect(whereOf('/api/runs/k1/adoptions/adopt-1-2/diff', run)).toBeNull()
  })

  it('opens on the whole run once something merged, else on a task', () => {
    const early = { tasks: [task({ status: 'RUNNING', merged_at: null }), task({ id: 'tests', status: 'PENDING', merged_at: null })] }
    expect(defaultDiff(runDetail(), 'tests')).toBe('/api/runs/k1/diff')
    expect(defaultDiff(runDetail(early), 'tests')).toBe('/api/runs/k1/tasks/tests/diff')
    expect(defaultDiff(runDetail(early), null)).toBe('/api/runs/k1/tasks/token-model/diff')
    expect(defaultDiff(runDetail({ kind: 'solo' }), null)).toBe('/api/runs/k1/tasks/token-model/diff')
    expect(defaultDiff(runDetail({ tasks: [] }), null)).toBeNull()
  })

  it('reads the changes of a part where the plan of the parts has them', () => {
    const run = runDetail({ tasks: [task(), splitTask([partTask('cart-code', { status: 'MERGED', executions: [execution({ id: 'code-1' })] }), partTask('cart-tests')])] })
    expect(taskDiff(run, 'token-model')).toBe('/api/runs/k1/tasks/token-model/diff')
    expect(taskDiff(run, 'cart/cart-code')).toBe('/api/runs/cart-parts/tasks/cart-code/diff')
    // And back, to the task the pages know.
    const part = { kind: 'task', review: null, task: 'cart/cart-code' }
    expect(whereOf(taskDiff(run, 'cart/cart-code'), run)).toEqual(part)
    expect(whereOf(diffURL.execution('cart-parts', 'code-1'), run)).toEqual(part)
    expect(whereOf(diffURL.task('k1', 'cart'), run)?.task).toBe('cart')
    // A name that two plans have is the one of the plan that is asked.
    expect(whereOf(diffURL.task('k1', 'cart-code'), run)?.task).toBe('cart-code')
    expect([taskFor(run, 'cart/cart-code'), taskFor(run, 'cart/nope')]).toEqual(['cart/cart-code', 'token-model'])
  })

  it('leads from a task that was split to what its parts changed', () => {
    const read = { attempt: 1, dwarf: null, verdict: 'FAIL', findings: null, worst: null, reason: '', executions: [] }
    const cart = splitTask([partTask('cart-code', { status: 'MERGED', merged_at: 20 }), partTask('cart-tests', { status: 'FAIL', trail: [read] }), partTask('cart-docs')])
    const run = { tasks: [task({ id: 'prices', merged_at: 10 }), cart] }
    const none = { reason: 'no changes.diff', warnings: [], source: { kind: 'task', id: 'cart', which: 'current', execution: null, attempt: null, file: null } }
    expect(noDiff(none, cart)).toEqual({ title: 'Its changes are in its parts', text: 'cart was split into 3 parts. What they changed together shows here once all of them are in.' })
    expect(insteadOf(run, 'cart')).toEqual(['cart/cart-code', 'cart/cart-tests'])
    // Before a reviewer had any of them, and for any other task, it is the one that merged last.
    expect(insteadOf({ tasks: [run.tasks[0], splitTask([partTask('cart-code')])] }, 'cart')).toEqual(['prices'])
    expect(insteadOf(run, 'cart/cart-docs')).toEqual(['prices'])
    expect(insteadOf({ tasks: [cart] }, 'cart/cart-docs')).toEqual([])
  })

  it('says why the whole run has no diff', () => {
    const none = (reason: string, merged = false) => noDiff({ reason, source: { kind: 'run', id: 'k1', which: null, execution: null, attempt: null, file: null }, warnings: [] }, undefined, merged)
    expect(none('no task has merged yet').title).toBe('Nothing merged yet')
    expect(none('no task has merged yet', true).title).toBe('No diff of the whole run')
    expect(none('git could not compare the two commits').title).toBe('Its work is not in the repository any more')
    expect(none('the repository is not there').title).toBe('Its work is not in the repository any more')
  })

  it('says in words why a diff is not there', () => {
    const why = (reason: string | null, of = task(), kind = 'task', warnings: string[] = []) =>
      Object.values(noDiff({ reason, warnings, source: { kind, id: of.id, which: 'current', execution: null, attempt: 1, file: null } }, of)).join('. ')
    const none = 'no changes.diff'
    expect(why(none, task({ id: 'docs', status: 'RUNNING' }))).toBe('No changes yet. docs is at work. Its changes show here once they go to review.')
    expect(why(none, task({ id: 'cleanup', status: 'PENDING', executions: [] }))).toBe('No changes yet. cleanup has not started. Its changes show here once they go to review.')
    expect(why(none, task({ id: 'rate-limit', status: 'FAIL', executions: [execution()] }))).toBe('No changes kept. rate-limit stopped before its changes went to review.')
    expect(why(none, task({ id: 'tests', status: 'MERGED', executions: [execution()] }))).toBe('No changes kept. tests is merged, and forge kept no copy of its changes.')
    expect(why('not inlined (larger than 400 KB)', task(), 'final_review')).toContain('forge keeps no copy of a diff over 400 KB')
    expect(why('unreadable (see warnings)', task(), 'task', ['tasks/docs/changes.diff: not a file'])).toBe('forge could not read this diff. tasks/docs/changes.diff: not a file')
    expect(why('no review of this attempt', task(), 'execution')).toContain('Nobody reviewed this try')
    expect(why('no diff in the review prompt', task(), 'execution')).toContain('This review kept no diff')
    expect(why('something new', task(), 'execution')).toBe('No diff to show. forge-ui says: something new.')
    expect(why(null, task(), 'execution')).toBe('No diff to show. forge-ui found none.')
  })

  it('says that no file changed where a diff is there and empty, unless its task is still at it', () => {
    const empty = (kind: string, of?: Task) => Object.values(noDiff({ available: true, reason: null, warnings: [], source: { kind, id: of?.id ?? 'k1', which: 'current', execution: null, attempt: 1, file: null } }, of)).join('. ')
    expect(empty('task', task({ id: 'prices', status: 'FAIL', executions: [execution()] }))).toBe('No file changed. prices left every file as it was.')
    expect(empty('run')).toBe('No file changed. Every file is as it was.')
    expect(empty('task', task({ id: 'prices', status: 'RUNNING' }))).toBe('No changes yet. prices is at work. Its changes show here once they go to review.')
    expect(empty('execution', task({ id: 'prices', status: 'RUNNING' }))).toBe('No file changed. prices left every file as it was.')
  })

  it('knows the task that merged last, for a task that has no diff', () => {
    const run = { tasks: [task({ id: 'a', merged_at: 10 }), task({ id: 'b', merged_at: 30 }), task({ id: 'c', merged_at: 20 }), task({ id: 'd', merged_at: null })] }
    expect(lastMerged(run, 'd')).toBe('b')
    expect(lastMerged(run, 'b')).toBe('c')
    expect(lastMerged({ tasks: [task({ id: 'd', merged_at: null })] }, null)).toBeNull()
  })

  it('names the review a finding comes from', () => {
    expect(reviewWords({ kind: 'primary', attempt: 2, spec: 'opus:xhigh' })).toBe('review, try 2 · opus:xhigh')
    expect(reviewWords({ kind: 'final', attempt: null, spec: null })).toBe('final review')
  })

  it('names a final review by what it read, when, and what came of it', () => {
    const at = 1760601600
    const label = (verdict: string | null, state: string, name = 'final-review-1') => reviewLabel({ source: 'review', name, verdict, state, at }, at).replace(/^(.*?), .*? · /, '$1 · ')
    expect(label('FAIL', 'done')).toBe('Final review · asks for changes')
    expect(label(null, 'running', 'integrate-1')).toBe('Review on the way in · at work')
    expect(label(null, 'orphaned')).toBe('Final review · cut off')
    expect(label('UNKNOWN', 'done')).toBe('Final review · no clear verdict')
  })

  it('has a shape the test answers meet', () => {
    expect(problemsOf(DiffDetail, diffDetail())).toEqual([])
  })
})

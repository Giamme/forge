// forge-ui's DiffDetail answers for tests: a two-file diff with a finding pinned to a line, one outside
// the changed lines and one on no file of the diff, each changed through overrides.
import type { DiffDetail, DiffFile, DiffFinding } from '@/lib/diff'

export function diffFile(over: Partial<DiffFile> = {}): DiffFile {
  return {
    old: 'ui/reader.py',
    new: 'ui/reader.py',
    status: 'modified',
    binary: false,
    additions: 4,
    deletions: 1,
    truncated: false,
    hunks: [
      {
        old_start: 38,
        old_lines: 5,
        new_start: 38,
        new_lines: 8,
        section: 'def _tasks(reader):',
        lines: [
          '     for label, row in reader.rows("tasks.tsv", 7):',
          '         ident = row[0]',
          "-        status = reader.word(prefix + '/status')",
          '+        # A task without a status file has not started.',
          "+        status = reader.word(prefix + '/status') or 'PENDING'",
          "+        if status == 'PENDING':",
          "+            reader.warn(prefix + '/status', 'missing')",
          '     return tasks',
          ' ',
        ],
      },
    ],
    ...over,
  }
}

export function diffFinding(over: Partial<DiffFinding> = {}): DiffFinding {
  return {
    id: 'qa-2:0',
    review: { kind: 'primary', execution: 'qa-2', attempt: 2, spec: 'opus:xhigh' },
    severity: 'P1',
    status: 'CONFIRMED',
    location: 'ui/reader.py:40',
    summary: '- [P1][CONFIRMED] ui/reader.py:40 — a missing status file raises instead of reading as PENDING.',
    text: '- [P1][CONFIRMED] ui/reader.py:40 — a missing status file raises instead of reading as PENDING.\n  The read is not wrapped.',
    pin: { file: 0, path: 'ui/reader.py', line: 40, side: 'new', hunk: 0, index: 3 },
    off_diff: null,
    ...over,
  }
}

export function diffDetail(over: Partial<DiffDetail> = {}): DiffDetail {
  return {
    run: 'k1',
    source: { kind: 'task', id: 'token-model', which: 'current', execution: null, attempt: 2, file: 'tasks/token-model/changes.diff' },
    sources: [
      { id: 'current', label: 'changes.diff', bytes: 793, url: '/api/runs/k1/tasks/token-model/diff' },
      { id: 'prev', label: 'changes.prev.diff', bytes: 515, url: '/api/runs/k1/tasks/token-model/diff/prev' },
      {
        id: 'qa-1',
        label: 'reviewed diff, attempt 1',
        attempt: 1,
        verdict: 'FAIL',
        kind: 'primary',
        bytes: 515,
        url: '/api/runs/k1/executions/qa-1/diff',
      },
    ],
    available: true,
    reason: null,
    bytes: 793,
    truncated: false,
    files: [
      diffFile(),
      diffFile({
        old: null,
        new: 'ui/tests/test_reader.py',
        status: 'added',
        additions: 3,
        deletions: 0,
        hunks: [{ old_start: 0, old_lines: 0, new_start: 1, new_lines: 3, section: null, lines: ['+def test_missing_status():', '+    tasks = read(fixture)', "+    assert tasks[0]['status'] == 'PENDING'"] }],
      }),
    ],
    findings: [
      diffFinding(),
      diffFinding({
        id: 'qa-2:1',
        severity: 'P2',
        status: 'PLAUSIBLE',
        location: 'ui/reader.py:88',
        summary: '- [P2][PLAUSIBLE] ui/reader.py:88 — a huge wave number may allocate a large list.',
        text: '- [P2][PLAUSIBLE] ui/reader.py:88 — a huge wave number may allocate a large list.',
        pin: { file: 0, path: 'ui/reader.py', line: 88, side: 'new', hunk: null, index: null },
        off_diff: 'line outside the changed hunks',
      }),
      diffFinding({
        id: 'qa-2:2',
        severity: 'P1',
        location: 'ui/server.py:55',
        summary: '- [P1][CONFIRMED] ui/server.py:55 — the task endpoint accepts an encoded slash in the id.',
        text: '- [P1][CONFIRMED] ui/server.py:55 — the task endpoint accepts an encoded slash in the id.',
        pin: null,
        off_diff: 'file not in this diff',
      }),
      diffFinding({
        id: 'qa-2:3',
        severity: 'P3',
        status: 'PLAUSIBLE',
        location: 'ui/tests/test_reader.py:2',
        summary: '- [P3][PLAUSIBLE] ui/tests/test_reader.py:2 — the fixture could name its missing file.',
        text: '- [P3][PLAUSIBLE] ui/tests/test_reader.py:2 — the fixture could name its missing file.',
        pin: { file: 1, path: 'ui/tests/test_reader.py', line: 2, side: 'new', hunk: 0, index: 1 },
      }),
    ],
    warnings: [],
    ...over,
  }
}

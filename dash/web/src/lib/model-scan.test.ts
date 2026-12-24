// The Available models list: what the filters keep, how rows group by family, and what a row says; and how forge is
// asked for the models.
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SCAN } from '@/test/models'
import { byFamily, DEFAULT_FILTER, filterCatalog, forgetSharedScan, noteOf, scannedAgo, sourceOf, useModels } from './model-scan'

const rows = SCAN.catalog ?? []
const keys = (list: { key: string }[]) => list.map((r) => r.key)

describe('the available models', () => {
  it('keeps the newest of each family that runs here by default', () => {
    expect(keys(filterCatalog(rows, DEFAULT_FILTER))).toEqual(['claude-opus-5-5@claude', 'github-copilot/gpt-7-sol@opencode', 'ollama/llama4@opencode'])
  })

  it('shows the older versions, and what does not run here, when asked', () => {
    expect(keys(filterCatalog(rows, { ...DEFAULT_FILTER, latest: false }))).toContain('github-copilot/gpt-6.2-sol@opencode')
    const every = filterCatalog(rows, { ...DEFAULT_FILTER, latest: false, every: true })
    expect(every).toHaveLength(rows.length)
    expect(keys(every).slice(2, 5)).toEqual(['github-copilot/gpt-7-sol@opencode', 'gpt-6.2-sol@codex', 'github-copilot/gpt-6.2-sol@opencode'])
  })

  it('filters by words and by harness', () => {
    expect(keys(filterCatalog(rows, { ...DEFAULT_FILTER, text: 'LLAMA' }))).toEqual(['ollama/llama4@opencode'])
    expect(keys(filterCatalog(rows, { ...DEFAULT_FILTER, text: 'sol copilot' }))).toEqual(['github-copilot/gpt-7-sol@opencode'])
    expect(keys(filterCatalog(rows, { ...DEFAULT_FILTER, harness: 'claude' }))).toEqual(['claude-opus-5-5@claude'])
  })

  it('groups by family and says where each row comes from', () => {
    const families = byFamily(filterCatalog(rows, { ...DEFAULT_FILTER, latest: false }))
    expect(families.map((f) => [f.family, f.rows.length])).toEqual([
      ['claude-opus', 1],
      ['gpt-sol', 2],
      ['llama', 1],
    ])
    const [sol6] = rows.filter((r) => r.key === 'github-copilot/gpt-6.2-sol@opencode')
    expect(sourceOf(sol6)).toBe("forge · opencode's list")
    expect(noteOf(sol6)).toBeNull()
    expect(noteOf(rows.find((r) => r.alias === 'terra')!)).toBe("not in opencode's own list")
    expect(noteOf(rows.find((r) => r.harness === 'codex')!)).toBe('codex is not on this machine')
  })

  it('says when the harnesses were asked', () => {
    expect(scannedAgo(null)).toBeNull()
    expect(scannedAgo('2026-12-18T20:00:00Z', Date.parse('2026-12-18T20:05:00Z'))).toBe('5 min ago')
  })
})

describe('asking forge for the models', () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    forgetSharedScan()
  })

  it('is one question at a time, whatever panels come and go', async () => {
    const answers: ((scan: typeof SCAN) => void)[] = []
    const fetch = vi.fn(() => new Promise<Response>((resolve) => answers.push((scan) => resolve(Response.json(scan)))))
    vi.stubGlobal('fetch', fetch)
    for (let i = 0; i < 5; i++) renderHook(() => useModels()).unmount()
    const one = renderHook(() => useModels())
    const two = renderHook(() => useModels())
    expect(fetch).toHaveBeenCalledTimes(1)
    await new Promise((resolve) => setTimeout(resolve, 5)) // a person's press comes later
    act(() => one.result.current.again()) // Try again: what was asked for before will not do
    act(() => one.result.current.again())
    expect(fetch).toHaveBeenCalledTimes(1)
    answers[0]!(SCAN)
    await waitFor(() => expect(two.result.current.scan).toEqual(SCAN))
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2))
    const newer = { ...SCAN, scanned_at: '2026-12-19T20:00:00Z' }
    answers[1]!(newer)
    await waitFor(() => expect(two.result.current.scan).toEqual(newer))
    expect(one.result.current.scan).toEqual(newer)
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})

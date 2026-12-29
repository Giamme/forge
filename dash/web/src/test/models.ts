// A model scan (forge models --json) for the page's tests: opus on claude; sol only on opencode here,
// where opencode also listed a newer sol (gpt-7) that forge's registry does not know; terra, which
// opencode did not list; gpt-oss nowhere; and two models of a local provider in opencode's config.
import type { CatalogRow, ModelScan } from '@/lib/profile-draft'

const LADDER = ['low', 'medium', 'high', 'xhigh', 'max']

function row(part: Partial<CatalogRow> & Pick<CatalogRow, 'model' | 'harness' | 'family' | 'version'>): CatalogRow {
  return {
    key: `${part.model}@${part.harness}`,
    name: null,
    alias: null,
    spec: null,
    efforts: [],
    here: true,
    listed: null,
    default: false,
    older: false,
    snapshot: '',
    sources: ['registry'],
    live: true,
    latest: true,
    ...part,
  }
}

export const SCAN: ModelScan = {
  version: 2,
  scanned_at: '2026-12-18T20:00:00Z',
  harnesses: {
    claude: { binary: 'claude', path: '/usr/bin/claude', can_list: false, listed: null },
    opencode: { binary: 'opencode', path: '/usr/bin/opencode', can_list: true, listed: { ok: true, error: null, at: '2026-12-18T20:00:00Z', count: 2 } },
    codex: { binary: 'codex', path: null, can_list: true, listed: null },
  },
  models: [
    { alias: 'opus', model: 'claude-opus-5-5', older: false, usable: true, harness: 'claude', efforts: LADDER, spec: 'opus', runs_on: [{ harness: 'claude', model: 'claude-opus-5-5', efforts: [], here: true }] },
    { alias: 'sol', model: 'gpt-6.2-sol', older: false, usable: true, harness: 'opencode', efforts: [], spec: 'sol:medium:opencode', runs_on: [{ harness: 'codex', model: 'gpt-6.2-sol', efforts: [], here: false }, { harness: 'opencode', model: 'github-copilot/gpt-6.2-sol', efforts: [], here: true }] },
    { alias: 'gpt-oss', model: 'gpt-oss-120b', older: false, usable: false, harness: null, efforts: [], spec: null, runs_on: [{ harness: 'antigravity', model: 'gpt-oss-120b', efforts: [], here: false }] },
  ],
  opencode: [
    { id: 'ollama/llama4', provider: 'ollama', name: 'Llama 4', here: true, spec: 'ollama/llama4:medium:opencode', source: '/c/opencode.json' },
    { id: 'ollama/qwen3:8b', provider: 'ollama', here: true, spec: null, source: '/c/opencode.json' },
  ],
  catalog: [
    row({ model: 'claude-opus-5-5', harness: 'claude', alias: 'opus', spec: 'opus', efforts: LADDER, family: 'claude-opus', version: '5.5' }),
    row({ model: 'gpt-6.2-sol', harness: 'codex', alias: 'sol', spec: 'sol', efforts: LADDER, family: 'gpt-sol', version: '6.2', here: false, live: false, latest: false }),
    row({ model: 'github-copilot/gpt-6.2-sol', harness: 'opencode', alias: 'sol', spec: 'sol:medium:opencode', family: 'gpt-sol', version: '6.2', listed: true, sources: ['registry', 'opencode'], latest: false }),
    row({ model: 'github-copilot/gpt-7-sol', harness: 'opencode', spec: 'github-copilot/gpt-7-sol:medium:opencode', family: 'gpt-sol', version: '7', listed: true, sources: ['opencode'] }),
    row({ model: 'github-copilot/gpt-6.1-terra', harness: 'opencode', alias: 'terra', spec: 'terra:medium:opencode', family: 'gpt-terra', version: '6.1', listed: false, live: false }),
    row({ model: 'gpt-oss-120b', harness: 'antigravity', alias: 'gpt-oss', spec: 'gpt-oss', family: 'gpt-oss-120b', version: '', here: false, live: false }),
    row({ model: 'ollama/llama4', harness: 'opencode', name: 'Llama 4', spec: 'ollama/llama4:medium:opencode', family: 'llama', version: '4', listed: true, sources: ['opencode.json'] }),
    row({ model: 'ollama/qwen3:8b', harness: 'opencode', family: 'qwen', version: '3', listed: true, sources: ['opencode.json'], live: false }),
  ],
  problems: [],
}

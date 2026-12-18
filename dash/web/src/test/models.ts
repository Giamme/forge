// A model scan (forge models --json) for the page's tests: opus on claude, sol only on opencode here,
// gpt-oss nowhere, and two models of a local provider in opencode's config.
import type { ModelScan } from '@/lib/profile-draft'

export const SCAN: ModelScan = {
  version: 1,
  harnesses: { claude: { binary: 'claude', path: '/usr/bin/claude' }, opencode: { binary: 'opencode', path: '/usr/bin/opencode' }, codex: { binary: 'codex', path: null } },
  models: [
    { alias: 'opus', model: 'claude-opus-5-5', older: false, usable: true, harness: 'claude', efforts: ['low', 'medium', 'high', 'xhigh', 'max'], spec: 'opus', runs_on: [{ harness: 'claude', model: 'claude-opus-5-5', efforts: [], here: true }] },
    { alias: 'sol', model: 'gpt-6.2-sol', older: false, usable: true, harness: 'opencode', efforts: [], spec: 'sol:medium:opencode', runs_on: [{ harness: 'codex', model: 'gpt-6.2-sol', efforts: [], here: false }, { harness: 'opencode', model: 'github-copilot/gpt-6.2-sol', efforts: [], here: true }] },
    { alias: 'gpt-oss', model: 'gpt-oss-120b', older: false, usable: false, harness: null, efforts: [], spec: null, runs_on: [{ harness: 'antigravity', model: 'gpt-oss-120b', efforts: [], here: false }] },
  ],
  opencode: [
    { id: 'ollama/llama4', provider: 'ollama', name: 'Llama 4', here: true, spec: 'ollama/llama4:medium:opencode', source: '/c/opencode.json' },
    { id: 'ollama/qwen3:8b', provider: 'ollama', here: true, spec: null, source: '/c/opencode.json' },
  ],
  problems: [],
}

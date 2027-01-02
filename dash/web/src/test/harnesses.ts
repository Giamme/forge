// Builders for the harness panels' tests: a harness as discovery finds it, the report the "harnesses"
// topic carries, the catalogue, and what uses a harness.
import type { Catalogue, CatalogueEntry, Found, Newest, Report, Self, Use } from '@/lib/harnesses'

export function found(id: string, over: Partial<Found> = {}): Found {
  return {
    id,
    binary: id === 'antigravity' ? 'agy' : id,
    state: 'ready',
    path: `/home/me/.local/bin/${id}`,
    version: '1.0.0',
    channel: { id: 'installer', name: `${id}'s installer` },
    skill: { state: 'linked', path: `~/.${id}/skills/forge` },
    models: [
      { alias: 'sol', model: 'gpt-6.2' },
      { alias: 'luna', model: 'gpt-6.2-mini' },
    ],
    ...over,
  }
}

export function missing(id: string, over: Partial<Found> = {}): Found {
  return found(id, { state: 'missing', path: undefined, version: undefined, channel: { id: '', name: '' }, skill: {}, ...over })
}

// report is codex 0.178.0 from npm with 0.180.0 ready, claude current, antigravity missing; the others
// as over.harnesses says (or found).
export function report(over: Partial<Report> = {}): Report {
  const harnesses = over.harnesses ?? [
    found('codex', { version: '0.178.0', channel: { id: 'npm', name: 'npm under nvm', package: '@openai/codex', prefix: '/home/me/.nvm/versions/node/v24.18.0' } }),
    found('claude', { version: '2.1.349' }),
    found('openclaude', { version: '0.9.4', skill: { state: 'not-linked', text: 'its link leads nowhere' } }),
    found('opencode', { version: '1.19.6', skill: { state: 'reads-claude' } }),
    missing('antigravity'),
    found('grok', { version: '0.4.1', models: [{ alias: 'grok', model: 'grok-5' }] }),
  ]
  return {
    at: Date.now(), // just looked at: an older look is taken again (useScanAgain)
    looked: ['~/.local/bin', '~/.opencode/bin'],
    harnesses,
    scanning: false,
    checking: false,
    checks: 'daily',
    updates: 'ask',
    last_check: Date.now() - 560_000, // 9 minutes, also for a page whose clock is a tick behind
    newest: {
      codex: { version: '0.180.0', state: 'ready', checked: Date.now() - 9 * 60_000, source: 'https://registry.npmjs.org/@openai%2fcodex/latest' },
      claude: { version: '2.1.349', state: 'current', checked: Date.now() - 9 * 60_000 },
    },
    update: {
      codex: {
        lines: ['npm install -g @openai/codex@latest', 'codex --version', 'forge doctor'],
        source: 'https://github.com/openai/codex#installing-and-running-codex-cli',
      },
      claude: { lines: ['claude update', 'claude --version', 'forge doctor'] },
      openclaude: { lines: ['npm install -g @twigpine/openclaude@latest', 'openclaude --version', 'forge doctor'] },
      opencode: { lines: ['opencode upgrade', 'opencode --version', 'forge doctor'] },
      grok: { manual: { note: 'grok updates itself when it starts.' } },
    },
    install: {
      antigravity: [
        { channel: 'installer', name: "Antigravity's installer", lines: ['curl -fsSL https://antigravity.google/install.sh | sh'], source: 'https://antigravity.google/docs/cli' },
        { channel: 'brew', name: 'Homebrew', lines: ['brew install --cask antigravity'], source: 'https://formulae.brew.sh/cask/antigravity' },
      ],
    },
    link: { lines: ['forge install'] },
    platform: 'linux',
    read_only: false,
    forge: true,
    ...over,
  }
}

// withForge is that report with Forge itself in it: 0.24, which came with npm, and 0.25 is out, unless newest says otherwise.
export function withForge(self: Partial<Self> = {}, newest: Partial<Newest> = { version: '0.25' }, over: Partial<Report> = {}): Report {
  const here = report(over)
  return {
    ...here,
    self: { version: '0.24', app: '0.24', channel: { id: 'npm', name: 'npm' }, comes: 'install', ...self },
    newest: { ...here.newest, forge: { state: 'ready', checked: Date.now() - 9 * 60_000, ...newest } },
    update: { forge: { lines: ['npm cache add @giamme/forge@0.25', 'npm install -g @giamme/forge@0.25', 'forge install', 'forge dash install --yes'] }, ...here.update },
  }
}

function claim(text: string, page: string) {
  return { text, source: `https://example.test/${page}` }
}

function entry(id: string, over: Partial<CatalogueEntry> = {}): CatalogueEntry {
  const offer = (value: string) => ({ value, source: `https://example.test/${id}/offers` })
  return {
    id,
    binary: id === 'antigravity' ? 'agy' : id,
    pitch: claim(`What ${id} is best at.`, `${id}/pitch`),
    maker: claim(`${id} maker`, `${id}/maker`),
    licence: claim('MIT', `${id}/licence`),
    efforts: claim('low to high', `${id}/efforts`),
    model_flag: claim('--model', `${id}/flags`),
    skill: { how: 'link', folder: `.${id}/skills`, text: 'a link in its skills folder', source: `https://example.test/${id}/skills` },
    offers: {
      fast_tier: offer(id === 'codex' || id === 'claude' ? 'yes' : 'no'),
      live_steering: offer(id === 'claude' ? 'yes' : 'no'),
      dwarf_session: offer('no'),
      reviewer_session: offer('yes'),
      isolated_agents: offer(id === 'grok' ? 'additive' : 'yes'),
      screenshots: offer(id === 'codex' ? 'attached' : 'as-files'),
      bounds_runtime: offer(id === 'antigravity' ? 'yes' : 'no'),
    },
    docs: { title: `${id}'s documentation`, url: `https://example.test/${id}/docs` },
    channels: [],
    ...over,
  }
}

export function catalogue(): Catalogue {
  return {
    about: 'The agent harnesses forge works with.',
    checked: '2026-12-17',
    harnesses: ['codex', 'claude', 'openclaude', 'opencode', 'antigravity', 'grok', 'pi', 'kimi', 'copilot', 'qwen', 'vibe'].map((id) => entry(id)),
  }
}

export function harnessUse(over: Partial<Use> = {}): Use {
  return { harness: 'codex', kind: 'session', title: 'codex · forge · sol', detail: '/src/forge', session: 't1', ...over }
}

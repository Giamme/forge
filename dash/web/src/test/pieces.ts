// An extension that adds pieces to the app's own panels (Contract 10), and its background page as a test
// plays it: what it says of the rows it is asked about, and which questions came.
import type { BridgeHost } from '@/lib/bridge-host'
import type { SlotContext } from '@/lib/extension-pieces'
import type { Extension, ManifestPiece } from '@/lib/extensions'
import { BACKGROUND, joined, tellApp } from '@/workbench/extension-frames'

// harbor is the extension; key names it, so that each test's answers are its own.
export function harbor(pieces: ManifestPiece[], { key = 'user:harbor', ...over }: Partial<Extension> = {}): Extension {
  return {
    key,
    id: 'harbor',
    name: 'Harbor',
    source: 'user',
    trust: 'folder',
    state: 'on',
    hash: 'sha256:x',
    problems: [],
    frame: '/ext/harbor/KEY/',
    manifest: {
      forge_dash_extension: 1,
      id: 'harbor',
      name: 'Harbor',
      background: 'background.html',
      panels: [
        { id: 'deploys', title: 'Deploys', page: 'deploys.html', role: 'main' },
        { id: 'pick', title: 'Deploys to attach', page: 'pick.html', role: 'detail' },
      ],
      permissions: { programs: ['git'] },
      actions: {
        ship: { title: 'Ship this branch', run: ['git', 'push', 'origin', '{branch}'], fields: { branch: { pattern: '^[A-Za-z0-9._/-]{1,64}$' } }, changes: true },
      },
      pieces,
    },
    settings: {},
    ...over,
  }
}

type Say = (row: SlotContext) => unknown

export interface BackgroundPage {
  asked: { piece: string; rows: SlotContext[]; project: string }[]
  // says is what the page answers of a piece's rows from now on.
  says(piece: string, say: Say): void
  // hold keeps the answers back until the function it returns is called.
  hold(): () => void
  // changed is the page saying a piece, or all of them, changed.
  changed(piece?: string): void
  leave(): void
}

// backgroundPage opens an extension's background page, as far as the app sees one.
export function backgroundPage(key: string, answers: Record<string, Say> = {}): BackgroundPage {
  const says = new Map(Object.entries(answers))
  const asked: BackgroundPage['asked'] = []
  let held: Promise<void> | null = null
  const host = {
    emit() {},
    async ask(method: string, params: { piece: string; rows: SlotContext[] }, { scope }: { scope: { project: string } }) {
      if (method !== 'piece.state') throw new Error(`the page does not know ${method}`)
      asked.push({ ...params, project: scope.project })
      if (held) await held
      const say = says.get(params.piece)
      if (!say) throw new Error(`no handler for ${params.piece}`)
      return { states: params.rows.map(say) }
    },
  }
  const leave = joined({ key, panel: BACKGROUND, host: host as unknown as BridgeHost })
  return {
    asked,
    says: (piece, say) => void says.set(piece, say),
    hold() {
      let let_go = () => {}
      held = new Promise((resolve) => {
        let_go = resolve
      })
      return () => {
        held = null
        let_go()
      }
    },
    changed: (piece) => tellApp(key, 'pieces.changed', piece ? { piece } : {}),
    leave,
  }
}

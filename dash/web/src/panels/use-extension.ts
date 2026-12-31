// The extension a panel is about: on its page under Manage, the one the address names; on any other page, the
// one picked there. With what every panel about it needs: the project the list was read for, the terminal
// it is being built in, and why it may not be changed now.
import { buildingSession } from '@/lib/extension-drafts'
import { extensionBySlug, manageAddress, refreshExtensions, useInstalledExtensions, type Extension } from '@/lib/extensions'
import { api, RequestError } from '@/lib/api'
import { useKept } from '@/lib/kept'
import { useAppStatus, useTopic } from '@/lib/live'
import type { TerminalInfo, TerminalList } from '@/lib/terminals'
import { useAddress } from '@/workbench/context'

export interface ExtensionHere {
  loading: boolean // the list is not here yet
  slug?: string // what the address names
  extensions: Extension[]
  extension?: Extension
  address: string // its page
  project: string // the picked project's root, "" for none
  scope: string // the project its settings and its OK are kept for: only for one a project brings
  building?: TerminalInfo // the session that builds it
  readOnly: boolean
  off?: string // why nothing of it can be changed now
  pick(key: string): void
}

// READ_ONLY is why no extension can be changed now.
export const READ_ONLY = 'The app is read-only: turn read-only off in Settings to change extensions.'

export function useExtensionHere(): ExtensionHere {
  const list = useInstalledExtensions()
  const { path } = useAddress()
  const slug = path[0] === 'extensions' && path[1] === 'manage' ? path[2] : undefined
  const [picked, pick] = useKept<string | null>('extension:picked', null)
  const readOnly = !!useAppStatus()?.read_only
  const terminals = useTopic<TerminalList>('terminals')?.sessions
  const extensions = list?.extensions ?? []
  const extension = slug ? extensionBySlug(extensions, slug) : extensions.find((e) => e.key === picked)
  const project = list?.project ?? ''
  return {
    loading: !list,
    slug,
    extensions,
    extension,
    address: extension ? manageAddress(extension, extensions) : '#/extensions/manage',
    project,
    scope: extension?.source === 'project' ? (extension.project ?? project) : '',
    building: buildingSession(terminals, extension?.dir),
    readOnly,
    off: readOnly ? READ_ONLY : undefined,
    pick,
  }
}

// change posts one change of an extension and reads the list again.
export async function change(path: string, body: unknown): Promise<void> {
  await api.post(path, body)
  refreshExtensions()
}

export function message(error: unknown): string {
  return error instanceof RequestError || error instanceof Error ? error.message : String(error)
}

// What keeps the app from reading runs at all, from the app's status: no forge, a forge older than
// the app supports, or nothing to run forge's data server with.
import type { AppStatus } from '@/lib/api'

export type Blocker = 'forge-missing' | 'forge-too-old' | 'no-python' | 'no-data'

export function blockerOf(status: AppStatus | undefined): Blocker | null {
  if (!status) return null
  if (status.forge.state === 'missing') return 'forge-missing'
  if (status.forge.state === 'too-old') return 'forge-too-old'
  if (status.data_server.state === 'no-python') return 'no-python'
  if (status.data_server.state === 'no-forge') return 'no-data' // forge is fine; where it keeps runs is not
  return null
}

// How the app found the forge it uses (forgefind.Result.source).
export const FOUND_BY: Record<string, string> = {
  launcher: 'the checkout that started the app',
  path: 'found on PATH',
  folder: 'found in a usual install folder',
}

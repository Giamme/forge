// What the Harnesses panels share that is not a component: a harness's lamp and its words, the harness
// the panels show in detail, the question each key asks (the confirm dialog shows the exact lines
// before anything runs), and the words for the history and the last check.
import type { LampState } from '@/components/forge/lamp'
import type { Ask } from '@/lib/ask'
import {
  CHECKS_KEY,
  isChecks,
  isHarnessId,
  isUpdates,
  PICKED_KEY,
  skillNeedsLink,
  UPDATES_KEY,
  type Action,
  type Found,
  type HistoryRecord,
  type Newest,
  type Report,
  type Use,
} from '@/lib/harnesses'
import { useKept } from '@/lib/kept'
import { usePref } from '@/lib/prefs'
import { agoSaid } from '@/lib/time'

// harnessLamp is a harness's one state: green found, red does not start, hollow amber found but not
// ready for forge (not on PATH, forge not linked, no version), unlit not installed.
export function harnessLamp(found: Found): { state: LampState; word: string } {
  if (found.state === 'missing') return { state: 'off', word: 'not installed' }
  if (!found.version && found.broken?.startsWith('it did not start')) return { state: 'red', word: 'does not start' }
  if (found.state === 'off-path') return { state: 'hollow-amber', word: 'not on PATH' }
  if (!found.version) return { state: 'hollow-amber', word: 'version unknown' }
  if (skillNeedsLink(found.skill)) return { state: 'hollow-amber', word: 'forge not linked' }
  return { state: 'green', word: 'found' }
}

function isPicked(value: unknown): value is string | null {
  return value === null || isHarnessId(value)
}

// usePicked is the harness the panels show in detail, one for the whole app (kept in the settings):
// the one the user picked, else the first with an update ready, else the first installed.
export function usePicked(report: Report | undefined): [string | null, (id: string) => void] {
  const [picked, setPicked] = usePref<string | null>(PICKED_KEY, null, isPicked)
  if (picked && report?.harnesses.some((f) => f.id === picked)) return [picked, setPicked]
  const list = report?.harnesses ?? []
  const fallback =
    list.find((f) => f.state !== 'missing' && report?.newest[f.id]?.state === 'ready') ?? list.find((f) => f.state !== 'missing') ?? list[0]
  return [fallback?.id ?? null, setPicked]
}

// usesText says what uses a harness: "2 sessions", "1 session and 1 forge agent".
export function usesText(uses: Use[]): string {
  const sessions = uses.filter((use) => use.kind === 'session').length
  const agents = uses.length - sessions
  const parts = []
  if (sessions) parts.push(`${sessions} ${sessions === 1 ? 'session' : 'sessions'}`)
  if (agents) parts.push(`${agents} forge ${agents === 1 ? 'agent' : 'agents'}`)
  return parts.join(' and ')
}

// whatUses says what one use is, in the words the runs' pages use: a forge agent by its task and its role, a
// session by its name.
export function whatUses(use: Use): { name: string; role: string } {
  if (use.kind === 'session') return { name: use.title, role: 'Your session' }
  const role = use.title.split(' · ').pop()
  return { name: use.task ?? use.title, role: role === 'qa' ? 'Reviewer' : 'Implementer' }
}

// updateAsk is the question the Update key asks: an update waits while anything uses the harness.
export function updateAsk(found: Found, newest: Newest | undefined, uses: Use[]): Ask {
  const target = newest?.state === 'ready' && newest.version ? ` to ${newest.version}` : ''
  const inUse = uses.length > 0
  return {
    title: `Update ${found.id}${target}?`,
    text: inUse
      ? `${usesText(uses)} ${uses.length === 1 ? 'uses' : 'use'} it now: the update waits for ${uses.length === 1 ? 'it' : 'them'} to end, then runs through ${found.channel.name}.`
      : `Through ${found.channel.name}, the way it was installed. Then it starts once, and forge doctor checks that forge finds it.`,
    action: inUse ? 'Update when idle' : 'Update',
    request: { kind: 'harness.update', harness: found.id },
    wait: true,
  }
}

// installAsk is the question an Install key asks, for one of the harness's channels.
export function installAsk(id: string, action: Action, onDone?: Ask['onDone']): Ask {
  return {
    title: `Install ${id} with ${action.name ?? action.channel}?`,
    text: "The harness's own installer, nothing repackaged. The app looks for it again once it ran; then forge can be linked into it.",
    action: 'Install',
    request: { kind: 'harness.install', harness: id, channel: action.channel ?? '' },
    onDone,
  }
}

const NO_CHANNELS: Record<string, string> = {}

// useInstall is what an Install key runs, the same in This harness, on the harness's row and on its card: the channel
// chosen in This harness, else the first the app can run itself, else one to follow by hand. It is undefined when
// there is none for this system. The second value chooses a channel.
export function useInstall(report: Report | undefined): [(id: string) => Action | undefined, (id: string, channel: string) => void] {
  const [channels, setChannels] = useKept('harness:channels', NO_CHANNELS)
  const of = (id: string) => {
    const installs = report?.install[id] ?? []
    return installs.find((action) => action.channel === channels[id]) ?? installs.find((action) => !action.manual) ?? installs[0]
  }
  return [of, (id, channel) => setChannels((now) => ({ ...now, [id]: channel }))]
}

// linkAsk is forge install: it links forge into every harness it finds.
export function linkAsk(): Ask {
  return {
    title: 'Link forge into your harnesses?',
    text: "forge install links forge's skill into every harness it finds, as it did when forge was installed, and makes the skills folder of an installed harness that has none yet. It changes nothing else.",
    action: 'Link forge',
    request: { kind: 'harness.link' },
  }
}

// checkedText says when the channels were last asked.
export function checkedText(report: Report, now: number): string {
  if (report.checking) return 'Checking for new versions'
  if (!report.last_check) return report.checks === 'off' ? 'New versions are looked for only on Check now' : 'Not checked for new versions yet'
  const when = agoSaid(now - report.last_check)
  return report.no_answer ? `Asked for new versions ${when}, but nothing answered` : `Checked for new versions ${when}`
}

// whatText is one line on a record: "2.1.312 → 2.1.315, forge doctor finds it".
export function whatText(record: HistoryRecord): string {
  const done = record.result === 'done'
  switch (record.action) {
    case 'update':
      if (done) return `${record.from || '?'} → ${record.to || '?'}${record.detail ? `, ${record.detail}` : ''}`
      return `update ${record.result}${record.from ? `, ${record.from} stays` : ''}${record.detail ? `: ${record.detail}` : ''}`
    case 'install':
      if (done) return `installed${record.to ? ` ${record.to}` : ''}${record.detail ? `, ${record.detail}` : ''}`
      return `install ${record.result}${record.detail ? `: ${record.detail}` : ''}`
    case 'link':
      return done ? record.detail || 'forge linked' : `forge install ${record.result}${record.detail ? `: ${record.detail}` : ''}`
  }
  return record.detail ?? record.result
}

export function useHarnessSettings() {
  const [checks, setChecks] = usePref<'daily' | 'off'>(CHECKS_KEY, 'daily', isChecks)
  const [updates, setUpdates] = usePref<'ask' | 'idle'>(UPDATES_KEY, 'ask', isUpdates)
  return { checks, setChecks, updates, setUpdates }
}


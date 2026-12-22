// Harness defaults: what a session you open in each harness of this machine starts with, and how the harnesses are
// kept up to date: whether the app asks their channels for newer versions once a day, and whether an update waits
// for your key or runs by itself once nothing uses its harness (G3, G4).
import { useMemo, useState } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Button } from '@/components/ui/button'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { CHECKS_KEY, checkHarnesses, isChecks, isUpdates, UPDATES_KEY, useHarnesses, type Found, type Report } from '@/lib/harnesses'
import { LAUNCH_DIR_KEY, useLaunchDir, useLaunchModels } from '@/lib/launch'
import { useRuns } from '@/lib/live'
import { usePrefState } from '@/lib/prefs'
import { useNow } from '@/lib/time'
import { listed } from '@/lib/words'
import { checkedText, harnessLamp } from './harness-logic'
import { TextLink } from './home-parts'
import { Say } from './library-parts'
import { OpenSession } from './open-session'
import { SettingRow, SettingsColumn, SettingsGroup, SettingsNote } from './setting-parts'
import { projectFolders } from './terminal-parts'

export default function HarnessSettingsPanel() {
  const report = useHarnesses()
  if (!report) return <Say busy>Looking for harnesses.</Say>
  return (
    <SettingsColumn slot="harness-settings" data-scroll-key="harness-settings">
      <Sessions report={report} />
      <Updates report={report} />
    </SettingsColumn>
  )
}

// Sessions are the sessions you open yourself: the folder and the model the form starts with.
function Sessions({ report }: { report: Report }) {
  const runs = useRuns()
  const folders = useMemo(() => projectFolders(runs.value?.runs), [runs.value])
  const [dir, setDir] = useLaunchDir()
  const here = report.harnesses.filter((f) => f.state !== 'missing')
  const others = report.harnesses.filter((f) => f.state === 'missing').map((f) => f.id)
  return (
    <SettingsGroup
      id="harness-sessions"
      title="Your sessions"
      about="What a session starts with when you open one in the app. Each one still asks, with these filled in."
    >
      {here.map((found) => (
        <HarnessRow key={found.id} found={found} readOnly={report.read_only} />
      ))}
      {here.length > 0 && (
        <SettingRow id="harness-folder" label="Folder" about="The one you picked last is filled in the next time." setting={LAUNCH_DIR_KEY}>
          <NativeSelect aria-labelledby="harness-folder" className="max-w-[240px] font-mono" value={folders.includes(dir) ? dir : ''} onChange={(event) => setDir(event.target.value)}>
            <NativeSelectOption value="">home folder</NativeSelectOption>
            {folders.map((folder) => (
              <NativeSelectOption key={folder} value={folder} title={folder}>
                {folder.split(/[/\\]/).pop()}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </SettingRow>
      )}
      {here.length === 0 && <SettingsNote>No harness was found on this machine.</SettingsNote>}
      {others.length > 0 && (
        <SettingsNote className="text-muted-foreground">
          Not on this machine: {listed(others)}. <TextLink href="#/library/harnesses/marketplace">Install one</TextLink>
        </SettingsNote>
      )}
      <SettingsNote className="text-muted-foreground">
        forge’s own agents do not use these: the profile of a run names their models. <TextLink href="#/library/models/profiles">Profiles</TextLink>
      </SettingsNote>
    </SettingsGroup>
  )
}

function HarnessRow({ found, readOnly }: { found: Found; readOnly: boolean }) {
  const [models, setModel] = useLaunchModels()
  const lamp = harnessLamp(found)
  const rows = found.models ?? []
  const picked = rows.some((row) => row.alias === models[found.id]) ? models[found.id] : ''
  const id = `harness-model-${found.id}`
  return (
    <SettingRow
      id={id}
      label={found.id}
      about={
        <span className="flex flex-wrap items-center gap-x-1.5">
          <Lamp state={lamp.state} decorative />
          {[found.version, lamp.word === 'found' ? null : lamp.word].filter(Boolean).join(' · ') || 'found'}
        </span>
      }
      state={{ changed: picked !== '', reset: () => setModel(found.id, '') }}
      was="its own default"
    >
      <NativeSelect aria-label={`Model of a new ${found.id} session`} className="max-w-[240px] font-mono" value={picked} onChange={(event) => setModel(found.id, event.target.value)}>
        <NativeSelectOption value="">its own default</NativeSelectOption>
        {rows.map((row) => (
          <NativeSelectOption key={row.alias} value={row.alias} title={row.model}>
            {row.alias}
          </NativeSelectOption>
        ))}
      </NativeSelect>
      <OpenSession harness={found.id} variant="outline" size="sm" disabled={readOnly || found.state !== 'ready'} aria-label={`Open a ${found.id} session`}>
        Open
      </OpenSession>
    </SettingRow>
  )
}

function Updates({ report }: { report: Report }) {
  const checks = usePrefState<'daily' | 'off'>(CHECKS_KEY, 'daily', isChecks)
  const updates = usePrefState<'ask' | 'idle'>(UPDATES_KEY, 'ask', isUpdates)
  const now = useNow(60_000)
  const [failed, setFailed] = useState('')
  const check = () => checkHarnesses().then(() => setFailed(''), (error: unknown) => setFailed(error instanceof Error ? error.message : String(error)))
  const some = report.harnesses.some((f) => f.state !== 'missing')
  return (
    <SettingsGroup
      id="harness-updates"
      title="Updates"
      about="An update goes through the channel the harness came from, waits while anything uses it, and runs forge doctor after."
      action={
        <Button variant="outline" size="sm" disabled={report.checking || !some} onClick={() => void check()}>
          Check now
        </Button>
      }
    >
      <SettingRow
        id="harness-checks"
        label="Look for updates"
        about={
          <>
            Asks each harness’s channel (npm, Homebrew, GitHub) for its newest version, sending only the package name. {failed ? <span className="text-alert-ink">{failed}</span> : `${checkedText(report, now)}.`}
          </>
        }
        setting={CHECKS_KEY}
        state={checks}
        was="Once a day"
      >
        <ToggleGroup aria-labelledby="harness-checks" value={[checks.value]} onValueChange={(value) => isChecks(value[0]) && checks.set(value[0])}>
          <ToggleGroupItem value="daily">Once a day</ToggleGroupItem>
          <ToggleGroupItem value="off">Only on Check now</ToggleGroupItem>
        </ToggleGroup>
      </SettingRow>
      <SettingRow
        id="harness-install"
        label="Install updates"
        about={
          report.read_only
            ? 'The app is read-only: nothing installs.'
            : updates.value === 'idle'
              ? 'A newer version installs once nothing uses the harness. History keeps each one.'
              : 'An update runs only from its Update key.'
        }
        setting={UPDATES_KEY}
        state={updates}
        was="When I say so"
      >
        <ToggleGroup aria-labelledby="harness-install" disabled={report.read_only} value={[updates.value]} onValueChange={(value) => isUpdates(value[0]) && updates.set(value[0])}>
          <ToggleGroupItem value="ask">When I say so</ToggleGroupItem>
          <ToggleGroupItem value="idle">When no session uses it</ToggleGroupItem>
        </ToggleGroup>
      </SettingRow>
    </SettingsGroup>
  )
}

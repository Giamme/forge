// Update settings (G3 and G4, board 8, bottom right): whether the app asks the harnesses' channels for
// their newest versions once a day, and whether an update waits for the user's key or runs by itself
// once nothing uses its harness. The same two settings are in the header's Settings.
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { isChecks, isUpdates, useHarnesses } from '@/lib/harnesses'
import type { PanelProps } from '@/workbench/panels'
import { useHarnessSettings } from './harness-logic'

export default function HarnessSettingsPanel(_props: PanelProps) {
  const { checks, setChecks, updates, setUpdates } = useHarnessSettings()
  const report = useHarnesses()
  const readOnly = report?.read_only ?? false
  return (
    <div data-slot="harness-settings" className="flex h-full min-h-0 flex-col gap-4 overflow-auto p-3.5">
      <section className="flex flex-col gap-1.5" aria-labelledby="harness-checks">
        <span id="harness-checks" className="label-small text-muted-foreground">
          Look for updates
        </span>
        <ToggleGroup size="sm" aria-labelledby="harness-checks" value={[checks]} onValueChange={(value) => isChecks(value[0]) && setChecks(value[0])}>
          <ToggleGroupItem value="daily">Once a day</ToggleGroupItem>
          <ToggleGroupItem value="off">Only on Check now</ToggleGroupItem>
        </ToggleGroup>
        <p className="m-0 text-body text-ink-2">
          The app asks the channel each installed harness came from (npm, Homebrew, GitHub) for its newest version. It sends the package's name and
          nothing else, and asks nothing about a harness you do not have.
        </p>
      </section>
      <section className="flex flex-col gap-1.5" aria-labelledby="harness-updates">
        <span id="harness-updates" className="label-small text-muted-foreground">
          Install updates
        </span>
        <ToggleGroup
          size="sm"
          aria-labelledby="harness-updates"
          disabled={readOnly}
          value={[updates]}
          onValueChange={(value) => isUpdates(value[0]) && setUpdates(value[0])}
        >
          <ToggleGroupItem value="ask">When I say so</ToggleGroupItem>
          <ToggleGroupItem value="idle">When no session uses it</ToggleGroupItem>
        </ToggleGroup>
        <p className="m-0 text-body text-ink-2">
          {updates === 'idle'
            ? 'A newer version installs by itself once no terminal session and no forge agent uses its harness, through the channel it came from. The history keeps each one.'
            : 'An update runs only from its Update key, and waits while anything uses the harness.'}
          {readOnly && ' The app is read-only: it installs nothing.'}
        </p>
      </section>
    </div>
  )
}

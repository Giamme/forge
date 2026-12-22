// Settings (board 20, left): the sections of the app's own settings, which the centre shows, and forge's:
// its configuration (on the right), its models and registry, its first-launch setup. The app's and
// forge's versions at the foot.
import { useEffect, useState, type ReactNode } from 'react'
import { useAppStatus } from '@/lib/live'
import { usePref } from '@/lib/prefs'
import { onShowSection, SECTIONS, wantedSection, type SectionId } from '@/lib/settings'
import { SETUP_DONE_KEY } from '@/lib/setup'
import { cn } from '@/lib/utils'
import { useWorkbench } from '@/workbench/context'

export default function SettingsPanel() {
  const store = useWorkbench()
  const status = useAppStatus()
  const [current, setCurrent] = useState<SectionId>(() => wantedSection() ?? 'appearance')
  const [, setSetupDone] = usePref(SETUP_DONE_KEY, false)
  useEffect(() => onShowSection(setCurrent), [])
  const forge = status?.forge
  return (
    <nav aria-label="Settings" data-slot="settings-nav" className="flex h-full min-h-0 flex-col overflow-auto">
      <Group label="The app">
        {SECTIONS.map((section) => (
          <Item key={section.id} current={section.id === current} onClick={() => store.openSettings(section.id)}>
            {section.title}
          </Item>
        ))}
      </Group>
      <Group label="forge">
        <Item onClick={() => store.openPanel('forge-config')}>forge configuration</Item>
        <Item onClick={() => store.go('#/library/models')}>Models and registry</Item>
        <Item onClick={() => setSetupDone(false)}>The first-launch setup</Item>
      </Group>
      <span className="flex-1" />
      <p className="m-0 border-t border-rule px-3 py-2 mono-meta text-muted-foreground">
        app {status?.version ?? '…'}
        {forge?.version && <> · forge {forge.version}</>}
      </p>
    </nav>
  )
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col pb-1">
      <h2 className="m-0 px-3 pt-3 pb-1 label-small text-muted-foreground">{label}</h2>
      <ul className="m-0 flex list-none flex-col p-0">{children}</ul>
    </div>
  )
}

function Item({ current = false, onClick, children }: { current?: boolean; onClick(): void; children: ReactNode }) {
  return (
    <li>
      <button
        type="button"
        aria-current={current ? 'true' : undefined}
        onClick={onClick}
        className={cn(
          'flex min-h-[30px] w-full cursor-pointer items-center border-0 bg-transparent px-3 text-left text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-route focus-visible:ring-inset',
          current ? 'bg-module-2 font-semibold text-ink-strong shadow-[inset_0_0_0_1px_var(--fd-rule-2)]' : 'text-ink-2 hover:text-ink',
        )}
      >
        {children}
      </button>
    </li>
  )
}

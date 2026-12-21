// The app (board 20, centre): the app's own settings, a section each, every one saying where it is kept:
// the key it has in the settings file, which the panel's first line names. The Settings nav brings a
// section into view (showSection). forge's own configuration is the forge configuration panel's.
import { useEffect, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { CHECKS_KEY, isChecks, isUpdates, UPDATES_KEY, useHarnesses } from '@/lib/harnesses'
import { useAppStatus } from '@/lib/live'
import { KIND_LABELS, kindKey, SYSTEM_KEY, useNotifications } from '@/lib/notifications'
import { usePref } from '@/lib/prefs'
import { askQuit } from '@/lib/quit'
import { onShowSection, READ_ONLY_KEY, SECTIONS, sectionElementId, sectionShown, wantedSection, type SectionId } from '@/lib/settings'
import {
  DEFAULT_FONT_SIZE,
  DEFAULT_SCROLLBACK,
  FONT_SIZE_KEY,
  SCREEN_READER_KEY,
  FONT_SIZES,
  isFontSize,
  isScrollback,
  listShells,
  SCROLLBACK_KEY,
  SCROLLBACKS,
  SHELL_KEY,
  type Shell,
} from '@/lib/terminals'
import { SETUP_DONE_KEY } from '@/lib/setup'
import { ago, useNow } from '@/lib/time'
import { ThemeSettings } from './theme-settings'
import { DEFAULT_UI_SCALE, isMotion, isThemeChoice, isUIScale, MOTION_KEY, UI_SCALE_KEY, UI_SCALES, useTheme, type Motion, type UIScale } from '@/theme/theme'
import { ForgeAbout } from '@/workbench/AppMenu'
import { SystemNotifications } from '@/workbench/Bell'
import { useCommands, useWorkbench } from '@/workbench/context'
import { KeyboardMap } from '@/workbench/KeysSheet'
import { tour } from '@/workbench/tour'
import { useHarnessSettings } from './harness-logic'

const isBool = (value: unknown): value is boolean => typeof value === 'boolean'
const isText = (value: unknown): value is string => typeof value === 'string'

export default function AppSettingsPanel() {
  const status = useAppStatus()
  useEffect(() => {
    const show = (id: SectionId) => {
      const element = document.getElementById(sectionElementId(id))
      if (!element) return
      element.scrollIntoView?.({ block: 'start' })
      element.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true })
      sectionShown(id)
    }
    const first = wantedSection()
    if (first) show(first)
    return onShowSection(show)
  }, [])
  return (
    <div data-slot="app-settings" className="h-full min-h-0 overflow-auto">
      <p className="m-0 border-b border-rule px-3.5 py-2 text-[12px] text-muted-foreground">
        Kept in <span className="mono-meta text-ink-2">{status?.settings ?? 'the settings file'}</span>, with your layouts in layouts.json
        beside it. Point at a setting to see its key.
      </p>
      <Appearance />
      <Themes />
      <Permissions readOnlyFlag={status?.read_only_flag ?? false} />
      <HarnessUpdates readOnly={status?.read_only ?? false} />
      <Terminals />
      <Notifications />
      <Layouts />
      <Keyboard />
      <About />
    </div>
  )
}

function Section({ id, children }: { id: SectionId; children: ReactNode }) {
  const title = SECTIONS.find((section) => section.id === id)?.title ?? id
  const element = sectionElementId(id)
  return (
    <section id={element} aria-labelledby={`${element}-title`} className="flex flex-col gap-3 border-b border-rule p-3.5 last:border-b-0">
      <h2 id={`${element}-title`} tabIndex={-1} className="m-0 text-item font-semibold text-ink-strong outline-none">
        {title}
      </h2>
      {children}
    </section>
  )
}

// Row: a setting's name with its key in the settings file under it, its control, and a word on it.
function Row({ label, id, setting, hint, children }: { label: string; id: string; setting?: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="group/row flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <span className="flex flex-[0_0_170px] flex-col">
        <span id={id} className="text-[13px] text-ink">
          {label}
        </span>
        {setting && (
          <code className="mono-meta text-muted-foreground opacity-0 transition-opacity group-focus-within/row:opacity-100 group-hover/row:opacity-100">
            {setting}
          </code>
        )}
      </span>
      {children}
      {hint && <span className="text-[12px] text-muted-foreground">{hint}</span>}
    </div>
  )
}

function Note({ children }: { children: ReactNode }) {
  return <p className="m-0 max-w-[640px] text-body text-ink-2">{children}</p>
}

function Appearance() {
  const [theme, setTheme] = useTheme()
  const [scale, setScale] = usePref<UIScale>(UI_SCALE_KEY, DEFAULT_UI_SCALE, isUIScale)
  const [motion, setMotion] = usePref<Motion>(MOTION_KEY, 'system', isMotion)
  return (
    <Section id="appearance">
      <Row label="Light or dark" id="set-theme" setting="theme">
        <ToggleGroup aria-labelledby="set-theme" value={[theme]} onValueChange={(value) => isThemeChoice(value[0]) && setTheme(value[0])}>
          <ToggleGroupItem value="system">System</ToggleGroupItem>
          <ToggleGroupItem value="light">Light</ToggleGroupItem>
          <ToggleGroupItem value="dark">Dark</ToggleGroupItem>
        </ToggleGroup>
      </Row>
      <Row label="Interface size" id="set-ui-scale" setting={UI_SCALE_KEY} hint="Ctrl + and Ctrl − step through it, Ctrl 0 resets it. Terminals keep their own text size.">
        <ToggleGroup
          aria-labelledby="set-ui-scale"
          value={[String(scale)]}
          onValueChange={(value) => {
            const next = Number(value[0])
            if (isUIScale(next)) setScale(next)
          }}
        >
          {UI_SCALES.map((size) => (
            <ToggleGroupItem key={size} value={String(size)}>
              {size}%
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </Row>
      <Row label="Motion" id="set-motion" setting={MOTION_KEY}>
        <ToggleGroup aria-labelledby="set-motion" value={[motion]} onValueChange={(value) => isMotion(value[0]) && setMotion(value[0])}>
          <ToggleGroupItem value="system">As the system</ToggleGroupItem>
          <ToggleGroupItem value="less">Less</ToggleGroupItem>
        </ToggleGroup>
      </Row>
    </Section>
  )
}

// Themes: the picker and the editor (theme-settings.tsx).
function Themes() {
  return (
    <Section id="themes">
      <ThemeSettings />
    </Section>
  )
}

// Permissions: read only, or ask first. Every change asks first in this version, and that cannot be
// turned off. Started with --read-only, the app stays read-only whatever the setting says.
function Permissions({ readOnlyFlag }: { readOnlyFlag: boolean }) {
  const [readOnly, setReadOnly] = usePref(READ_ONLY_KEY, false, isBool)
  const mode = readOnlyFlag || readOnly ? 'read' : 'ask'
  return (
    <Section id="permissions">
      <Row label="What the app may do" id="set-permissions" setting={READ_ONLY_KEY}>
        <ToggleGroup
          aria-labelledby="set-permissions"
          disabled={readOnlyFlag}
          value={[mode]}
          onValueChange={(value) => value[0] && setReadOnly(value[0] === 'read')}
        >
          <ToggleGroupItem value="read">Read only</ToggleGroupItem>
          <ToggleGroupItem value="ask">Ask first</ToggleGroupItem>
        </ToggleGroup>
      </Row>
      <Note>
        {readOnlyFlag
          ? 'The app was started with --read-only, so it stays read-only: start it without the flag to let it change anything.'
          : mode === 'read'
            ? 'The app shows each command to copy and runs nothing: no run starts, no terminal opens, no harness updates. The server refuses every change too.'
            : 'Every change shows its exact forge command first, and runs only when you say so. That cannot be turned off.'}
      </Note>
    </Section>
  )
}

function HarnessUpdates({ readOnly }: { readOnly: boolean }) {
  const { checks, setChecks, updates, setUpdates } = useHarnessSettings()
  const report = useHarnesses()
  const now = useNow(60_000)
  const last = report?.last_check
  return (
    <Section id="harness-updates">
      <Row label="Look for updates" id="set-checks" setting={CHECKS_KEY} hint={last ? `last checked ${ago(now - last)}` : undefined}>
        <ToggleGroup aria-labelledby="set-checks" value={[checks]} onValueChange={(value) => isChecks(value[0]) && setChecks(value[0])}>
          <ToggleGroupItem value="daily">Once a day</ToggleGroupItem>
          <ToggleGroupItem value="off">Only on Check now</ToggleGroupItem>
        </ToggleGroup>
      </Row>
      <Row label="Install them" id="set-updates" setting={UPDATES_KEY}>
        <ToggleGroup
          aria-labelledby="set-updates"
          disabled={readOnly}
          value={[updates]}
          onValueChange={(value) => isUpdates(value[0]) && setUpdates(value[0])}
        >
          <ToggleGroupItem value="ask">When I say so</ToggleGroupItem>
          <ToggleGroupItem value="idle">When no session uses the harness</ToggleGroupItem>
        </ToggleGroup>
      </Row>
      <Note>
        An update goes through the channel the harness came from, waits while anything uses it, and runs forge doctor after.
        {readOnly && ' The app is read-only: it installs nothing.'}
      </Note>
    </Section>
  )
}

function Terminals() {
  const [shell, setShell] = usePref(SHELL_KEY, '', isText)
  const [fontSize, setFontSize] = usePref(FONT_SIZE_KEY, DEFAULT_FONT_SIZE, isFontSize)
  const [scrollback, setScrollback] = usePref(SCROLLBACK_KEY, DEFAULT_SCROLLBACK, isScrollback)
  const [screenReader, setScreenReader] = usePref(SCREEN_READER_KEY, false, isBool)
  const [shells, setShells] = useState<Shell[] | null>(null)
  useEffect(() => {
    let live = true
    listShells()
      .then((answer) => live && setShells(answer.shells))
      .catch(() => live && setShells([]))
    return () => {
      live = false
    }
  }, [])
  const own = shells?.find((s) => s.default)
  const others = shells?.filter((s) => !s.default) ?? []
  // A shell the setting names that is gone (or not listed) is shown as such: a new terminal runs the user's own.
  const missing = shell !== '' && shells !== null && !shells.some((s) => s.path === shell)
  return (
    <Section id="terminals">
      <Row label="Shell" id="set-shell" setting={SHELL_KEY} hint={missing ? 'Not found: a new terminal runs your own shell.' : undefined}>
        <NativeSelect
          aria-labelledby="set-shell"
          className="mono-meta"
          value={own && shell === own.path ? '' : shell}
          onChange={(event) => setShell(event.target.value)}
        >
          <NativeSelectOption value="">{own ? `${own.name} (your own shell)` : 'Your own shell'}</NativeSelectOption>
          {others.map((s) => (
            <NativeSelectOption key={s.path} value={s.path}>
              {s.name} · {s.path}
            </NativeSelectOption>
          ))}
          {missing && <NativeSelectOption value={shell}>{shell}</NativeSelectOption>}
        </NativeSelect>
      </Row>
      <Row label="Text size" id="set-font-size" setting={FONT_SIZE_KEY}>
        <NativeSelect
          aria-labelledby="set-font-size"
          value={String(fontSize)}
          onChange={(event) => {
            const value = Number(event.target.value)
            if (isFontSize(value)) setFontSize(value)
          }}
        >
          {FONT_SIZES.map((size) => (
            <NativeSelectOption key={size} value={String(size)}>
              {size} px
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </Row>
      <Row label="Keep" id="set-scrollback" setting={SCROLLBACK_KEY} hint="lines per terminal">
        <NativeSelect
          aria-labelledby="set-scrollback"
          value={String(scrollback)}
          onChange={(event) => {
            const value = Number(event.target.value)
            if (isScrollback(value)) setScrollback(value)
          }}
        >
          {SCROLLBACKS.map((lines) => (
            <NativeSelectOption key={lines} value={String(lines)}>
              {lines.toLocaleString('en')}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </Row>
      <Row label="Screen readers" id="set-screen-reader" setting={SCREEN_READER_KEY}>
        <label className="inline-flex min-h-7 items-center gap-1.5 text-[13px] text-ink">
          <input
            type="checkbox"
            aria-describedby="set-screen-reader"
            className="m-0 accent-route"
            checked={screenReader}
            onChange={(event) => setScreenReader(event.target.checked)}
          />
          Read what a terminal prints to a screen reader
        </label>
      </Row>
      <Note>The shell is for a terminal opened with nothing to run; a terminal already open keeps its own.</Note>
    </Section>
  )
}

function Notifications() {
  const list = useNotifications()
  return (
    <Section id="notifications">
      <span id="set-notes" className="text-[13px] text-ink">
        Tell me when
      </span>
      <ul aria-labelledby="set-notes" className="m-0 flex list-none flex-col gap-1.5 p-0">
        {(list?.kinds ?? []).map((kind) => (
          <Kind key={kind.id} id={kind.id} on={kind.on} />
        ))}
      </ul>
      <div className="group/row flex flex-wrap items-start gap-x-3">
        <SystemNotifications />
        <code className="ml-auto mono-meta text-muted-foreground opacity-0 transition-opacity group-focus-within/row:opacity-100 group-hover/row:opacity-100">{SYSTEM_KEY}</code>
      </div>
    </Section>
  )
}

// Kind is one kind's switch: the app reads it (notifications.<kind>); its list says the default.
function Kind({ id, on }: { id: string; on: boolean }) {
  const [value, setValue] = usePref(kindKey(id), on, isBool)
  return (
    <li className="group/row flex flex-wrap items-center gap-x-3">
      <label className="inline-flex min-h-7 items-center gap-1.5 text-[13px] text-ink">
        <input type="checkbox" className="m-0 accent-route" checked={value} onChange={(event) => setValue(event.target.checked)} />
        {KIND_LABELS[id] ?? id}
      </label>
      <code className="ml-auto mono-meta text-muted-foreground opacity-0 transition-opacity group-focus-within/row:opacity-100 group-hover/row:opacity-100">{kindKey(id)}</code>
    </li>
  )
}

function Layouts() {
  const store = useWorkbench()
  const [perProject] = usePref('layouts.perProject', false, isBool)
  usePref<unknown>('layouts.locked', null) // read again when a page is locked or unlocked
  const locked = store.lockedKeys()
  return (
    <Section id="layouts">
      <div className="group/row flex flex-wrap items-center gap-x-3">
        <label className="inline-flex min-h-7 items-center gap-1.5 text-[13px] text-ink">
          <input type="checkbox" className="m-0 accent-route" checked={perProject} onChange={(event) => store.setPerProject(event.target.checked)} />
          One arrangement per project: the pages of a run or a project keep one arrangement for each repository
        </label>
        <code className="ml-auto mono-meta text-muted-foreground opacity-0 transition-opacity group-focus-within/row:opacity-100 group-hover/row:opacity-100">layouts.perProject</code>
      </div>
      <div className="mt-2 flex items-center gap-3">
        <h4 className="m-0 label-small text-muted-foreground">Locked pages</h4>
        <code className="ml-auto mono-meta text-muted-foreground">layouts.locked</code>
      </div>
      {locked.length === 0 ? (
        <Note>No page is locked. Lock this page, in a page's menu, keeps its panels where they are: no dragging, no closing.</Note>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-1 p-0">
          {locked.map(({ key, name }) => (
            <li key={key} className="flex min-h-7 items-center gap-3 text-[13px] text-ink">
              <span className="min-w-0 flex-1 truncate">{name}</span>
              <Button variant="ghost" size="sm" onClick={() => store.unlock(key)} aria-label={`Unlock ${name}`}>
                Unlock
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Section>
  )
}

function Keyboard() {
  return (
    <Section id="keyboard">
      <Note>The keys are the same on every page; ? shows them anywhere.</Note>
      <KeyboardMap />
    </Section>
  )
}

// About: forge, where it was found, the first-launch setup, the tour and what moved again, and Quit.
function About() {
  const [, setSetupDone] = usePref(SETUP_DONE_KEY, false)
  const commands = useCommands()
  return (
    <Section id="about">
      <ForgeAbout />
      <span className="flex flex-wrap gap-1.5">
        <Button variant="outline" size="sm" onClick={() => setSetupDone(false)}>
          The first-launch setup
        </Button>
        <Button variant="outline" size="sm" onClick={() => tour.start()}>
          Take the tour
        </Button>
        <Button variant="outline" size="sm" onClick={() => commands.setMoved(true)}>
          What moved
        </Button>
        <Button variant="outline" size="sm" onClick={() => askQuit()}>
          Quit the app…
        </Button>
      </span>
    </Section>
  )
}

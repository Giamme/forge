// The app (board 20, centre): the app's own settings, a group each, every one with what it does, a way back to how
// the app comes, and the key it has in the settings file, which About names. The Settings nav brings a group into view
// (showSection). forge's own configuration, the harnesses' defaults and the disk are the page's
// other tabs.
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { EFFECTS_KEY, useCanShow, useEffects } from '@/backdrop/use-effects'
import { PathWords } from '@/components/forge/path-words'
import { Icon } from '@/components/icons'
import { PathKeys } from '@/components/path-keys'
import { Button } from '@/components/ui/button'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { useAppIcon } from '@/lib/app-icon'
import { useDesktop } from '@/lib/desktop'
import { useAppStatus } from '@/lib/live'
import { KIND_LABELS, kindKey, SYSTEM_KEY, useNotifications } from '@/lib/notifications'
import { usePref, usePrefState } from '@/lib/prefs'
import { askQuit } from '@/lib/quit'
import { onShowSection, READ_ONLY_KEY, SECTIONS, sectionElementId, sectionRead, sectionShown, settingId, wantedSection, type SectionId } from '@/lib/settings'
import { useSystemNotes } from '@/lib/system-notes'
import { cn } from '@/lib/utils'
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
import { bringIntoView } from '@/lib/stays-in-view'
import { upper } from '@/lib/words'
import { DEFAULT_UI_SCALE, isMotion, isUIScale, MOTION_KEY, UI_SCALE_KEY, UI_SCALES, useTheme, type Motion, type UIScale } from '@/theme/theme'
import { FOUND_BY } from '@/workbench/blockers'
import { useCommands, useWorkbench } from '@/workbench/context'
import { written } from '@/workbench/keys'
import { KeyboardMap } from '@/workbench/KeysSheet'
import { tour } from '@/workbench/tour'
import { ForgeVersion } from './forge-version'
import { SettingRow, SettingsColumn, SettingsGroup, SwitchRow } from './setting-parts'
import { LIT, LIT_KEY } from './setting-shown'
import { ThemeMode } from './theme-mode'
import { ThemeSettings } from './theme-settings'

const isBool = (value: unknown): value is boolean => typeof value === 'boolean'
const isText = (value: unknown): value is string => typeof value === 'string'

export default function AppSettingsPanel() {
  const status = useAppStatus()
  const page = useRef<HTMLDivElement>(null)
  const onShown = useSections(page)
  return (
    <SettingsColumn slot="app-settings" ref={page} onShown={onShown}>
      <Appearance />
      <Group id="themes" about="The colours, faces and shapes of the whole app. Copy one to make it yours.">
        <div className="pt-2.5">
          <ThemeSettings />
        </div>
      </Group>
      <Permissions readOnlyFlag={status?.read_only_flag ?? false} />
      <Terminals />
      <Notifications />
      <Layouts />
      <Group id="keyboard" about="The keys are the same on every page; ? shows them anywhere.">
        <div data-setting-name={settingId('Every key')} className={cn('pt-3', LIT)}>
          <KeyboardMap />
        </div>
      </Group>
      <About />
    </SettingsColumn>
  )
}

const READ_AT = 64 // px under the page's top: a section is the one read once it starts above this

// Place is where one was brought: to a section or to a setting in it, and where the page stood then. That section stays
// the one read while the page stands there: the last ones are too short to come to the top.
type Place = { id: SectionId; at: number } | null

function arrived(page: RefObject<HTMLDivElement | null>, place: RefObject<Place>, element: HTMLElement) {
  const section = SECTIONS.find(({ id }) => sectionElementId(id) === element.closest('section')?.id)
  if (!section || !page.current) return
  place.current = { id: section.id, at: page.current.scrollTop }
  sectionRead(section.id)
}

// useSections brings the section one asks for into view, and says which one is read as the page scrolls. It gives what
// the page calls once it has brought one to a setting.
function useSections(page: RefObject<HTMLDivElement | null>) {
  const place = useRef<Place>(null)
  useEffect(() => {
    const box = page.current
    if (!box) return
    let stop: (() => void) | undefined
    const show = (id: SectionId) => {
      const element = document.getElementById(sectionElementId(id))
      if (!element) return
      stop?.()
      stop = bringIntoView(element, box.firstElementChild ?? box, 'start', () => arrived(page, place, element))
      element.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true })
      sectionShown(id)
    }
    const read = () => {
      if (place.current && Math.abs(box.scrollTop - place.current.at) < 2) return
      place.current = null
      sectionRead(sectionAt(box))
    }
    const first = wantedSection()
    if (first) show(first)
    else read()
    const off = onShowSection(show)
    box.addEventListener('scroll', read, { passive: true })
    // Behind another tab the page has no size, and comes back at its top without a word.
    const sizes = new ResizeObserver(read)
    sizes.observe(box)
    return () => {
      stop?.()
      sizes.disconnect()
      box.removeEventListener('scroll', read)
      off()
      sectionRead(null)
    }
  }, [page])
  return (row: HTMLElement) => arrived(page, place, row)
}

// sectionAt is the section at the top of the page, the last one once the page is scrolled to its end.
function sectionAt(box: HTMLElement): SectionId {
  if (box.scrollTop <= 0) return SECTIONS[0].id
  if (box.scrollTop + box.clientHeight >= box.scrollHeight - 2) return SECTIONS[SECTIONS.length - 1].id
  const line = box.getBoundingClientRect().top + READ_AT
  const above = SECTIONS.filter(({ id }) => (document.getElementById(sectionElementId(id))?.getBoundingClientRect().top ?? Infinity) <= line)
  return above.at(-1)?.id ?? SECTIONS[0].id
}

function Group({ id, ...props }: { id: SectionId; about?: ReactNode; children: ReactNode }) {
  return <SettingsGroup id={sectionElementId(id)} title={SECTIONS.find((section) => section.id === id)?.title ?? id} {...props} />
}

function Appearance() {
  const [theme, setTheme] = useTheme()
  const scale = usePrefState<UIScale>(UI_SCALE_KEY, DEFAULT_UI_SCALE, isUIScale)
  const motion = usePrefState<Motion>(MOTION_KEY, 'system', isMotion)
  const effects = useEffects()
  const canShow = useCanShow()
  return (
    <Group id="appearance">
      <SettingRow id="set-theme" label="Light or dark" setting="theme" state={{ changed: theme !== 'system', reset: () => setTheme('system') }} was="System">
        <ThemeMode aria-labelledby="set-theme" />
      </SettingRow>
      <SettingRow
        id="set-ui-scale"
        label="Interface size"
        about={written('Ctrl + and Ctrl − step through it, Ctrl 0 resets it. Terminals keep their own text size.')}
        setting={UI_SCALE_KEY}
        state={scale}
        was={`${DEFAULT_UI_SCALE}%`}
      >
        <ToggleGroup
          aria-labelledby="set-ui-scale"
          value={[String(scale.value)]}
          onValueChange={(value) => {
            const next = Number(value[0])
            if (isUIScale(next)) scale.set(next)
          }}
        >
          {UI_SCALES.map((size) => (
            <ToggleGroupItem key={size} value={String(size)}>
              {size}%
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </SettingRow>
      <SettingRow id="set-motion" label="Motion" about="Less leaves out slides, fades and the blinking of a lamp." setting={MOTION_KEY} state={motion} was="As the system">
        <ToggleGroup aria-labelledby="set-motion" value={[motion.value]} onValueChange={(value) => isMotion(value[0]) && motion.set(value[0])}>
          <ToggleGroupItem value="system">As the system</ToggleGroupItem>
          <ToggleGroupItem value="less">Less</ToggleGroupItem>
        </ToggleGroup>
      </SettingRow>
      <SwitchRow
        label="Background effects"
        about={
          canShow
            ? 'What moves behind Home and answers to the pointer: molten metal, and now and then a season. It lies still with less motion.'
            : 'There is none to show here: it takes a graphics card that this browser can draw with.'
        }
        setting={EFFECTS_KEY}
        state={effects}
        checked={effects.value}
        disabled={!canShow}
        onChange={effects.set}
      />
    </Group>
  )
}

// Permissions: read only, or ask first. Every change asks first in this version, and that cannot be
// turned off. Started with --read-only, the app stays read-only whatever the setting says.
function Permissions({ readOnlyFlag }: { readOnlyFlag: boolean }) {
  const readOnly = usePrefState(READ_ONLY_KEY, false, isBool)
  const mode = readOnlyFlag || readOnly.value ? 'read' : 'ask'
  return (
    <Group id="permissions">
      <SettingRow
        id="set-permissions"
        label="What the app may do"
        about={
          readOnlyFlag
            ? 'The app was started with --read-only, so it stays read-only: start it without the flag to let it change anything.'
            : mode === 'read'
              ? 'The app shows each command to copy and runs nothing: no run starts, no terminal opens, no harness updates. The server refuses every change too.'
              : 'Every change shows its exact forge command first, and runs only when you say so. That cannot be turned off.'
        }
        setting={READ_ONLY_KEY}
      >
        <ToggleGroup aria-labelledby="set-permissions" disabled={readOnlyFlag} value={[mode]} onValueChange={(value) => value[0] && readOnly.set(value[0] === 'read')}>
          <ToggleGroupItem value="read">Read only</ToggleGroupItem>
          <ToggleGroupItem value="ask">Ask first</ToggleGroupItem>
        </ToggleGroup>
      </SettingRow>
    </Group>
  )
}

function Terminals() {
  const shell = usePrefState(SHELL_KEY, '', isText)
  const fontSize = usePrefState(FONT_SIZE_KEY, DEFAULT_FONT_SIZE, isFontSize)
  const scrollback = usePrefState(SCROLLBACK_KEY, DEFAULT_SCROLLBACK, isScrollback)
  const screenReader = usePrefState(SCREEN_READER_KEY, false, isBool)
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
  const missing = shell.value !== '' && shells !== null && !shells.some((s) => s.path === shell.value)
  return (
    <Group id="terminals">
      <SettingRow
        id="set-shell"
        label="Shell"
        about={missing ? <span className="text-warn-ink">Not found: a new terminal runs your own shell.</span> : 'For a terminal opened with nothing to run. One already open keeps its own.'}
        setting={SHELL_KEY}
        state={shell}
        was="your own shell"
      >
        <NativeSelect
          aria-labelledby="set-shell"
          className="max-w-[240px] mono-code"
          value={own && shell.value === own.path ? '' : shell.value}
          onChange={(event) => shell.set(event.target.value)}
        >
          <NativeSelectOption value="">{own ? `${own.name} (your own shell)` : 'Your own shell'}</NativeSelectOption>
          {others.map((s) => (
            <NativeSelectOption key={s.path} value={s.path}>
              {s.name} · {s.path}
            </NativeSelectOption>
          ))}
          {missing && <NativeSelectOption value={shell.value}>{shell.value}</NativeSelectOption>}
        </NativeSelect>
      </SettingRow>
      <SettingRow id="set-font-size" label="Text size" about={<Sample size={fontSize.value} />} setting={FONT_SIZE_KEY} state={fontSize} was={`${DEFAULT_FONT_SIZE} px`}>
        <NativeSelect
          aria-labelledby="set-font-size"
          value={String(fontSize.value)}
          onChange={(event) => {
            const value = Number(event.target.value)
            if (isFontSize(value)) fontSize.set(value)
          }}
        >
          {FONT_SIZES.map((size) => (
            <NativeSelectOption key={size} value={String(size)}>
              {size} px
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </SettingRow>
      <SettingRow
        id="set-scrollback"
        label="Lines kept"
        about="How far back each terminal scrolls. More lines take more memory."
        setting={SCROLLBACK_KEY}
        state={scrollback}
        was={DEFAULT_SCROLLBACK.toLocaleString('en')}
      >
        <NativeSelect
          aria-labelledby="set-scrollback"
          value={String(scrollback.value)}
          onChange={(event) => {
            const value = Number(event.target.value)
            if (isScrollback(value)) scrollback.set(value)
          }}
        >
          {SCROLLBACKS.map((lines) => (
            <NativeSelectOption key={lines} value={String(lines)}>
              {lines.toLocaleString('en')}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </SettingRow>
      <SwitchRow
        label="Read terminals to a screen reader"
        about="A screen reader says what a terminal prints. It slows a terminal with much output."
        setting={SCREEN_READER_KEY}
        checked={screenReader.value}
        onChange={screenReader.set}
      />
    </Group>
  )
}

// Sample is a line of a terminal at the size picked: as large as it will be there, whatever the interface size.
function Sample({ size }: { size: number }) {
  return (
    <span aria-hidden="true" data-glass="" className="mt-1 inline-block w-fit max-w-full overflow-hidden rounded-small px-2.5 py-1 font-mono whitespace-nowrap [zoom:calc(1/var(--fd-zoom,1))]">
      <span style={{ fontSize: size, lineHeight: 1.4 }}>
        <span className="text-glass-dim">~/code $</span> forge status
      </span>
    </span>
  )
}

const ALSO_SYSTEM = 'Also as system notifications'

function Notifications() {
  const list = useNotifications()
  const system = useSystemNotes()
  const counts = useDesktop()?.os === 'darwin' // a Mac shows a number on the icon only of a program that may notify
  return (
    <Group id="notifications" about="The bell in the bar keeps them all. Tell me when:">
      {(list?.kinds ?? []).map((kind) => (
        <Kind key={kind.id} id={kind.id} on={kind.on} />
      ))}
      {system.settings ? (
        <SettingRow id="set-system-notes" label={ALSO_SYSTEM} about={system.says} setting={SYSTEM_KEY}>
          <Button variant="outline" size="sm" onClick={system.settings}>
            Open System Settings
          </Button>
        </SettingRow>
      ) : (
        <SwitchRow
          label={ALSO_SYSTEM}
          about={system.says ?? `Shown by the system while you look at something else${counts ? ', and what waits for you is counted on the icon in the Dock' : ''}.`}
          setting={SYSTEM_KEY}
          checked={system.on}
          disabled={system.off}
          onChange={(on) => void system.choose(on)}
        />
      )}
    </Group>
  )
}

// Kind is one kind's switch: the app reads it (notifications.<kind>); its list says the default.
function Kind({ id, on }: { id: string; on: boolean }) {
  const [value, setValue] = usePref(kindKey(id), on, isBool)
  return <SwitchRow label={KIND_LABELS[id] ?? id} setting={kindKey(id)} checked={value} onChange={setValue} />
}

function Layouts() {
  const store = useWorkbench()
  const [perProject] = usePref('layouts.per-project', false, isBool)
  usePref<unknown>('layouts.locked', null) // read again when a page is locked or unlocked
  const locked = store.lockedKeys()
  return (
    <Group id="layouts">
      <SwitchRow
        label="One arrangement per project"
        about="The pages of a run or a project keep one arrangement for each repository."
        setting="layouts.per-project"
        checked={perProject}
        onChange={(on) => store.setPerProject(on)}
      />
      <SettingRow
        id="set-locked"
        label="Locked pages"
        about={
          locked.length === 0
            ? "No page is locked. Lock this page, in a page's menu, keeps its panels where they are: no dragging, no closing."
            : 'Their panels stay where they are: no dragging, no closing.'
        }
        setting="layouts.locked"
        wide={locked.length > 0}
      >
        {locked.length > 0 && (
          <ul aria-labelledby="set-locked" className="m-0 flex w-full list-none flex-wrap gap-1.5 p-0">
            {locked.map(({ key, name }) => (
              <li key={key} className="inline-flex min-h-7 items-center gap-1.5 rounded-key border border-rule-2 bg-module-2 pr-1 pl-2.5 text-[13px] text-ink">
                <Icon name="lock" size={12} className="text-muted-foreground" />
                <span className="min-w-0 truncate">{name}</span>
                <Button variant="ghost" size="sm" onClick={() => store.unlock(key)} aria-label={`Unlock ${name}`}>
                  Unlock
                </Button>
              </li>
            ))}
          </ul>
        )}
      </SettingRow>
    </Group>
  )
}

// About: Forge and its updates; where forge was found and where the app keeps what it remembers; the first-launch setup, the
// tour and what moved again, and Quit.
function About() {
  const status = useAppStatus()
  const icon = useAppIcon()
  const [, setSetupDone] = usePref(SETUP_DONE_KEY, false)
  const commands = useCommands()
  const forge = status?.forge
  return (
    <Group id="about">
      <ForgeVersion />
      {forge && (
        <Fact name="forge" path={forge.root} what="forge" meta={forge.source && upper(FOUND_BY[forge.source] ?? '')}>
          {forge.state === 'missing' ? 'Not found' : `forge ${forge.version}`}
          {forge.state === 'too-old' && <span className="text-alert-ink"> (too old: {forge.min_version} or later)</span>}
        </Fact>
      )}
      {status && (
        <Fact name="This app" path={status.state} what="the app’s folder" meta="What it remembers: notes, commands, extensions’ data">
          forge-dash {status.version}
        </Fact>
      )}
      {icon && (
        <Fact name="Icon" path={icon.path} what="the icon" action={icon.there ? 'Take it out…' : 'Put it there…'} onAction={icon.ask}>
          {icon.there ? upper(icon.place) : `Not ${icon.place}`}
        </Fact>
      )}
      {status?.settings && (
        <Fact name="Settings file" path={status.settings} what="the settings file" meta="Point at a setting to see its key in it. layouts.json beside it has your pages">
          prefs.json
        </Fact>
      )}
      <div className="flex flex-wrap gap-1.5 pt-3">
        <Button variant="outline" size="sm" data-setting-name={settingId('The first-launch setup')} className={LIT_KEY} onClick={() => setSetupDone(false)}>
          The first-launch setup
        </Button>
        <Button variant="outline" size="sm" data-setting-name={settingId('Take the tour')} className={LIT_KEY} onClick={() => tour.start()}>
          Take the tour
        </Button>
        <Button variant="outline" size="sm" data-setting-name={settingId('What moved')} className={LIT_KEY} onClick={() => commands.setMoved(true)}>
          What moved
        </Button>
        <span className="flex-1" />
        <Button variant="outline" size="sm" data-setting-name={settingId('Quit the app')} className={LIT_KEY} onClick={() => askQuit()}>
          Quit the app…
        </Button>
      </div>
    </Group>
  )
}

// Fact is a line of About: what it is, its version, and where it is, with a key at its end for what can be done with it.
function Fact({ name, path, what = '', meta, action, onAction, children }: { name: string; path?: string; what?: string; meta?: string; action?: string; onAction?: () => void; children: ReactNode }) {
  return (
    <div data-setting-name={settingId(name)} className={cn('flex min-h-11 flex-wrap items-center gap-x-4 gap-y-0.5 border-b border-rule py-2.5 text-[13px]', LIT)}>
      <span className="w-24 flex-none text-muted-foreground">{name}</span>
      <span className="text-ink-strong">{children}</span>
      {path && (
        <span className="flex min-w-0 items-center gap-1 text-ink-2">
          <span className="min-w-0 mono-code wrap-anywhere"><PathWords text={path} /></span>
          <PathKeys path={path} what={what} />
        </span>
      )}
      {meta && <span className="text-[12px] text-muted-foreground">{meta}</span>}
      {action && (
        <Button variant="outline" size="sm" className="ml-auto" onClick={onAction}>
          {action}
        </Button>
      )}
    </div>
  )
}

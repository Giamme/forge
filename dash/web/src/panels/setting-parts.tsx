// What the Settings pages are made of: a column narrow enough to read, groups of settings under a heading, and a setting
// a row, parted from the next by a hairline: its name and what it does on the left, its control on the right. A setting
// that was changed has a key back to how the app comes, and its key in the settings file shows when the row is pointed
// at or has the focus.
import { useId, useRef, type ReactNode, type Ref } from 'react'
import { Icon } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import type { PrefState } from '@/lib/prefs'
import { settingId } from '@/lib/settings'
import { cn } from '@/lib/utils'
import { LIT, useSettingShown } from './setting-shown'

// SettingsColumn is a Settings page: it scrolls, its settings stay in the middle of a wide panel, and it brings the one
// an address names into view. onShown is called once it has, onMissing when that one does not show, for a page that
// left it out.
export function SettingsColumn({
  slot,
  children,
  onMissing,
  onShown,
  ...props
}: {
  slot: string
  children: ReactNode
  onMissing?(): void
  onShown?(row: HTMLElement): void
  ref?: Ref<HTMLDivElement>
  role?: 'region'
  'aria-label'?: string
  'data-scroll-key'?: string
}) {
  const column = useRef<HTMLDivElement>(null)
  useSettingShown(column, { onMissing, onShown })
  return (
    <div data-slot={slot} className="@container/settings h-full min-h-0 overflow-auto outline-offset-[-2px]" {...props}>
      <div ref={column} className="mx-auto flex w-full max-w-[820px] flex-col gap-9 px-4 pt-5 pb-14 @min-[700px]/settings:px-8">{children}</div>
    </div>
  )
}

// SettingsGroup is a heading with a word on what it holds, and its settings under it.
export function SettingsGroup({
  id,
  title,
  about,
  action,
  children,
}: {
  id: string
  title: string
  about?: ReactNode
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} data-setting-name={settingId(title)} className={cn('flex scroll-mt-5 flex-col gap-1', LIT)}>
      <div className="flex flex-wrap items-end gap-x-4 gap-y-1.5">
        <div className="flex min-w-0 flex-1 basis-[260px] flex-col gap-0.5">
          <h2 id={`${id}-title`} tabIndex={-1} className="m-0 text-panel text-ink-strong outline-none">
            {title}
          </h2>
          {about && <div className="text-body text-muted-foreground">{about}</div>}
        </div>
        {action && <div className="flex flex-none flex-wrap items-center gap-1.5">{action}</div>}
      </div>
      <div className="flex flex-col">{children}</div>
    </section>
  )
}

// SettingRow is one setting. id names its label, which its control points at (aria-labelledby). A setting of the app
// shows its key when pointed at; a key of forge's (code) is what one types, so it always shows, with who set it.
export function SettingRow({
  id,
  label,
  mono = false,
  about,
  setting,
  code,
  from,
  state,
  was,
  htmlFor,
  wide = false,
  keys,
  children,
}: {
  id: string
  label: string
  mono?: boolean // the label is a name to type
  about?: ReactNode
  setting?: string // its key in the settings file
  code?: string // its key in forge's configuration
  from?: string // who set it, when it is not as forge comes
  state?: Pick<PrefState<unknown>, 'changed' | 'reset'>
  was?: string // what it goes back to, in the control's own words
  htmlFor?: string // the control a press on the label works
  wide?: boolean // the control takes a line of its own under the words
  keys?: ReactNode // what one can do with it, under its words; in a narrow column under its control
  children?: ReactNode
}) {
  const Label = htmlFor ? 'label' : 'span'
  return (
    <div
      data-setting={setting}
      data-setting-name={settingId(label)}
      className={cn(
        LIT,
        'group/row grid gap-x-6 gap-y-2 border-b border-rule py-3 last:border-b-0',
        !wide && '@min-[560px]/settings:min-h-[54px] @min-[560px]/settings:grid-cols-[minmax(0,1fr)_auto] @min-[560px]/settings:items-center',
      )}
    >
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="flex min-w-0 flex-wrap items-baseline gap-x-2.5">
          <Label id={id} htmlFor={htmlFor} className={cn(mono ? 'mono-value' : 'text-[13px]', 'text-ink-strong', htmlFor && 'cursor-pointer')}>
            {label}
          </Label>
          {setting && (
            <code className="mono-code text-muted-foreground opacity-0 transition-opacity group-focus-within/row:opacity-100 group-hover/row:opacity-100">{setting}</code>
          )}
          {code && <code className="mono-code text-muted-foreground">{code}</code>}
          {from && <span className="text-[12px] text-ink-2">{from}</span>}
        </span>
        {about && <span className="max-w-[560px] text-[12.5px] leading-[18px] text-muted-foreground">{about}</span>}
      </div>
      <div className={cn('flex min-w-0 items-center gap-2', !!keys && !wide && '@min-[560px]/settings:row-span-2')}>
        {state?.changed && (
          <Tip label={code ? `Unset it: back to ${was}` : was ? `Back to ${was}, as the app comes` : 'Back to how the app comes'}>
            <Button variant="ghost" size="icon-sm" aria-label={`${code ? 'Unset' : 'Reset'} ${label}`} onClick={state.reset}>
              <Icon name="undo" size={14} />
            </Button>
          </Tip>
        )}
        {children}
      </div>
      {keys && <div className="flex min-w-0 flex-wrap items-center gap-1.5">{keys}</div>}
    </div>
  )
}

// SwitchRow is a setting that is on or off. A press on its name works the switch too.
export function SwitchRow({
  label,
  about,
  setting,
  state,
  checked,
  disabled = false,
  onChange,
}: {
  label: string
  about?: ReactNode
  setting?: string
  state?: Pick<PrefState<unknown>, 'changed' | 'reset'>
  checked: boolean
  disabled?: boolean
  onChange(on: boolean): void
}) {
  const id = useId()
  return (
    <SettingRow id={`${id}-label`} label={label} about={about} setting={setting} state={state} was={state?.changed ? (checked ? 'off' : 'on') : undefined} htmlFor={`${id}-switch`}>
      <Switch id={`${id}-switch`} aria-labelledby={`${id}-label`} checked={checked} disabled={disabled} onCheckedChange={onChange} />
    </SettingRow>
  )
}

// SettingsNote is a line under the settings of a group that is none: why a control is off, where to go for the rest.
// One that shows instead of settings names them, so that who looks for one of them is led here.
export function SettingsNote({ children, className, instead }: { children: ReactNode; className?: string; instead?: readonly string[] }) {
  return (
    <p data-setting-name={instead?.map(settingId).join(' ')} className={cn('m-0 pt-2.5 text-body text-muted-foreground', instead && LIT, className)}>
      {children}
    </p>
  )
}

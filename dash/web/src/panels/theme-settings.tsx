// Settings, Themes: the theme picker and the theme editor. A theme is a palette for dark and one for light
// over Forge's tokens, plus the faces, corners, gap and shadows both share (theme/palettes.ts). The app
// comes with Forge, Slate and Ember; Customise copies the chosen one into a theme of the user's own, and
// the editor changes any of its values, with the whole page as the preview, until Save or Cancel. A
// theme leaves and comes in as a JSON file (Export, Import).
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import { Icon } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { toast } from '@/components/ui/toast'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { saveText } from '@/lib/save'
import { cn } from '@/lib/utils'
import { lowPairs } from '@/theme/contrast'
import {
  BUILT_IN,
  COLOUR_TOKENS,
  colours,
  isThemeDef,
  newId,
  resolved,
  setPreview,
  SHARED_TOKENS,
  sharedValue,
  usePalettes,
  validValue,
  type Mode,
  type ThemeDef,
} from '@/theme/palettes'
import { applyTheme, useTheme } from '@/theme/theme'

// The editor's groups of colours, in the order a person looks for them; a token no group names lands in
// Other, so a new token is never out of reach.
const GROUPS: { title: string; tokens: string[] }[] = [
  { title: 'Surfaces', tokens: ['desk', 'module', 'module-2', 'panel-head', 'key', 'key-hover', 'field', 'drop-zone', 'scrim'] },
  { title: 'Text', tokens: ['ink-strong', 'ink', 'ink-2', 'muted', 'alert-ink', 'warn-ink'] },
  { title: 'Lines', tokens: ['rule', 'rule-2'] },
  { title: 'Accent', tokens: ['route', 'route-ink', 'plate', 'plate-ink'] },
  {
    title: 'Lamps and warnings',
    tokens: ['lamp-off', 'lamp-green', 'lamp-amber', 'lamp-red', 'lamp-wait', 'lamp-edge', 'lit-green', 'lit-amber', 'lit-red', 'lit-wait', 'warn-wash', 'warn-rule'],
  },
  { title: 'Finding severity', tokens: ['sev-p0', 'sev-p1', 'sev-p2', 'sev-p3'] },
  { title: 'Diff', tokens: ['add', 'add-ink', 'del', 'del-ink'] },
  { title: 'Charts', tokens: ['chart-1', 'chart-2', 'chart-3', 'chart-4', 'chart-5', 'chart-6'] },
  { title: 'Terminal glass', tokens: COLOUR_TOKENS.filter((t) => t.startsWith('glass') || t.startsWith('term-')) },
  { title: '3D map', tokens: COLOUR_TOKENS.filter((t) => t.startsWith('stage-')) },
]
const GROUPED = new Set(GROUPS.flatMap((g) => g.tokens))
const ALL_GROUPS = [...GROUPS, { title: 'Other', tokens: COLOUR_TOKENS.filter((t) => !GROUPED.has(t)) }].filter((g) => g.tokens.length > 0)

const SWATCHES = ['desk', 'module', 'ink', 'route', 'lamp-green', 'lamp-amber']

const FONT_IDEAS = [
  'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  '"Inter", system-ui, sans-serif',
  '"IBM Plex Sans", system-ui, sans-serif',
  'Georgia, "Times New Roman", serif',
  'ui-monospace, "SF Mono", SFMono-Regular, Menlo, Consolas, monospace',
  '"JetBrains Mono", ui-monospace, monospace',
  '"D-DIN Condensed", "Arial Narrow", "Roboto Condensed", system-ui, sans-serif',
]

// The mode the page shows now: the chosen one, or the system's.
function shownMode(choice: string): Mode {
  if (choice === 'light' || choice === 'dark') return choice
  return window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
}

function words(token: string): string {
  const name = token.replace(/-/g, ' ')
  return name.charAt(0).toUpperCase() + name.slice(1)
}

export function ThemeSettings() {
  const { id, current, custom, all, setId, setCustom } = usePalettes()
  const [choice] = useTheme()
  const mode = shownMode(choice)
  const [editing, setEditing] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const own = custom.some((t) => t.id === id)

  const customise = () => {
    if (own) {
      setEditing(id)
      return
    }
    const copy: ThemeDef = { id: newId(`${current.name}`, all.map((t) => t.id)), name: `My ${current.name}`, base: current.id, dark: {}, light: {} }
    setCustom([...custom, copy])
    setId(copy.id)
    setEditing(copy.id)
  }

  const exportTheme = () => {
    const full = resolved(current)
    const body = { forge_dash_theme: 1, name: full.name, about: full.about, dark: colours(full, 'dark'), light: colours(full, 'light'), shared: Object.fromEntries(SHARED_TOKENS.map((t) => [t.name, sharedValue(full, t.name)])) }
    saveText(`${current.id}.forge-theme.json`, JSON.stringify(body, null, 2) + '\n')
  }

  const importTheme = async (event: ChangeEvent<HTMLInputElement>) => {
    const chosen = event.target.files?.[0]
    event.target.value = ''
    if (!chosen) return
    try {
      const data = JSON.parse(await chosen.text()) as Record<string, unknown>
      const name = typeof data.name === 'string' && data.name.trim() ? data.name.trim().slice(0, 60) : 'Imported theme'
      const theme = { id: newId(name, all.map((t) => t.id)), name, about: typeof data.about === 'string' ? data.about : undefined, dark: data.dark, light: data.light, shared: data.shared }
      if (data.forge_dash_theme !== 1 || !isThemeDef(theme)) throw new Error('it is not a theme this app exported, or a value in it is not one a theme takes')
      setCustom([...custom, theme])
      setId(theme.id)
      toast.add({ title: `Imported ${theme.name}`, data: { lamp: 'green' } })
    } catch (error) {
      toast.add({ title: `${chosen.name} was not imported`, description: error instanceof Error ? error.message : String(error), data: { lamp: 'red' } })
    }
  }

  const remove = () => {
    setCustom(custom.filter((t) => t.id !== id))
    setId(BUILT_IN.find((t) => t.id === current.base)?.id ?? BUILT_IN[0].id)
    setDeleting(false)
  }

  return (
    <div className="flex flex-col gap-3">
      <div role="radiogroup" aria-label="Theme" className="grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-2">
        {all.map((theme) => {
          const values = colours(theme, mode)
          const picked = theme.id === id
          return (
            <button
              key={theme.id}
              type="button"
              role="radio"
              aria-checked={picked}
              onClick={() => {
                setId(theme.id)
                setEditing(null)
                setDeleting(false)
              }}
              className={cn(
                'flex cursor-pointer flex-col gap-2 rounded-key border bg-module p-2.5 text-left outline-none hover:border-ink-2 focus-visible:ring-2 focus-visible:ring-route',
                picked ? 'border-route shadow-[inset_0_0_0_1px_var(--fd-route)]' : 'border-rule-2',
              )}
            >
              <span aria-hidden="true" className="flex h-6 overflow-hidden rounded-small border border-rule">
                {SWATCHES.map((token) => (
                  <span key={token} className="flex-1" style={{ background: values[token] }} />
                ))}
              </span>
              <span className="flex items-center gap-1.5 text-row text-ink-strong">
                {theme.name}
                {!BUILT_IN.includes(theme) && <span className="label-small font-normal text-muted-foreground">yours</span>}
              </span>
              {theme.about && <span className="text-[12px] leading-snug text-muted-foreground">{theme.about}</span>}
            </button>
          )
        })}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" onClick={customise} aria-expanded={editing === id}>
          <Icon name="sliders" size={13} />
          {own ? `Edit ${current.name}` : `Customise ${current.name}`}
        </Button>
        <Button variant="ghost" size="sm" onClick={exportTheme}>
          Export
        </Button>
        <Button variant="ghost" size="sm" onClick={() => file.current?.click()}>
          Import…
        </Button>
        <input ref={file} type="file" accept=".json,application/json" className="hidden" aria-label="A theme file to import" onChange={(e) => void importTheme(e)} />
        {own &&
          (deleting ? (
            <span className="flex items-center gap-1.5 text-body text-ink">
              Delete {current.name}?
              <Button variant="destructive" size="sm" onClick={remove}>
                Delete
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setDeleting(false)}>
                Keep it
              </Button>
            </span>
          ) : (
            <Button variant="ghost" size="sm" onClick={() => setDeleting(true)}>
              Delete
            </Button>
          ))}
      </div>
      {editing && editing === id && own && (
        <ThemeEditor
          key={editing}
          theme={current}
          startMode={mode}
          onSave={(next) => {
            setCustom(custom.map((t) => (t.id === next.id ? next : t)))
            setEditing(null)
          }}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  )
}

// ThemeEditor edits a draft of the user's theme: the page shows the draft while the editor is open, in
// the mode being edited, and the choice comes back on Save or Cancel.
function ThemeEditor({ theme, startMode, onSave, onClose }: { theme: ThemeDef; startMode: Mode; onSave: (theme: ThemeDef) => void; onClose: () => void }) {
  const [draft, setDraft] = useState<ThemeDef>(theme)
  const [mode, setMode] = useState<Mode>(startMode)
  const [choice] = useTheme()
  const [filter, setFilter] = useState('')
  const base = useMemo(() => ({ ...theme, dark: {}, light: {}, shared: {} }), [theme])

  // The draft shows on the whole page, in the mode being edited; both go back as they were on close.
  useEffect(() => setPreview(draft), [draft])
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', mode)
  }, [mode])
  useEffect(
    () => () => {
      setPreview(null)
      applyTheme(choice)
    },
    [choice],
  )

  const values = colours(draft, mode)
  const baseValues = colours(base, mode)
  const low = useMemo(
    () => (['dark', 'light'] as const).flatMap((m) => lowPairs(colours(draft, m)).map((pair) => ({ ...pair, mode: m }))),
    [draft],
  )
  const setColour = (token: string, value: string) => {
    const own = { ...draft[mode] }
    if (value === '' || value === baseValues[token]) delete own[token]
    else own[token] = value
    setDraft({ ...draft, [mode]: own })
  }
  const setShared = (token: string, value: string) => {
    const own = { ...draft.shared }
    if (value === '') delete own[token]
    else own[token] = value
    setDraft({ ...draft, shared: own })
  }
  const query = filter.trim().toLowerCase()
  const groups = ALL_GROUPS.map((g) => ({ ...g, tokens: g.tokens.filter((t) => !query || t.includes(query) || g.title.toLowerCase().includes(query)) })).filter(
    (g) => g.tokens.length > 0,
  )
  const changed = Object.keys(draft.dark).length + Object.keys(draft.light).length + Object.keys(draft.shared ?? {}).length

  return (
    <section aria-label={`Edit ${draft.name}`} data-slot="theme-editor" className="flex flex-col gap-3 rounded-key border border-rule-2 bg-module-2 p-3">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1">
          <span className="label-small text-muted-foreground">Name</span>
          <Input size="sm" value={draft.name} maxLength={60} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className="w-56" />
        </label>
        <div className="flex flex-col gap-1">
          <span id="theme-edit-mode" className="label-small text-muted-foreground">
            Colours for
          </span>
          <ToggleGroup size="sm" aria-labelledby="theme-edit-mode" value={[mode]} onValueChange={(v) => (v[0] === 'dark' || v[0] === 'light') && setMode(v[0])}>
            <ToggleGroupItem value="dark">Dark</ToggleGroupItem>
            <ToggleGroupItem value="light">Light</ToggleGroupItem>
          </ToggleGroup>
        </div>
        <label className="flex flex-col gap-1">
          <span className="label-small text-muted-foreground">Find a token</span>
          <Input size="sm" type="search" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="ink, route, lamp…" className="w-48" />
        </label>
        <div className="ml-auto flex items-center gap-1.5">
          <span className="mr-1 mono-meta text-muted-foreground">{changed === 1 ? '1 value changed' : `${changed} values changed`}</span>
          <Button variant="ghost" size="sm" onClick={() => setDraft({ ...draft, dark: {}, light: {}, shared: {} })} disabled={changed === 0}>
            Reset all
          </Button>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button size="sm" disabled={!draft.name.trim()} onClick={() => onSave({ ...draft, name: draft.name.trim() })}>
            Save
          </Button>
        </div>
      </div>
      <p className="m-0 text-[12px] text-muted-foreground">The whole app shows your changes as you make them. Values left as they are follow {BUILT_IN.find((t) => t.id === theme.base)?.name ?? 'Forge'}.</p>

      {low.length > 0 && (
        <div role="status" className="rounded-small border border-warn-rule bg-warn-wash px-2.5 py-2 text-[12px] text-ink">
          <span className="font-medium text-warn-ink">Hard to read:</span> {low.length === 1 ? 'one text colour is' : `${low.length} text colours are`} under 4.5:1 on
          its ground.{' '}
          <span className="font-mono text-ink-2">
            {low
              .slice(0, 4)
              .map((p) => `${p.text} on ${p.ground} (${p.mode}) ${p.ratio.toFixed(1)}:1`)
              .join(' · ')}
            {low.length > 4 && ` · ${low.length - 4} more`}
          </span>
        </div>
      )}

      <div className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-x-6 gap-y-3">
        {groups.map((group) => (
          <fieldset key={group.title} className="m-0 flex min-w-0 flex-col gap-1 border-0 p-0">
            <legend className="mb-1 p-0 text-row text-ink-strong">{group.title}</legend>
            {group.tokens.map((token) => (
              <ColourRow key={token} token={token} value={values[token]} base={baseValues[token]} own={token in draft[mode]} onChange={(v) => setColour(token, v)} />
            ))}
          </fieldset>
        ))}
        {(!query || 'faces corners shadows gap font radius'.includes(query)) && (
          <fieldset className="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0">
            <legend className="mb-1 p-0 text-row text-ink-strong">Faces, corners, gap and shadows (both modes)</legend>
            <datalist id="theme-font-ideas">
              {FONT_IDEAS.map((f) => (
                <option key={f} value={f} />
              ))}
            </datalist>
            {SHARED_TOKENS.map((t) => (
              <SharedRow key={t.name} name={t.name} label={t.label} kind={t.kind} value={sharedValue(draft, t.name)} own={!!draft.shared?.[t.name]} onChange={(v) => setShared(t.name, v)} />
            ))}
          </fieldset>
        )}
      </div>
    </section>
  )
}

// A colour: its swatch (the system's colour picker for a hex colour), its value as text, and a key back
// to the base theme's.
function ColourRow({ token, value, base, own, onChange }: { token: string; value: string; base: string; own: boolean; onChange: (value: string) => void }) {
  // The text follows the value when it changes elsewhere (a reset, the colour picker).
  const [text, setText] = useState(value)
  const [seen, setSeen] = useState(value)
  if (seen !== value) {
    setSeen(value)
    setText(value)
  }
  const hex = /^#[0-9a-f]{6}$/i.test(value) ? value : null
  const valid = validValue(token, text.trim())
  return (
    <div className="group/row flex min-h-7 items-center gap-2">
      <label className="relative size-6 flex-none overflow-hidden rounded-small border border-rule-2" style={{ background: value }} title={hex ? 'Pick a colour' : 'This colour has an alpha: type it'}>
        {hex && <input type="color" aria-label={`${words(token)}: pick`} value={hex} onChange={(e) => onChange(e.target.value)} className="absolute inset-0 cursor-pointer opacity-0" />}
      </label>
      <span className={cn('min-w-0 flex-1 truncate text-[13px]', own ? 'text-ink-strong' : 'text-ink-2')} title={token}>
        {words(token)}
      </span>
      <Input
        size="sm"
        aria-label={words(token)}
        aria-invalid={!valid || undefined}
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          if (validValue(token, e.target.value.trim())) onChange(e.target.value.trim())
        }}
        className="w-[150px] font-mono text-[12px]"
      />
      <Tip label={own ? `Back to ${base}` : 'As the base theme has it'}>
        <Button variant="ghost" size="icon-sm" aria-label={`Reset ${words(token)}`} disabled={!own} onClick={() => onChange('')}>
          <Icon name="refresh" size={12} />
        </Button>
      </Tip>
    </div>
  )
}

function SharedRow({ name, label, kind, value, own, onChange }: { name: string; label: string; kind: string; value: string; own: boolean; onChange: (value: string) => void }) {
  const shown = kind === 'length' ? String(parseFloat(value)) : value
  const [text, setText] = useState(shown)
  const [seen, setSeen] = useState(shown)
  if (seen !== shown) {
    setSeen(shown)
    setText(shown)
  }
  const commit = (raw: string) => {
    setText(raw)
    const next = kind === 'length' ? `${raw.trim()}px` : raw.trim()
    if (validValue(name, next)) onChange(next)
  }
  return (
    <div className="flex min-h-7 items-center gap-2">
      <span className={cn('min-w-0 flex-[0_0_150px] truncate text-[13px]', own ? 'text-ink-strong' : 'text-ink-2')} title={name}>
        {label}
      </span>
      <Input
        size="sm"
        aria-label={label}
        type={kind === 'length' ? 'number' : 'text'}
        min={kind === 'length' ? 0 : undefined}
        max={kind === 'length' ? 40 : undefined}
        list={kind === 'font' ? 'theme-font-ideas' : undefined}
        value={text}
        onChange={(e) => commit(e.target.value)}
        className={cn('min-w-0 flex-1 text-[12px]', kind !== 'font' && 'font-mono', kind === 'length' && 'max-w-20')}
        style={kind === 'font' ? { fontFamily: value } : undefined}
      />
      {kind === 'length' && <span className="mono-meta text-muted-foreground">px</span>}
      <Tip label={own ? 'Back to the base theme' : 'As the base theme has it'}>
        <Button variant="ghost" size="icon-sm" aria-label={`Reset ${label}`} disabled={!own} onClick={() => onChange('')}>
          <Icon name="refresh" size={12} />
        </Button>
      </Tip>
    </div>
  )
}

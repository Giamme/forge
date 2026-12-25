// The theme editor: a draft of a theme of the user's, with the whole page as its preview, in the mode being edited. Quick
// is a look from a few choices (theme-quick.tsx); the other parts reach every value a theme may set. Nothing is kept
// until Save, each step can be undone, and the mode and the theme that were on come back when it closes.
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Icon } from '@/components/icons'
import { Problem } from '@/components/problem'
import { SearchField } from '@/components/search-field'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { cn } from '@/lib/utils'
import { lowPairs, readable } from '@/theme/contrast'
import { BUILT_IN, COLOUR_TOKENS, colours, setPreview, SHARED_TOKENS, sharedValue, type SharedToken, validValue, type Mode, type ThemeDef } from '@/theme/palettes'
import { changed, undone, type Draft } from '@/theme/draft'
import { sameTheme } from '@/theme/quick'
import { applyTheme, useShownMode, useTheme } from '@/theme/theme'
import { ThemeQuick } from './theme-quick'

// The editor's groups of colours, in the order a person looks for them; a token no group names lands in
// Other, so a new token is never out of reach.
const GROUPS: { title: string; tokens: string[] }[] = [
  { title: 'Surfaces', tokens: ['desk', 'module', 'module-2', 'panel-head', 'key', 'key-hover', 'field', 'groove', 'drop-zone', 'scrim'] },
  { title: 'Text', tokens: ['ink-strong', 'ink', 'ink-2', 'muted', 'alert-ink', 'warn-ink'] },
  { title: 'Lines', tokens: ['rule', 'rule-2', 'tile-line'] },
  { title: 'Accent', tokens: ['route', 'route-ink', 'plate', 'plate-ink', 'mark'] },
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

const FONT_IDEAS = [
  'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  '"Inter", system-ui, sans-serif',
  '"IBM Plex Sans", system-ui, sans-serif',
  'Georgia, "Times New Roman", serif',
  'ui-monospace, "SF Mono", SFMono-Regular, Menlo, Consolas, monospace',
  '"JetBrains Mono", ui-monospace, monospace',
  '"D-DIN Condensed", "Arial Narrow", "Roboto Condensed", system-ui, sans-serif',
]

function words(token: string): string {
  const name = token.replace(/-/g, ' ')
  return name.charAt(0).toUpperCase() + name.slice(1)
}

type Part = 'quick' | 'colours' | 'type' | 'layout' | 'emphasis'
const PARTS: { id: Part; title: string; hint?: string }[] = [
  { id: 'quick', title: 'Quick' },
  { id: 'colours', title: 'Colours', hint: 'ink, route, lamp…' },
  { id: 'type', title: 'Type', hint: 'title, label, details…' },
  { id: 'layout', title: 'Shapes and sizes', hint: 'corners, row, key…' },
  { id: 'emphasis', title: 'Emphasis', hint: 'tab, panels…' },
]
const isPart = (value: unknown): value is Part => PARTS.some((p) => p.id === value)

export function ThemeEditor({
  draft,
  taken,
  onChange,
  onSave,
  onCancel,
}: {
  draft: Draft
  taken: string[] // the names of the other themes
  onChange: (draft: Draft) => void
  onSave: (theme: ThemeDef) => void
  onCancel: () => void
}) {
  const { theme, from } = draft
  const [choice] = useTheme()
  const shown = useShownMode(choice)
  const [mode, setMode] = useState<Mode>(shown)
  const [filter, setFilter] = useState('')
  const [part, setPart] = useState<Part>('quick')
  const base = useMemo(() => ({ ...theme, dark: {}, light: {}, shared: {} }), [theme])
  const nameId = useId()
  const section = useRef<HTMLElement>(null)

  // Light or dark picked elsewhere while the editor is open is the mode to edit now, or the system's where that is picked.
  const [seen, setSeen] = useState({ choice, shown })
  if (seen.choice !== choice || seen.shown !== shown) {
    setSeen({ choice, shown })
    setMode(shown)
  }

  // The draft shows on the whole page, in the mode being edited; both go back as they were on close.
  useEffect(() => setPreview(theme), [theme])
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', mode)
  }, [mode, choice])
  const back = useRef(choice)
  useEffect(() => {
    back.current = choice
  }, [choice])
  useEffect(
    () => () => {
      setPreview(null)
      applyTheme(back.current)
    },
    [],
  )
  // It opens under the themes, which can be below the window's edge.
  useEffect(() => {
    section.current?.scrollIntoView?.({ block: 'nearest' })
  }, [])

  const values = colours(theme, mode)
  const baseValues = colours(base, mode)
  const low = useMemo(() => (['dark', 'light'] as const).flatMap((m) => lowPairs(colours(theme, m)).map((pair) => ({ ...pair, mode: m }))), [theme])
  const change = (next: ThemeDef, what: string) => onChange(changed(draft, { theme: next }, what))
  const setColour = (token: string, value: string) => {
    const own = { ...theme[mode] }
    if (value === '' || value === baseValues[token]) delete own[token]
    else own[token] = value
    change({ ...theme, [mode]: own }, `${mode}.${token}`)
  }
  // An empty value goes back to the base theme's.
  const setShared = (values: Record<string, string>) => {
    const own = Object.entries({ ...theme.shared, ...values }).filter(([, value]) => value !== '')
    change({ ...theme, shared: Object.fromEntries(own) }, Object.keys(values).join())
  }
  // Every text that does not read gets the lightness it needs, in both modes, and keeps its hue.
  const makeReadable = () =>
    change({ ...theme, dark: { ...theme.dark, ...readable(colours(theme, 'dark')) }, light: { ...theme.light, ...readable(colours(theme, 'light')) } }, 'readable')

  const query = filter.trim().toLowerCase()
  const groups = ALL_GROUPS.map((g) => ({ ...g, tokens: g.tokens.filter((t) => !query || t.includes(query) || g.title.toLowerCase().includes(query)) })).filter(
    (g) => g.tokens.length > 0,
  )
  const name = theme.name.trim()
  const twice = taken.some((other) => other.trim().toLowerCase() === name.toLowerCase())
  const problem = !name ? 'A theme needs a name.' : twice ? 'Another theme has this name.' : null
  const dirty = !sameTheme(theme, from)

  return (
    <section ref={section} aria-label={`Edit ${theme.name}`} data-slot="theme-editor" className="flex scroll-mt-4 flex-col gap-4 border-t border-rule pt-3">
      <form
        className="sticky top-0 z-10 -mx-1 flex flex-col gap-2.5 bg-module px-1 py-2"
        onSubmit={(event) => {
          event.preventDefault()
          if (!problem) onSave({ ...theme, name })
        }}
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <Input
            size="sm"
            aria-label="Name"
            aria-invalid={!!problem || undefined}
            aria-describedby={problem ? nameId : undefined}
            value={theme.name}
            maxLength={60}
            onChange={(e) => change({ ...theme, name: e.target.value }, 'name')}
            className="w-56"
          />
          <Problem small id={nameId} text={problem} />
          <span className="flex-1" />
          <Tip label="Take the last change back">
            <Button type="button" variant="ghost" size="sm" disabled={draft.past.length === 0} onClick={() => onChange(undone(draft))}>
              <Icon name="undo" size={13} />
              Undo
            </Button>
          </Tip>
          <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={!!problem}>
            Save
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <ToggleGroup size="sm" aria-label="Edit" value={[part]} onValueChange={(v) => isPart(v[0]) && setPart(v[0])}>
            {PARTS.map((p) => (
              <ToggleGroupItem key={p.id} value={p.id}>
                {p.title}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <ToggleGroup size="sm" aria-label={part === 'colours' ? 'Colours for' : 'Shown in'} value={[mode]} onValueChange={(v) => (v[0] === 'dark' || v[0] === 'light') && setMode(v[0])}>
            <ToggleGroupItem value="dark">Dark</ToggleGroupItem>
            <ToggleGroupItem value="light">Light</ToggleGroupItem>
          </ToggleGroup>
          {part !== 'quick' && (
            <SearchField label="Find a value" placeholder={PARTS.find((p) => p.id === part)?.hint} value={filter} onValue={setFilter} />
          )}
          <span className="flex-1" />
          <Button type="button" variant="ghost" size="sm" disabled={!dirty} onClick={() => onChange(changed(draft, { theme: from, quick: {} }, 'start'))}>
            Start over
          </Button>
        </div>
      </form>

      {low.length > 0 && (
        <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-small border border-warn-rule bg-warn-wash px-2.5 py-1.5 text-[12px] text-ink">
          <span className="min-w-0 flex-[1_1_260px]" title={low.map((p) => `${p.text} on ${p.ground} (${p.mode}) ${p.ratio.toFixed(1)}:1`).join('\n')}>
            <span className="font-medium text-warn-ink">Hard to read:</span> {low
              .slice(0, 2)
              .map((p) => `${words(p.text)} on ${words(p.ground).toLowerCase()} in ${p.mode}, ${p.ratio.toFixed(1)}:1`)
              .join('; ')}
            {low.length > 2 && `; ${low.length - 2} more`}.
          </span>
          <Button variant="outline" size="sm" onClick={makeReadable}>
            Make them readable
          </Button>
        </div>
      )}

      {part === 'quick' && <ThemeQuick draft={draft} mode={mode} onChange={(next, what) => onChange(changed(draft, next, what))} />}
      {part === 'colours' && (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-x-6 gap-y-4">
          {groups.map((group) => (
            <fieldset key={group.title} className="m-0 flex min-w-0 flex-col gap-1 border-0 p-0">
              <legend className="mb-1 p-0 text-row text-ink-strong">{group.title}</legend>
              {group.tokens.map((token) => (
                <ColourRow key={token} token={token} value={values[token]} base={baseValues[token]} own={token in theme[mode]} onChange={(v) => setColour(token, v)} />
              ))}
            </fieldset>
          ))}
        </div>
      )}
      {part === 'type' && (
        <div className="flex flex-col gap-4">
          <fieldset className="m-0 flex min-w-0 max-w-[640px] flex-col gap-1.5 border-0 p-0">
            <legend className="mb-1 p-0 text-row text-ink-strong">Faces</legend>
            <datalist id="theme-font-ideas">
              {FONT_IDEAS.map((f) => (
                <option key={f} value={f} />
              ))}
            </datalist>
            {shared('Faces', query).map((t) => (
              <SharedRow key={t.name} token={t} value={sharedValue(theme, t.name)} own={!!theme.shared?.[t.name]} onChange={(v) => setShared({ [t.name]: v })} />
            ))}
          </fieldset>
          <TypeTable draft={theme} query={query} onChange={setShared} />
        </div>
      )}
      {part === 'layout' && (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(320px,1fr))] gap-x-6 gap-y-4">
          {(['Sizes', 'Shapes', 'Spacing', 'Shadows'] as const).map((group) => {
            const rows = shared(group, query)
            if (rows.length === 0) return null
            return (
              <fieldset key={group} className="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0">
                <legend className="mb-1 p-0 text-row text-ink-strong">{LAYOUT_WORDS[group]}</legend>
                {rows.map((t) => (
                  <SharedRow key={t.name} token={t} value={sharedValue(theme, t.name)} own={!!theme.shared?.[t.name]} onChange={(v) => setShared({ [t.name]: v })} />
                ))}
              </fieldset>
            )
          })}
        </div>
      )}
      {part === 'emphasis' && (
        <div className="flex flex-col gap-1">
          {shared('Emphasis', query).map((t) => (
            <ChoiceRow key={t.name} token={t} value={sharedValue(theme, t.name)} own={!!theme.shared?.[t.name]} onChange={(v) => setShared({ [t.name]: v })} />
          ))}
        </div>
      )}
      {part !== 'quick' && (
        <p className="m-0 text-[12px] text-muted-foreground">What is not changed follows {BUILT_IN.find((t) => t.id === theme.base)?.name ?? 'Forge'}.</p>
      )}
    </section>
  )
}

const LAYOUT_WORDS = { Sizes: 'Sizes of the workbench', Shapes: 'Corners', Spacing: 'Spacing', Shadows: 'Shadows' }

// shared is a group's values a theme may set, those the filter matches.
function shared(group: SharedToken['group'], query: string): SharedToken[] {
  return SHARED_TOKENS.filter((t) => t.group === group && (!query || `${t.name} ${t.label}`.toLowerCase().includes(query)))
}

// TypeTable is the type styles, one row each: size, weight, line height, tracking, and for labels and
// mono text the face and the case. The row's name is set in its own style.
function TypeTable({ draft, query, onChange }: { draft: ThemeDef; query: string; onChange: (values: Record<string, string>) => void }) {
  const styles = [...new Set(SHARED_TOKENS.filter((t) => t.group === 'Type').map((t) => t.of!))]
  const rows = styles.filter((style) => !query || `${style} ${label(style)}`.toLowerCase().includes(query))
  const cell = (style: string, prop: string) => SHARED_TOKENS.find((t) => t.name === `${style}-${prop}`)
  return (
    <table className="w-full max-w-[980px] border-separate border-spacing-0 text-left text-[13px]" aria-label="Type styles">
      <thead>
        <tr className="label-small text-muted-foreground">
          <th className="py-1 pr-2 font-normal">Style</th>
          <th className="px-1 font-normal">Size</th>
          <th className="px-1 font-normal">Weight</th>
          <th className="px-1 font-normal">Line</th>
          <th className="px-1 font-normal">Tracking</th>
          <th className="px-1 font-normal">Face</th>
          <th className="px-1 font-normal">Case</th>
          <th className="w-8" />
        </tr>
      </thead>
      <tbody>
        {rows.map((style) => {
          const props = ['size', 'weight', 'line', 'tracking', 'face', 'case']
          const own = props.some((p) => draft.shared?.[`${style}-${p}`])
          const usage = cell(style, 'size')?.usage
          return (
            <tr key={style} className="align-middle">
              <td className="border-t border-rule py-1 pr-2" title={usage}>
                <span className={cn(style, 'block truncate', own ? 'text-ink-strong' : 'text-ink-2')}>{label(style)}</span>
              </td>
              {props.map((prop) => {
                const t = cell(style, prop)
                return (
                  <td key={prop} className="border-t border-rule px-1 py-1">
                    {t ? <Field token={t} value={sharedValue(draft, t.name)} onChange={(v) => onChange({ [t.name]: v })} /> : <span className="text-muted-foreground">—</span>}
                  </td>
                )
              })}
              <td className="border-t border-rule py-1">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Reset ${label(style)}`}
                  disabled={!own}
                  onClick={() => onChange(Object.fromEntries(props.map((p) => [`${style}-${p}`, ''])))}
                >
                  <Icon name="refresh" size={12} />
                </Button>
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

function label(style: string): string {
  return SHARED_TOKENS.find((t) => t.name === `${style}-size`)?.label.replace(/: size$/, '') ?? style
}

const WEIGHTS = ['300', '400', '500', '600', '700', '800', '900']

// Field is one value's input, by its kind: a select for a short list, a number for lengths and line
// heights, text for the rest. A value that is not valid stays in the field, marked, and is not used.
function Field({ token, value, onChange }: { token: SharedToken; value: string; onChange: (value: string) => void }) {
  const name = token.label
  if (token.options || token.kind === 'weight') {
    const options = token.options ?? WEIGHTS.map((w) => ({ value: w, label: w }))
    return (
      <NativeSelect size="sm" aria-label={name} value={value} onChange={(e) => onChange(e.target.value)} className="w-full min-w-0">
        {options.map((o) => (
          <NativeSelectOption key={o.value} value={o.value}>
            {o.label}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    )
  }
  return <TextField token={token} value={value} onChange={onChange} />
}

function TextField({ token, value, onChange }: { token: SharedToken; value: string; onChange: (value: string) => void }) {
  const px = token.kind === 'length'
  const shown = px ? String(parseFloat(value)) : value
  const [text, setText] = useState(shown)
  const [seen, setSeen] = useState(shown)
  if (seen !== shown) {
    setSeen(shown)
    setText(shown)
  }
  const next = (raw: string) => (px ? `${raw.trim()}px` : raw.trim())
  const valid = validValue(token.name, next(text))
  return (
    <span className="flex items-center gap-1">
      <Input
        code
        size="sm"
        aria-label={token.label}
        aria-invalid={!valid || undefined}
        type={px || token.kind === 'number' ? 'number' : 'text'}
        min={token.min}
        max={token.max}
        step={token.kind === 'number' ? 0.05 : px ? 0.5 : undefined}
        list={token.kind === 'font' ? 'theme-font-ideas' : undefined}
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          if (validValue(token.name, next(e.target.value))) onChange(next(e.target.value))
        }}
        className="min-w-0 flex-1 text-[12px]"
        style={token.kind === 'font' ? { fontFamily: value } : undefined}
      />
      {px && <span className="mono-meta text-muted-foreground">px</span>}
    </span>
  )
}

// ChoiceRow is one emphasis: what it is for, and its options.
function ChoiceRow({ token, value, own, onChange }: { token: SharedToken; value: string; own: boolean; onChange: (value: string) => void }) {
  const id = `theme-choice-${token.name}`
  return (
    <div className="flex min-h-10 flex-wrap items-center gap-x-4 gap-y-1 border-b border-rule py-1.5 last:border-b-0">
      <span className="flex min-w-0 flex-[1_1_240px] flex-col">
        <span id={id} className={cn('text-[13px]', own ? 'text-ink-strong' : 'text-ink-2')}>
          {token.label}
        </span>
        {token.usage && <span className="text-[12px] text-muted-foreground">{token.usage}</span>}
      </span>
      <ToggleGroup size="sm" aria-labelledby={id} value={[value]} onValueChange={(v) => typeof v[0] === 'string' && onChange(v[0])}>
        {token.options!.map((o) => (
          <ToggleGroupItem key={o.value} value={o.value}>
            {o.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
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
        code
        size="sm"
        aria-label={words(token)}
        aria-invalid={!valid || undefined}
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          if (validValue(token, e.target.value.trim())) onChange(e.target.value.trim())
        }}
        className="w-[150px] text-[12px]"
      />
      <Tip label={own ? `Back to ${base}` : 'As the base theme has it'}>
        <Button variant="ghost" size="icon-sm" aria-label={`Reset ${words(token)}`} disabled={!own} onClick={() => onChange('')}>
          <Icon name="refresh" size={12} />
        </Button>
      </Tip>
    </div>
  )
}

// SharedRow is one value both modes share, with a key back to the base theme's.
function SharedRow({ token, value, own, onChange }: { token: SharedToken; value: string; own: boolean; onChange: (value: string) => void }) {
  return (
    <div className="flex min-h-7 items-center gap-2" title={token.usage}>
      <span className={cn('min-w-0 flex-[0_0_170px] truncate text-[13px] first-letter:uppercase', own ? 'text-ink-strong' : 'text-ink-2')}>{token.label}</span>
      <span className={cn('min-w-0 flex-1', token.kind === 'length' && 'max-w-28')}>
        <Field token={token} value={value} onChange={onChange} />
      </span>
      <Tip label={own ? 'Back to the base theme' : 'As the base theme has it'}>
        <Button variant="ghost" size="icon-sm" aria-label={`Reset ${token.label}`} disabled={!own} onClick={() => onChange('')}>
          <Icon name="refresh" size={12} />
        </Button>
      </Tip>
    </div>
  )
}

// Settings, Themes: the theme picker and the theme editor. A theme is a palette for dark and one for light
// over Forge's tokens, plus what both modes share: the faces, every type style, the workbench's sizes, the
// corners, the density, the shadows and the emphasis of its parts (theme/palettes.ts). The app
// comes with Forge, Slate, Ember and Quiet; Customise copies the chosen one into a theme of the user's own, and
// the editor changes any of its values, with the whole page as the preview, until Save or Cancel. A
// theme leaves and comes in as a JSON file (Export, Import).
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import { Icon } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { toast } from '@/components/ui/toast'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useKept } from '@/lib/kept'
import { saveText } from '@/lib/save'
import { cn } from '@/lib/utils'
import { lowPairs } from '@/theme/contrast'
import { parseAnswer, themeFromFile, themePrompt } from '@/theme/schema'
import { api } from '@/lib/api'
import { Textarea } from '@/components/ui/textarea'
import {
  BUILT_IN,
  COLOUR_TOKENS,
  colours,
  newId,
  resolved,
  setPreview,
  SHARED_TOKENS,
  sharedValue,
  type SharedToken,
  usePalettes,
  validValue,
  type Mode,
  type ThemeDef,
} from '@/theme/palettes'
import { applyTheme, useTheme } from '@/theme/theme'
import { copyText } from '@/lib/clipboard'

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
  const [draft, setDraft] = useKept<ThemeDef | null>('theme.draft', null) // the theme being edited, as changed
  const [deleting, setDeleting] = useState(false)
  const [asking, setAsking] = useKept('theme.ask', false)
  const file = useRef<HTMLInputElement>(null)
  const own = custom.some((t) => t.id === id)

  const customise = () => {
    if (own) {
      setDraft(current)
      return
    }
    const copy: ThemeDef = { id: newId(`${current.name}`, all.map((t) => t.id)), name: `My ${current.name}`, base: current.id, dark: {}, light: {} }
    setCustom([...custom, copy])
    setId(copy.id)
    setDraft(copy)
  }

  const exportTheme = () => {
    const full = resolved(current)
    const body = { forge_dash_theme: 2, name: full.name, about: full.about, dark: colours(full, 'dark'), light: colours(full, 'light'), shared: Object.fromEntries(SHARED_TOKENS.map((t) => [t.name, sharedValue(full, t.name)])) }
    saveText(`${current.id}.forge-theme.json`, JSON.stringify(body, null, 2) + '\n')
  }

  // add takes a theme file's contents as a theme of the user's and shows it; a file from the themes
  // folder that was added before updates the theme it made.
  const add = (data: unknown, what: string, source?: string): boolean => {
    const before = source ? custom.find((t) => t.source === source) : undefined
    const read = themeFromFile(data, all.filter((t) => t.id !== before?.id).map((t) => t.id), source)
    if (!read.theme) {
      toast.add({ title: `${what} was not added`, description: read.problems.slice(0, 4).join('; ') + (read.problems.length > 4 ? '…' : ''), data: { lamp: 'red' } })
      return false
    }
    const theme = before ? { ...read.theme, id: before.id } : read.theme
    setCustom(before ? custom.map((t) => (t.id === before.id ? theme : t)) : [...custom, theme])
    setId(theme.id)
    toast.add({ title: `${before ? 'Updated' : 'Added'} ${theme.name}`, data: { lamp: 'green' } })
    return true
  }

  const importTheme = async (event: ChangeEvent<HTMLInputElement>) => {
    const chosen = event.target.files?.[0]
    event.target.value = ''
    if (!chosen) return
    try {
      add(JSON.parse(await chosen.text()), chosen.name)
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
                setDraft(null)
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
        <Button variant="outline" size="sm" onClick={customise} aria-expanded={draft?.id === id}>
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
        <Button variant="ghost" size="sm" aria-expanded={asking} onClick={() => setAsking(!asking)}>
          <Icon name="sparkle" size={13} />
          Make one with AI
        </Button>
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
      {asking && <MakeWithAI onAdd={(data) => add(data, 'The answer')} onClose={() => setAsking(false)} />}
      <FolderThemes custom={custom} onAdd={(file) => add(JSON.parse(file.text!), file.name, file.name)} />
      {draft && draft.id === id && own && (
        <ThemeEditor
          key={id}
          theme={current}
          draft={draft}
          onChange={setDraft}
          startMode={mode}
          onSave={(next) => {
            setCustom(custom.map((t) => (t.id === next.id ? next : t)))
            setDraft(null)
          }}
          onClose={() => setDraft(null)}
        />
      )}
    </div>
  )
}

// ThemeEditor edits a draft of the user's theme: the page shows the draft while the editor is open, in
// the mode being edited, and the choice comes back on Save or Cancel.
function ThemeEditor({
  theme,
  draft,
  onChange: setDraft,
  startMode,
  onSave,
  onClose,
}: {
  theme: ThemeDef
  draft: ThemeDef
  onChange: (draft: ThemeDef) => void
  startMode: Mode
  onSave: (theme: ThemeDef) => void
  onClose: () => void
}) {
  const [mode, setMode] = useState<Mode>(startMode)
  const [choice] = useTheme()
  const [filter, setFilter] = useState('')
  const [part, setPart] = useState<Part>('colours')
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
          <span id="theme-edit-part" className="label-small text-muted-foreground">
            Edit
          </span>
          <ToggleGroup size="sm" aria-labelledby="theme-edit-part" value={[part]} onValueChange={(v) => isPart(v[0]) && setPart(v[0])}>
            {PARTS.map((p) => (
              <ToggleGroupItem key={p.id} value={p.id}>
                {p.title}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
        <div className="flex flex-col gap-1">
          <span id="theme-edit-mode" className="label-small text-muted-foreground">
            {part === 'colours' ? 'Colours for' : 'Shown in'}
          </span>
          <ToggleGroup size="sm" aria-labelledby="theme-edit-mode" value={[mode]} onValueChange={(v) => (v[0] === 'dark' || v[0] === 'light') && setMode(v[0])}>
            <ToggleGroupItem value="dark">Dark</ToggleGroupItem>
            <ToggleGroupItem value="light">Light</ToggleGroupItem>
          </ToggleGroup>
        </div>
        <label className="flex flex-col gap-1">
          <span className="label-small text-muted-foreground">Find a token</span>
          <Input size="sm" type="search" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={PARTS.find((p) => p.id === part)?.hint} className="w-44" />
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

      {part === 'colours' && (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-x-6 gap-y-3">
          {groups.map((group) => (
            <fieldset key={group.title} className="m-0 flex min-w-0 flex-col gap-1 border-0 p-0">
              <legend className="mb-1 p-0 text-row text-ink-strong">{group.title}</legend>
              {group.tokens.map((token) => (
                <ColourRow key={token} token={token} value={values[token]} base={baseValues[token]} own={token in draft[mode]} onChange={(v) => setColour(token, v)} />
              ))}
            </fieldset>
          ))}
        </div>
      )}
      {part === 'type' && (
        <div className="flex flex-col gap-3">
          <fieldset className="m-0 flex min-w-0 max-w-[640px] flex-col gap-1.5 border-0 p-0">
            <legend className="mb-1 p-0 text-row text-ink-strong">Faces</legend>
            <datalist id="theme-font-ideas">
              {FONT_IDEAS.map((f) => (
                <option key={f} value={f} />
              ))}
            </datalist>
            {shared('Faces', query).map((t) => (
              <SharedRow key={t.name} token={t} value={sharedValue(draft, t.name)} own={!!draft.shared?.[t.name]} onChange={(v) => setShared(t.name, v)} />
            ))}
          </fieldset>
          <TypeTable draft={draft} query={query} onChange={setShared} />
        </div>
      )}
      {part === 'layout' && (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(320px,1fr))] gap-x-6 gap-y-3">
          {(['Sizes', 'Shapes', 'Spacing', 'Shadows'] as const).map((group) => {
            const rows = shared(group, query)
            if (rows.length === 0) return null
            return (
              <fieldset key={group} className="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0">
                <legend className="mb-1 p-0 text-row text-ink-strong">{LAYOUT_WORDS[group]}</legend>
                {rows.map((t) => (
                  <SharedRow key={t.name} token={t} value={sharedValue(draft, t.name)} own={!!draft.shared?.[t.name]} onChange={(v) => setShared(t.name, v)} />
                ))}
              </fieldset>
            )
          })}
        </div>
      )}
      {part === 'emphasis' && (
        <div className="flex flex-col gap-1">
          <p className="m-0 text-[12px] text-muted-foreground">How strongly each part stands out. Type sizes and weights set the rest of the hierarchy.</p>
          {shared('Emphasis', query).map((t) => (
            <ChoiceRow key={t.name} token={t} value={sharedValue(draft, t.name)} own={!!draft.shared?.[t.name]} onChange={(v) => setShared(t.name, v)} />
          ))}
        </div>
      )}
    </section>
  )
}

// MakeWithAI: the person describes the look, copies a prompt that carries the theme schema to any
// assistant, and pastes the answer back; the app checks it and shows it. An agent with the forge theme
// skill can instead write the file into the themes folder (`forge dash theme add`).
function MakeWithAI({ onAdd, onClose }: { onAdd: (data: unknown) => boolean; onClose: () => void }) {
  const [description, setDescription] = useKept('theme.ask:look', '')
  const [answer, setAnswer] = useKept('theme.ask:answer', '')
  const [copied, setCopied] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [shown, setShown] = useState<string | null>(null) // the prompt, to copy by hand when nothing could
  const copy = async () => {
    const prompt = themePrompt(description)
    try {
      await copyText(prompt)
      setCopied(true)
      setShown(null)
    } catch {
      setShown(prompt)
    }
  }
  const use = () => {
    try {
      setProblem(null)
      if (!onAdd(parseAnswer(answer))) return
      setDescription('')
      setAnswer('')
      onClose()
    } catch (error) {
      setProblem(`The answer does not read as a theme: ${error instanceof Error ? error.message : String(error)}.`)
    }
  }
  return (
    <section aria-label="Make a theme with AI" className="flex flex-col gap-2.5 rounded-key border border-rule-2 bg-module-2 p-3">
      <label className="flex flex-col gap-1">
        <span className="text-row text-ink-strong">1. Describe the look</span>
        <Textarea
          value={description}
          onChange={(e) => {
            setDescription(e.target.value)
            setCopied(false)
          }}
          rows={2}
          placeholder="Cold Nordic blues, rounder corners, compact rows, bold titles, details in the body face…"
        />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-row text-ink-strong">2. Ask an assistant</span>
        <Button variant="outline" size="sm" onClick={() => void copy()}>
          {copied ? 'Copied' : 'Copy the prompt'}
        </Button>
        <span className="text-[12px] text-muted-foreground">
          Paste it into any AI chat. In a terminal, an agent can run <code className="font-mono">forge dash theme schema</code> and{' '}
          <code className="font-mono">forge dash theme add</code> itself (the forge-theme skill does).
        </span>
      </div>
      {shown !== null && (
        <label className="flex flex-col gap-1">
          <span className="text-[12px] text-warn-ink">This window could not reach the clipboard. Here is the prompt: select it and copy it yourself.</span>
          <Textarea readOnly value={shown} rows={4} onFocus={(e) => e.currentTarget.select()} className="font-mono text-[12px]" aria-label="The prompt" />
        </label>
      )}
      <label className="flex flex-col gap-1">
        <span className="text-row text-ink-strong">3. Paste its answer</span>
        <Textarea value={answer} onChange={(e) => setAnswer(e.target.value)} rows={4} placeholder='{ "forge_dash_theme": 2, "name": … }' className="font-mono text-[12px]" />
      </label>
      {problem && (
        <p role="alert" className="m-0 text-[12px] text-alert-ink">
          {problem}
        </p>
      )}
      <div className="flex items-center gap-2">
        <Button size="sm" disabled={!answer.trim()} onClick={use}>
          Add the theme
        </Button>
        <Button variant="ghost" size="sm" onClick={onClose}>
          Close
        </Button>
      </div>
    </section>
  )
}

interface FolderFile {
  name: string
  text?: string
  modified: number
  problems?: string[]
}

// FolderThemes lists the theme files in the themes folder beside the settings (`forge dash theme add`
// copies one there), each to add, update, or with what is wrong with it.
function FolderThemes({ custom, onAdd }: { custom: ThemeDef[]; onAdd: (file: FolderFile) => void }) {
  const [listing, setListing] = useState<{ dir: string; files: FolderFile[] } | null>(null)
  const [version, setVersion] = useState(0)
  useEffect(() => {
    let live = true
    api
      .get<{ dir: string; files: FolderFile[] }>('/app/themes/files')
      .then((answer) => live && setListing(answer))
      .catch(() => live && setListing(null))
    return () => {
      live = false
    }
  }, [version])
  if (!listing || listing.files.length === 0) return null
  return (
    <section aria-label="The themes folder" className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        <span className="text-row text-ink-strong">In the themes folder</span>
        <span className="min-w-0 truncate mono-meta text-muted-foreground" title={listing.dir}>
          {listing.dir}
        </span>
        <Tip label="Read the folder again">
          <Button variant="ghost" size="icon-sm" aria-label="Read the themes folder again" onClick={() => setVersion((n) => n + 1)}>
            <Icon name="refresh" size={12} />
          </Button>
        </Tip>
      </div>
      <ul className="m-0 list-none p-0">
        {listing.files.map((file) => {
          const added = custom.some((t) => t.source === file.name)
          return (
            <li key={file.name} className="flex min-h-8 items-center gap-2 border-b border-rule last:border-b-0">
              <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-ink">{file.name}</span>
              {file.text ? (
                <Button variant="outline" size="sm" onClick={() => onAdd(file)}>
                  {added ? 'Update' : 'Add'}
                </Button>
              ) : (
                <span className="min-w-0 truncate text-[12px] text-alert-ink" title={file.problems?.join('\n')}>
                  {file.problems?.[0] ?? 'not a theme'}
                </span>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

type Part = 'colours' | 'type' | 'layout' | 'emphasis'
const PARTS: { id: Part; title: string; hint: string }[] = [
  { id: 'colours', title: 'Colours', hint: 'ink, route, lamp…' },
  { id: 'type', title: 'Type', hint: 'title, label, details…' },
  { id: 'layout', title: 'Shapes and sizes', hint: 'corners, row, key…' },
  { id: 'emphasis', title: 'Emphasis', hint: 'tab, panels…' },
]
const isPart = (value: unknown): value is Part => PARTS.some((p) => p.id === value)
const LAYOUT_WORDS = { Sizes: 'Sizes of the workbench', Shapes: 'Corners', Spacing: 'Spacing', Shadows: 'Shadows' }

// shared is a group's values a theme may set, those the filter matches.
function shared(group: SharedToken['group'], query: string): SharedToken[] {
  return SHARED_TOKENS.filter((t) => t.group === group && (!query || `${t.name} ${t.label}`.toLowerCase().includes(query)))
}

// TypeTable is the type styles, one row each: size, weight, line height, tracking, and for labels and
// mono text the face and the case. The row's name is set in its own style.
function TypeTable({ draft, query, onChange }: { draft: ThemeDef; query: string; onChange: (token: string, value: string) => void }) {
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
                    {t ? <Field token={t} value={sharedValue(draft, t.name)} onChange={(v) => onChange(t.name, v)} /> : <span className="text-muted-foreground">—</span>}
                  </td>
                )
              })}
              <td className="border-t border-rule py-1">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Reset ${label(style)}`}
                  disabled={!own}
                  onClick={() => props.forEach((p) => draft.shared?.[`${style}-${p}`] && onChange(`${style}-${p}`, ''))}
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
        className={cn('min-w-0 flex-1 text-[12px]', token.kind !== 'font' && 'font-mono')}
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

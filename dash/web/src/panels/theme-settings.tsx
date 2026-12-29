// Settings, Themes: the themes to pick from, and what one does with them. A theme is a palette for dark and one for light
// over Forge's tokens, plus what both modes share: the faces, every type style, the workbench's sizes, the
// corners, the density, the shadows and the emphasis of its parts (theme/palettes.ts). The app
// comes with Forge, Slate, Ember and Quiet; Customise starts a theme of the user's own from the one that is on, and
// the editor (theme-editor.tsx) changes it with the whole page as the preview. It is one of theirs once it is saved,
// not before; what was changed and not saved can be had back. A theme leaves and comes in as a JSON file.
import { useRef, type ChangeEvent } from 'react'
import { Icon } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { toast } from '@/components/ui/toast'
import { useKept } from '@/lib/kept'
import { saveText } from '@/lib/save'
import { settingId } from '@/lib/settings'
import { cn } from '@/lib/utils'
import { BUILT_IN, colours, DEFAULT_PALETTE, leftOut, nameOf, newId, newName, resolved, SHARED_TOKENS, sharedValue, usePalettes, type ThemeDef } from '@/theme/palettes'
import { draftOf, type Draft } from '@/theme/draft'
import { sameTheme } from '@/theme/quick'
import { themeFromFile, themeText } from '@/theme/schema'
import { useShownMode, useTheme } from '@/theme/theme'
import { LIT } from './setting-shown'
import { ThemeCards } from './theme-cards'
import { ThemeEditor } from './theme-editor'
import { FolderThemes, MakeWithAI } from './theme-more'

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

export function ThemeSettings() {
  const { current, custom, all, unread, setId, change, forgetUnread } = usePalettes()
  const [choice] = useTheme()
  const mode = useShownMode(choice)
  const [draft, setDraft] = useKept<Draft | null>('theme.draft', null) // the theme being edited
  const [asking, setAsking] = useKept('theme.ask', false)
  const file = useRef<HTMLInputElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const shown = draft?.theme ?? current
  const saved = custom.some((t) => t.id === shown.id) // it is one of the user's, and not a copy nobody saved yet
  // The key that opens the editor goes as it does, and the editor's own as it closes: the keys go on to what comes next.
  const focusOn = (what: string) => requestAnimationFrame(() => root.current?.querySelector<HTMLElement>(what)?.focus())
  const focusCard = () => focusOn('[role=radio][aria-checked=true]')

  const customise = () => {
    focusOn('[data-slot=theme-editor] input')
    if (saved) return setDraft(draftOf(current))
    const copy: ThemeDef = {
      id: newId(current.name, all.map((t) => t.id)),
      name: newName(`My ${current.name}`, all.map((t) => t.name)),
      base: current.id,
      dark: {},
      light: {},
    }
    setDraft(draftOf(copy))
  }

  // leave ends the editing. What was changed and not saved can be had back for as long as the notice shows.
  const leave = () => {
    if (!draft) return
    setDraft(null)
    if (sameTheme(draft.theme, draft.from)) return
    toast.add({ title: `Changes to ${draft.theme.name.trim() || 'the theme'} dropped`, actionProps: { children: 'Undo', onClick: () => setDraft(draft) } })
  }

  const save = (theme: ThemeDef) => {
    change((now) => (now.some((t) => t.id === theme.id) ? now.map((t) => (t.id === theme.id ? theme : t)) : [...now, theme]))
    setId(theme.id)
    setDraft(null)
    focusCard()
  }

  const exportTheme = () => {
    const full = resolved(shown)
    const body = { forge_dash_theme: 2, name: full.name, about: full.about, dark: colours(full, 'dark'), light: colours(full, 'light'), shared: Object.fromEntries(SHARED_TOKENS.map((t) => [t.name, sharedValue(full, t.name)])) }
    saveText(`${full.name.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'my'}.forge-theme.json`, JSON.stringify(body, null, 2) + '\n')
  }

  // add takes a theme file's contents as a theme of the user's and puts it on; a file from the themes
  // folder that was added before updates the theme it made. It answers with what is wrong, if anything is.
  const add = (data: unknown, { source, called }: { source?: string; called?: string } = {}): string | null => {
    const before = source ? custom.find((t) => t.source === source) : undefined
    const read = themeFromFile(data, custom.filter((t) => t !== before), source, called)
    if (!read.theme) return read.problem
    const theme = before ? { ...read.theme, id: before.id } : read.theme
    leave()
    change((now) => (before && now.some((t) => t.id === before.id) ? now.map((t) => (t.id === before.id ? theme : t)) : [...now, theme]))
    setId(theme.id)
    const some = read.left.slice(0, 3).join(', ') + (read.left.length > 3 ? ` and ${read.left.length - 3} more` : '')
    toast.add({
      title: `${before ? 'Updated' : 'Added'} ${theme.name}`,
      ...(read.left.length ? { description: `Without ${plural(read.left.length, 'value')} a theme does not take: ${some}.` } : {}),
      data: { lamp: read.left.length ? 'hollow-amber' : 'green' },
    })
    return null
  }

  // take adds the theme a file holds, or says why it holds none.
  const take = async (name: string, text: string | Promise<string>, from: { source?: string; called?: string }) => {
    let problem: string | null
    try {
      problem = add(themeText(await text), from)
    } catch (error) {
      problem = error instanceof Error ? error.message : String(error)
    }
    if (problem) toast.add({ title: `${name} was not added`, description: problem, data: { lamp: 'red' } })
  }

  const importTheme = (event: ChangeEvent<HTMLInputElement>) => {
    const chosen = event.target.files?.[0]
    event.target.value = ''
    if (chosen) void take(chosen.name, chosen.text(), { called: chosen.name.replace(/(\.forge-theme)?\.json$/i, '') })
  }

  const remove = () => {
    const at = custom.findIndex((t) => t.id === shown.id)
    const gone = custom[at]
    setDraft(null)
    change((now) => now.filter((t) => t.id !== gone.id))
    setId(BUILT_IN.find((t) => t.id === gone.base)?.id ?? DEFAULT_PALETTE)
    focusCard()
    toast.add({
      title: `${gone.name} deleted`,
      actionProps: {
        children: 'Undo',
        onClick: () => {
          change((now) => (now.some((t) => t.id === gone.id) ? now : [...now.slice(0, at), gone, ...now.slice(at)]))
          setId(gone.id)
        },
      },
    })
  }

  const without = leftOut(current)
  return (
    <div ref={root} className="flex flex-col gap-3">
      <ThemeCards
        themes={!draft ? all : saved ? all.map((t) => (t.id === shown.id ? shown : t)) : [...all, shown]}
        value={shown.id}
        mode={mode}
        notes={draft && !saved ? { [shown.id]: 'not saved' } : {}}
        onPick={(theme) => {
          if (theme.id === shown.id) return
          leave()
          setId(theme.id)
        }}
      />
      <div data-setting-name={settingId('Customise a theme')} className={cn('flex flex-wrap items-center gap-1.5', LIT, 'before:-inset-y-2')}>
        {!draft && (
          <Button variant="outline" size="sm" onClick={customise}>
            <Icon name="sliders" size={13} />
            {saved ? `Edit ${current.name}` : `Customise ${current.name}`}
          </Button>
        )}
        <Button variant="ghost" size="sm" onClick={exportTheme}>
          Export
        </Button>
        {saved && (
          <Button variant="ghost" size="sm" onClick={remove}>
            Delete
          </Button>
        )}
        <span className="flex-1" />
        <Button variant="ghost" size="sm" onClick={() => file.current?.click()}>
          Import…
        </Button>
        <input ref={file} type="file" accept=".json,application/json" className="hidden" aria-label="A theme file to import" onChange={importTheme} />
        <Button variant="ghost" size="sm" aria-expanded={asking} onClick={() => setAsking(!asking)}>
          <Icon name="sparkle" size={13} />
          Make one with AI
        </Button>
      </div>
      {without > 0 && <p className="m-0 text-[12px] text-muted-foreground">{`${current.name} shows without ${plural(without, 'value')} this version of the app does not know. ${without === 1 ? 'It stays' : 'They stay'} in the settings.`}</p>}
      {unread.length > 0 && (
        <p role="status" className="m-0 flex flex-wrap items-center gap-x-2 text-[12px] text-ink-2">
          {unread.length === 1 ? `One theme in the settings cannot be read: ${nameOf(unread[0])}.` : `${unread.length} themes in the settings cannot be read: ${unread.slice(0, 3).map(nameOf).join(', ')}.`} Another version of the
          app may.
          <Button variant="link" size="sm" onClick={() => saveText('unread.forge-theme.json', JSON.stringify(unread.length === 1 ? unread[0] : unread, null, 2) + '\n')}>
            Save a copy
          </Button>
          <Button
            variant="link"
            size="sm"
            onClick={() => {
              const putBack = forgetUnread()
              toast.add({ title: `${plural(unread.length, 'theme')} deleted`, actionProps: { children: 'Undo', onClick: putBack } })
            }}
          >
            Delete
          </Button>
        </p>
      )}
      {asking && <MakeWithAI onAdd={(data) => add(data)} onClose={() => setAsking(false)} />}
      <FolderThemes custom={custom} onAdd={(name, text) => void take(name, text, { source: name })} />
      {draft && (
        <ThemeEditor
          key={draft.theme.id}
          draft={draft}
          taken={all.filter((t) => t.id !== draft.theme.id).map((t) => t.name)}
          onChange={setDraft}
          onSave={save}
          onCancel={() => {
            leave()
            focusCard()
          }}
        />
      )}
    </div>
  )
}

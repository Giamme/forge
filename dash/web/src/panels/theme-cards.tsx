// Themes to pick from, each drawn in its own colours (theme-preview.tsx). The arrow keys go through them, and the app
// puts each on as they do. Settings shows them, and so does the first launch.
import { useId } from 'react'
import { radioKeys } from '@/lib/radio-keys'
import { cn } from '@/lib/utils'
import { BUILT_IN, type Mode, type ThemeDef } from '@/theme/palettes'
import { ThemePreview } from './theme-preview'

export function ThemeCards({
  themes,
  value,
  mode,
  notes = {},
  large = false,
  onPick,
}: {
  themes: ThemeDef[]
  value: string // the id of the one that is on
  mode: Mode // the mode they are drawn in
  notes?: Record<string, string> // a word beside a theme's name, by its id
  large?: boolean // two in a row, for a page that is about nothing else
  onPick: (theme: ThemeDef) => void
}) {
  const about = useId()
  return (
    <div role="radiogroup" aria-label="Theme" onKeyDown={radioKeys} className={cn('grid gap-1.5', large ? 'grid-cols-2' : 'grid-cols-[repeat(auto-fill,minmax(180px,1fr))]')}>
      {themes.map((theme) => {
        const picked = theme.id === value
        const note = notes[theme.id] ?? (BUILT_IN.includes(theme) ? undefined : 'yours')
        return (
          <button
            key={theme.id}
            type="button"
            role="radio"
            aria-checked={picked}
            aria-label={note ? `${theme.name}, ${note}` : theme.name}
            aria-describedby={theme.about ? `${about}-${theme.id}` : undefined}
            tabIndex={picked ? 0 : -1}
            onClick={() => onPick(theme)}
            className={cn(
              'flex min-w-0 cursor-pointer flex-col gap-2 rounded-panel border p-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-route',
              picked ? 'border-rule-2 bg-module-2' : 'border-transparent hover:bg-module-2',
            )}
          >
            <ThemePreview theme={theme} mode={mode} large={large} />
            <span className="flex w-full min-w-0 flex-col gap-0.5 px-0.5">
              <span className="flex min-w-0 items-baseline gap-1.5">
                <span className={cn('min-w-0 truncate text-row', picked ? 'text-ink-strong' : 'text-ink')} title={theme.name}>
                  {theme.name}
                </span>
                {note && <span className="flex-none text-[12px] text-muted-foreground">{note}</span>}
              </span>
              {theme.about && (
                <span id={`${about}-${theme.id}`} className="line-clamp-3 text-[12px] leading-snug wrap-anywhere text-muted-foreground" title={theme.about}>
                  {theme.about}
                </span>
              )}
            </span>
          </button>
        )
      })}
    </div>
  )
}

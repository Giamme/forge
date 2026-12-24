// ThemePreview is a theme as the app looks in it: the bar and the sidebar on the ground, and on it a sheet, a panel with
// its key and three rows. It is drawn with the app's own classes over the theme's values, so what it shows is what
// picking the theme gives.
import { useMemo } from 'react'
import { cn } from '@/lib/utils'
import { themeStyle, type Mode, type ThemeDef } from '@/theme/palettes'

const BAR = ['a', 'b', 'c']

export function ThemePreview({ theme, mode, large = false }: { theme: ThemeDef; mode: Mode; large?: boolean }) {
  const style = useMemo(() => themeStyle(theme, mode), [theme, mode])
  return (
    <span aria-hidden="true" data-slot="theme-preview" style={style} className={cn('flex h-[92px] w-full overflow-hidden rounded-small border border-rule-2 bg-desk font-sans', large && '[zoom:1.7]')}>
      <span className="flex w-4 flex-none flex-col items-center gap-[5px] pt-2">
        <span className="size-2 rounded-[3px] border border-(--fd-primary-line) bg-(--fd-primary-fill)" />
        {BAR.map((tile) => (
          <span key={tile} className="size-[5px] rounded-[1.5px] bg-(--fd-muted)" />
        ))}
      </span>
      <span className="flex w-10 flex-none flex-col gap-1.5 pt-2.5 pl-1">
        <span className="h-[3px] w-5 rounded-full bg-ink-strong" />
        <span className="-mx-0.5 flex h-2.5 items-center rounded-[3px] border border-(--fd-tile-line) bg-(--fd-key) px-0.5">
          <span className="h-[3px] w-6 rounded-full bg-ink" />
        </span>
        <span className="h-[3px] w-7 rounded-full bg-(--fd-muted)" />
        <span className="h-[3px] w-4 rounded-full bg-(--fd-muted)" />
      </span>
      <span className="min-w-0 flex-1 p-1.5">
        <span className="flex h-full flex-col overflow-hidden rounded-[calc(var(--fd-radius-panel)*0.6)] border border-rule bg-module">
          <span className="flex h-5 flex-none items-center gap-1 border-b border-(--fd-panel-head-line) bg-(--fd-panel-head-fill) px-1.5">
            <span className="text-[9px] leading-none font-semibold text-ink-strong">Aa</span>
            <span className="flex-1" />
            <span className="h-2.5 w-6 rounded-[min(var(--fd-radius-key),4px)] border border-(--fd-primary-line) bg-(--fd-primary-fill)" />
          </span>
          <Line lamp="bg-lamp-green" long />
          <Line lamp="bg-lamp-amber" />
          <Line lamp="bg-lamp-red" long />
        </span>
      </span>
    </span>
  )
}

function Line({ lamp, long = false }: { lamp: string; long?: boolean }) {
  return (
    <span className="flex min-h-0 flex-1 items-center gap-1 border-b border-rule px-1.5 last:border-b-0">
      <span className={`size-[5px] flex-none rounded-full ${lamp}`} />
      <span className={`h-[3px] rounded-full bg-ink ${long ? 'w-1/2' : 'w-1/3'}`} />
      <span className="flex-1" />
      <span className="h-[3px] w-3 rounded-full bg-(--fd-muted)" />
    </span>
  )
}

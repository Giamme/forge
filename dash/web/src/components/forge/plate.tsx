// The engraved plate: the name of a panel, and the brand. Capitals in the display face, one or two words.
// Every panel has one plate, for its active tab. Not a badge and not a button.
import { cn } from '@/lib/utils'

export interface PlateProps extends React.ComponentProps<'span'> {
  size?: 'default' | 'brand'
}

export function Plate({ size = 'default', className, ...props }: PlateProps) {
  return (
    <span
      data-slot="plate"
      data-size={size}
      className={cn(
        'inline-block rounded-plate bg-plate whitespace-nowrap text-plate-ink',
        size === 'brand' ? 'px-2 pt-[3px] pb-[2px] label-brand' : 'px-[7px] pt-[2px] pb-px label-plate',
        className,
      )}
      {...props}
    />
  )
}

// ModelPlate is a model and its effort, as forge resolves them: the alias as the theme writes a model's name (narrow
// capitals, or in Quiet the words' own face), the effort beside it, on a small ground without an edge, for a table shows
// many of them. Without an effort, the name alone. It is read as it looks ("opus high"), so that a key with one on it can
// be called by what it shows. Where there is too little room the name gives way, never the effort. On a picked line, whose
// ground is a shade further, the effort is a shade stronger too.
export interface ModelPlateProps extends React.ComponentProps<'span'> {
  model: string
  effort?: string
}

export function ModelPlate({ model, effort, className, ...props }: ModelPlateProps) {
  return (
    <span
      data-slot="model-plate"
      className={cn('inline-flex max-w-full items-baseline gap-[5px] overflow-hidden rounded-small bg-module-2 px-1.5 text-[12px] leading-[19px] whitespace-nowrap', className)}
      {...props}
    >
      <b className="min-w-0 truncate label-caps leading-[19px] text-ink">{model}</b>
      {effort && (
        <>
          {' '}
          <i className="flex-none text-muted-foreground not-italic in-aria-selected:text-ink-2">{effort}</i>
        </>
      )}
    </span>
  )
}

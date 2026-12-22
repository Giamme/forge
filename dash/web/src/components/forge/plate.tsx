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

// ModelPlate is a model and its effort, as forge resolves them: the alias in capitals, the effort in
// mono. Without an effort, the name alone. It is read as it looks ("opus high"), so that a key with one on it
// can be called by what it shows. Where there is too little room the name gives way, never the effort.
export interface ModelPlateProps extends React.ComponentProps<'span'> {
  model: string
  effort?: string
}

export function ModelPlate({ model, effort, className, ...props }: ModelPlateProps) {
  return (
    <span
      data-slot="model-plate"
      className={cn('inline-flex max-w-full overflow-hidden rounded-small border border-rule-2 text-[12px] leading-[18px] whitespace-nowrap', className)}
      {...props}
    >
      <b className="min-w-0 truncate bg-module-2 px-1.5 font-display font-bold tracking-[0.07em] text-ink uppercase">{model}</b>
      {effort && (
        <>
          {' '}
          <i className="flex-none border-l border-rule-2 px-1.5 font-mono not-italic text-muted-foreground">{effort}</i>
        </>
      )}
    </span>
  )
}

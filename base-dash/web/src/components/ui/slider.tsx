// shadcn's Slider (Base UI build), with Forge's tokens: a thin rule for the track, the route colour for
// the part behind the thumb, and a key-coloured thumb that shows the focus ring. One thumb or several.
// The thumb holds the slider's input, so its name (aria-label) and its spoken value (aria-valuetext)
// go there. Base UI marks each part with data-orientation; shadcn's data-horizontal variants are not
// in this app's CSS, so the classes name the attribute.
import { useState } from 'react'
import { Slider as SliderPrimitive } from '@base-ui/react/slider'
import { cn } from '@/lib/utils'

function Slider({
  className,
  defaultValue,
  value,
  min = 0,
  max = 100,
  'aria-label': label,
  'aria-valuetext': valueText,
  ...props
}: SliderPrimitive.Root.Props & { 'aria-label'?: string; 'aria-valuetext'?: string }) {
  // A thumb is drawn once Base UI has measured it, and it hears of a later size only when the control was there before it did
  // (1.9): mounted together in a page that has no room yet, it would never show.
  const [control, setControl] = useState<HTMLElement | null>(null)
  const values = Array.isArray(value) ? value : Array.isArray(defaultValue) ? defaultValue : [typeof value === 'number' ? value : min]
  return (
    <SliderPrimitive.Root
      className={cn('w-full data-[orientation=vertical]:h-full data-[orientation=vertical]:w-auto', className)}
      data-slot="slider"
      defaultValue={defaultValue}
      value={value}
      min={min}
      max={max}
      thumbAlignment="edge"
      {...props}
    >
      <SliderPrimitive.Control
        ref={setControl}
        className="relative flex w-full touch-none items-center py-1.5 select-none data-disabled:opacity-50 data-[orientation=vertical]:h-full data-[orientation=vertical]:min-h-40 data-[orientation=vertical]:w-auto data-[orientation=vertical]:flex-col"
      >
        <SliderPrimitive.Track
          data-slot="slider-track"
          className="relative h-1 w-full grow overflow-hidden rounded-full bg-rule-2 select-none data-[orientation=vertical]:h-full data-[orientation=vertical]:w-1"
        >
          <SliderPrimitive.Indicator data-slot="slider-range" className="h-full bg-route select-none data-[orientation=vertical]:h-auto data-[orientation=vertical]:w-full" />
        </SliderPrimitive.Track>
        {control &&
          values.map((_, index) => (
            <SliderPrimitive.Thumb
              data-slot="slider-thumb"
              key={index}
              aria-label={label}
              aria-valuetext={valueText}
              className="relative block size-3 shrink-0 rounded-full border border-ink-2 bg-key select-none after:absolute after:-inset-2 hover:border-ink-strong has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-route data-disabled:pointer-events-none"
            />
          ))}
      </SliderPrimitive.Control>
    </SliderPrimitive.Root>
  )
}

export { Slider }

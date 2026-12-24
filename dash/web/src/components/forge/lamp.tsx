// The lamp: a small disc that says what state a thing is in, the only place state colour appears. One
// meaning each, everywhere: green merged, passed or found; amber running (a halo grows from it); red failed;
// unlit pending, idle or not installed. Hollow is the family's other case: hollow red blocked or waiting
// on you, hollow amber interrupted, hollow green passed without a merge. Route is not a state: it marks
// the selected layout or step.
//
// A lamp's state is text for a screen reader: its label, or the state's word when there is none. When
// the text beside it already says the state, pass decorative.
//
// One that is told whose state it shows (of) says it once when that thing ends, fails or asks for somebody while one
// looks on: a ring opens from it. What begins needs none, for its halo begins to beat.
import { cva } from 'class-variance-authority'
import { useChanges } from '@/lib/changes'
import { cn } from '@/lib/utils'
import { LAMP_WORDS, type LampState } from './states'

export type { LampState } from './states'

// A lit lamp may glow (the theme's emphasis: Lamps): its shadow takes the lamp's colour.
const lampVariants = cva('inline-block size-lamp shrink-0 rounded-full box-border', {
  variants: {
    state: {
      off: 'bg-lamp-off',
      green: 'bg-lamp-green text-lamp-green shadow-(--fd-lamp-glow)',
      amber: 'bg-lamp-amber text-lamp-amber shadow-(--fd-lamp-glow)',
      red: 'bg-lamp-red text-lamp-red shadow-(--fd-lamp-glow)',
      'hollow-green': 'border-2 border-lamp-green bg-transparent text-lamp-green',
      'hollow-amber': 'border-2 border-lamp-amber bg-transparent text-lamp-amber',
      'hollow-red': 'border-2 border-lamp-red bg-transparent text-lamp-red',
      route: 'bg-route',
    },
  },
  defaultVariants: { state: 'off' },
})

export interface LampProps extends React.ComponentProps<'span'> {
  state?: LampState
  label?: string // what a screen reader says; the state's word by default
  decorative?: boolean // the text beside it says the state already
  pulse?: boolean // the halo of what is at work; amber lamps have it unless told not to
  of?: string // the key of the thing whose state it is
}

const QUIET: LampState[] = ['off', 'amber', 'route'] // what waits, begins or is picked

export function Lamp({ state = 'off', label, decorative = false, pulse, of, className, ...props }: LampProps) {
  const live = pulse ?? state === 'amber'
  const changes = useChanges(of, state)
  const news = changes > 0 && !QUIET.includes(state)
  return (
    <span
      data-slot="lamp"
      data-state={state}
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : (label ?? LAMP_WORDS[state])}
      aria-hidden={decorative || undefined}
      className={cn(lampVariants({ state }), live && 'lamp-live', news && 'relative', className)}
      {...props}
    >
      {news && <span key={changes} data-slot="lamp-news" className="lamp-news" />}
    </span>
  )
}

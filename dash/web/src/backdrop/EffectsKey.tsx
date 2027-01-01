// The flame at the top right of Home: the switch of what moves behind it, at hand where one sees it.
import { Icon } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
import { Toggle } from '@/components/ui/toggle'
import { strikeAt, useCanShow, useEffects } from './use-effects'

export function EffectsKey() {
  const { value: on, set } = useEffects()
  if (!useCanShow()) return null
  return (
    <Tip label={on ? 'Turn the background effects off' : 'Turn the background effects on'}>
      <Toggle
        size="icon"
        variant="plain"
        aria-label="Background effects"
        pressed={on}
        className="data-pressed:text-mark data-pressed:hover:text-mark"
        onPressedChange={(next, details) => {
          set(next)
          const key = details.event.target instanceof Element && details.event.target.closest('button')?.getBoundingClientRect()
          if (next && key) strikeAt({ x: key.left + key.width / 2, y: key.top + key.height / 2 })
        }}
      >
        <Icon name="kit:flame" size={15} />
      </Toggle>
    </Tip>
  )
}

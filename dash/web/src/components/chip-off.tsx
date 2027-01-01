// ChipOff is the key at the end of a chip that takes it off. It is as high and as wide as the chip is high, whose line shows
// around it: with the app at 90% a key of 28 px has the 24 that a finger needs, and one of 24 has not.
import { Icon } from './icons'

export function ChipOff({ label, disabled, onPress }: { label: string; disabled?: boolean; onPress: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onPress}
      className="-my-px -mr-px grid size-7 flex-none place-items-center rounded-full border border-transparent bg-clip-padding text-muted-foreground hover:bg-key-hover hover:text-ink"
    >
      <Icon name="close" size={9} />
    </button>
  )
}

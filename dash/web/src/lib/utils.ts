import { clsx, type ClassValue } from 'clsx'
import { extendTailwindMerge } from 'tailwind-merge'

// tailwind-merge has to know the Forge type styles, or it takes `text-item` for a colour and drops it
// next to `text-ink-strong`.
const merge = extendTailwindMerge<'forge-type'>({
  extend: {
    classGroups: {
      'font-size': [{ text: ['screen', 'panel', 'item', 'row', 'body'] }],
      'forge-type': [
        'label-brand',
        'label-key',
        'label-plate',
        'label-small',
        'mono-readout',
        'mono-value',
        'mono-meta',
      ],
    },
  },
})

export function cn(...inputs: ClassValue[]) {
  return merge(clsx(inputs))
}

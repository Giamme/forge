import { clsx, type ClassValue } from 'clsx'
import { extendTailwindMerge } from 'tailwind-merge'

// tailwind-merge has to know the Forge type styles, or it takes `text-item` for a colour and drops it
// next to `text-ink-strong`; and the Forge sizes (theme.css --spacing-*), or it keeps `h-key` beside
// the `h-auto` that should replace it.
const merge = extendTailwindMerge<'forge-type'>({
  extend: {
    theme: {
      spacing: ['gutter', 'header', 'rail', 'panel-head', 'status', 'key', 'key-large', 'key-small', 'row', 'lamp'],
    },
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

// shellWord is one word of a shell command line, quoted as Python's shlex.quote (and so forge) quotes it:
// as it is when it holds only safe characters, else in single quotes.
export function shellWord(word: string): string {
  if (!word) return "''"
  if (/^[\w@%+=:,./-]+$/.test(word)) return word
  return `'${word.replace(/'/g, `'"'"'`)}'`
}

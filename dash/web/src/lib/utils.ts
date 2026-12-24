import { clsx, type ClassValue } from 'clsx'
import { extendTailwindMerge } from 'tailwind-merge'

// tailwind-merge has to know the Forge type styles, or it takes `text-item` for a colour and drops it
// next to `text-ink-strong`; and the Forge sizes, corners and shadows (tokens.css --spacing-*, --radius-*,
// --shadow-*), or it keeps `h-key` beside the `h-auto` that should replace it.
const merge = extendTailwindMerge<'forge-type'>({
  extend: {
    theme: {
      spacing: ['gutter', 'header', 'rail', 'panel-head', 'status', 'key', 'key-large', 'key-small', 'row', 'lamp'],
      radius: ['plate', 'small', 'key', 'panel'],
      shadow: ['key', 'toast', 'pop', 'float'],
    },
    classGroups: {
      'font-size': [{ text: ['screen', 'panel', 'item', 'row', 'body'] }],
      'forge-type': [
        'label-brand',
        'label-key',
        'label-plate',
        'label-small',
        'label-caps',
        'mono-readout',
        'mono-value',
        'mono-meta',
        'mono-code',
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

// tally counts words, the most frequent first.
export function tally(words: readonly string[]): [string, number][] {
  const counts = new Map<string, number>()
  for (const word of words) counts.set(word, (counts.get(word) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
}

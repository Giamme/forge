// suits.js: what stands for the starter's tokens on a board whose look has other names. What a starting point calls the accent is
// the brand there, or the primary: its pages say the board's own then. What the board has no word for, such as a quieter text, is
// mixed of the colours that it has, so that a page has one look in the light and in the dark.
import { contrast, read } from './hues.js'
import { isColour, resolve } from './tokens.js'

const DARK_INK = '#111111'
const STEPS = ['xs', 'sm', 'md', 'lg', 'xl']

// NAMES are the words for each, the likeliest first. has(word) says whether the look has a colour of that word: what shadcn calls
// accent and muted are grounds, and it has them with a -foreground.
const colours = (has) => ({
  '--surface': ['surface', 'background', 'bg', 'paper', 'ground', 'canvas', 'page', 'base', 'surface-1', 'bg-default'],
  '--surface-raised': [...(has('muted-foreground') ? ['muted'] : []), 'surface-raised', 'surface-2', 'surface-alt', 'raised', 'panel', 'card', 'bg-subtle', 'bg-muted', 'background-alt'],
  '--border': ['border', 'line', 'divider', 'outline', 'stroke', 'hairline', 'border-default'],
  '--text': ['text', 'ink', 'foreground', 'fg', 'text-primary', 'text-default', 'content', 'body'],
  '--text-quiet': ['text-quiet', 'text-muted', 'text-secondary', 'text-subtle', 'muted-foreground', 'ink-muted', 'ink-soft', 'ink-2', 'fg-muted', 'text-2', ...(has('muted-foreground') ? [] : ['muted'])],
  '--accent': [...(has('primary-foreground') ? ['primary'] : []), 'accent', 'primary', 'brand', 'action', 'brand-primary', 'primary-500', 'brand-500', 'primary-600', 'brand-600'],
  '--danger': ['danger', 'destructive', 'error', 'negative', 'critical'],
})
const onIt = (word) => [`${word}-text`, `on-${word}`, `${word}-foreground`, `${word}-fg`, `${word}-ink`, `${word}-contrast`, `${word}-content`]
const others = {
  '--font-sans': ['font-sans', 'font-body', 'font-text', 'font-base', 'font-ui', 'font-family', 'font-default', 'font-primary', 'font'],
  '--font-mono': ['font-mono', 'font-code', 'font-family-mono'],
  '--radius': ['radius', 'radius-md', 'radius-default', 'radius-base', 'radius-lg', 'rounded', 'radius-control', 'radius-button', 'radius-card'],
  ...Object.fromEntries(STEPS.map((step) => [`--text-${step}`, [`text-${step}`, ...(step === 'md' ? ['text-base', 'font-size-base'] : []), `font-size-${step}`, `size-${step}`, `fs-${step}`]])),
}
const wordOf = (name) => name.slice(2).toLowerCase().replace(/^colou?r-/, '')

// suiting answers what to say in the place of the starter's tokens, starter as tokensIn has them, on a board with these tokens:
// says, by name, where the board has one of another name, and tokens, those that are to come along.
export function suiting(tokens, starter) {
  const list = tokens.list.filter(({ outdated }) => !outdated)
  const shades = new Map(list.filter((token) => token.kind === 'color' || isColour(token.shows ?? '')).map((token) => [wordOf(token.name), token]))
  const rest = new Map(list.filter((token) => !shades.has(wordOf(token.name)) || shades.get(wordOf(token.name)) !== token).map((token) => [token.name.slice(2).toLowerCase(), token]))
  const first = (words, from) => from.get(words.find((word) => from.has(word))) ?? null
  const found = new Map()
  for (const [name, words] of Object.entries(colours((word) => shades.has(word)))) found.set(name, first(words, shades))
  for (const [name, words] of Object.entries(others)) found.set(name, first(words, rest))
  const accent = found.get('--accent')
  found.set('--accent-text', accent && first(onIt(wordOf(accent.name)), shades))

  const says = new Map([...found].filter(([name, token]) => token && token.name !== name).map(([name, token]) => [name, token.use]))
  const mixes = mixed(tokens, found)
  const isThere = (name) => found.get(name) || list.some((token) => token.name === name)
  return { says, tokens: starter.filter(({ name }) => !isThere(name)).map((token) => ({ ...token, ...mixes[token.name] })) }
}

// mixed are the values of those that the board has not, of the ones that it has.
function mixed(tokens, found) {
  const [ink, ground, accent] = ['--text', '--surface', '--accent'].map((name) => found.get(name)?.use)
  const mixes = {}
  const mix = (share) => ({ value: `color-mix(in oklab, ${ink} ${share}%, ${ground})`, dark: null })
  if (ink && ground) Object.assign(mixes, { '--text-quiet': mix(70), '--border': mix(14), '--surface-raised': mix(4) })
  if (accent) {
    const [light, dark] = ['light', 'dark'].map((look) => wordsOn(read(resolve(tokens, accent, look))))
    if (light) mixes['--accent-text'] = { value: light, dark: dark && dark !== light ? dark : null }
  }
  return mixes
}
// wordsOn is the colour of the words that are read best on a ground, null where that is not known.
const wordsOn = (ground) => ground && (contrast(read('#ffffff'), ground) >= contrast(read(DARK_INK), ground) ? '#ffffff' : DARK_INK)

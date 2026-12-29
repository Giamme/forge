// called.js: what people call the parts of a look, as the right pane has them: what a stylesheet says of padding-left and
// padding-top is one thing to them, its padding.
const PARTS = [
  ['Place', /^(position|inset(-.+)?|left|top|right|bottom|z-index|float|order|translate|transform-origin|grid-(area|row|column)(-\w+)?)$/],
  ['Size', /^((min|max)-)?(width|height|inline-size|block-size)$|^(flex(-grow|-shrink|-basis)?|align-self|justify-self|place-self|aspect-ratio|box-sizing)$/],
  ['Turn', /^(rotate|transform|scale)$/],
  ['Space around it', /^margin/],
  ['Padding', /^padding/],
  ['Layout', /^(display|flex-(direction|wrap|flow)|grid(-(template|auto).*)?|(justify|align|place)-(content|items)|(row-|column-|grid-)?gap|overflow(-[xy])?|columns)$/],
  ['Typeface', /^font-family$/],
  ['Text size', /^font-size$/],
  ['Weight', /^font-weight$/],
  ['Line height', /^line-height$/],
  ['Letter spacing', /^letter-spacing$/],
  ['Text', /^(font|font-.+|text-(?!align$|shadow$).+|white-space|word-.+|hyphens)$/],
  ['Alignment', /^(text-align|vertical-align)$/],
  ['Text colour', /^color$/],
  ['Fill', /^(background|background-.+|fill)$/],
  ['Corners', /^border(-\w+){0,2}-radius$/],
  ['Border', /^(border|outline)(-.+)?$/],
  ['Shadow', /^(box|text)-shadow$/],
  ['Blur', /^(-webkit-)?(backdrop-)?filter$/],
]

// calledPart is the part of a look that a property is about: "Padding" for padding-left. One that belongs to none is called as
// it is written, a token by its name.
export function calledPart(name, value = '') {
  if (name === 'display' && value === 'none') return 'Hidden'
  if (name.startsWith('--')) return name
  const words = name.replace(/^-\w+-/, '').replaceAll('-', ' ')
  return PARTS.find(([, names]) => names.test(name))?.[0] ?? words[0].toUpperCase() + words.slice(1)
}

// listed says some of them in a sentence: "size, padding and text size".
export function listed(parts) {
  const all = parts.map((part) => (part.startsWith('--') ? part : part[0].toLowerCase() + part.slice(1)))
  return all.length > 1 ? `${all.slice(0, -1).join(', ')} and ${all.at(-1)}` : (all[0] ?? '')
}

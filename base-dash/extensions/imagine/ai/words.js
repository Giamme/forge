// words.js: pictures as an AI reads of them.
import { bytes, lasts, many, pixels } from '../view/words.js'

export const listed = (names, most = 12) => `${names.slice(0, most).join(', ')}${names.length > most ? ` and ${names.length - most} more` : ''}`
export const quoted = (text, most = 90) => `“${text.length > most ? `${text.slice(0, most - 1).trimEnd()}…` : text}”`

// madeSay is a drawing with its pictures: k3f9-1 (seed 4), k3f9-2 (seed 5): “A red kettle”, ink line, 1024 × 1024, …
export function madeSay({ id, words, look, width, height, model, by, at, pictures }) {
  const some = pictures.map(({ n, seed, star, kept = [] }) => `${id}-${n} (seed ${seed}${star ? ', starred by the user' : ''}${kept.length ? `, kept as ${listed(kept.map(({ path }) => path), 3)}` : ''})`)
  return `${some.join(', ')}: ${quoted(words, 160)}, ${look ? `${look.toLowerCase()}, ` : ''}${pixels({ width, height })}, by ${model}${by && by !== 'You' ? ` for ${by}` : ''}, ${at.slice(0, 16).replace('T', ' ')}`
}

export const fileSay = (file) => `${file.path}: ${file.width ? `${pixels(file)}, ` : ''}${bytes(file.size)}${file.moves ? ', it moves' : ''}`

// tookSay is how long an engine takes here, from what it took before.
export const tookSay = ({ draws, reads, turns } = {}) => (draws ? `about ${lasts(draws * 1.05)} for a picture of 1024 × 1024 on this computer${reads ? `, and ${lasts(reads)} to read the model ${turns ? 'for new words' : 'when it has rested'}` : ''}` : 'it has not drawn on this computer yet, so nothing is known of its speed')

export { bytes, many, pixels }

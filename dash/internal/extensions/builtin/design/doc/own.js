// own.js: the tokens that the project says in its own files: its stylesheets, a Tailwind config, design tokens as JSON. Where
// an app that is brought in shows a token of one of these, they know more of it than the page does (landing.js).
import { readTokens } from './bringing.js'

const KINDS = ['css', 'scss', 'tokens']
const FILES = 60 // read at most, those with the shortest paths first
const LARGEST = 400_000 // bytes: more is what a tool wrote

// ownTokens lists them as bringing.js reads them, [{name, value, about, outdated, instead, modes}]; one that several files say
// comes once for each. There are none where the app does not let Design read such files.
export async function ownTokens(bridge) {
  let entries
  try {
    entries = (await bridge.files.list({ folder: '.', kinds: KINDS })).entries
  } catch (error) {
    if (/^(permission|invalid|unavailable)$/.test(error.kind)) return []
    throw error
  }
  const wanted = entries
    .filter(({ path, size }) => !path.startsWith('design/') && !/\.min\.css$/.test(path) && size <= LARGEST)
    .sort((a, b) => a.path.split('/').length - b.path.split('/').length || (a.path < b.path ? -1 : 1))
    .slice(0, FILES)
  const read = await Promise.all(
    wanted.map(async ({ path }) => {
      try {
        const { text } = await bridge.files.read({ folder: '.', path })
        return readTokens([{ name: path.split('/').at(-1), text }]).tokens
      } catch {
        return [] // it has none, or none that can be read
      }
    }),
  )
  return read.flat()
}

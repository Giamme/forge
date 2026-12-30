// library.js: the pictures and typefaces that the project keeps outside of its designs: its logo, its icons, its photos.
// A board shows only what is in its own folder, so one that goes on a page is copied there first (view/files.js).
import { FOLDER, SYSTEM } from './board.js'

const PICTURES = ['svg', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'avif']
const FONTS = ['woff2', 'woff', 'ttf', 'otf']
// The files of these are of a board, of the design system, or pictures of screens as they were taken.
const DESIGNS = [FOLDER, SYSTEM, 'design/captures']
const ending = (kinds) => new RegExp(`\\.(${kinds.join('|')})$`, 'i')
export const PICTURE = ending(PICTURES)
export const TYPEFACE = ending(FONTS)

// libraryOf lists them: {pictures, fonts, truncated}, with {path, size, modified, href} for each. Without the app's leave
// there are none.
export async function libraryOf(bridge) {
  const { entries, truncated } = await bridge.files.list({ folder: '.', kinds: [...PICTURES, ...FONTS] }).catch((error) => {
    if (error.kind !== 'permission') throw error
    return { entries: [], truncated: false }
  })
  const own = entries.filter(({ path }) => !DESIGNS.some((folder) => path.startsWith(`${folder}/`)))
  return { pictures: own.filter(({ path }) => PICTURE.test(path)), fonts: own.filter(({ path }) => TYPEFACE.test(path)), truncated }
}

// pathIn is the path in the project that an address in a page may mean: /logo.svg and ./logo.svg are logo.svg, and what
// begins with the project's own folder on the disk is told from there. It is null for what is no picture and no typeface.
export function pathIn(address, root = '') {
  const plain = address.trim().replace(/[?#].*$/, '').replaceAll('\\', '/')
  if (!PICTURE.test(plain) && !TYPEFACE.test(plain)) return null
  const home = root.replaceAll('\\', '/').replace(/\/+$/, '')
  const here = home && plain.toLowerCase().startsWith(`${home.toLowerCase()}/`) ? plain.slice(home.length) : plain
  if (/^([a-z][a-z0-9+.-]*:|\/\/)/i.test(here)) return null
  const path = here.replace(/^(\.{0,2}\/)+/, '')
  try {
    return decodeURIComponent(path)
  } catch {
    return path
  }
}

// meant are the files that a path may mean: the one that has it, or those whose own ends so, as public/logo.svg does,
// which a page of the project calls /logo.svg.
export function meant({ pictures, fonts }, path) {
  const [all, words] = [[...pictures, ...fonts], path.toLowerCase()]
  const [exact] = [all.find((one) => one.path === path) ?? all.find((one) => one.path.toLowerCase() === words)]
  return exact ? [exact] : all.filter((one) => one.path.toLowerCase().endsWith(`/${words}`))
}

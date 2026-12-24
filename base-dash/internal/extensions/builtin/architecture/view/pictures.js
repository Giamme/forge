// pictures.js: the picture a part is drawn with: one somebody chose for it, of every icon Lucide has, or that of its
// sort. The kit's own icons are in the page from the start. Another is read when a map first names it, and put among the
// kit's, so that a list and the map draw it alike.
import { iconOf } from '../map/sorts.js'
import { ICONS } from '../~kit/icons.js'
import { findIcons, icons } from '../~kit/lucide.js'

const OWN = new Set(Object.keys(ICONS)) // what the app's own pages can draw
// What says something about a part of a program, for somebody who has not said yet what they look for.
export const USUAL =
  'package boxes component puzzle layers folder server database hard-drive cloud globe monitor smartphone terminal code file-code workflow git-branch lock key-round shield users user mail message-circle bell inbox calendar clock shopping-cart store credit-card receipt truck tag clipboard-list book-open file-text image video palette search map chart-column activity zap refresh-cw plug radar brain bot cpu rocket wrench hammer settings flask-conical bug archive'.split(' ')

const has = (name) => Object.hasOwn(ICONS, name)

// bring puts pictures among the kit's, by their names, and answers whether something new came.
async function bring(names) {
  const missing = names.filter((name) => name && !has(name))
  if (!missing.length) return false
  const all = await icons()
  const known = missing.filter((name) => all.has(name))
  for (const name of known) ICONS[name] = all.get(name)[1]
  return known.length > 0
}

// learn brings those a project's map names. Without them the map draws the sorts' own.
export const learn = (book) => bring(Object.values(book.parts).map((one) => one.icon)).catch(() => false)

// look answers the names of the pictures that fit some words, ready to be drawn: without words, the usual ones.
export async function look(words = '', most = 96) {
  const names = words.trim() ? findIcons(await icons(), words).slice(0, most) : USUAL
  await bring(names)
  return names.filter(has)
}

// known tells whether there is a picture of this name, and names what comes near it when there is none.
export async function known(name) {
  if (has(name)) return { there: true, near: [] }
  const all = await icons()
  return { there: all.has(name), near: findIcons(all, name).slice(0, 6) }
}

export function pictureOf(atlas, id) {
  const { icon } = atlas.said(id)
  return icon && has(icon) ? icon : iconOf(atlas, id)
}
// plainPictureOf is the one for the app's own pages, such as a chip on a message.
export function plainPictureOf(atlas, id) {
  const { icon } = atlas.said(id)
  return OWN.has(icon) ? icon : iconOf(atlas, id)
}

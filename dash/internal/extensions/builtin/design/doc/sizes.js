// sizes.js: the sizes a frame can have by name, for a person and for an AI. They are pixels of CSS, of which 96 make an
// inch of paper.
const of = (group, icon, list) => list.map(([id, title, width, height, own = icon]) => ({ id, group, title, width, height, icon: own }))

export const SCREENS = of('Screens', 'smartphone', [
  ['small-phone', 'Small phone', 360, 800],
  ['phone', 'Phone', 390, 844],
  ['large-phone', 'Large phone', 412, 915],
  ['tablet', 'Tablet', 834, 1194, 'tablet'],
  ['laptop', 'Laptop', 1280, 800, 'laptop'],
  ['desktop', 'Desktop', 1440, 1024, 'monitor'],
  ['large-desktop', 'Large desktop', 1920, 1080, 'monitor'],
])

// A sheet is as high as it is, whatever stands on it: a page on a screen scrolls.
export const SHEETS = [
  ...of('Slides and pictures', 'image', [
    ['slide', 'Slide', 1280, 720, 'presentation'],
    ['square-post', 'Square post', 1080, 1080],
    ['tall-post', 'Tall post', 1080, 1350],
    ['story', 'Story', 1080, 1920],
    ['link-picture', 'Link picture', 1200, 630],
  ]),
  ...of('Paper', 'file-text', [
    ['a4', 'A4', 794, 1123],
    ['a5', 'A5', 559, 794],
    ['letter', 'Letter', 816, 1056],
  ]),
]

export const SIZES = [...SCREENS, ...SHEETS]
export const groups = (sizes = SIZES) => [...Map.groupBy(sizes, ({ group }) => group)]
export const named = (id) => SIZES.find((size) => size.id === id)

// wantedSize is named for a name that somebody wrote: it fails where there is no such size.
export function wantedSize(id) {
  const size = named(id)
  if (!size) throw new Error(`No size is called ${id}. There are ${SIZES.map((one) => one.id).join(', ')}.`)
  return size
}

// sizeOf is the size of that name that a frame has, and sheetOf the sheet it is; null for a size of its own.
const same = (a, b) => a.width === b.width && a.height === b.height
export const sizeOf = (frame) => SIZES.find((size) => same(size, frame)) ?? null
export const sheetOf = (frame) => SHEETS.find((size) => same(size, frame)) ?? null

// isWindow says that a frame is about as high as a window of its width, and not as long as a page that scrolls in one.
export function isWindow(frame) {
  const off = ({ width }) => Math.abs(width - frame.width)
  return !!sheetOf(frame) || frame.height <= SCREENS.toSorted((a, b) => off(a) - off(b))[0].height * 1.3
}

// others are a few more sizes to see the page of a frame at, which the frames of that page do not have: other screens,
// none much like one that is there, and for a post another post.
const COMMON = ['phone', 'tablet', 'laptop', 'desktop', 'large-desktop', 'small-phone', 'large-phone'].map(named)
export function others([frame, ...more]) {
  const group = sheetOf(frame)?.group
  const free = group ? SHEETS.filter((size) => size.group === group && ![frame, ...more].some((one) => same(one, size))) : COMMON.filter(({ width }) => [frame, ...more].every((one) => Math.abs(one.width - width) >= 48))
  return free.slice(0, 4)
}

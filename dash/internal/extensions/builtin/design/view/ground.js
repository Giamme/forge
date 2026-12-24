// ground.js: on which ground a picture in a list is seen: that of the list, or the other one where most of what it shows is lost
// on it, as a black drawing is in the dark. <img crossorigin="anonymous" @load=${seen} /> says so (data-lost, in design.css).
const SIDE = 24 // px in which a picture is looked at
const LOST = 0.15 // of what it shows may be lost
const LIGHT = 0.86 // from here on it is lost on a light ground
const DARK = 0.2 // and up to here on a dark one

// lostOn is the ground, light or dark, on which more of a picture is lost than may be, by its pixels; null where none is, or where
// it covers all of its box, so that no ground shows.
export function lostOn(pixels) {
  let [all, light, dark] = [0, 0, 0]
  for (let i = 0; i < pixels.length; i += 4) {
    const [red, green, blue, alpha] = pixels.subarray(i, i + 4)
    const shade = (0.299 * red + 0.587 * green + 0.114 * blue) / 255
    all += alpha
    if (shade > LIGHT) light += alpha
    if (shade < DARK) dark += alpha
  }
  if (!all || all > (pixels.length / 4) * 255 * 0.98 || Math.max(light, dark) < all * LOST) return null
  return light > dark ? 'light' : 'dark'
}

export function seen({ currentTarget: image }) {
  const canvas = Object.assign(document.createElement('canvas'), { width: SIDE, height: SIDE })
  const to = canvas.getContext('2d')
  to.drawImage(image, 0, 0, SIDE, SIDE)
  const lost = lostOn(to.getImageData(0, 0, SIDE, SIDE).data)
  if (lost) image.dataset.lost = lost
  else delete image.dataset.lost
}

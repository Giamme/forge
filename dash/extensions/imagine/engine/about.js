// about.js: the model that draws what words say, on this computer: Bonsai Image 4B by PrismML (Apache-2.0), made from
// FLUX.2 Klein, its 3.9 billion weights packed into three values each (huggingface.co/prism-ml/bonsai-image-ternary-4B-mlx-2bit).
// Here is what the manifest calls it, and the numbers it was made with.
export const MODEL = 'bonsai-image'
export const STEPS = 4 // how often it goes over a picture
export const BLOCK = 16 // both sides of a picture are multiples of so many pixels

// HALVES are the weights of its two halves, as the library calls them, and their bytes: one reads the words, one paints.
export const HALVES = {
  words: { text_encoder: 2_263_022_529 },
  paints: { transformer: 1_425_271_472, vae: 168_120_878 },
}

// isSmall says whether the computer has too little memory for both halves at once, from what forge.models.device() says.
export const isSmall = ({ memory }) => !!memory && memory <= 8

// WAYS are how the model's parts share the graphics card, the quickest first, and how many GB each needs for a picture of so
// many million pixels. So the library's buffers add up with the model's files, at every size from 256 to 1920, and so they
// did on a card.
//   both    both halves stay
//   turns   one half at a time: new words cost the reading of both
//   apart   and what paints goes before a picture is made of its numbers: each picture costs the reading of it
export const WAYS = {
  both: (size) => 3.5 + 2 * size,
  turns: (size) => 1.7 + 2 * size,
  apart: (size) => Math.max(1.7 + 0.8 * size, 0.2 + 1.35 * size),
}

// needs is how many GB of the graphics card's memory a picture needs that is drawn in one of the ways.
export const needs = (way, { width, height }) => WAYS[way]((width * height) / 1e6)

// mostOf is how many GB the model may take: half of a small computer's memory. WebKit, which draws Safari and forge's own
// window on a Mac, ends a page that has more than 16 GB, more than 8 on a computer with no more than 16, and more than 4 once
// nobody saw it for eight minutes. What lies on the graphics card counts, and so does the rest of the app: it has a GB here.
export function mostOf(device) {
  const small = isSmall(device) ? 4 : Infinity
  if (!navigator.vendor?.startsWith('Apple')) return small
  if (document.visibilityState === 'hidden') return 3
  return Math.min(small, device.memory > 16 ? 15 : 7)
}

// wayOf is the quickest way to draw a picture that has room. less is how much was too much for the card before.
export function wayOf(picture, device, less = Infinity) {
  const most = mostOf(device)
  const ways = Object.keys(WAYS).slice(isSmall(device) ? 1 : 0)
  return ways.find((way) => needs(way, picture) <= most && needs(way, picture) < less) ?? 'apart'
}

// takes says it for a picture of a million pixels at most.
export const takes = (device) => (isSmall(device) ? '2 to 4 GB' : '4 to 6 GB')

// whyNot says why this window cannot run it, from what forge.models.device() says; null when it can.
export function whyNot(device) {
  if (!device.gpu) return device.reason
  if (device.software) return 'This window draws without a graphics card, and the model needs one.'
  return null
}

// engineNames are the engines as they are called to people and to AIs.
export const engineNames = { bonsai: 'Imagine’s own model', comfyui: 'ComfyUI' }
